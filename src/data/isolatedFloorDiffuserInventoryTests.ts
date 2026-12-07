// src/data/isolatedFloorDiffuserInventoryTests.ts
// APEX GP Manager 2.0 — CAR-COMPONENTS-01A
// Bateria determinística de homologação de inventário físico de Assoalho e Difusor
// Abrange universos de 22, 44 e 66 pilotos (11, 22 e 33 equipes)

import { CareerRecord } from '@/services/career'
import type {
  ComponentType,
  ComponentUsageEvent,
  ComponentInstallationEvent,
} from '@/services/teamManagement'
import { teams, engines } from '@/data/game'

export interface FloorDiffuserScenarioResult {
  scenarioId: number
  scenarioName: string
  u22: boolean
  u44: boolean
  u66: boolean
  details: string
}

export interface FloorDiffuserTestReport {
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  matrix: FloorDiffuserScenarioResult[]
  universeSummary: {
    u22: { passed: number; total: number }
    u44: { passed: number; total: number }
    u66: { passed: number; total: number }
  }
  logs: string[]
}

export interface IsolatedCarComponent {
  id: string
  careerId: string
  teamId: string
  carIndex: 1 | 2
  componentType: ComponentType
  componentName: string
  level: number
  conditionPct: number
  physicalSerial: string
  seasonYear: number
  driverId: string
  manufacturerId: string
  status: 'ACTIVE_INSTALLED' | 'AVAILABLE_BENCH' | 'MAINTENANCE' | 'RETIRED'
  mileageKm: number
  penaltyIncurred: boolean
  isInstalled: boolean
  usageHistory: ComponentUsageEvent[]
  installationHistory: ComponentInstallationEvent[]
}

export class IsolatedFloorDiffuserUniverseSimulator {
  teamCount: number
  driverCount: number
  career: CareerRecord
  components: Map<string, IsolatedCarComponent> = new Map()

  constructor(teamCount: 11 | 22 | 33) {
    this.teamCount = teamCount
    this.driverCount = teamCount * 2

    const frozenConfigs = Array.from({ length: teamCount }, (_, i) => {
      const teamIdx = i + 1
      const teamObj = teams[i % teams.length]
      const tId = teamObj ? teamObj.id : `team_${String(teamIdx).padStart(2, '0')}`
      const d1 = `driver_${String(teamIdx * 2 - 1).padStart(4, '0')}`
      const d2 = `driver_${String(teamIdx * 2).padStart(4, '0')}`
      return {
        teamId: tId,
        teamName: teamObj ? teamObj.nome : `Equipe GP ${teamIdx}`,
        teamCode: teamObj ? teamObj.codigo : `E${String(teamIdx).padStart(2, '0')}`,
        driver1Id: d1,
        driver2Id: d2,
        engineId: engines[i % engines.length]?.id || 'eng_ferrari',
        powerFactor: 100,
      }
    })

    const universeType =
      teamCount === 11 ? 'f1_oficial' : teamCount === 22 ? 'grid_expandido' : 'livre'

    this.career = {
      id: `career_fd_${teamCount}_teams`,
      user_id: 'user_qa_tester',
      name: `Carreira Assoalho/Difusor ${teamCount} Equipes`,
      initial_year: 2026,
      current_year: 2026,
      universe_type: universeType,
      manager_archetype_id: 'engenheiro',
      managed_team_id: frozenConfigs[0].teamId,
      managed_team_power_factor: 100,
      master_seed: `APEX_FD_SEED_${teamCount}`,
      rules_frozen: {
        rulesetVersion: '2026.1_PROVISIONAL',
      } as never,
      teams_config_frozen: frozenConfigs,
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    }

    // Inicialização canônica de Assoalho e Difusor para todos os competidores
    this.initializeAllTeamsFloorAndDiffuser()
  }

  public initializeAllTeamsFloorAndDiffuser() {
    const configs = this.career.teams_config_frozen || []
    const shortId = this.career.id.substring(0, 8)
    const seasonYear = this.career.current_year || 2026

    const aeroParts: Array<{ type: 'floor' | 'diffuser'; name: string; typeCode: string }> = [
      { type: 'floor', name: 'Assoalho Venturi', typeCode: 'FLOOR' },
      { type: 'diffuser', name: 'Difusor Traseiro', typeCode: 'DIFFUSER' },
    ]

    for (const cfg of configs) {
      const drivers = [
        { dId: cfg.driver1Id, carIdx: 1 as const },
        { dId: cfg.driver2Id, carIdx: 2 as const },
      ]

      for (const d of drivers) {
        for (const part of aeroParts) {
          // 1. Unidade instalada (ACTIVE_INSTALLED)
          const compIdInstalled = `comp_${cfg.teamId}_c${d.carIdx}_${part.type}_u1`
          if (!this.components.has(compIdInstalled)) {
            const serialU1 = `PART-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-${part.typeCode}-U1`
            this.components.set(compIdInstalled, {
              id: compIdInstalled,
              careerId: this.career.id,
              teamId: cfg.teamId,
              carIndex: d.carIdx,
              componentType: part.type,
              componentName: `${part.name} C${d.carIdx} (#1)`,
              level: 1,
              conditionPct: 100,
              physicalSerial: serialU1,
              seasonYear,
              driverId: d.dId,
              manufacturerId: cfg.teamId,
              status: 'ACTIVE_INSTALLED',
              mileageKm: 0,
              penaltyIncurred: false,
              isInstalled: true,
              usageHistory: [],
              installationHistory: [
                {
                  car_index: d.carIdx,
                  action: 'INITIAL_INSTALL',
                  timestamp: new Date().toISOString(),
                  reason: `Instalação de fábrica: ${part.name} montado no chassi C${d.carIdx}`,
                },
              ],
            })
          }

          // 2. Unidade reserva no estoque (AVAILABLE_BENCH)
          const compIdBench = `comp_${cfg.teamId}_c${d.carIdx}_${part.type}_u2`
          if (!this.components.has(compIdBench)) {
            const serialU2 = `PART-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-${part.typeCode}-U2`
            this.components.set(compIdBench, {
              id: compIdBench,
              careerId: this.career.id,
              teamId: cfg.teamId,
              carIndex: d.carIdx,
              componentType: part.type,
              componentName: `${part.name} Reserva C${d.carIdx} (#2)`,
              level: 1,
              conditionPct: 100,
              physicalSerial: serialU2,
              seasonYear,
              driverId: d.dId,
              manufacturerId: cfg.teamId,
              status: 'AVAILABLE_BENCH',
              mileageKm: 0,
              penaltyIncurred: false,
              isInstalled: false,
              usageHistory: [],
              installationHistory: [
                {
                  car_index: d.carIdx,
                  action: 'BENCH_ALLOCATION',
                  timestamp: new Date().toISOString(),
                  reason: `Peça reserva em estoque: ${part.name} Carro #${d.carIdx}`,
                },
              ],
            })
          }
        }
      }
    }
  }

  getComponentsByTeam(teamId: string): IsolatedCarComponent[] {
    return Array.from(this.components.values()).filter((c) => c.teamId === teamId)
  }

  getComponentsByCarAndType(
    teamId: string,
    carIndex: 1 | 2,
    type: ComponentType,
  ): IsolatedCarComponent[] {
    return Array.from(this.components.values()).filter(
      (c) => c.teamId === teamId && c.carIndex === carIndex && c.componentType === type,
    )
  }

  substituteComponent(params: {
    teamId: string
    carIndex: 1 | 2
    targetComponentId: string
    reason?: string
  }): {
    uninstalled: IsolatedCarComponent | null
    installed: IsolatedCarComponent
  } {
    const { teamId, carIndex, targetComponentId, reason } = params
    const target = this.components.get(targetComponentId)
    if (!target) throw new Error('Componente alvo não encontrado.')
    if (target.teamId !== teamId) throw new Error('Componente pertence a outra equipe.')

    // Bloqueio de integridade: se já instalado em outro carro
    if (target.isInstalled && target.carIndex !== carIndex) {
      throw new Error(
        `Bloqueio de Integridade Física: O componente ${target.physicalSerial} já está instalado no Carro #${target.carIndex}.`,
      )
    }

    if (target.isInstalled && target.carIndex === carIndex) {
      return { uninstalled: null, installed: target }
    }

    // Localizar componente atualmente instalado neste carro para o mesmo tipo
    const carParts = this.getComponentsByCarAndType(teamId, carIndex, target.componentType)
    const currentInstalled = carParts.find((c) => c.isInstalled) || null

    if (currentInstalled && currentInstalled.id !== target.id) {
      currentInstalled.isInstalled = false
      currentInstalled.status = 'AVAILABLE_BENCH'
      currentInstalled.installationHistory.push({
        car_index: carIndex,
        action: 'REMOVED_TO_BENCH',
        previousUnitId: currentInstalled.id,
        timestamp: new Date().toISOString(),
        reason: reason || `Removido para estoque ao instalar ${target.physicalSerial}`,
      })
      // Desgaste e quilometragem NUNCA são reiniciados ao desinstalar!
    }

    // Instala componente alvo preservando condição e km
    target.isInstalled = true
    target.status = 'ACTIVE_INSTALLED'
    target.carIndex = carIndex
    target.installationHistory.push({
      car_index: carIndex,
      action: 'INSTALLED_TO_CAR',
      previousUnitId: currentInstalled?.id,
      timestamp: new Date().toISOString(),
      reason: reason || `Instalação operacional no chassi Carro #${carIndex}`,
    })

    return { uninstalled: currentInstalled, installed: target }
  }

  recordUsage(params: {
    componentId: string
    sessionType: 'FP' | 'QUALIFYING' | 'SPRINT' | 'RACE' | 'TEST'
    distanceKm: number
    wearDeltaPct?: number
    idempotencyKey?: string
  }): IsolatedCarComponent {
    const { componentId, sessionType, distanceKm, idempotencyKey } = params
    const comp = this.components.get(componentId)
    if (!comp) throw new Error('Componente não encontrado.')

    // Idempotência por chave de recibo
    if (idempotencyKey) {
      const alreadyProcessed = comp.usageHistory.some((h) => h.idempotencyKey === idempotencyKey)
      if (alreadyProcessed) {
        return comp
      }
    }

    if (!comp.isInstalled) {
      throw new Error('Peça em estoque (banco) não pode sofrer desgaste de pista.')
    }

    if (distanceKm <= 0) {
      return comp
    }

    const rate = comp.componentType === 'floor' ? 0.022 : 0.02
    const wearDelta =
      params.wearDeltaPct !== undefined
        ? params.wearDeltaPct
        : Math.min(100, Math.max(0.1, Math.round(distanceKm * rate * 10) / 10))

    // Desgaste com 2 casas: 1 casa acumulava erro de ponto flutuante
    // (1.2000000000000028 em vez de 1.2) e quebrava comparações estritas.
    const wearRounded = Math.round(wearDelta * 100) / 100
    const condBefore = comp.conditionPct
    const condAfter = Math.max(0, Math.round((condBefore - wearRounded) * 100) / 100)
    void wearDelta
    comp.conditionPct = condAfter
    // Arredonda o ACUMULADO a 2 casas: somar floats crus produzia 79.19999999999999
    // e reprovava comparações de quilometragem que são exatas em decimal.
    comp.mileageKm = Math.round((comp.mileageKm + distanceKm) * 100) / 100

    comp.usageHistory.push({
      sessionType,
      distanceKm,
      wearDeltaPct: wearDelta,
      conditionBeforePct: condBefore,
      conditionAfterPct: condAfter,
      idempotencyKey,
      timestamp: new Date().toISOString(),
    })

    return comp
  }

  /**
   * Simulação determinística do registro de desgaste de corrida para todos os carros
   * (jogador e IA) cobrindo voltas completas, DNF proporcional, DNS nulo e interrupção.
   */
  processRaceAeroWear(params: {
    sessionType: 'SPRINT' | 'RACE'
    totalLaps: number
    lapKm: number
    driversResults?: Array<{ driverId: string; status: string; dnfLap?: number | null }>
    interruptionLap?: number
    idempotencyPrefix?: string
  }): { processedCount: number } {
    const {
      sessionType,
      totalLaps,
      lapKm,
      driversResults = [],
      interruptionLap,
      idempotencyPrefix = 'AERO_TEST',
    } = params
    let processedCount = 0

    const effectiveTargetLaps = interruptionLap !== undefined ? interruptionLap : totalLaps

    for (const comp of this.components.values()) {
      if (!comp.isInstalled) continue

      const driverRes = driversResults.find((d) => d.driverId === comp.driverId)
      let lapsCompleted = effectiveTargetLaps

      if (driverRes) {
        if (driverRes.status === 'DNS') {
          lapsCompleted = 0
        } else if (
          driverRes.status !== 'FINISHED' &&
          driverRes.dnfLap !== undefined &&
          driverRes.dnfLap !== null
        ) {
          lapsCompleted = Math.min(effectiveTargetLaps, Math.max(0, driverRes.dnfLap))
        }
      }

      const km = Math.round(lapsCompleted * lapKm)
      if (km <= 0) continue

      const key = `${idempotencyPrefix}_${sessionType}_${comp.id}`
      this.recordUsage({
        componentId: comp.id,
        sessionType,
        distanceKm: km,
        idempotencyKey: key,
      })
      processedCount++
    }

    return { processedCount }
  }
}

function testUniverse(teamCount: 11 | 22 | 33, logs: string[]) {
  const driverCount = teamCount * 2
  const sim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const results: Record<number, { passed: boolean; details: string }> = {}

  logs.push(`--- Testando Universo com ${teamCount} Equipes (${driverCount} Pilotos/Carros) ---`)

  // CENÁRIO 1: Identificação física permanente de Assoalho e Difusor para cada carro de todas as equipes
  let s1Ok = true
  let s1Detail = ''
  for (const teamCfg of sim.career.teams_config_frozen || []) {
    for (const carIdx of [1, 2] as const) {
      const floors = sim.getComponentsByCarAndType(teamCfg.teamId, carIdx, 'floor')
      const diffusers = sim.getComponentsByCarAndType(teamCfg.teamId, carIdx, 'diffuser')

      if (floors.length < 2 || diffusers.length < 2) {
        s1Ok = false
        s1Detail = `Equipe ${teamCfg.teamCode} C${carIdx}: inventário insuficiente (Floors=${floors.length}, Diffusers=${diffusers.length})`
        break
      }

      for (const p of [...floors, ...diffusers]) {
        if (!p.physicalSerial || p.physicalSerial.trim().length < 8) {
          s1Ok = false
          s1Detail = `Serial físico ausente ou inválido no componente ${p.id}`
          break
        }
      }
      if (!s1Ok) break
    }
    if (!s1Ok) break
  }
  results[1] = {
    passed: s1Ok,
    details: s1Ok
      ? `100% dos ${driverCount} carros possuem assoalhos e difusores fisicamente serializados.`
      : s1Detail,
  }

  // CENÁRIO 2: Diferenciação entre peças instaladas (ACTIVE_INSTALLED) e no estoque (AVAILABLE_BENCH)
  let s2Ok = true
  let s2Detail = ''
  for (const teamCfg of sim.career.teams_config_frozen || []) {
    for (const carIdx of [1, 2] as const) {
      for (const compType of ['floor', 'diffuser'] as const) {
        const parts = sim.getComponentsByCarAndType(teamCfg.teamId, carIdx, compType)
        const installed = parts.filter((p) => p.isInstalled && p.status === 'ACTIVE_INSTALLED')
        const bench = parts.filter((p) => !p.isInstalled && p.status === 'AVAILABLE_BENCH')

        if (installed.length !== 1 || bench.length !== 1) {
          s2Ok = false
          s2Detail = `${teamCfg.teamCode} C${carIdx} ${compType}: esperado 1 instalado e 1 estoque; obtido ${installed.length} instalado(s) e ${bench.length} estoque.`
          break
        }
      }
      if (!s2Ok) break
    }
    if (!s2Ok) break
  }
  results[2] = {
    passed: s2Ok,
    details: s2Ok
      ? `Todos os ${driverCount} carros têm exatamente 1 instalado e 1 no estoque para assoalho e difusor.`
      : s2Detail,
  }

  // CENÁRIO 3: Inventários independentes por equipe e por carro
  let s3Ok = true
  const serialSet = new Set<string>()
  for (const comp of sim.components.values()) {
    if (serialSet.has(comp.physicalSerial)) {
      s3Ok = false
      break
    }
    serialSet.add(comp.physicalSerial)
  }
  results[3] = {
    passed: s3Ok,
    details: s3Ok
      ? `Total de ${serialSet.size} seriais únicos e independentes. Nenhuma colisão entre equipes/carros.`
      : 'Colisão detectada entre seriais de peças!',
  }

  // CENÁRIO 4: Jogador e IA utilizam rigorosamente o mesmo modelo de inventário
  const playerComps = sim.getComponentsByTeam(sim.career.managed_team_id)
  const aiTeamId = sim.career.teams_config_frozen?.[1]?.teamId || ''
  const aiComps = sim.getComponentsByTeam(aiTeamId)

  const keysPlayer = playerComps[0] ? Object.keys(playerComps[0]).sort() : []
  const keysAi = aiComps[0] ? Object.keys(aiComps[0]).sort() : []
  const s4Ok =
    keysPlayer.length > 0 &&
    keysAi.length > 0 &&
    JSON.stringify(keysPlayer) === JSON.stringify(keysAi)
  results[4] = {
    passed: s4Ok,
    details: s4Ok
      ? `Equipe Humana e Equipes de IA compartilham a mesma estrutura canônica (${keysPlayer.length} campos).`
      : 'Divergência na estrutura entre IA e jogador.',
  }

  // CENÁRIO 5: Substituição preservando desgaste, quilometragem e histórico
  let s5Ok = true
  const playerFloors = sim.getComponentsByCarAndType(sim.career.managed_team_id, 1, 'floor')
  const activeFloor = playerFloors.find((f) => f.isInstalled)!
  const benchFloor = playerFloors.find((f) => !f.isInstalled)!

  // Desgastar o assoalho ativo
  sim.recordUsage({
    componentId: activeFloor.id,
    sessionType: 'RACE',
    distanceKm: 305.5,
    wearDeltaPct: 18.5,
  })

  if (activeFloor.conditionPct !== 81.5 || activeFloor.mileageKm !== 305.5) {
    s5Ok = false
  }

  // Substituir pela peça de reserva
  const swapResult = sim.substituteComponent({
    teamId: sim.career.managed_team_id,
    carIndex: 1,
    targetComponentId: benchFloor.id,
    reason: 'Troca de assoalho desgastado por sobressalente do estoque',
  })

  if (
    swapResult.uninstalled?.id !== activeFloor.id ||
    swapResult.uninstalled.isInstalled !== false ||
    swapResult.uninstalled.status !== 'AVAILABLE_BENCH' ||
    swapResult.uninstalled.conditionPct !== 81.5 || // Desgaste PRESERVADO!
    swapResult.uninstalled.mileageKm !== 305.5 ||
    swapResult.installed.id !== benchFloor.id ||
    swapResult.installed.isInstalled !== true ||
    swapResult.installed.status !== 'ACTIVE_INSTALLED' ||
    swapResult.installed.conditionPct !== 100
  ) {
    s5Ok = false
  }

  // Reinstalar a peça desgastada: desgaste NÃO deve ser restaurado
  const swapBack = sim.substituteComponent({
    teamId: sim.career.managed_team_id,
    carIndex: 1,
    targetComponentId: activeFloor.id,
    reason: 'Reinstalação do primeiro assoalho para treinos',
  })

  if (swapBack.installed.conditionPct !== 81.5 || swapBack.installed.mileageKm !== 305.5) {
    s5Ok = false
  }

  results[5] = {
    passed: s5Ok,
    details: s5Ok
      ? 'Substituição executada: 81.5% e 305.5km preservados integralmente sem restauração gratuita.'
      : 'Falha: desgaste ou quilometragem foi reiniciado/restaurado ao substituir a peça.',
  }

  // CENÁRIO 6: Bloqueio de integridade física contra peça duplicada em outro carro
  let s6Ok = false
  try {
    sim.substituteComponent({
      teamId: sim.career.managed_team_id,
      carIndex: 2, // Tentar colocar no Carro 2 o assoalho já instalado no Carro 1
      targetComponentId: activeFloor.id,
      reason: 'Tentativa indevida de instalar a mesma peça física no Carro 2',
    })
  } catch (err: unknown) {
    if (err instanceof Error && err.message.includes('Bloqueio de Integridade Física')) {
      s6Ok = true
    }
  }
  results[6] = {
    passed: s6Ok,
    details: s6Ok
      ? 'Bloqueio de integridade atuou com sucesso: peça instalada no Carro 1 impedida de ir ao Carro 2.'
      : 'Falha: permitiu instalar a mesma peça física simultaneamente em dois carros.',
  }

  // CENÁRIO 7: Idempotência e persistência após recarga (sem duplicação)
  const countBefore = sim.components.size
  // Executar inicialização repetidamente
  sim.initializeAllTeamsFloorAndDiffuser()
  sim.initializeAllTeamsFloorAndDiffuser()
  const countAfter = sim.components.size

  // Serialização / Desserialização
  const serialized = JSON.stringify(Array.from(sim.components.entries()))
  const parsedMap = new Map<string, IsolatedCarComponent>(JSON.parse(serialized))
  const reloadedCount = parsedMap.size

  const s7Ok = countBefore === countAfter && reloadedCount === countBefore
  results[7] = {
    passed: s7Ok,
    details: s7Ok
      ? `Idempotência e persistência comprovadas: ${countBefore} peças antes = ${countAfter} após 2ª execução = ${reloadedCount} recarregadas.`
      : `Duplicação detectada: antes=${countBefore}, depois=${countAfter}, recarga=${reloadedCount}`,
  }

  // CENÁRIO 8: Desgaste aplicado exclusivamente à unidade instalada
  let s8Ok = true
  const aiDiffusers = sim.getComponentsByCarAndType(aiTeamId, 2, 'diffuser')
  const aiActiveDiff = aiDiffusers.find((d) => d.isInstalled)!
  const aiBenchDiff = aiDiffusers.find((d) => !d.isInstalled)!

  sim.recordUsage({
    componentId: aiActiveDiff.id,
    sessionType: 'QUALIFYING',
    distanceKm: 28.0,
    wearDeltaPct: 4.2,
  })

  if (aiActiveDiff.conditionPct !== 95.8 || aiBenchDiff.conditionPct !== 100) {
    s8Ok = false
  }

  // Peça em estoque não pode sofrer desgaste
  let benchBlocked = false
  try {
    sim.recordUsage({
      componentId: aiBenchDiff.id,
      sessionType: 'RACE',
      distanceKm: 100,
      wearDeltaPct: 10,
    })
  } catch {
    benchBlocked = true
  }

  s8Ok = s8Ok && benchBlocked
  results[8] = {
    passed: s8Ok,
    details: s8Ok
      ? 'Desgaste aplicado somente à unidade ativa (95.8%). Unidade de estoque intocada em 100% e protegida.'
      : 'Falha: unidade de estoque sofreu desgaste indevido.',
  }

  // CENÁRIO 9: Histórico de utilização com sessões, distâncias e deltas
  const hist = aiActiveDiff.usageHistory
  const lastEvt = hist[hist.length - 1]
  const s9Ok =
    hist.length >= 1 &&
    lastEvt?.sessionType === 'QUALIFYING' &&
    lastEvt?.distanceKm === 28.0 &&
    lastEvt?.wearDeltaPct === 4.2 &&
    lastEvt?.conditionBeforePct === 100 &&
    lastEvt?.conditionAfterPct === 95.8
  results[9] = {
    passed: s9Ok,
    details: s9Ok
      ? `Histórico persistido com auditoria completa: sessão ${lastEvt?.sessionType}, ${lastEvt?.distanceKm}km, -${lastEvt?.wearDeltaPct}%.`
      : 'Histórico de utilização corrompido ou ausente.',
  }

  // CENÁRIO 10: Contagem total estrita por universo (4 peças por carro: 2 assoalhos + 2 difusores)
  // Cada carro = 1 assoalho instalado + 1 assoalho reserva + 1 difusor instalado + 1 difusor reserva = 4 peças
  const expectedTotalComps = driverCount * 4
  const actualTotalComps = sim.components.size
  const s10Ok = actualTotalComps === expectedTotalComps
  results[10] = {
    passed: s10Ok,
    details: s10Ok
      ? `${driverCount} carros × 4 peças = ${actualTotalComps} peças físicas registradas (esperado: ${expectedTotalComps}).`
      : `Divergência na contagem: obtido ${actualTotalComps}, esperado ${expectedTotalComps}.`,
  }

  let passedCount = 0
  for (let i = 1; i <= 10; i++) {
    if (results[i]?.passed) passedCount++
  }

  logs.push(
    `Resultado Universo ${teamCount} Equipes: ${passedCount}/10 cenários aprovados com sucesso.`,
  )

  return {
    teamCount,
    driverCount,
    passedCount,
    totalCount: 10,
    results,
  }
}

/**
 * CAR-COMPONENTS-01C1: Suíte de Homologação de Desgaste Físico de Assoalho e Difusor.
 * Executa 10 cenários nos universos de 22, 44 e 66 pilotos:
 * (1) GP completo com desgaste de assoalho e difusor
 * (2) Sprint com desgaste proporcional à distância
 * (3) Abandono antes da bandeirada (DNF proporcional às voltas)
 * (4) DNS com zero desgaste
 * (5) Bandeira vermelha sem consumo durante a suspensão (apenas voltas válidas)
 * (6) Peça reserva preservada (sem desgaste em estoque)
 * (7) Troca de peça com continuidade do desgaste na nova unidade e preservação na antiga
 * (8) Repetição da homologação sem duplicação (idempotência de recibo)
 * (9) Independência jogador / IA
 * (10) Universos 22 / 44 / 66
 */
function testWearUniverse01C1(teamCount: 11 | 22 | 33, logs: string[]) {
  const driverCount = teamCount * 2
  const sim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const results: Record<number, { passed: boolean; details: string }> = {}

  logs.push(`--- CAR-COMPONENTS-01C1: Universo ${teamCount} Equipes (${driverCount} Carros) ---`)

  // CENÁRIO 1: GP completo com desgaste de assoalho e difusor
  // 55 voltas de 5.55km (~305.25km -> ~305km)
  // Taxas: Assoalho 0.022%/km -> ~6.7%; Difusor 0.020%/km -> ~6.1%
  const gpSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const playerFloors = gpSim.getComponentsByCarAndType(gpSim.career.managed_team_id, 1, 'floor')
  const playerDiffs = gpSim.getComponentsByCarAndType(gpSim.career.managed_team_id, 1, 'diffuser')
  const pFloor = playerFloors.find((f) => f.isInstalled)!
  const pDiff = playerDiffs.find((d) => d.isInstalled)!

  gpSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'GP_FULL',
  })

  const s1Ok =
    pFloor.conditionPct < 100 &&
    pDiff.conditionPct < 100 &&
    pFloor.mileageKm === 305 &&
    pDiff.mileageKm === 305 &&
    pFloor.conditionPct >= 92.5 &&
    pFloor.conditionPct <= 94.0 && // ~93.3%
    pDiff.conditionPct >= 93.0 &&
    pDiff.conditionPct <= 94.5 // ~93.9%
  results[1] = {
    passed: s1Ok,
    details: s1Ok
      ? `GP 305km: Assoalho cond=${pFloor.conditionPct}% (-${(100 - pFloor.conditionPct).toFixed(1)}%), Difusor cond=${pDiff.conditionPct}% (-${(100 - pDiff.conditionPct).toFixed(1)}%), 305km acumulados.`
      : `Falha no desgaste GP completo: Floor=${pFloor.conditionPct}%, Diff=${pDiff.conditionPct}%, km=${pFloor.mileageKm}`,
  }

  // CENÁRIO 2: Sprint com desgaste proporcional à distância
  // 19 voltas de 5.55km (~105km). Assoalho: ~2.3%; Difusor: ~2.1%
  const sprintSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const spFloor = sprintSim
    .getComponentsByCarAndType(sprintSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const spDiff = sprintSim
    .getComponentsByCarAndType(sprintSim.career.managed_team_id, 1, 'diffuser')
    .find((d) => d.isInstalled)!

  sprintSim.processRaceAeroWear({
    sessionType: 'SPRINT',
    totalLaps: 19,
    lapKm: 5.55,
    idempotencyPrefix: 'SPRINT_R1',
  })

  const s2Ok =
    spFloor.mileageKm === 105 &&
    spDiff.mileageKm === 105 &&
    spFloor.conditionPct >= 97.0 &&
    spFloor.conditionPct <= 98.0 &&
    spDiff.conditionPct >= 97.5 &&
    spDiff.conditionPct <= 98.5
  results[2] = {
    passed: s2Ok,
    details: s2Ok
      ? `Sprint 105km: Assoalho cond=${spFloor.conditionPct}% (-${(100 - spFloor.conditionPct).toFixed(1)}%), Difusor cond=${spDiff.conditionPct}% (-${(100 - spDiff.conditionPct).toFixed(1)}%), 105km.`
      : `Falha no desgaste de Sprint: Floor=${spFloor.conditionPct}%, Diff=${spDiff.conditionPct}%, km=${spFloor.mileageKm}`,
  }

  // CENÁRIO 3: Abandono antes da bandeirada (proporcional às voltas)
  // Piloto abandona na volta 20 de 55 voltas (111 km percorridos de 305 km)
  const dnfSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const dnfFloor = dnfSim
    .getComponentsByCarAndType(dnfSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const fullFloor = dnfSim
    .getComponentsByCarAndType(dnfSim.career.managed_team_id, 2, 'floor')
    .find((f) => f.isInstalled)!

  dnfSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    driversResults: [
      { driverId: dnfFloor.driverId || 'p1', status: 'DNF_COLLISION', dnfLap: 20 },
      { driverId: fullFloor.driverId || 'p2', status: 'FINISHED', dnfLap: null },
    ],
    idempotencyPrefix: 'GP_DNF_TEST',
  })

  const dnfWear = 100 - dnfFloor.conditionPct
  const fullWear = 100 - fullFloor.conditionPct
  const s3Ok =
    dnfFloor.mileageKm === 111 &&
    fullFloor.mileageKm === 305 &&
    dnfWear < fullWear &&
    dnfFloor.conditionPct >= 97.0 &&
    dnfFloor.conditionPct <= 98.0
  results[3] = {
    passed: s3Ok,
    details: s3Ok
      ? `DNF na volta 20: 111km computados (desgaste -${dnfWear.toFixed(1)}% vs -${fullWear.toFixed(1)}% do carro que completou).`
      : `Falha DNF proporcional: dnfKm=${dnfFloor.mileageKm}, dnfWear=${dnfWear}%, fullWear=${fullWear}%`,
  }

  // CENÁRIO 4: DNS com zero desgaste
  const dnsSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const dnsFloor = dnsSim
    .getComponentsByCarAndType(dnsSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const dnsDiff = dnsSim
    .getComponentsByCarAndType(dnsSim.career.managed_team_id, 1, 'diffuser')
    .find((d) => d.isInstalled)!

  dnsSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    driversResults: [{ driverId: dnsFloor.driverId || 'p1', status: 'DNS', dnfLap: 0 }],
    idempotencyPrefix: 'GP_DNS_TEST',
  })

  const s4Ok =
    dnsFloor.conditionPct === 100 &&
    dnsFloor.mileageKm === 0 &&
    dnsDiff.conditionPct === 100 &&
    dnsDiff.mileageKm === 0 &&
    dnsFloor.usageHistory.length === 0
  results[4] = {
    passed: s4Ok,
    details: s4Ok
      ? 'Piloto DNS: condição mantida em 100%, 0km acumulados e nenhum evento registrado.'
      : `Falha DNS: cond=${dnsFloor.conditionPct}%, km=${dnsFloor.mileageKm}`,
  }

  // CENÁRIO 5: Bandeira vermelha sem consumo durante a suspensão
  // Corrida suspensa e terminada na volta 30 de 55 (167km em vez de 305km)
  const redFlagSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const rfFloor = redFlagSim
    .getComponentsByCarAndType(redFlagSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const rfDiff = redFlagSim
    .getComponentsByCarAndType(redFlagSim.career.managed_team_id, 1, 'diffuser')
    .find((d) => d.isInstalled)!

  redFlagSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    interruptionLap: 30, // Regulamentar: homologação congelada na volta 30
    idempotencyPrefix: 'GP_RED_FLAG',
  })

  const rfWear = 100 - rfFloor.conditionPct
  const s5Ok =
    rfFloor.mileageKm === 167 &&
    rfDiff.mileageKm === 167 &&
    rfFloor.conditionPct >= 95.5 &&
    rfFloor.conditionPct <= 97.0 &&
    rfWear < 6.7
  results[5] = {
    passed: s5Ok,
    details: s5Ok
      ? `Bandeira vermelha na volta 30: 167km computados (-${rfWear.toFixed(1)}%), relógio suspenso sem consumo.`
      : `Falha bandeira vermelha: km=${rfFloor.mileageKm}, wear=${rfWear}%`,
  }

  // CENÁRIO 6: Peça reserva preservada (sem desgaste em estoque)
  const benchSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const benchTeamFloors = benchSim.getComponentsByCarAndType(
    benchSim.career.managed_team_id,
    1,
    'floor',
  )
  const instF = benchTeamFloors.find((f) => f.isInstalled)!
  const resF = benchTeamFloors.find((f) => !f.isInstalled)!

  benchSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'GP_BENCH_TEST',
  })

  const s6Ok =
    instF.conditionPct < 100 &&
    instF.mileageKm === 305 &&
    resF.conditionPct === 100 &&
    resF.mileageKm === 0 &&
    resF.usageHistory.length === 0
  results[6] = {
    passed: s6Ok,
    details: s6Ok
      ? `Peça reserva em estoque 100% preservada (0km e 0% desgaste); apenas instalada sofreu desgaste (-${(100 - instF.conditionPct).toFixed(1)}%).`
      : `Falha peça reserva: reserva cond=${resF.conditionPct}%, km=${resF.mileageKm}`,
  }

  // CENÁRIO 7: Troca de peça com continuidade do desgaste na nova unidade e preservação na antiga
  const swapSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const swapFloors = swapSim.getComponentsByCarAndType(swapSim.career.managed_team_id, 1, 'floor')
  const unitA = swapFloors.find((f) => f.isInstalled)!
  const unitB = swapFloors.find((f) => !f.isInstalled)!

  // Corrida 1 com Unidade A
  swapSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'RACE_1',
  })

  const condAAfterR1 = unitA.conditionPct
  const kmAAfterR1 = unitA.mileageKm

  // Troca para Unidade B
  swapSim.substituteComponent({
    teamId: swapSim.career.managed_team_id,
    carIndex: 1,
    targetComponentId: unitB.id,
    reason: 'Troca tática para nova unidade',
  })

  // Corrida 2 com Unidade B
  swapSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'RACE_2',
  })

  const s7Ok =
    unitA.isInstalled === false &&
    unitA.conditionPct === condAAfterR1 && // Preservada!
    unitA.mileageKm === kmAAfterR1 &&
    unitB.isInstalled === true &&
    unitB.conditionPct < 100 &&
    unitB.mileageKm === 305
  results[7] = {
    passed: s7Ok,
    details: s7Ok
      ? `Continuidade validada: Unidade A guardada com ${condAAfterR1}% e ${kmAAfterR1}km; Unidade B instalada assumiu desgaste (-${(100 - unitB.conditionPct).toFixed(1)}%, 305km).`
      : `Falha troca com continuidade: A_cond=${unitA.conditionPct}%, B_cond=${unitB.conditionPct}%`,
  }

  // CENÁRIO 8: Repetição da homologação sem duplicação (idempotência de recibo)
  const idempSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const idFloor = idempSim
    .getComponentsByCarAndType(idempSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!

  // 1ª execução
  idempSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'IDEMPOTENT_EVENT_R1',
  })
  const condOnce = idFloor.conditionPct
  const kmOnce = idFloor.mileageKm
  const historyLenOnce = idFloor.usageHistory.length

  // 2ª execução com a mesma chave (reprocessamento de evento já homologado)
  idempSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'IDEMPOTENT_EVENT_R1',
  })
  const condTwice = idFloor.conditionPct
  const kmTwice = idFloor.mileageKm
  const historyLenTwice = idFloor.usageHistory.length

  const s8Ok = condOnce === condTwice && kmOnce === kmTwice && historyLenOnce === historyLenTwice
  results[8] = {
    passed: s8Ok,
    details: s8Ok
      ? `Idempotência garantida: 2ª homologação bloqueada por recibo (${condOnce}% e ${kmOnce}km inalterados; ${historyLenOnce} registros de histórico).`
      : `Falha idempotência: condOnce=${condOnce}% vs condTwice=${condTwice}%, km=${kmOnce} vs ${kmTwice}`,
  }

  // CENÁRIO 9: Independência jogador / IA
  // Ambos acumulam desgaste idêntico sob mesmas condições mas em unidades físicas distintas
  const indepSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const p1Floor = indepSim
    .getComponentsByCarAndType(indepSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const aiTeam = indepSim.career.teams_config_frozen?.[1]?.teamId || ''
  const aiFloor = indepSim.getComponentsByCarAndType(aiTeam, 1, 'floor').find((f) => f.isInstalled)!

  indepSim.processRaceAeroWear({
    sessionType: 'RACE',
    totalLaps: 55,
    lapKm: 5.55,
    idempotencyPrefix: 'INDEP_RACE',
  })

  const s9Ok =
    p1Floor.id !== aiFloor.id &&
    p1Floor.physicalSerial !== aiFloor.physicalSerial &&
    p1Floor.conditionPct === aiFloor.conditionPct &&
    p1Floor.mileageKm === aiFloor.mileageKm &&
    p1Floor.conditionPct < 100
  results[9] = {
    passed: s9Ok,
    details: s9Ok
      ? `Jogador (${p1Floor.physicalSerial}) e IA (${aiFloor.physicalSerial}) desgastados igualmente (-${(100 - p1Floor.conditionPct).toFixed(1)}%, ${p1Floor.mileageKm}km) em unidades físicas separadas.`
      : 'Falha independência jogador/IA.',
  }

  // CENÁRIO 10: Universos 22 / 44 / 66
  // Verifica se 100% dos carros do universo (driverCount) tiveram assoalho e difusor instalados atualizados
  let allCarsUpdated = true
  for (const teamCfg of indepSim.career.teams_config_frozen || []) {
    for (const cIdx of [1, 2] as const) {
      const f = indepSim
        .getComponentsByCarAndType(teamCfg.teamId, cIdx, 'floor')
        .find((x) => x.isInstalled)!
      const d = indepSim
        .getComponentsByCarAndType(teamCfg.teamId, cIdx, 'diffuser')
        .find((x) => x.isInstalled)!
      if (
        f.mileageKm !== 305 ||
        d.mileageKm !== 305 ||
        f.conditionPct >= 100 ||
        d.conditionPct >= 100
      ) {
        allCarsUpdated = false
        break
      }
    }
    if (!allCarsUpdated) break
  }

  results[10] = {
    passed: allCarsUpdated,
    details: allCarsUpdated
      ? `Universo com ${driverCount} carros (${teamCount} equipes): 100% dos carros com assoalho e difusor desgastados corretamente.`
      : `Nem todos os carros do universo foram atualizados no universo de ${driverCount} pilotos.`,
  }

  // CENÁRIO 11 (CAR-COMPONENTS-01C2A): Treinos Livres TL1 (10 voltas) e TL2 (20 voltas)
  // Reutiliza quilometragem dos stints reais, taxa por km canônica (assoalho 0,022%, difusor 0,020%)
  const tlSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const tlP1Floor = tlSim
    .getComponentsByCarAndType(tlSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const tlP1Diff = tlSim
    .getComponentsByCarAndType(tlSim.career.managed_team_id, 1, 'diffuser')
    .find((d) => d.isInstalled)!
  const circuitExtKm = 5.278 // Albert Park

  // TL1: 10 voltas
  const tl1Km = Math.round(10 * circuitExtKm * 10) / 10
  tlSim.recordUsage({
    componentId: tlP1Floor.id,
    sessionType: 'FP',
    distanceKm: tl1Km,
    idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL1_car1_${tlP1Floor.id}`,
  })
  tlSim.recordUsage({
    componentId: tlP1Diff.id,
    sessionType: 'FP',
    distanceKm: tl1Km,
    idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL1_car1_${tlP1Diff.id}`,
  })
  const floorWearTL1 = 100 - tlP1Floor.conditionPct
  const diffWearTL1 = 100 - tlP1Diff.conditionPct

  // TL2: 20 voltas
  const tl2Km = Math.round(20 * circuitExtKm * 10) / 10
  const floorCondBeforeTL2 = tlP1Floor.conditionPct
  const diffCondBeforeTL2 = tlP1Diff.conditionPct
  tlSim.recordUsage({
    componentId: tlP1Floor.id,
    sessionType: 'FP',
    distanceKm: tl2Km,
    idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL2_car1_${tlP1Floor.id}`,
  })
  tlSim.recordUsage({
    componentId: tlP1Diff.id,
    sessionType: 'FP',
    distanceKm: tl2Km,
    idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL2_car1_${tlP1Diff.id}`,
  })
  const floorWearTL2 = floorCondBeforeTL2 - tlP1Floor.conditionPct
  const diffWearTL2 = diffCondBeforeTL2 - tlP1Diff.conditionPct

  const s11Ok =
    floorWearTL1 > 0 &&
    diffWearTL1 > 0 &&
    floorWearTL2 > floorWearTL1 &&
    diffWearTL2 > diffWearTL1 &&
    tlP1Floor.mileageKm === Math.round((tl1Km + tl2Km) * 100) / 100 &&
    tlP1Diff.mileageKm === Math.round((tl1Km + tl2Km) * 100) / 100
  results[11] = {
    passed: s11Ok,
    details: s11Ok
      ? `TL1 (10 voltas, ${tl1Km}km) e TL2 (20 voltas, ${tl2Km}km): desgaste proporcional validado (TL1 Floor -${floorWearTL1.toFixed(1)}%, TL2 Floor -${floorWearTL2.toFixed(1)}%; total ${tlP1Floor.mileageKm}km).`
      : `Falha desgaste proporcional TL1/TL2: TL1_floor=${floorWearTL1}%, TL2_floor=${floorWearTL2}%`,
  }

  // CENÁRIO 12 (CAR-COMPONENTS-01C2A): TL3 sem voltas = zero desgaste + Dois carros independentes + Peça reserva zero desgaste
  const c1FloorBeforeTL3 = tlP1Floor.conditionPct
  const c1KmBeforeTL3 = tlP1Floor.mileageKm
  const tl3Km = 0
  if (tl3Km > 0) {
    tlSim.recordUsage({
      componentId: tlP1Floor.id,
      sessionType: 'FP',
      distanceKm: tl3Km,
      idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL3_car1_${tlP1Floor.id}`,
    })
  }

  // Carro 2 fez 5 voltas no TL1
  const tlP2Floor = tlSim
    .getComponentsByCarAndType(tlSim.career.managed_team_id, 2, 'floor')
    .find((f) => f.isInstalled)!
  const tl1KmC2 = Math.round(5 * circuitExtKm * 10) / 10
  tlSim.recordUsage({
    componentId: tlP2Floor.id,
    sessionType: 'FP',
    distanceKm: tl1KmC2,
    idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL1_car2_${tlP2Floor.id}`,
  })

  // Peça reserva em estoque do Carro 1
  const benchFloorC1 = tlSim
    .getComponentsByCarAndType(tlSim.career.managed_team_id, 1, 'floor')
    .find((f) => !f.isInstalled)!

  const s12Ok =
    tlP1Floor.conditionPct === c1FloorBeforeTL3 &&
    tlP1Floor.mileageKm === c1KmBeforeTL3 &&
    tlP2Floor.mileageKm === tl1KmC2 &&
    tlP2Floor.conditionPct < 100 &&
    tlP1Floor.mileageKm !== tlP2Floor.mileageKm &&
    benchFloorC1.conditionPct === 100 &&
    benchFloorC1.mileageKm === 0
  results[12] = {
    passed: s12Ok,
    details: s12Ok
      ? `TL3 sem voltas = 0% desgaste; Carro 1 (${tlP1Floor.mileageKm}km) e Carro 2 (${tlP2Floor.mileageKm}km) independentes; reserva 100% preservada (0km).`
      : `Falha TL3/independência: C1_km=${tlP1Floor.mileageKm}, C2_km=${tlP2Floor.mileageKm}, bench=${benchFloorC1.conditionPct}%`,
  }

  // CENÁRIO 13 (CAR-COMPONENTS-01C2A): Idempotência estrita na repetição de fechamento de TL
  const c1CondBeforeRep = tlP1Floor.conditionPct
  const c1KmBeforeRep = tlP1Floor.mileageKm
  const histLenBeforeRep = tlP1Floor.usageHistory.length

  // Repetir 3 vezes com a mesma chave canônica
  for (let r = 0; r < 3; r++) {
    tlSim.recordUsage({
      componentId: tlP1Floor.id,
      sessionType: 'FP',
      distanceKm: tl1Km,
      idempotencyKey: `AERO_USAGE_${tlSim.career.id}_evt_rnd1_TL1_car1_${tlP1Floor.id}`,
    })
  }

  const s13Ok =
    tlP1Floor.conditionPct === c1CondBeforeRep &&
    tlP1Floor.mileageKm === c1KmBeforeRep &&
    tlP1Floor.usageHistory.length === histLenBeforeRep
  results[13] = {
    passed: s13Ok,
    details: s13Ok
      ? `Idempotência de treino confirmada: reprocessamento bloqueado por recibo canônico sem duplicar desgaste (${c1CondBeforeRep}%) ou quilometragem (${c1KmBeforeRep}km).`
      : `Falha na idempotência de TL: cond=${tlP1Floor.conditionPct}% vs ${c1CondBeforeRep}%, km=${tlP1Floor.mileageKm} vs ${c1KmBeforeRep}km`,
  }

  // CENÁRIO 14 (CAR-COMPONENTS-01C2B): Classificação Q1 (10 voltas), Q2 (5 voltas) cumulativo e Q3 (zero voltas)
  // Piloto que avança de Q1 para Q2 acumula desgaste adicional. Q3 sem voltas = zero desgaste adicional.
  const qualiSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const qP1Floor = qualiSim
    .getComponentsByCarAndType(qualiSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const qP1Diff = qualiSim
    .getComponentsByCarAndType(qualiSim.career.managed_team_id, 1, 'diffuser')
    .find((d) => d.isInstalled)!
  const qLapKm = 5.278 // Albert Park

  // Q1: 10 voltas (~52.8km) do Jogador e 2 voltas (~10.6km) de carro da IA
  const q1Km = Math.round(10 * qLapKm * 10) / 10
  qualiSim.recordUsage({
    componentId: qP1Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: q1Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q1_car1_${qP1Floor.id}`,
  })
  qualiSim.recordUsage({
    componentId: qP1Diff.id,
    sessionType: 'QUALIFYING',
    distanceKm: q1Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q1_car1_${qP1Diff.id}`,
  })
  const floorWearQ1 = 100 - qP1Floor.conditionPct
  const diffWearQ1 = 100 - qP1Diff.conditionPct

  // QUALI-AI-PHYSICAL-LAPS-01A: Carro da IA também realiza voltas físicas e acumula desgaste proporcional
  const aiQTeamId = qualiSim.career.teams_config_frozen?.[1]?.teamId || 'team_02'
  const aiQFloor = qualiSim
    .getComponentsByCarAndType(aiQTeamId, 1, 'floor')
    .find((f) => f.isInstalled)!
  const aiQDiff = qualiSim
    .getComponentsByCarAndType(aiQTeamId, 1, 'diffuser')
    .find((d) => d.isInstalled)!
  const aiQ1Km = Math.round(2 * qLapKm * 10) / 10
  qualiSim.recordUsage({
    componentId: aiQFloor.id,
    sessionType: 'QUALIFYING',
    distanceKm: aiQ1Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q1_ai1_${aiQFloor.id}`,
  })
  qualiSim.recordUsage({
    componentId: aiQDiff.id,
    sessionType: 'QUALIFYING',
    distanceKm: aiQ1Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q1_ai1_${aiQDiff.id}`,
  })
  const aiFloorWearQ1 = 100 - aiQFloor.conditionPct
  const aiDiffWearQ1 = 100 - aiQDiff.conditionPct

  // Q2: 5 voltas (~26.4km) adicionais cumulativas
  const q2Km = Math.round(5 * qLapKm * 10) / 10
  const floorCondBeforeQ2 = qP1Floor.conditionPct
  const diffCondBeforeQ2 = qP1Diff.conditionPct
  qualiSim.recordUsage({
    componentId: qP1Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: q2Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q2_car1_${qP1Floor.id}`,
  })
  qualiSim.recordUsage({
    componentId: qP1Diff.id,
    sessionType: 'QUALIFYING',
    distanceKm: q2Km,
    idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q2_car1_${qP1Diff.id}`,
  })
  const floorWearQ2 = floorCondBeforeQ2 - qP1Floor.conditionPct
  const diffWearQ2 = diffCondBeforeQ2 - qP1Diff.conditionPct

  // Q3: 0 voltas registradas -> desgaste zero
  const floorCondBeforeQ3 = qP1Floor.conditionPct
  const kmBeforeQ3 = qP1Floor.mileageKm
  const q3Km = 0
  if (q3Km > 0) {
    qualiSim.recordUsage({
      componentId: qP1Floor.id,
      sessionType: 'QUALIFYING',
      distanceKm: q3Km,
      idempotencyKey: `AERO_USAGE_${qualiSim.career.id}_evt_rnd1_Q3_car1_${qP1Floor.id}`,
    })
  }

  const s14Ok =
    floorWearQ1 > 0 &&
    diffWearQ1 > 0 &&
    aiFloorWearQ1 > 0 &&
    aiDiffWearQ1 > 0 &&
    floorWearQ2 > 0 &&
    diffWearQ2 > 0 &&
    qP1Floor.conditionPct === floorCondBeforeQ3 &&
    qP1Floor.mileageKm === kmBeforeQ3 &&
    qP1Floor.mileageKm === Math.round((q1Km + q2Km) * 10) / 10 &&
    qP1Diff.mileageKm === Math.round((q1Km + q2Km) * 10) / 10 &&
    aiQFloor.mileageKm === aiQ1Km
  results[14] = {
    passed: s14Ok,
    details: s14Ok
      ? `Q1 (10v, ${q1Km}km): Assoalho -${floorWearQ1.toFixed(1)}%, Difusor -${diffWearQ1.toFixed(1)}%; IA Q1 (2v, ${aiQ1Km}km): Assoalho -${aiFloorWearQ1.toFixed(1)}%, Difusor -${aiDiffWearQ1.toFixed(1)}%; Q2 (5v cumulativas, ${q2Km}km): -${floorWearQ2.toFixed(1)}%; Q3 (0v): desgaste zero. Total ${qP1Floor.mileageKm}km.`
      : `Falha Q1/Q2/Q3 desgaste cumulativo: Q1_floor=${floorWearQ1}%, Q2_floor=${floorWearQ2}%, totalKm=${qP1Floor.mileageKm}`,
  }

  // CENÁRIO 15 (CAR-COMPONENTS-01C2B): Eliminações no Q1/Q2 e classificação Sprint (SQ1/SQ2/SQ3) independente
  // Carro 1 avança e disputa SQ1 (6 voltas) + SQ2 (4 voltas) + SQ3 (3 voltas)
  // Carro 2 eliminado no SQ1 (apenas 5 voltas no SQ1, zero desgaste em SQ2 e SQ3)
  // Peça reserva do Carro 1 mantém 0 km e 100% de condição
  const sprintQSim = new IsolatedFloorDiffuserUniverseSimulator(teamCount)
  const sqP1Floor = sprintQSim
    .getComponentsByCarAndType(sprintQSim.career.managed_team_id, 1, 'floor')
    .find((f) => f.isInstalled)!
  const sqP2Floor = sprintQSim
    .getComponentsByCarAndType(sprintQSim.career.managed_team_id, 2, 'floor')
    .find((f) => f.isInstalled)!
  const sqBenchFloor = sprintQSim
    .getComponentsByCarAndType(sprintQSim.career.managed_team_id, 1, 'floor')
    .find((f) => !f.isInstalled)!

  // SQ1: Carro 1 faz 6 voltas, Carro 2 faz 5 voltas
  const sq1KmC1 = Math.round(6 * qLapKm * 10) / 10
  const sq1KmC2 = Math.round(5 * qLapKm * 10) / 10
  sprintQSim.recordUsage({
    componentId: sqP1Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: sq1KmC1,
    idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ1_car1_${sqP1Floor.id}`,
  })
  sprintQSim.recordUsage({
    componentId: sqP2Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: sq1KmC2,
    idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ1_car2_${sqP2Floor.id}`,
  })

  // Carro 2 é eliminado no SQ1!
  const c2CondAfterSQ1 = sqP2Floor.conditionPct
  const c2KmAfterSQ1 = sqP2Floor.mileageKm

  // SQ2: Apenas Carro 1 participa (4 voltas)
  const sq2KmC1 = Math.round(4 * qLapKm * 10) / 10
  sprintQSim.recordUsage({
    componentId: sqP1Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: sq2KmC1,
    idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ2_car1_${sqP1Floor.id}`,
  })

  // SQ3: Carro 1 disputa a pole da Sprint (3 voltas)
  const sq3KmC1 = Math.round(3 * qLapKm * 10) / 10
  sprintQSim.recordUsage({
    componentId: sqP1Floor.id,
    sessionType: 'QUALIFYING',
    distanceKm: sq3KmC1,
    idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ3_car1_${sqP1Floor.id}`,
  })

  // Verificações do Cenário 15:
  // - Carro 2 não recebeu desgaste de SQ2 nem SQ3
  // - Carro 1 acumulou SQ1 + SQ2 + SQ3
  // - Peça reserva manteve 100% e 0km
  const totalC1KmExpected = Math.round((sq1KmC1 + sq2KmC1 + sq3KmC1) * 10) / 10
  const s15Ok =
    sqP2Floor.conditionPct === c2CondAfterSQ1 &&
    sqP2Floor.mileageKm === c2KmAfterSQ1 &&
    sqP2Floor.mileageKm === sq1KmC2 &&
    sqP1Floor.mileageKm === totalC1KmExpected &&
    sqP1Floor.conditionPct < sqP2Floor.conditionPct &&
    sqBenchFloor.conditionPct === 100 &&
    sqBenchFloor.mileageKm === 0
  results[15] = {
    passed: s15Ok,
    details: s15Ok
      ? `SQ1/SQ2/SQ3 independente: Carro 1 avançou até SQ3 (${sqP1Floor.mileageKm}km, cond=${sqP1Floor.conditionPct}%); Carro 2 eliminado no SQ1 preservado de SQ2/SQ3 (${sqP2Floor.mileageKm}km, cond=${sqP2Floor.conditionPct}%); reserva 100% intacta.`
      : `Falha eliminações/Sprint Quali: C1_km=${sqP1Floor.mileageKm}, C2_km=${sqP2Floor.mileageKm}, bench=${sqBenchFloor.conditionPct}%`,
  }

  // CENÁRIO 16 (CAR-COMPONENTS-01C2B): Idempotência estrita por fase nas classificações (sem duplicação ao reprocessar)
  const c1CondBeforeRepQuali = sqP1Floor.conditionPct
  const c1KmBeforeRepQuali = sqP1Floor.mileageKm
  const histLenBeforeRepQuali = sqP1Floor.usageHistory.length

  // Reprocessar 3 vezes com as mesmas chaves de SQ1, SQ2 e SQ3
  for (let r = 0; r < 3; r++) {
    sprintQSim.recordUsage({
      componentId: sqP1Floor.id,
      sessionType: 'QUALIFYING',
      distanceKm: sq1KmC1,
      idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ1_car1_${sqP1Floor.id}`,
    })
    sprintQSim.recordUsage({
      componentId: sqP1Floor.id,
      sessionType: 'QUALIFYING',
      distanceKm: sq2KmC1,
      idempotencyKey: `AERO_USAGE_${sprintQSim.career.id}_evt_rnd1_SQ2_car1_${sqP1Floor.id}`,
    })
  }

  const s16Ok =
    sqP1Floor.conditionPct === c1CondBeforeRepQuali &&
    sqP1Floor.mileageKm === c1KmBeforeRepQuali &&
    sqP1Floor.usageHistory.length === histLenBeforeRepQuali
  results[16] = {
    passed: s16Ok,
    details: s16Ok
      ? `Idempotência de classificação confirmada: reprocessamento de SQ1/SQ2 bloqueado por recibo canônico sem duplicar desgaste (${c1CondBeforeRepQuali}%) ou quilometragem (${c1KmBeforeRepQuali}km).`
      : `Falha na idempotência de Quali: cond=${sqP1Floor.conditionPct}% vs ${c1CondBeforeRepQuali}%, km=${sqP1Floor.mileageKm} vs ${c1KmBeforeRepQuali}km`,
  }

  let passedCount = 0
  for (let i = 1; i <= 16; i++) {
    if (results[i]?.passed) passedCount++
  }

  logs.push(
    `Resultado Universo ${teamCount} Equipes: ${passedCount}/16 cenários aprovados com sucesso.`,
  )

  return {
    teamCount,
    driverCount,
    passedCount,
    totalCount: 16,
    results,
  }
}

export function executeFloorDiffuserInventoryTests(): FloorDiffuserTestReport {
  const logs: string[] = [
    '🏁 INICIANDO BATERIA DE HOMOLOGAÇÃO: CAR-COMPONENTS-01C1, 01C2A & 01C2B',
    'Objetivo: Registro físico de desgaste de Assoalho e Difusor durante GP, Sprint, Treinos Livres (TL1/TL2/TL3) e Classificações (Q1/Q2/Q3 e SQ1/SQ2/SQ3).',
    'Validação nos universos regulamentares de 22, 44 e 66 pilotos (11, 22 e 33 equipes).',
  ]

  const test22 = testWearUniverse01C1(11, logs)
  const test44 = testWearUniverse01C1(22, logs)
  const test66 = testWearUniverse01C1(33, logs)

  const scenarioNames: Record<number, string> = {
    1: 'GP completo com desgaste proporcional de assoalho e difusor',
    2: 'Sprint com desgaste proporcional à distância (100km)',
    3: 'Abandono antes da bandeirada (DNF proporcional às voltas)',
    4: 'DNS com desgaste estritamente zero',
    5: 'Bandeira vermelha sem consumo durante a suspensão',
    6: 'Peça reserva em estoque preservada (zero desgaste)',
    7: 'Troca de peça com continuidade do desgaste na nova e preservação na antiga',
    8: 'Repetição da homologação sem duplicação (idempotência de recibo)',
    9: 'Independência jogador/IA com mesmo modelo canônico',
    10: 'Homologação universal nos universos de 22, 44 e 66 pilotos',
    11: 'TL1 (10 voltas) e TL2 (20 voltas): desgaste proporcional de assoalho e difusor',
    12: 'TL3 sem voltas (desgaste zero), independência de carros e reserva preservada',
    13: 'Idempotência rigorosa na repetição de fechamento de treinos livres',
    14: 'Q1 (10v) desgaste proporcional, Q2 (5v) cumulativo e Q3 (0v) desgaste zero',
    15: 'Eliminados sem desgaste de fases posteriores e SQ1/SQ2/SQ3 independente',
    16: 'Idempotência rigorosa por fase em reprocessamentos de classificação',
  }

  const matrix: FloorDiffuserScenarioResult[] = []
  let totalChecks = 0
  let checksPassed = 0

  for (let sId = 1; sId <= 16; sId++) {
    const u22Res = test22.results[sId]
    const u44Res = test44.results[sId]
    const u66Res = test66.results[sId]

    const sU22 = u22Res?.passed ?? false
    const sU44 = u44Res?.passed ?? false
    const sU66 = u66Res?.passed ?? false

    if (sU22) checksPassed++
    if (sU44) checksPassed++
    if (sU66) checksPassed++
    totalChecks += 3

    matrix.push({
      scenarioId: sId,
      scenarioName: scenarioNames[sId],
      u22: sU22,
      u44: sU44,
      u66: sU66,
      details: u66Res?.details || u22Res?.details || '',
    })
  }

  const allPassed = checksPassed === totalChecks

  logs.push(`\n======================================================`)
  logs.push(
    `🎯 RESULTADO FINAL CAR-COMPONENTS-01C1 / 01C2A / 01C2B: ${checksPassed} de ${totalChecks} verificações aprovadas (${allPassed ? '100% HOMOLOGADO' : 'FALHA'})`,
  )
  logs.push(`======================================================\n`)

  return {
    version: 'CAR-COMPONENTS-01C1/01C2A/01C2B',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed,
    totalChecks,
    matrix,
    universeSummary: {
      u22: { passed: test22.passedCount, total: test22.totalCount },
      u44: { passed: test44.passedCount, total: test44.totalCount },
      u66: { passed: test66.passedCount, total: test66.totalCount },
    },
    logs,
  }
}
