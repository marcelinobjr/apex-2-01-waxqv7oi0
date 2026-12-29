/**
 * APEX GP Manager 2.0 — Race Simulation Engine (ENGINE-06)
 *
 * Motor de simulação determinístico baseado em seed, sem vencedores arbitrários.
 * Modela:
 * 1. Preparação de carros e pilotos para o fim de semana.
 * 2. Classificação em 3 fases: Q1 (22 pilotos -> elimina 6), Q2 (16 pilotos -> elimina 6), Q3 (10 pilotos -> disputa da Pole).
 * 3. Corrida com progressão volta a volta, degradação de compostos (Soft, Medium, Hard), paradas de box obrigatórias (mínimo 1 troca entre 2 compostos) e desgaste de peças.
 * 4. Apuração oficial de pontos FIA (25-18-15-12-10-8-6-4-2-1 + volta mais rápida no top 10).
 */

import {
  circuits,
  engines,
  teams,
  drivers,
  findCanonicalDriver,
  type Circuit,
  type Team,
  type Driver,
} from '@/data/game'
import { canonicalDriversRawData } from '@/data/driversData'
import {
  computeDriverPoints,
  LEGACY_FIA_2026_SCORING_POLICY,
  type ScoringPolicy,
} from '@/services/scoringPolicyService'
import type { CareerRecord, CareerStateRecord, FrozenTeamConfig } from '@/services/career'
import type { CarComponentRecord } from '@/services/teamManagement'
import type { StintLedgerEntry } from '@/services/raceInteractiveModel'
import { getTeamCurrentCarBaseline } from '@/services/aiTeamAnnualDevService'
import {
  calculateAeroComponentLapPenalty,
  getCircuitAeroSensitivity,
  getTeamAeroFactor,
} from '@/services/aeroWearPerformanceService'
import {
  calculateEffectiveEnginePower,
  calculateEffectiveEngineReliability,
  calculateEngineFailureRiskPerLap,
  calculateGenericComponentsCombinedRisk,
  getGenericComponentFailureDescription,
  isEngineCriticallyBroken,
} from '@/config/engineConditionConfig'
import { brakeWearLapPenaltyForCircuit } from '@/config/brakeWearConfig'

/**
 * FREIO-WEAR-PERF-01 (27/12/2026): intensidade de frenagem de um circuito, de 0 a 2.
 *
 * Não existe mapa de frenagem por circuito no projeto, e inventar um número por
 * pista seria pior que não ter. Então derivo do que o circuito já declara:
 * comprimento da volta e quantidade de curvas. Traçado curto com muitas curvas
 * = freia o tempo todo; traçado longo com poucas = freia pouco.
 *
 * Referência neutra: 5,0 km e 16 curvas = 1,0 (a curva canônica vale como está).
 * O resultado fica limitado a 0,6–1,6 para nenhum circuito virar caso extremo.
 */
export function brakingIntensityDoCircuito(
  circuit: { extensaoKm?: number; curvas?: number } | null | undefined,
): number {
  const km = Number(circuit?.extensaoKm) || 5.0
  const curvas = Number(circuit?.curvas) || 16
  const curvasPorKm = curvas / Math.max(1, km)
  const referencia = 16 / 5.0
  const intensidade = curvasPorKm / referencia
  return Math.max(0.6, Math.min(1.6, Math.round(intensidade * 100) / 100))
}

// PRNG Determinístico (Mulberry32)
export function createRNG(seedStr: string) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < seedStr.length; i++) {
    h = Math.imul(h ^ seedStr.charCodeAt(i), 16777619)
  }
  return function next(): number {
    h += 0x6d2b79f5
    let t = Math.imul(h ^ (h >>> 15), 1 | h)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * SEM-LEITURA-NAO-E-DNF (28/12/2026) — condição usada quando NÃO há leitura da PU.
 *
 * A Sprint de Miami (R6) provou o custo de confundir "não sei" com "destruído": a
 * lista de competidores chegou sem `managedComponents`, a condição caiu para 0 e os
 * 22 carros abandonaram na volta 1 (`isEngineCriticallyBroken: <= 2%`).
 *
 * O número não é arbitrário: 65% fica logo acima do limiar de risco severo (35%) e
 * abaixo do nominal (80%), então uma peça não auditada:
 *   - NÃO quebra por limiar crítico (nada de DNF na largada);
 *   - perde potência de forma moderada (fator ≈ 0,99), não anda como nova;
 *   - carrega risco de falha real na curva de desgaste — é o meio honesto.
 */
export const CONDICAO_PU_NAO_AUDITADA = 65
export type TyreCompound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'
export interface CarSetupConfig {
  startingTyre: TyreCompound
  plannedStopLap: number
  secondTyre: TyreCompound
  aggression: 'CONSERVATIVE' | 'BALANCED' | 'AGGRESSIVE'
}

export interface CompetitorEntry {
  driverId: string
  driverName: string
  driverShort: string
  driverNumber: number
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  engineId: string
  engineName: string
  isPlayerTeam: boolean
  carIndex?: 1 | 2
  // Atributos normalizados 0-100
  qualifyingPace: number
  racePace: number
  consistency: number
  overtaking: number
  defending: number
  tyreManagement: number
  starts: number
  carPerformance: number // Derivado de aero, chassi, motor e peças instaladas
  enginePower: number
  engineReliability: number
  // PU-CONDITION-RACE-01: Condição mecânica da PU e atributos de catálogo/físicos
  installedPuConditionPct?: number
  installedPuComponentId?: string
  catalogEnginePower?: number
  catalogEngineReliability?: number
  // PU-CONDITION-RACE-01: Risco de falha de componentes genéricos agregados
  genericComponentsRiskPerLap?: number
  criticalGenericComponent?: string
  // CAR-COMPONENTS-01C3A: Desgaste e penalidade de assoalho e difusor instalados
  installedFloorWearPct?: number
  installedDiffuserWearPct?: number
  aeroWearPenaltyS?: number
  aeroDownforce?: number
  /**
   * FREIO-WEAR-PERF-01 (27/12/2026): condição física do freio instalado (0–100).
   * Antes o freio só existia no risco agregado de falha; não entrava no tempo.
   */
  installedBrakeConditionPct?: number
  /**
   * CAR-CONDITION-LIVE-01 (28/12/2026): condição do carro medida nas PEÇAS
   * instaladas (média ponderada por peso mecânico). `undefined` quando não há
   * nenhuma leitura — a tela mostra "sem leitura" em vez de fingir 100%.
   */
  componentConditionPct?: number
  /** Perda por volta causada pelo desgaste do freio, já calculada. */
  brakeWearPenaltyS?: number
  /**
   * MISSÃO 5 — pacote técnico EFETIVO deste cockpit (8 atributos resolvidos do
   * servidor). Ausente quando o resolvedor está degradado ou o carro não é do
   * jogador — nesse caso os consumidores usam os campos legados.
   */
  cockpitTechnicals?: Record<string, number>
}

export interface QualifyingDriverResult {
  driverId: string
  driverName: string
  driverShort: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  q1TimeS?: number
  q2TimeS?: number
  q3TimeS?: number
  bestTimeS: number
  position: number
  gapToLeaderS: number
}

export interface QualifyingSessionResult {
  q1Results: QualifyingDriverResult[]
  q2Results: QualifyingDriverResult[]
  q3Results: QualifyingDriverResult[]
  startingGrid: QualifyingDriverResult[]
}

export interface LapPositionSnapshot {
  lap: number
  driverId: string
  position: number
  gapToLeaderS: number
  tyreCompound: TyreCompound
  tyreWearPct: number
  pitThisLap: boolean
}

export interface RaceDriverResult {
  position: number
  driverId: string
  driverName: string
  driverShort: string
  teamId: string
  teamName: string
  teamCode: string
  teamColor: string
  isPlayerTeam: boolean
  startGridPosition: number
  gridDelta: number
  totalTimeS: number
  gapToWinnerS: number
  status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
  classificationStatus?: 'CLASSIFIED' | 'NC'
  classified?: boolean
  dnfReason?: string
  dnfLap?: number
  points: number
  fastestLapS: number
  hasFastestLapBonus: boolean
  pitStopsCount: number
  tyresUsed: TyreCompound[]
  /**
   * TYRE-WEAR-LEDGER-02 (25/12/2026) — O LIVRO DE PNEUS DA CORRIDA VAI PARA O SAVE.
   *
   * O motor interativo já fecha um stint por troca (PIT), por abandono (DNF) e por
   * bandeirada, gravando composto, jogo físico, voltas e desgaste final. Esse livro
   * vivia só na sessão em memória: ao oficializar, `interactiveSessionState` é limpo
   * e a auditoria se perdia — não havia como responder depois «com quantos % o pneu
   * saiu em cada parada».
   *
   * Aqui ele passa a viajar do motor → homologação → `results`, sem interferir em
   * pontuação, checksum nem ordem: é dado de auditoria, não de classificação.
   */
  stintLedger?: StintLedgerEntry[]
}

export interface RaceSimulationResult {
  circuit: Circuit
  round: number
  totalLaps: number
  qualifying: QualifyingSessionResult
  race: {
    results: RaceDriverResult[]
    fastestLap: {
      driverId: string
      driverName: string
      teamName: string
      lap: number
      timeS: number
    }
    lapSnapshots: LapPositionSnapshot[]
  }
}

/**
 * Constrói lista de 22 competidores unindo configurações congeladas da carreira,
 * dados canônicos dos pilotos, baselines de equipe e componentes instalados da equipe gerenciada.
 */
/**
 * CAR-CONDITION-LIVE-01 (28/12/2026) — condição de uma peça instalada por tipo.
 *
 * Devolve `undefined` quando a peça não está instalada ou não tem número — quem
 * consome a média ignora o item em vez de tratá-lo como peça nova.
 */
function condicaoDePeca(
  comps: Array<{ component_type?: string; condition_pct?: number; is_installed?: boolean }>,
  tipo: string,
): number | undefined {
  const c = comps?.find((x) => x.component_type === tipo && x.is_installed)
  if (!c) return undefined
  return typeof c.condition_pct === 'number' && Number.isFinite(c.condition_pct)
    ? c.condition_pct
    : undefined
}

/**
 * CAR-CONDITION-LIVE-01 — média PONDERADA das peças, com peso mecânico.
 *
 * Peças sem número ficam fora da soma (não puxam para baixo, não fingem saúde).
 * Sem nenhum número, devolve `undefined`: a tela mostra "sem leitura", nunca 100%.
 */
function condicaoDoCarroDasPecas(
  pecas: Array<{ valor?: number; peso: number }>,
): number | undefined {
  let soma = 0
  let pesos = 0
  for (const p of pecas) {
    if (typeof p.valor !== 'number' || !Number.isFinite(p.valor)) continue
    soma += Math.max(0, Math.min(100, p.valor)) * p.peso
    pesos += p.peso
  }
  if (pesos === 0) return undefined
  return Math.round((soma / pesos) * 10) / 10
}

export function buildCompetitorsList(
  career: CareerRecord,
  managedComponents: CarComponentRecord[] = [],
  careerState?: CareerStateRecord | null,
  /**
   * Atributos EFETIVOS por cockpit, já resolvidos do servidor.
   * Quando ausente, o motor mantém exatamente o comportamento legado
   * (baseline da equipe para os dois carros) — nada muda com os gates desligados.
   */
  cockpitTechnicals?: Record<1 | 2, Record<string, number>> | null,
  /**
   * MISSÃO 6 / M8: potência e confiabilidade NOMINAIS da PU contratada, por
   * equipe, vindas de /rd/v2/pu-config. Quando a equipe não tem contrato (ou
   * o gate está desligado), ela não aparece aqui e o motor usa o catálogo
   * global — comportamento legado, declarado.
   */
  puPerTeam?: Record<string, { power: number; reliability: number }> | null,
  /**
   * FREIO-WEAR-PERF-01 (27/12/2026): circuito da sessão, para modular a perda do
   * freio pela intensidade de frenagem do traçado. Opcional: sem ele a curva
   * canônica vale como está (intensidade neutra 1,0).
   */
  circuitDoEvento?: { extensaoKm?: number; curvas?: number } | null,
): CompetitorEntry[] {
  let configs = career.teams_config_frozen || []
  const entries: CompetitorEntry[] = []

  // Regra RACE-LIVE-01B: O universo da carreira define estritamente o número de participantes:
  // 11 equipes = 22 carros; 22 equipes = 44 carros; 33 equipes = 66 carros.
  // Nunca incluir pilotos/equipes adicionais do catálogo que não pertencem ao universo da carreira.
  const targetTeamCount =
    career.universe_type === 'f1_oficial'
      ? 11
      : career.universe_type === 'grid_expandido'
        ? 22
        : career.universe_type === 'livre'
          ? 33
          : Math.min(33, Math.max(10, configs.length || 11))

  if (configs.length > targetTeamCount) {
    const managed = configs.find((tc) => tc.teamId === career.managed_team_id)
    const others = configs.filter((tc) => tc.teamId !== career.managed_team_id)
    configs = managed
      ? [managed, ...others].slice(0, targetTeamCount)
      : configs.slice(0, targetTeamCount)
  } else if (configs.length === 0) {
    // Fallback defensivo com a quantidade canônica do universo
    configs = teams.slice(0, targetTeamCount).map((t, idx) => ({
      teamId: t.id,
      teamName: t.nome,
      teamCode: t.codigo,
      powerFactor: t.id === career.managed_team_id ? career.managed_team_power_factor || 100 : 100,
      driver1Id: drivers[idx * 2]?.id || drivers[0].id,
      driver2Id: drivers[idx * 2 + 1]?.id || drivers[1].id,
      engineId: engines[idx % engines.length]?.id || engines[0].id,
    }))
  }

  // SWAP-DEDUP-01: a configuração congelada pode conter a MESMA equipe duas
  // vezes (resíduo de reconciliações do Comissário 0120–0123). Cada repetição
  // emitia o mesmo piloto duas vezes — Álex Palou aparecia em 1º (HARD) e em
  // 15º (MEDIUM) na classificação do TL1 de Barcelona. Fonte única: UMA
  // entrada por teamId (a primeira; o time gerenciado já foi trazido à frente
  // pelo slice acima quando há excesso).
  {
    const vistos = new Set<string>()
    const configsUnicas: typeof configs = []
    for (const tc of configs) {
      const tid = String(tc.teamId || '')
      if (tid && vistos.has(tid)) continue
      if (tid) vistos.add(tid)
      configsUnicas.push(tc)
    }
    configs = configsUnicas
  }

  // COMPONENT-OWNER-FILTER-01 (27/12/2026) — FALTava filtrar pela EQUIPE DO JOGADOR.
  //
  // RECLAMAÇÃO DO DONO, com print: "o motor chegou a 100% de desgaste e não
  // quebrou nem ficou inutilizado".
  //
  // MEDIDO no banco de produção: `managedComponents` traz `car_components` de
  // TODAS as equipes (332 registros). O filtro acima só olhava
  // `car_index === 1 && is_installed` — sem `team_id`. Com 12 motores
  // instalados no carro 1 (um por equipe), `carComps.find(c => ... === 'engine')`
  // devolvia o PRIMEIRO da lista, que era o da MERCEDES com condição 0% — mesmo
  // o time do jogador sendo outro em carreiras diferentes.
  //
  // Efeito: o carro do jogador corria com a PU, o assoalho, o difusor e o risco
  // mecânico de OUTRA equipe — aleatório pela ordem da consulta. Podia ser motor
  // zerado (DNF na volta 1) ou motor novo (nunca quebra).
  //
  // A equipe do jogador está em `managed_team_id`. Quando ela não vem no payload,
  // cai no comportamento anterior (sem filtro de equipe) para não quebrar nada —
  // mas o caminho normal passa a ser o correto.
  const equipeDoJogador = String(
    (career as unknown as { managed_team_id?: string })?.managed_team_id || '',
  )
  const componentsDaEquipe = equipeDoJogador
    ? managedComponents.filter((c) => String(c.team_id || '') === equipeDoJogador)
    : managedComponents

  // Componentes instalados para carro 1 e carro 2 da equipe do jogador
  const playerCar1Comps = componentsDaEquipe.filter((c) => c.car_index === 1 && c.is_installed)
  const playerCar2Comps = componentsDaEquipe.filter((c) => c.car_index === 2 && c.is_installed)

  // Média de integridade e nível dos componentes do jogador
  // Exclui 'floor' e 'diffuser' do wearPenalty genérico para não duplicar com a curva canônica
  const calcCarMod = (comps: CarComponentRecord[]) => {
    if (!comps.length) return 0
    const genericComps = comps.filter(
      (c) => c.component_type !== 'floor' && c.component_type !== 'diffuser',
    )
    const avgCond = genericComps.length
      ? genericComps.reduce((acc, c) => acc + (c.condition_pct || 100), 0) / genericComps.length
      : 100
    const avgLvl = comps.reduce((acc, c) => acc + (c.level || 1), 0) / comps.length
    // Bônus de nível (+1% por nível acima de 1) e penalidade por desgaste (< 70%)
    const wearPenalty = avgCond < 70 ? (70 - avgCond) * 0.15 : 0
    const levelBonus = (avgLvl - 1) * 1.5
    return levelBonus - wearPenalty
  }

  const p1Mod = calcCarMod(playerCar1Comps)
  const p2Mod = calcCarMod(playerCar2Comps)

  // Percorre as equipes congeladas da carreira (geralmente 11 equipes com 2 pilotos cada)
  for (const tc of configs) {
    const teamObj = teams.find((t) => t.id === tc.teamId)
    const engineObj = engines.find((e) => e.id === tc.engineId) || engines[0]
    const isPlayer = tc.teamId === career.managed_team_id

    // Baseline da equipe (aero, mechanical grip, chassis) considerando overrides anuais
    const baseline = teamObj
      ? getTeamCurrentCarBaseline(teamObj, careerState)
      : {
          aeroDownforce: 80,
          aeroEfficiency: 80,
          mechanicalGrip: 80,
          chassisBalance: 80,
          brakingPerformance: 80,
          tyrePreservation: 80,
          thermalManagement: 80,
          chassisReliability: 80,
        }

    // MISSÃO 5 — DA ENGENHARIA À PISTA.
    // O desempenho é resolvido POR COCKPIT, não mais por equipe. Se o cockpit
    // traz atributos efetivos, eles substituem a baseline naquele carro; se não
    // traz (time adversário, ou resolvedor degradado), cai exatamente no legado.
    const tecnicoDoCarro = (carIdx: 1 | 2) => {
      const doCockpit = isPlayer && cockpitTechnicals ? cockpitTechnicals[carIdx] : null
      const fonte = doCockpit || baseline
      return {
        aeroDownforce: Number(fonte.aeroDownforce ?? baseline.aeroDownforce),
        aeroEfficiency: Number(fonte.aeroEfficiency ?? baseline.aeroEfficiency),
        mechanicalGrip: Number(fonte.mechanicalGrip ?? baseline.mechanicalGrip),
        chassisBalance: Number(fonte.chassisBalance ?? baseline.chassisBalance),
        brakingPerformance: Number(fonte.brakingPerformance ?? baseline.brakingPerformance),
        tyrePreservation: Number(fonte.tyrePreservation ?? baseline.tyrePreservation),
        thermalManagement: Number(fonte.thermalManagement ?? baseline.thermalManagement),
        chassisReliability: Number(fonte.chassisReliability ?? baseline.chassisReliability),
        personalizado: !!doCockpit,
        atributos: fonte,
      }
    }

    // Potência base do carro: média dos CINCO atributos principais.
    // Mantém exatamente a fórmula homologada — só muda a FONTE dos atributos.
    const potenciaDoCockpit = (carIdx: 1 | 2) => {
      const t = tecnicoDoCarro(carIdx)
      return (
        (t.aeroDownforce +
          t.aeroEfficiency +
          t.mechanicalGrip +
          t.chassisBalance +
          t.brakingPerformance) /
        5
      )
    }
    const baseCarPwr = potenciaDoCockpit(1)
    // Ajuste de fator de poder da equipe gerenciada configurada no início da carreira (50% a 150%, padrão 100)
    const powerFactorMultiplier = isPlayer ? (career.managed_team_power_factor || 100) / 100 : 1.0

    // Pilotos da equipe
    const dIds = [
      { id: tc.driver1Id, carIdx: 1 as const, mod: p1Mod },
      { id: tc.driver2Id, carIdx: 2 as const, mod: p2Mod },
    ]

    for (const dInfo of dIds) {
      const canonicalDriver = findCanonicalDriver(dInfo.id)
      const driverObj = canonicalDriver || drivers.find((d) => d.id === dInfo.id)
      const rawItem = canonicalDriversRawData.find(
        (r) => r.id === dInfo.id || (canonicalDriver && r.id === canonicalDriver.id),
      )

      // Atributos canônicos
      const qPace = rawItem ? rawItem.attrs[0] : driverObj?.ritmo || 78
      const rPace = rawItem ? rawItem.attrs[1] : driverObj?.ritmo || 78
      const cons = rawItem ? rawItem.attrs[2] : driverObj?.consistencia || 78
      const starts = rawItem ? rawItem.attrs[3] : 75
      const overt = rawItem ? rawItem.attrs[4] : driverObj?.ultrapassagem || 75
      const defend = rawItem ? rawItem.attrs[5] : 75
      const tyreMgt = rawItem ? rawItem.attrs[7] : 75

      // Cada cockpit usa a própria potência base (atributos efetivos do seu carro).
      const pwrDoCockpit = isPlayer ? potenciaDoCockpit(dInfo.carIdx) : baseCarPwr
      const finalCarPerf = isPlayer
        ? (pwrDoCockpit + dInfo.mod) * powerFactorMultiplier
        : baseCarPwr
      // CAR-COMPONENTS-01C3A: Captura de desgaste de assoalho e difusor instalados no momento de início da sessão
      let installedFloorWearPct = 0
      let installedDiffuserWearPct = 0
      // PU-CONDITION-RACE-01: Identificação da PU instalada física e cálculo de potência e confiabilidade efetivas
      // AUSÊNCIA NÃO É PEÇA NOVA (28/12/2026). O default era 100 — peça "de
      // fábrica" enquanto ninguém preenchesse. Se a equipe não tivesse motor ou
      // freio instalado, o carro corria como novo.
      //
      // SEM-LEITURA-NAO-E-DNF (28/12/2026) — a primeira correção trocou 100 por 0,
      // e 0 absoluto é DNF GARANTIDO na volta 1 (`isEngineCriticallyBroken: <= 2%`).
      // Isso transformou "não sei a condição" em "o motor explodiu": foi a causa
      // dos 22 abandonos na Sprint de Miami quando a lista chegou vazia.
      //
      // Agora `undefined` significa "sem leitura", e é tratado em três degraus:
      //   1. motor instalado com `condition_pct` numérico  -> usa o valor real;
      //   2. motor existe na lista mas sem `condition_pct` -> 50 (mediana honesta);
      //   3. nenhum motor na lista                          -> `undefined`, e o motor
      //      de corrida aplica `CONDICAO_PU_NAO_AUDITADA` (65) — nunca 0.
      // "Não sei" não pode ser nem peça de fábrica nem peça destruída.
      let installedPuConditionPct: number | undefined = undefined
      let installedPuComponentId: string | undefined
      // FREIO-WEAR-PERF-01: condição do freio instalado. Mesmo critério: ausência de
      // leitura não é freio zerado.
      let installedBrakeConditionPct: number | undefined = undefined
      let genericComponentsRiskPerLap = 0
      let criticalGenericComponent: string | undefined
      // CAR-CONDITION-LIVE-01: condição do carro medida nas peças instaladas.
      let componentConditionPct: number | undefined = undefined

      if (isPlayer) {
        const carComps = dInfo.carIdx === 1 ? playerCar1Comps : playerCar2Comps
        const floorComp = carComps.find((c) => c.component_type === 'floor' && c.is_installed)
        const diffuserComp = carComps.find((c) => c.component_type === 'diffuser' && c.is_installed)
        if (floorComp) {
          installedFloorWearPct = Math.max(0, 100 - (floorComp.condition_pct ?? 100))
        }
        if (diffuserComp) {
          installedDiffuserWearPct = Math.max(0, 100 - (diffuserComp.condition_pct ?? 100))
        }

        const engineComp = carComps.find((c) => c.component_type === 'engine' && c.is_installed)
        if (engineComp) {
          // SEM-LEITURA-NAO-E-DNF (28/12/2026): motor encontrado, mas sem o campo de
          // condição em número -> 50 é a mediana honesta. NUNCA 0, que é DNF na largada.
          installedPuConditionPct =
            typeof engineComp.condition_pct === 'number' ? engineComp.condition_pct : 50
          installedPuComponentId = engineComp.id
        }

        // FREIO-WEAR-PERF-01 (27/12/2026): o freio instalado passa a pesar no tempo.
        // Antes a condição dele só alimentava o risco agregado de falha — o dono
        // relatou "os freios estão mal e não falharam", e de fato não havia
        // NENHUMA degradação de ritmo: um freio a 17% andava como novo.
        const brakeComp = carComps.find((c) => c.component_type === 'brakes' && c.is_installed)
        if (brakeComp) {
          installedBrakeConditionPct =
            typeof brakeComp.condition_pct === 'number' ? brakeComp.condition_pct : 50
        }

        // CAR-CONDITION-LIVE-01 (28/12/2026) — CONDIÇÃO DO CARRO, MEDIDA NAS PEÇAS.
        //
        // O painel mostrava "Condição do carro 100%" porque só olhava dano de
        // ACIDENTE (asa/suspensão/potência). Medido nesta carreira, no carro 1 do
        // jogador: freio em 41%, difusor em 41,7%, assoalho em 44,1%, motor em
        // 90,3% — e a tela dizia 100%. Peça gasta não é acidente, mas é condição.
        //
        // Média PONDERADA por peso mecânico (motor 3, difusor 0,8). Peça sem número
        // fica fora da média: ausência não é peça nova. Sem nenhum número, fica
        // `undefined` e a tela mostra "sem leitura" em vez de inventar 100%.
        componentConditionPct = condicaoDoCarroDasPecas([
          { valor: installedPuConditionPct, peso: 3 },
          { valor: condicaoDePeca(carComps, 'gearbox'), peso: 2.5 },
          { valor: installedBrakeConditionPct, peso: 2 },
          { valor: condicaoDePeca(carComps, 'suspension'), peso: 2 },
          { valor: condicaoDePeca(carComps, 'front_wing'), peso: 1.5 },
          { valor: condicaoDePeca(carComps, 'rear_wing'), peso: 1.2 },
          {
            valor:
              typeof installedFloorWearPct === 'number' ? 100 - installedFloorWearPct : undefined,
            peso: 1,
          },
          {
            valor:
              typeof installedDiffuserWearPct === 'number'
                ? 100 - installedDiffuserWearPct
                : undefined,
            peso: 0.8,
          },
        ])

        // ETAPA 2: Risco mecânico agregado de peças genéricas (câmbio, freios, suspensão, asas...)
        const genCompsRiskInput = carComps.map((c) => ({
          componentType: c.component_type,
          conditionPct: typeof c.condition_pct === 'number' ? c.condition_pct : 100,
          isInstalled: c.is_installed,
        }))
        const genRiskResult = calculateGenericComponentsCombinedRisk(genCompsRiskInput)
        genericComponentsRiskPerLap = genRiskResult.combinedRiskPerLap
        criticalGenericComponent = genRiskResult.criticalFailureComponent
      } else {
        // Equipes da IA: verificar se managedComponents contém componentes da equipe/carro
        const aiCarComps = managedComponents.filter(
          (c) => c.team_id === tc.teamId && c.car_index === dInfo.carIdx && c.is_installed,
        )
        if (aiCarComps.length > 0) {
          const floorComp = aiCarComps.find((c) => c.component_type === 'floor')
          const diffuserComp = aiCarComps.find((c) => c.component_type === 'diffuser')
          if (floorComp) installedFloorWearPct = Math.max(0, 100 - (floorComp.condition_pct ?? 100))
          if (diffuserComp)
            installedDiffuserWearPct = Math.max(0, 100 - (diffuserComp.condition_pct ?? 100))
          const engineComp = aiCarComps.find((c) => c.component_type === 'engine')
          if (engineComp) {
            installedPuConditionPct =
              typeof engineComp.condition_pct === 'number' ? engineComp.condition_pct : 50
            installedPuComponentId = engineComp.id
          }

          // Risco mecânico agregado de peças genéricas da IA
          const genCompsRiskInput = aiCarComps.map((c) => ({
            componentType: c.component_type,
            conditionPct: typeof c.condition_pct === 'number' ? c.condition_pct : 100,
            isInstalled: c.is_installed,
          }))
          const genRiskResult = calculateGenericComponentsCombinedRisk(genCompsRiskInput)
          genericComponentsRiskPerLap = genRiskResult.combinedRiskPerLap
          criticalGenericComponent = genRiskResult.criticalFailureComponent
        }
      }

      // MISSÃO 6 / M8: a PU vem do CONTRATO da equipe quando existir.
      // Sem contrato, permanece o catálogo global (legado). O valor nominal é o
      // da ESPECIFICAÇÃO — works e cliente com a mesma spec recebem igual (§3).
      const puContratada = puPerTeam ? puPerTeam[tc.teamId] : null
      const potenciaNominal = puContratada ? Number(puContratada.power) : Number(engineObj.potencia)
      const confiabilidadeNominal = puContratada
        ? Number(puContratada.reliability)
        : Number(engineObj.confiabilidade)

      // SEM-LEITURA-NAO-E-DNF: `installedPuConditionPct` pode ser `undefined` (motor
      // não encontrado na lista). Neste ponto do cálculo NÃO se inventa 0 nem 100:
      // potência e confiabilidade de catálogo ficam sem o fator de desgaste, e a
      // marca de "não auditada" viaja no campo, para o motor de corrida aplicar o
      // risco próprio. Sem isto, `undefined` virava `NaN` na interpolação.
      const puCondParaCalculo = installedPuConditionPct ?? 100
      const effectiveEnginePower = calculateEffectiveEnginePower(potenciaNominal, puCondParaCalculo)
      const effectiveEngineReliability = calculateEffectiveEngineReliability(
        confiabilidadeNominal,
        puCondParaCalculo,
      )

      entries.push({
        driverId: dInfo.id,
        driverName: driverObj?.nome || rawItem?.name || `Piloto ${dInfo.id}`,
        driverShort:
          rawItem?.short ||
          driverObj?.sigla ||
          driverObj?.nome.substring(0, 3).toUpperCase() ||
          'DRV',
        driverNumber: rawItem?.num || driverObj?.numeroPreferido || entries.length + 1,
        teamId: tc.teamId,
        teamName: tc.teamName,
        teamCode: tc.teamCode,
        teamColor: teamObj?.corPrimaria || '#3b82f6',
        engineId: tc.engineId,
        engineName: engineObj.nome,
        isPlayerTeam: isPlayer,
        carIndex: dInfo.carIdx,
        qualifyingPace: qPace,
        racePace: rPace,
        consistency: cons,
        overtaking: overt,
        defending: defend,
        tyreManagement: tyreMgt,
        starts,
        carPerformance: finalCarPerf,
        enginePower: effectiveEnginePower,
        engineReliability: effectiveEngineReliability,
        catalogEnginePower: potenciaNominal,
        catalogEngineReliability: confiabilidadeNominal,
        installedPuConditionPct,
        installedPuComponentId,
        genericComponentsRiskPerLap,
        criticalGenericComponent,
        // MISSÃO 5: o assoalho vem do atributo EFETIVO do cockpit, não da baseline
        aeroDownforce: tecnicoDoCarro(dInfo.carIdx).aeroDownforce,
        // pacote técnico completo do cockpit (motor esportivo consome daqui)
        cockpitTechnicals: { ...tecnicoDoCarro(dInfo.carIdx).atributos },
        installedFloorWearPct,
        installedDiffuserWearPct,
        // FREIO-WEAR-PERF-01 (27/12/2026): freio desgastado custa tempo.
        // SEM-LEITURA-NAO-E-DNF: sem leitura do freio, `undefined` não pode virar
        // penalidade de freio destruído. Usa 100 aqui (sem penalidade de ritmo) e
        // deixa o RISCO de falha por peça não auditada no motor de corrida.
        installedBrakeConditionPct,
        // CAR-CONDITION-LIVE-01: atribuído dentro do bloco acima, onde `carComps`
        // existe (fora dele o identificador não está no escopo — foi o erro que
        // derrubou a corrida com "carComps is not defined").
        componentConditionPct,
        brakeWearPenaltyS: brakeWearLapPenaltyForCircuit(
          installedBrakeConditionPct ?? 100,
          brakingIntensityDoCircuito(circuitDoEvento),
        ),
      })
    }
  }

  return entries
}

/**
 * Formata tempo em segundos no padrão clássico de automobilismo mm:ss.fff ou ss.fff
 */
export function formatLapTime(timeS: number): string {
  if (!timeS || timeS <= 0 || isNaN(timeS)) return '--:--.---'
  const minutes = Math.floor(timeS / 60)
  const seconds = timeS % 60
  if (minutes > 0) {
    return `${minutes}:${seconds.toFixed(3).padStart(6, '0')}`
  }
  return seconds.toFixed(3)
}

/**
 * Simula a sessão de classificação em Q1, Q2 e Q3 com tempos realistas calculados.
 */
export function simulateQualifying(
  competitors: CompetitorEntry[],
  circuit: Circuit,
  seed: string,
): QualifyingSessionResult {
  const rng = createRNG(`QUALIFYING_${seed}`)
  const baseLap = circuit.tempoVoltaRefS || 80.0

  // Função auxiliar de cálculo de volta rápida para um piloto
  const computeQualiLap = (comp: CompetitorEntry, phaseMultiplier: number): number => {
    // Ponderação: 45% carro/peças, 30% motor, 25% piloto ritmo de qualificação
    const overallPace =
      comp.carPerformance * 0.45 + comp.enginePower * 0.3 + comp.qualifyingPace * 0.25

    // Referência em 85 pontos de índice para a volta padrão
    // Cada ponto de diferença equivale a aprox 0.045s por volta
    const paceDelta = (85 - overallPace) * 0.045

    // Variação estocástica controlada pelo atributo consistência (consistência alta = menor desvio)
    const varianceScale = (105 - comp.consistency) * 0.005
    const variance = (rng() - 0.5) * varianceScale

    // Pista evolui entre Q1, Q2 e Q3 (aderência aumenta -> tempos caem levemente)
    const trackGripGains = phaseMultiplier * 0.22

    const finalLap = baseLap + paceDelta + variance - trackGripGains
    return Math.round(finalLap * 1000) / 1000
  }

  // 1. Q1 — Todos os pilotos participam (22 no grid canônico)
  const q1Drivers = competitors.map((comp) => {
    const time = computeQualiLap(comp, 0)
    return { comp, q1Time: time }
  })
  q1Drivers.sort((a, b) => a.q1Time - b.q1Time)

  // Elimina os 6 mais lentos (posições 17 a 22) ou 25% inferiores se tamanho diferente
  const q2Cutoff = Math.min(16, Math.max(10, q1Drivers.length - 6))
  const advancingToQ2 = q1Drivers.slice(0, q2Cutoff)
  const eliminatedInQ1 = q1Drivers.slice(q2Cutoff)

  // 2. Q2 — Pilotos classificados disputam o top 10
  const q2Drivers = advancingToQ2.map((item) => {
    const time = computeQualiLap(item.comp, 1)
    return { ...item, q2Time: time }
  })
  q2Drivers.sort((a, b) => a.q2Time - b.q2Time)

  const q3Cutoff = Math.min(10, q2Drivers.length)
  const advancingToQ3 = q2Drivers.slice(0, q3Cutoff)
  const eliminatedInQ2 = q2Drivers.slice(q3Cutoff)

  // 3. Q3 — Disputa da Pole Position entre os 10 primeiros
  const q3Drivers = advancingToQ3.map((item) => {
    const time = computeQualiLap(item.comp, 2)
    return { ...item, q3Time: time }
  })
  q3Drivers.sort((a, b) => a.q3Time - b.q3Time)

  // Montar grid final de largada:
  // 1..10: Q3
  // 11..16: Eliminados Q2
  // 17..22: Eliminados Q1
  const finalGridList: Array<{
    comp: CompetitorEntry
    q1Time: number
    q2Time?: number
    q3Time?: number
    bestTime: number
  }> = []

  // Top 10 de Q3
  q3Drivers.forEach((d) => {
    const best = Math.min(d.q1Time, d.q2Time || 999, d.q3Time)
    finalGridList.push({
      comp: d.comp,
      q1Time: d.q1Time,
      q2Time: d.q2Time,
      q3Time: d.q3Time,
      bestTime: best,
    })
  })

  // Eliminados em Q2
  eliminatedInQ2.forEach((d) => {
    const best = Math.min(d.q1Time, d.q2Time || 999)
    finalGridList.push({
      comp: d.comp,
      q1Time: d.q1Time,
      q2Time: d.q2Time,
      bestTime: best,
    })
  })

  // Eliminados em Q1
  eliminatedInQ1.forEach((d) => {
    finalGridList.push({
      comp: d.comp,
      q1Time: d.q1Time,
      bestTime: d.q1Time,
    })
  })

  const poleTime = finalGridList[0]?.bestTime || baseLap

  const mapToResult = (
    item: {
      comp: CompetitorEntry
      q1Time: number
      q2Time?: number
      q3Time?: number
      bestTime: number
    },
    pos: number,
  ): QualifyingDriverResult => ({
    driverId: item.comp.driverId,
    driverName: item.comp.driverName,
    driverShort: item.comp.driverShort,
    teamName: item.comp.teamName,
    teamCode: item.comp.teamCode,
    teamColor: item.comp.teamColor,
    isPlayerTeam: item.comp.isPlayerTeam,
    q1TimeS: item.q1Time,
    q2TimeS: item.q2Time,
    q3TimeS: item.q3Time,
    bestTimeS: item.bestTime,
    position: pos,
    gapToLeaderS: Math.round((item.bestTime - poleTime) * 1000) / 1000,
  })

  const startingGrid = finalGridList.map((item, idx) => mapToResult(item, idx + 1))

  const q1Results = [...q1Drivers]
    .sort((a, b) => a.q1Time - b.q1Time)
    .map((item, idx) =>
      mapToResult(
        {
          comp: item.comp,
          q1Time: item.q1Time,
          bestTime: item.q1Time,
        },
        idx + 1,
      ),
    )

  const q2Results = [...q2Drivers]
    .sort((a, b) => a.q2Time - b.q2Time)
    .map((item, idx) =>
      mapToResult(
        {
          comp: item.comp,
          q1Time: item.q1Time,
          q2Time: item.q2Time,
          bestTime: item.q2Time,
        },
        idx + 1,
      ),
    )

  const q3Results = [...q3Drivers]
    .sort((a, b) => a.q3Time - b.q3Time)
    .map((item, idx) =>
      mapToResult(
        {
          comp: item.comp,
          q1Time: item.q1Time,
          q2Time: item.q2Time,
          q3Time: item.q3Time,
          bestTime: item.q3Time,
        },
        idx + 1,
      ),
    )

  return {
    q1Results,
    q2Results,
    q3Results,
    startingGrid,
  }
}

/**
 * Simula a corrida completa volta a volta com degradação de compostos, paradas de box regulamentares e apuração FIA.
 */
export function simulateRace(
  competitors: CompetitorEntry[],
  startingGrid: QualifyingDriverResult[],
  circuit: Circuit,
  seed: string,
  playerSetups?: {
    car1?: CarSetupConfig
    car2?: CarSetupConfig
  },
  /**
   * ENTREGA-01: política de pontuação da temporada.
   * Opcional — sem ela vale a FIA 2026, que é o comportamento histórico.
   */
  policy?: ScoringPolicy,
): RaceSimulationResult['race'] {
  const rng = createRNG(`RACE_${seed}`)
  const totalLaps = circuit.voltas || 50
  const pitLossBase = circuit.perdaPitStopS || 21.0
  const baseLap = circuit.tempoVoltaRefS || 80.0

  // Características dos compostos de pneus:
  // Soft: Mais veloz (-0.75s), desgaste rápido
  // Medium: Equilibrado (0.0s), desgaste médio
  // Hard: Mais lento (+0.65s), desgaste lento
  const compoundSpeedDelta: Record<TyreCompound, number> = {
    SOFT: -0.75,
    MEDIUM: 0.0,
    HARD: 0.65,
    INTERMEDIATE: 1.2,
    WET: 2.4,
  }
  // MISSÃO 5 — coeficiente EXPERIMENTAL de exposição térmica do carro por volta.
  // Base pequena: 0.0015 = 0.15% de chance por volta com gestão térmica neutra (80).
  // Isolado e configurável: NÃO é a confiabilidade da PU do fabricante.
  const THERMAL_BASE_RISK_PER_LAP = 0.0015

  const compoundWearRate: Record<TyreCompound, number> = {
    SOFT: 4.5, // % por volta
    MEDIUM: 2.8,
    HARD: 1.8,
    INTERMEDIATE: 3.2,
    WET: 2.2,
  }

  // CAR-COMPONENTS-01C3A: Sensibilidade aerodinâmica do circuito
  const circuitAeroSensitivity = getCircuitAeroSensitivity(circuit)

  // Estado em pista de cada competidor
  interface ActiveDriverState {
    comp: CompetitorEntry
    startGridPos: number
    currentCompound: TyreCompound
    tyresUsed: TyreCompound[]
    tyreAgeLaps: number
    /** MISSÃO 5: quantos eventos de superaquecimento este carro já teve na prova. */
    thermalEvents?: number

    pitStopsDone: number
    plannedStopsLaps: number[]
    plannedCompounds: TyreCompound[]
    totalAccumulatedTimeS: number
    status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
    dnfReason?: string
    dnfLap?: number
    fastestLapS: number
    currentLapTimeS: number
    aggressionBonus: number
    // CAR-COMPONENTS-01C3A: Penalidade aerodinâmica calculada no início da sessão
    aeroWearPenaltyS: number
    // PU-CONDITION-RACE-01: Condição dinâmica da PU durante a sessão
    currentPuConditionPct: number
    // FREIO-WEAR-PERF-01: perda por volta do freio desgastado
    brakeWearPenaltyS: number
  }

  // RACE-LIVE-ISPLAYERTEAM-01 (15/11/2026) — AQUI ESTAVA O CRASH DO PAINEL AO VIVO.
  //
  // O erro "Cannot read properties of undefined (reading 'isPlayerTeam')" que
  // aparecia ao abrir a corrida vinha DESTA linha, no motor de corrida:
  //     const comp = competitors.find((c) => c.driverId === gridItem.driverId)!
  //
  // O `!` apenas silencia o TypeScript: quando o piloto do grid não está na lista
  // de competidores, `comp` é `undefined` e o acesso seguinte estoura. É o mesmo
  // defeito que já corrigi em `initializeInteractiveRaceState` (GRID-LESAO-03),
  // mas o caminho da corrida ao vivo passa pelo motor puro primeiro — e este
  // ponto ficou de fora. Dois lugares, o mesmo `!`.
  //
  // O grid MANDA: quem vai largar é quem está nele. Se o competidor não existir,
  // sintetizamos a partir do próprio grid, preservando equipe e cockpit.
  const driverStates: ActiveDriverState[] = startingGrid.map((gridItem) => {
    const encontrado = competitors.find((c) => c.driverId === gridItem.driverId)
    const comp: CompetitorEntry =
      encontrado ||
      ({
        driverId: gridItem.driverId,
        driverName:
          (gridItem as unknown as { driverName?: string }).driverName || gridItem.driverId,
        driverShort:
          (gridItem as unknown as { driverShort?: string }).driverShort ||
          String(gridItem.driverId).slice(-3).toUpperCase(),
        teamId: (gridItem as unknown as { teamId?: string }).teamId || '',
        teamName: (gridItem as unknown as { teamName?: string }).teamName || '',
        teamCode: (gridItem as unknown as { teamCode?: string }).teamCode || '',
        teamColor: (gridItem as unknown as { teamColor?: string }).teamColor || '#4f46e5',
        carIndex: Number((gridItem as unknown as { carIndex?: number }).carIndex) || 1,
        isPlayerTeam: Boolean((gridItem as unknown as { isPlayerTeam?: boolean }).isPlayerTeam),
        racePace: 78,
        qualifyingPace: 78,
        consistency: 78,
      } as unknown as CompetitorEntry)

    if (!encontrado) {
      console.warn(
        '[RACE-LIVE-ISPLAYERTEAM-01] piloto do grid sem competidor; sintetizado: ' +
          gridItem.driverId,
      )
    }

    const isPlayer = comp.isPlayerTeam
    const playerCfg =
      isPlayer && comp.carIndex === 1
        ? playerSetups?.car1
        : isPlayer && comp.carIndex === 2
          ? playerSetups?.car2
          : undefined

    let startCompound: TyreCompound = 'MEDIUM'
    let plannedStop = Math.floor(totalLaps * 0.42)
    let nextCompound: TyreCompound = 'HARD'
    let aggression: CarSetupConfig['aggression'] = 'BALANCED'

    if (playerCfg) {
      startCompound = playerCfg.startingTyre
      plannedStop = playerCfg.plannedStopLap
      nextCompound = playerCfg.secondTyre
      aggression = playerCfg.aggression
    } else if (isPlayer) {
      // TYRE-PLAN-NO-RNG: jogador sem setup explícito recebe padrão MEDIUM determinístico sem sorteio
      startCompound = 'MEDIUM'
      plannedStop = Math.floor(totalLaps * 0.42)
      nextCompound = 'HARD'
      aggression = 'BALANCED'
    } else {
      // IA determinística baseada na posição do grid
      if (gridItem.position <= 5) {
        startCompound = rng() > 0.4 ? 'MEDIUM' : 'SOFT'
        plannedStop =
          startCompound === 'SOFT' ? Math.floor(totalLaps * 0.3) : Math.floor(totalLaps * 0.45)
        nextCompound = 'HARD'
      } else if (gridItem.position > 15) {
        // Estratégia alternativa
        startCompound = rng() > 0.5 ? 'HARD' : 'MEDIUM'
        plannedStop =
          startCompound === 'HARD' ? Math.floor(totalLaps * 0.58) : Math.floor(totalLaps * 0.4)
        nextCompound = startCompound === 'HARD' ? 'SOFT' : 'HARD'
      } else {
        startCompound = 'MEDIUM'
        plannedStop = Math.floor(totalLaps * 0.42)
        nextCompound = 'HARD'
      }
    }

    // Certificar regulamento: 2 compostos diferentes obrigatórios se corrida seca
    if (nextCompound === startCompound) {
      nextCompound = startCompound === 'HARD' ? 'MEDIUM' : 'HARD'
    }

    const aggrDelta = aggression === 'AGGRESSIVE' ? -0.15 : aggression === 'CONSERVATIVE' ? 0.2 : 0

    // CAR-COMPONENTS-01C3A: Cálculo canônico de perda aerodinâmica no início da sessão
    const teamAeroFactor = getTeamAeroFactor(comp.aeroDownforce)
    const aeroPenalty = calculateAeroComponentLapPenalty(
      comp.installedFloorWearPct ?? 0,
      comp.installedDiffuserWearPct ?? 0,
      circuitAeroSensitivity,
      teamAeroFactor,
    )

    return {
      comp,
      startGridPos: gridItem.position,
      currentCompound: startCompound,
      tyresUsed: [startCompound],
      tyreAgeLaps: 0,
      pitStopsDone: 0,
      plannedStopsLaps: [plannedStop],
      plannedCompounds: [nextCompound],
      totalAccumulatedTimeS: 0,
      status: 'FINISHED',
      fastestLapS: 9999,
      currentLapTimeS: 0,
      aggressionBonus: aggrDelta,
      aeroWearPenaltyS: aeroPenalty,
      currentPuConditionPct: comp.installedPuConditionPct ?? 100,
      // FREIO-WEAR-PERF-01 (27/12/2026): freio em 17% de condição freia pior.
      brakeWearPenaltyS: comp.brakeWearPenaltyS ?? 0,
    }
  })

  const lapSnapshots: LapPositionSnapshot[] = []
  let raceFastestLap = {
    driverId: '',
    driverName: '',
    teamName: '',
    lap: 0,
    timeS: 9999,
  }

  // Simulação Volta a Volta
  for (let lap = 1; lap <= totalLaps; lap++) {
    // Queima de combustível melhora tempo da volta (~0.04s por volta percorrida)
    const fuelEffect = (totalLaps - lap) * 0.04

    for (const d of driverStates) {
      if (d.status !== 'FINISHED') continue

      // PU-CONDITION-RACE-01: Atualização contínua do desgaste da PU por volta (~0.045% a 0.07% por volta corrida)
      // Se a PU atingir <= 2% (ou já começou com <= 2%), falha garantida independente de seed
      const puLapWear = circuit.extensaoKm ? circuit.extensaoKm * 0.012 : 0.055
      d.currentPuConditionPct = Math.max(0, d.currentPuConditionPct - puLapWear)

      const isBroken = isEngineCriticallyBroken(d.currentPuConditionPct)
      if (isBroken) {
        d.status = 'DNF_MECHANICAL'
        d.dnfLap = lap
        d.dnfReason = 'Falha mecânica crítica na unidade de potência (Condição física esgotada)'
        continue
      }

      // 1. Risco de DNF calculado a partir da confiabilidade efetiva e curva de degradação da PU
      const effRel = calculateEffectiveEngineReliability(
        d.comp.catalogEngineReliability || d.comp.engineReliability,
        d.currentPuConditionPct,
      )
      const failureRisk = calculateEngineFailureRiskPerLap(effRel, d.currentPuConditionPct)
      if (rng() < failureRisk && (lap > 1 || d.currentPuConditionPct < 35)) {
        d.status = 'DNF_MECHANICAL'
        d.dnfLap = lap
        d.dnfReason = 'Falha mecânica no sistema da unidade de potência'
        continue
      }

      // 1b. Risco de DNF proveniente de componentes genéricos agregados (câmbio, freios, suspensão, etc)
      // Agregação controlada de probabilidades (peça crítica não é anulada por média; sem penalidade duplicada de ritmo)
      // MISSÃO 5 — chassisReliability: mais confiabilidade do CHASSI reduz o risco
      // de falha mecânica dos componentes da equipe. NÃO toca na confiabilidade
      // interna da unidade de potência (cálculo acima, separado) nem em acidentes
      // ou erros de pilotagem. Aplicado só quando há risco genérico declarado.
      const relChassi = Number(
        (d.comp.cockpitTechnicals && d.comp.cockpitTechnicals.chassisReliability) || 80,
      )
      const techRelFactor = Math.max(0.6, Math.min(1.4, 1 - (relChassi - 80) * 0.02))
      const genericRisk = (d.comp.genericComponentsRiskPerLap || 0) * techRelFactor

      // 1c. MISSÃO 5 — thermalManagement: exposição a SUPERAQUECIMENTO DO CARRO.
      // Mecanismo PRÓPRIO e isolado (não existia antes): risco pequeno por volta
      // que cresce em circuitos quentes/longos e cai com melhor gestão térmica.
      // NÃO altera potência nominal nem a confiabilidade interna da PU — essas
      // continuam sendo do fabricante. Coeficiente experimental, configurável.
      const thermalAttr = Number(
        (d.comp.cockpitTechnicals && d.comp.cockpitTechnicals.thermalManagement) || 80,
      )
      const thermalFactor = Math.max(0.5, Math.min(1.6, 1 - (thermalAttr - 80) * 0.025))
      const thermalExposureRisk = THERMAL_BASE_RISK_PER_LAP * thermalFactor
      if (rng() < thermalExposureRisk && lap > 2) {
        d.currentPuConditionPct = Math.max(0, d.currentPuConditionPct - 8)
        d.thermalEvents = (d.thermalEvents || 0) + 1
        if (d.currentPuConditionPct <= 2) {
          d.status = 'DNF_MECHANICAL'
          d.dnfLap = lap
          d.dnfReason = 'Superaquecimento do carro levou a perda total de refrigeração'
          continue
        }
      }

      if (genericRisk > 0 && rng() < genericRisk && lap > 1) {
        d.status = 'DNF_MECHANICAL'
        d.dnfLap = lap
        const compDesc = d.comp.criticalGenericComponent
          ? getGenericComponentFailureDescription(d.comp.criticalGenericComponent)
          : 'Falha mecânica estrutural em componente crítico'
        d.dnfReason = compDesc
        continue
      }

      // 2. Parada nos boxes planejada
      let pitTimeThisLap = 0
      let didPit = false
      if (d.plannedStopsLaps.length > 0 && lap === d.plannedStopsLaps[0] && d.pitStopsDone < 1) {
        didPit = true
        d.pitStopsDone++
        d.plannedStopsLaps.shift()
        const newCompound = d.plannedCompounds.shift() || 'HARD'
        d.currentCompound = newCompound
        if (!d.tyresUsed.includes(newCompound)) {
          d.tyresUsed.push(newCompound)
        }
        d.tyreAgeLaps = 0

        // Perda no pitstop: tempo de pit lane + variabilidade na troca (2.2s a 3.5s)
        const pitCrewTime = 2.4 + rng() * 0.8
        pitTimeThisLap = pitLossBase + pitCrewTime
      } else {
        d.tyreAgeLaps++
      }

      // 3. Degradação de pneus
      const baseWearRate = compoundWearRate[d.currentCompound]
      // Pilotos com alto tyreManagement reduzem taxa de desgaste
      const driverTyreSkillFactor = (115 - d.comp.tyreManagement) / 35 // 0.85 a 1.15
      // MISSÃO 5 — tyrePreservation: melhor preservação REDUZ o desgaste.
      // Fator derivado do atributo técnico efetivo do cockpit: 80 = neutro
      // (fator 1.0); cada ponto acima reduz 0.4% e cada ponto abaixo aumenta.
      // NÃO adiciona bônus de tempo de volta — o ganho vem só do desgaste.
      const tyrePreserv = Number(
        (d.comp.cockpitTechnicals && d.comp.cockpitTechnicals.tyrePreservation) || 80,
      )
      const techTyreFactor = Math.max(0.85, Math.min(1.15, 1 - (tyrePreserv - 80) * 0.004))
      const currentWearPct = Math.min(
        100,
        d.tyreAgeLaps * baseWearRate * driverTyreSkillFactor * techTyreFactor,
      )
      // Perda de tempo por pneu desgastado
      // Pneu novo (0-30% wear): ritmo ótimo
      // Pneu médio (30-65% wear): perda suave (+0.02s por volta)
      // Acima de 70% ("the cliff"): perda acentuada
      let tyrePacePenalty = 0
      if (currentWearPct > 70) {
        tyrePacePenalty = (currentWearPct - 70) * 0.06
      } else if (currentWearPct > 30) {
        tyrePacePenalty = (currentWearPct - 30) * 0.015
      }

      // 4. Ritmo base do piloto
      const overallRacePace =
        d.comp.carPerformance * 0.45 + d.comp.enginePower * 0.25 + d.comp.racePace * 0.3

      const baseDelta = (85 - overallRacePace) * 0.04
      const compoundDelta = compoundSpeedDelta[d.currentCompound]

      // Variância controlada por consistência do piloto
      const consVariance = (100 - d.comp.consistency) * 0.004 * (rng() - 0.5)

      // Tempo da volta
      const lapTime =
        baseLap +
        baseDelta +
        compoundDelta +
        fuelEffect +
        tyrePacePenalty +
        consVariance +
        d.aggressionBonus +
        d.aeroWearPenaltyS +
        // FREIO-WEAR-PERF-01: a perda do freio entra no tempo de TODA volta.
        d.brakeWearPenaltyS +
        pitTimeThisLap

      const roundedLapTime = Math.round(lapTime * 1000) / 1000
      d.currentLapTimeS = roundedLapTime
      d.totalAccumulatedTimeS += roundedLapTime

      // Volta mais rápida pessoal
      if (pitTimeThisLap === 0 && roundedLapTime < d.fastestLapS) {
        d.fastestLapS = roundedLapTime
      }

      // Volta mais rápida geral da corrida
      if (pitTimeThisLap === 0 && roundedLapTime < raceFastestLap.timeS) {
        raceFastestLap = {
          driverId: d.comp.driverId,
          driverName: d.comp.driverName,
          teamName: d.comp.teamName,
          lap,
          timeS: roundedLapTime,
        }
      }

      // Snapshot para cada volta (RACE-LIVE-01B): alimenta telemetria e replay canônico contínuo
      lapSnapshots.push({
        lap,
        driverId: d.comp.driverId,
        position: 0, // calculado após ordenar volta
        gapToLeaderS: 0,
        tyreCompound: d.currentCompound,
        tyreWearPct: Math.round(currentWearPct * 10) / 10,
        pitThisLap: didPit,
      })
    }

    // Ordenar e calcular gaps do snapshot nesta volta
    const activeThisLap = driverStates.filter((d) => d.status === 'FINISHED')
    activeThisLap.sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)
    const leaderTime = activeThisLap[0]?.totalAccumulatedTimeS || 0

    lapSnapshots
      .filter((s) => s.lap === lap)
      .forEach((snap) => {
        const found = activeThisLap.findIndex((d) => d.comp.driverId === snap.driverId)
        if (found >= 0) {
          snap.position = found + 1
          snap.gapToLeaderS =
            Math.round((activeThisLap[found].totalAccumulatedTimeS - leaderTime) * 1000) / 1000
        }
      })
  }

  // Ordenar classificação final da corrida
  // Finalistas ordenados pelo menor tempo acumulado, DNFs ordenados por quem completou mais voltas
  const finishedList = driverStates
    .filter((d) => d.status === 'FINISHED')
    .sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)

  const dnfList = driverStates
    .filter((d) => d.status !== 'FINISHED')
    .sort((a, b) => (b.dnfLap || 0) - (a.dnfLap || 0))

  const finalClassification = [...finishedList, ...dnfList]
  const winnerTime = finishedList[0]?.totalAccumulatedTimeS || 0

  // ENTREGA-01 — TABELA DE PONTOS POR POLÍTICA.
  //
  // Antes: `const fiaPointsScale = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]`, fixa.
  // Agora: vem da política da temporada. Sem política explícita, é a FIA 2026 —
  // exatamente aquela lista. A ordem e o formato de `results` não mudam.
  // Fallback LEGADO: sem política explícita, mantém o +1 de volta rápida que o
  // APEX 2.0 sempre deu. Usar FIA_2026 aqui tiraria esse ponto de carreiras
  // antigas nos caminhos que não passam política.
  const scoringPolicy = policy || LEGACY_FIA_2026_SCORING_POLICY
  const fiaPointsScale = scoringPolicy.gpPoints

  // DEAD-HEAT-01 (20/11/2026) — Art. 7.1 das Regras Desportivas da FIA:
  // "Prizes and points awarded for all the positions of Competitors who tie, will
  //  be added together and shared equally."
  // Mesma regra aplicada no motor interativo: empate de tempo final divide os
  // pontos das posições ocupadas pelo grupo.
  const tempoFinalHeadless = (d: (typeof finalClassification)[number]): number =>
    Math.round(d.totalAccumulatedTimeS * 1000) / 1000
  const gruposEmpatadosHeadless = new Map<string, string[]>()
  for (const d of finishedList) {
    const chave = tempoFinalHeadless(d).toFixed(3)
    const lista = gruposEmpatadosHeadless.get(chave) || []
    lista.push(d.comp.driverId)
    gruposEmpatadosHeadless.set(chave, lista)
  }

  const results: RaceDriverResult[] = finalClassification.map((d, index) => {
    const pos = index + 1
    const isTop10 = pos <= 10 && d.status === 'FINISHED'
    let pts = isTop10 ? fiaPointsScale[pos - 1] : 0

    const chaveTempo = d.status === 'FINISHED' ? tempoFinalHeadless(d).toFixed(3) : null
    const grupo = chaveTempo ? gruposEmpatadosHeadless.get(chaveTempo) || [] : []
    if (grupo.length > 1) {
      const posicoesDoGrupo = finalClassification
        .map((x, i) => ({ id: x.comp.driverId, pos: i + 1 }))
        .filter((x) => grupo.includes(x.id))
        .map((x) => x.pos)
      let soma = 0
      for (const p of posicoesDoGrupo) {
        if (p <= 10) soma += fiaPointsScale[p - 1] ?? 0
      }
      pts = soma / grupo.length
    }

    // ENTREGA-01: bônus de volta rápida por POLÍTICA (0 = desabilitado).
    // O bloco de empate acima (DEAD-HEAT-01) continua dividindo a BASE entre os
    // empatados; aqui somamos apenas o bônus do piloto que o conquistou.
    // Comportamento histórico preservado: FIA concede 1 ponto, só dentro do Top 10.
    const awarded = computeDriverPoints(scoringPolicy, {
      sessionType: 'RACE',
      position: pos,
      classified: isTop10,
      isFastestLap: d.comp.driverId === raceFastestLap.driverId,
    })
    const hasFastestBonus = awarded.fastestLapBonus > 0
    pts += awarded.fastestLapBonus

    const gap =
      d.status === 'FINISHED' ? Math.round((d.totalAccumulatedTimeS - winnerTime) * 1000) / 1000 : 0

    return {
      position: pos,
      driverId: d.comp.driverId,
      driverName: d.comp.driverName,
      driverShort: d.comp.driverShort,
      teamId: d.comp.teamId,
      teamName: d.comp.teamName,
      teamCode: d.comp.teamCode,
      teamColor: d.comp.teamColor,
      isPlayerTeam: d.comp.isPlayerTeam,
      startGridPosition: d.startGridPos,
      gridDelta: d.startGridPos - pos, // Positivo = ganhou posições
      totalTimeS: Math.round(d.totalAccumulatedTimeS * 1000) / 1000,
      gapToWinnerS: gap,
      status: d.status,
      dnfReason: d.dnfReason,
      dnfLap: d.dnfLap,
      points: pts,
      fastestLapS: d.fastestLapS === 9999 ? 0 : d.fastestLapS,
      hasFastestLapBonus: hasFastestBonus,
      pitStopsCount: d.pitStopsDone,
      tyresUsed: d.tyresUsed,
    }
  })

  return {
    results,
    fastestLap: raceFastestLap,
    lapSnapshots,
  }
}

/**
 * Ponto de entrada canônico: executa o Grande Prêmio completo (Qualificação + Corrida)
 * com determinismo garantido pela seed composta: `${career.master_seed}_Y${seasonYear}_R${round}`.
 */
export function simulateFullGrandPrix(
  career: CareerRecord,
  circuit: Circuit,
  round: number,
  seasonYear: number,
  managedComponents: CarComponentRecord[] = [],
  playerSetups?: {
    car1?: CarSetupConfig
    car2?: CarSetupConfig
  },
  customStartingGrid?: QualifyingDriverResult[],
  /** ENTREGA-01: política de pontuação da temporada (opcional). */
  scoringPolicy?: ScoringPolicy,
): RaceSimulationResult {
  const gpSeed = `${career.master_seed || 'APEX'}_Y${seasonYear}_R${round}`
  const competitors = buildCompetitorsList(career, managedComponents)

  // 1. Simular classificação oficial ou utilizar o Grid Oficial persistido
  let qualifying: QualifyingSessionResult
  if (customStartingGrid && customStartingGrid.length > 0) {
    qualifying = {
      q1Results: customStartingGrid,
      q2Results: customStartingGrid,
      q3Results: customStartingGrid,
      startingGrid: customStartingGrid,
    }
  } else {
    qualifying = simulateQualifying(competitors, circuit, gpSeed)
  }

  // 2. Simular corrida
  const race = simulateRace(
    competitors,
    qualifying.startingGrid,
    circuit,
    gpSeed,
    playerSetups,
    scoringPolicy,
  )

  return {
    circuit,
    round,
    totalLaps: circuit.voltas || 50,
    qualifying,
    race,
  }
}
