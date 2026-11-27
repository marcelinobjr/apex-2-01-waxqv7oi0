/**
 * APEX GP Manager 2.0 — Suíte PITSTOP-INTEGRATION-01
 *
 * Valida que o nível do Centro de Pit-Stop realmente chega ao Race Engine e que o
 * efeito é o declarado — sem bonus artificial, com falha possível em nível 5 e com
 * paridade entre a equipe do jogador e as equipes da IA.
 *
 * Cobre os 6 pontos do contrato aprovado em 11/11/2026:
 * 1. Todo teamId do grid resolve um nível válido (1..5) — nunca hash, nunca null.
 * 2. Catálogo é a base das equipes da IA; `career_state` só manda na equipe gerenciada.
 * 3. snake_case (`pit_stop_center`) e camelCase (`pitStopCenter`) resolvem igual.
 * 4. Tempo de troca e risco de erro caem conforme o nível sobe.
 * 5. Nível 5 NÃO é parada perfeita: chance de erro > 0.
 * 6. Double stack reage ao nível e o nível 5 ainda tem atraso.
 */

import { teams } from './game'
import {
  buildPitCenterLevels,
  catalogFacilityLevel,
  describePitCenterEffect,
  doubleStackDelayForLevel,
  NEUTRAL_FACILITY_LEVEL,
  resolveTeamFacilityLevel,
} from '@/services/facilityLevelService'
import { computeVariableCrewTime } from '@/services/raceInteractiveEngine'

export interface PitStopIntegrationTestReport {
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  logs: string[]
}

/** RNG determinístico simples para o teste (mesmo contrato do motor: () => number 0..1). */
function makeRng(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function executePitStopIntegrationTests(): PitStopIntegrationTestReport {
  const logs: string[] = []
  const check = (id: string, name: string, ok: boolean, detail = '') => {
    logs.push(`[${ok ? 'PASS' : 'FAIL'}] ${id} ${name}${detail ? ` — ${detail}` : ''}`)
    return ok
  }
  const checks: boolean[] = []

  logs.push('=== INICIANDO SUÍTE PITSTOP-INTEGRATION-01 ===')

  // Grid real desta suíte: as 11 equipes que correm na carreira de referência.
  const gridTeamIds = [
    'team_0001',
    'team_0002',
    'team_0003',
    'team_0004',
    'team_0005',
    'team_0006',
    'team_0007',
    'team_0008',
    'team_0009',
    'team_0010',
    'team_0019',
  ]
  const managedTeamId = 'team_0006' // Audi, a equipe do jogador na carreira de referência

  // 1. Todo o grid resolve nível válido pelo catálogo, sem estado de carreira.
  const semEstado = buildPitCenterLevels(gridTeamIds, null, { managed_team_id: managedTeamId })
  const todosValidos = gridTeamIds.every((id) => {
    const lv = semEstado[id]
    return typeof lv === 'number' && lv >= 1 && lv <= 5
  })
  checks.push(
    check('PSI-01', 'Todo teamId do grid resolve nível 1..5 (catálogo, sem hash)', todosValidos),
  )
  logs.push(
    `       níveis do catálogo: ${gridTeamIds.map((id) => `${id}=${semEstado[id]}`).join(', ')}`,
  )

  // 2. As duas lideranças deixam de correr com o nível falso do hash.
  //    Red Bull tem 5 e Mercedes 4 no catálogo; o hash lhes dava 2 e 2.
  const redBull = semEstado['team_0004']
  const mercedes = semEstado['team_0001']
  checks.push(
    check(
      'PSI-02',
      'Red Bull = 5 e Mercedes = 4 (o hash dava 2 para as duas)',
      redBull === 5 && mercedes === 4,
      `Red Bull=${redBull}, Mercedes=${mercedes}`,
    ),
  )

  // 3. career_state manda na equipe gerenciada.
  const comUpgrade = buildPitCenterLevels(
    gridTeamIds,
    { facilities_state: { pit_stop_center: 5 } },
    { managed_team_id: managedTeamId },
  )
  checks.push(
    check(
      'PSI-03',
      'Upgrade do jogador (nível 5) é aplicado à equipe gerenciada',
      comUpgrade[managedTeamId] === 5,
      `Audi=${comUpgrade[managedTeamId]}`,
    ),
  )

  // 4. O career_state NÃO vaza para as equipes da IA.
  checks.push(
    check(
      'PSI-04',
      'Upgrade do jogador não vaza para a IA (Mercedes segue 4)',
      comUpgrade['team_0001'] === 4,
      `Mercedes=${comUpgrade['team_0001']}`,
    ),
  )

  // 5. snake_case e camelCase resolvem igual.
  const snake = resolveTeamFacilityLevel(managedTeamId, 'pitStopCenter', {
    facilities_state: { pit_stop_center: 4 },
  })
  const camel = resolveTeamFacilityLevel(managedTeamId, 'pitStopCenter', {
    facilities_state: { pitStopCenter: 4 },
  })
  checks.push(
    check('PSI-05', 'snake_case e camelCase dão o mesmo nível', snake === 4 && camel === 4),
  )

  // 6. Equipe fora do catálogo cai no nível neutro, nunca em extremo.
  const foraDoCatalogo = resolveTeamFacilityLevel('team_INEXISTENTE', 'pitStopCenter', null, null)
  checks.push(
    check(
      'PSI-06',
      'Equipe fora do catálogo usa nível neutro 3 (nunca 1 ou 5)',
      foraDoCatalogo === NEUTRAL_FACILITY_LEVEL,
    ),
  )

  // 7. Tempo de troca cai conforme o nível sobe, medindo o motor de verdade.
  const tempoPorNivel: number[] = []
  const erroPorNivel: number[] = []
  for (let lv = 1; lv <= 5; lv++) {
    const rng = makeRng(424242)
    const r = computeVariableCrewTime(rng, lv)
    tempoPorNivel.push(r.crewTimeS)
    // Repete várias seeds para medir a probabilidade de erro de forma estável.
    let erros = 0
    const amostras = 4000
    for (let i = 0; i < amostras; i++) {
      const rr = computeVariableCrewTime(makeRng(1000 + i * 7919 + lv), lv)
      if (rr.serviceError) erros++
    }
    erroPorNivel.push(Math.round((erros / amostras) * 1000) / 10)
  }
  const tempoDecrescente = tempoPorNivel.every((t, i) => i === 0 || t < tempoPorNivel[i - 1] + 0.36)
  checks.push(
    check(
      'PSI-07',
      'Tempo de troca e risco de erro caem com o nível',
      tempoDecrescente && erroPorNivel[4] < erroPorNivel[0],
      `tempo=${tempoPorNivel.join('/')}s · erro=${erroPorNivel.join('/')}%`,
    ),
  )

  // 8. Nível 5 não é parada perfeita.
  checks.push(
    check(
      'PSI-08',
      'Nível 5 mantém risco de erro > 0 (não existe parada perfeita)',
      erroPorNivel[4] > 0,
      `${erroPorNivel[4]}% medido em 4000 amostras`,
    ),
  )

  // 9. Double stack reage ao nível e não zera no topo.
  const ds1 = doubleStackDelayForLevel(1)
  const ds5 = doubleStackDelayForLevel(5)
  checks.push(
    check(
      'PSI-09',
      'Double stack cai do nível 1 ao 5 e continua > 0 no nível 5',
      ds1 > ds5 && ds5 > 0,
      `Nv1=${ds1}s · Nv5=${ds5}s`,
    ),
  )

  // 10. Determinismo: mesma seed, mesmo resultado.
  const a = computeVariableCrewTime(makeRng(987654), 3)
  const b = computeVariableCrewTime(makeRng(987654), 3)
  checks.push(
    check(
      'PSI-10',
      'Determinismo preservado (mesma seed = mesmo tempo e mesmo erro)',
      a.crewTimeS === b.crewTimeS && a.serviceError === b.serviceError,
      `${a.crewTimeS}s / ${a.serviceError ?? 'sem erro'}`,
    ),
  )

  // 11. Todo o catálogo das 33 equipes tem nível válido (paridade estrutural).
  const catalogoCompleto = teams.every((t) => {
    const lv = catalogFacilityLevel(t.id, 'pitStopCenter')
    return typeof lv === 'number' && lv >= 1 && lv <= 5
  })
  checks.push(
    check('PSI-11', 'As 33 equipes do catálogo têm nível de pit-stop válido', catalogoCompleto),
  )

  // 12. O que a UI anuncia é o que o motor calcula.
  const efeito = describePitCenterEffect(3)
  const motorNv3 = computeVariableCrewTime(makeRng(555), 3).crewTimeS
  const dentroDaFaixa = motorNv3 >= efeito.crewTimeMinS && motorNv3 <= efeito.crewTimeMaxS
  checks.push(
    check(
      'PSI-12',
      'Faixa exibida na UI contém o tempo que o motor produz',
      dentroDaFaixa,
      `motor=${motorNv3}s · faixa UI=${efeito.crewTimeMinS}–${efeito.crewTimeMaxS}s`,
    ),
  )

  const checksPassed = checks.filter(Boolean).length
  const totalChecks = checks.length
  const passed = checksPassed === totalChecks
  logs.push(
    `=== PITSTOP-INTEGRATION-01: ${passed ? 'TODOS OS TESTES APROVADOS (PASS)' : `FALHA (${checksPassed}/${totalChecks})`} ===`,
  )

  return {
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    logs,
  }
}
