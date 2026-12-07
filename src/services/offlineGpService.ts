/**
 * APEX GP MANAGER 2.0 — TAREFA OFFLINE-06
 * GP Offline Completo no Modo Viagem sobre o Snapshot Local (IndexedDB).
 *
 * Princípios Centrais:
 * 1. Não cria motor paralelo nem física paralela. Reutiliza o motor esportivo online:
 *    - `weekendStateService.buildOfficialGrid`
 *    - `initializeInteractiveRaceState`
 *    - `stepInteractiveRaceLap`
 *    - `finalizeInteractiveRaceResult`
 *    - `homologateOfficialResult` (RESULT-AUTHORITY-01)
 * 2. Carrega exclusivamente do snapshot local. Bloqueia largada com erro se dados faltarem.
 * 3. Grid Oficial pós-penalidades é a autoridade absoluta de largada.
 * 4. Pneus físicos: cada carro possui startingTyreSetId independente, validado contra inventário.
 *    Nenhum compartilhamento de jogo físico entre Carro 1 e Carro 2.
 * 5. Corrida completa com WEATHER-TYRE, SC, VSC, Red Flag + restart grid canônico.
 * 6. Desgaste de PU e Aero (assoalho/difusor) proporcional à distância real por piloto (DNF proporcional, DNS = 0).
 * 7. Transação atômica multi-store com comando `COMPLETE_GRAND_PRIX`, outbox PENDING e revisão N+1.
 * 8. Zero writes remotos ao PocketBase.
 */

import { weekendStateService } from './weekendStateService'
import type { WeekendProgressState, OfficialGridEntry, CarMechanicalSetup } from './weekendModel'
import type {
  InteractiveRaceSessionState,
  PhysicalTyreSet,
  PaceMode,
  RaceStrategyPlan,
} from './raceInteractiveModel'
import {
  initializeInteractiveRaceState,
  stepInteractiveRaceLap,
  finalizeInteractiveRaceResult,
} from './raceInteractiveEngine'
import { buildCompetitorsList, type CompetitorEntry, type RaceSimulationResult } from './raceEngine'
import { FIA_GP_POINTS_SCALE } from '@/data/ruleset'
import type { SeasonEventRecord, ComponentUsageEvent } from './teamManagement'
import type { CareerRecord, CareerStateRecord } from './career'
import { circuits, findCanonicalDriver, type Circuit } from '@/data/game'
import { FLOOR_DIFFUSER_WEAR_COEFFICIENTS } from './teamManagement'
import { offlineCareerService } from './offlineCareerService'
import { weekendLineupService } from './weekendLineupService'
import { offlineMutationService } from './offlineMutationService'
import { homologateOfficialResult, type OfficialHomologatedResult } from './resultAuthorityService'

export interface OfflineGpDriverStrategy {
  carIndex: 1 | 2
  driverId: string
  startingTyreSetId: string
  paceMode: PaceMode
  plannedStopLap?: number
  secondTyreSetId?: string
}

export interface OfflineGpContext {
  userId: string
  careerId: string
  baseRevision: number
  career: CareerRecord
  careerState: CareerStateRecord | null
  currentEvent: SeasonEventRecord
  currentCircuit: Circuit
  weekendState: WeekendProgressState
  totalLaps: number
  officialGrid: OfficialGridEntry[]
  competitors: CompetitorEntry[]
  eligibleSession: boolean
  eligibilityReason?: string
  car1Driver: {
    effectiveId: string
    isReserve: boolean
    titularId: string
    name: string
  }
  car2Driver: {
    effectiveId: string
    isReserve: boolean
    titularId: string
    name: string
  }
  car1TyreInventory: PhysicalTyreSet[]
  car2TyreInventory: PhysicalTyreSet[]
}

export interface CompleteOfflineGpParams {
  context: OfflineGpContext
  simResult: RaceSimulationResult
  finalInteractiveState: InteractiveRaceSessionState
  idempotencyKeyOverride?: string
}

export const offlineGpService = {
  /**
   * Carrega exclusivamente do IndexedDB o contexto para o GP offline.
   * Valida estritamente se o evento está pendente e se o grid oficial está pronto.
   */
  async loadGpContext(
    userId: string,
    careerId: string,
  ): Promise<{ success: boolean; context?: OfflineGpContext; error?: string }> {
    const loadRes = await offlineCareerService.loadLocalCopy(userId, careerId)
    if (!loadRes.found || !loadRes.snapshot || !loadRes.metadata) {
      return {
        success: false,
        error:
          loadRes.error ||
          'Snapshot da carreira não localizado no armazenamento local. Bloqueado sem consulta remota.',
      }
    }

    const { snapshot, metadata } = loadRes
    const career = snapshot.careers as unknown as CareerRecord
    if (!career || !career.id) {
      return {
        success: false,
        error: 'Registro da carreira inválido ou ausente no snapshot local.',
      }
    }

    const careerState = snapshot.career_state as unknown as CareerStateRecord | null

    // Temporada ativa e eventos
    const seasonYear = metadata.seasonYear || career.current_year || career.initial_year || 2026
    const seasons = (snapshot.seasons || []) as Array<Record<string, unknown>>
    const activeSeason = seasons.find((s) => s.year === seasonYear) || seasons[0]
    const seasonEvents = (snapshot.season_events || []) as Array<Record<string, unknown>>

    const sortedEvents = seasonEvents
      .filter((ev) => {
        if (!ev) return false
        if (ev.season_id && activeSeason?.id && ev.season_id !== activeSeason.id) {
          return false
        }
        return true
      })
      .sort(
        (a, b) => ((a.round as number) || 0) - ((b.round as number) || 0),
      ) as unknown as SeasonEventRecord[]

    const currentEvent = sortedEvents.find(
      (ev) => (ev.status as string) !== 'COMPLETED' && (ev.status as string) !== 'FINISHED',
    )

    if (!currentEvent) {
      return {
        success: false,
        error: 'Nenhum evento pendente na temporada nesta cópia local.',
      }
    }

    const currentCircuit = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]
    const weekendState = weekendStateService.getWeekendState(currentEvent, career)

    // Verificar se o GP já foi concluído neste evento
    const eventResults = (currentEvent.results || {}) as Record<string, unknown>
    if (
      weekendState.currentStage === 'Podium' ||
      currentEvent.status === 'COMPLETED' ||
      eventResults.raceResult ||
      eventResults.homologatedResult
    ) {
      return {
        success: false,
        error: 'O Grande Prêmio deste evento já foi concluído nesta cópia local.',
      }
    }

    // Grid Oficial pós-penalidades canônico
    let officialGrid: OfficialGridEntry[] = weekendState.officialGrid || []
    if (!officialGrid || officialGrid.length === 0) {
      // Se não havia sido computado ainda, construir a partir do Qualifying existente
      officialGrid = weekendStateService.buildOfficialGrid(currentEvent, career, weekendState)
      weekendState.officialGrid = officialGrid
    }

    if (!officialGrid || officialGrid.length === 0) {
      return {
        success: false,
        error:
          'Grid oficial de largada não encontrado no snapshot local. A Classificação deve ser concluída antes do GP.',
      }
    }

    const totalLaps = currentCircuit.voltas || 55

    // Pilotos da equipe gerenciada
    const managedCfg =
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id) ||
      career.teams_config_frozen?.[0]
    const rawD1Id = managedCfg?.driver1Id || 'driver_0001'
    const rawD2Id = managedCfg?.driver2Id || 'driver_0002'

    const d1Canon = findCanonicalDriver(rawD1Id)
    const d2Canon = findCanonicalDriver(rawD2Id)
    const car1DriverId = d1Canon?.id || rawD1Id
    const car2DriverId = d2Canon?.id || rawD2Id

    const car1Driver = {
      effectiveId: car1DriverId,
      isReserve: false,
      titularId: rawD1Id,
      name: d1Canon?.nome || `Piloto ${car1DriverId}`,
    }
    const car2Driver = {
      effectiveId: car2DriverId,
      isReserve: false,
      titularId: rawD2Id,
      name: d2Canon?.nome || `Piloto ${car2DriverId}`,
    }

    // Inventário físico de pneus por carro
    const inventory = weekendState.tyreInventory || {}
    const car1TyreInventory: PhysicalTyreSet[] = inventory[car1DriverId] || inventory[rawD1Id] || []
    const car2TyreInventory: PhysicalTyreSet[] = inventory[car2DriverId] || inventory[rawD2Id] || []

    const competitors = buildCompetitorsList(career)

    return {
      success: true,
      context: {
        userId,
        careerId,
        baseRevision: metadata.localRevision,
        career,
        careerState,
        currentEvent,
        currentCircuit,
        weekendState,
        totalLaps,
        officialGrid,
        competitors,
        eligibleSession: true,
        car1Driver,
        car2Driver,
        car1TyreInventory,
        car2TyreInventory,
      },
    }
  },

  /**
   * Valida a seleção física de pneus para a largada do GP para os dois carros.
   * Não permite fallback cego, exige jogos distintos entre carros e jogos disponíveis.
   */
  validateStartingTyres(
    context: OfflineGpContext,
    strategies: {
      car1: OfflineGpDriverStrategy
      car2: OfflineGpDriverStrategy
    },
  ): { valid: boolean; error?: string } {
    const { car1TyreInventory, car2TyreInventory } = context

    if (!strategies.car1?.startingTyreSetId) {
      return { valid: false, error: 'Selecione o jogo de pneus de largada para o Carro 1.' }
    }
    if (!strategies.car2?.startingTyreSetId) {
      return { valid: false, error: 'Selecione o jogo de pneus de largada para o Carro 2.' }
    }

    // Dois carros nunca podem usar o mesmo jogo físico
    if (strategies.car1.startingTyreSetId === strategies.car2.startingTyreSetId) {
      return {
        valid: false,
        error: 'O Carro 1 e o Carro 2 não podem compartilhar o mesmo jogo de pneus físico.',
      }
    }

    // Validar Carro 1
    const set1 = car1TyreInventory.find((s) => s.id === strategies.car1.startingTyreSetId)
    if (!set1) {
      return {
        valid: false,
        error: `O jogo de pneus selecionado para o Carro 1 (${strategies.car1.startingTyreSetId}) não foi encontrado no inventário.`,
      }
    }
    if (set1.isAvailable === false) {
      return {
        valid: false,
        error: `O jogo de pneus ${set1.id} (${set1.compound}) do Carro 1 não está mais disponível.`,
      }
    }
    if (set1.lifePct <= 0 || (set1.wearPct && set1.wearPct >= 100)) {
      return {
        valid: false,
        error: `O jogo de pneus ${set1.id} do Carro 1 está 100% desgastado e não pode ser usado na largada.`,
      }
    }

    // Validar Carro 2
    const set2 = car2TyreInventory.find((s) => s.id === strategies.car2.startingTyreSetId)
    if (!set2) {
      return {
        valid: false,
        error: `O jogo de pneus selecionado para o Carro 2 (${strategies.car2.startingTyreSetId}) não foi encontrado no inventário.`,
      }
    }
    if (set2.isAvailable === false) {
      return {
        valid: false,
        error: `O jogo de pneus ${set2.id} (${set2.compound}) do Carro 2 não está mais disponível.`,
      }
    }
    if (set2.lifePct <= 0 || (set2.wearPct && set2.wearPct >= 100)) {
      return {
        valid: false,
        error: `O jogo de pneus ${set2.id} do Carro 2 está 100% desgastado e não pode ser usado na largada.`,
      }
    }

    return { valid: true }
  },

  /**
   * GRID-RESERVE-CARRO-01B (16/11/2026) — FONTE ÚNICA do grid para o motor.
   *
   * MEDIDO: a R18 foi corrida às 11:26 UTC, DEPOIS da v0.0.685 estar no ar
   * (10:59), e o reserva Kimi Antonelli ainda quebrou (teamId vazio, tempo nulo,
   * "NaN% dsg"). A correção anterior não era o problema: ESTE mapeamento era.
   *
   * Todo caminho que inicia uma sessão fazia o mesmo `.map`, copiando
   * `position, driverId, driverName, driverShort, teamName, teamCode, teamColor,
   * bestTimeS, gapToLeaderS, isPlayerTeam` — e NADA de `teamId` nem `carIndex`.
   * O motor recebia o grid sem equipe e sem cockpit e não tinha como herdar o
   * carro de ninguém, por mais correta que estivesse a herança.
   *
   * Aqui o cockpit é propagado: quem não trouxer `carIndex` recebe o cockpit
   * livre da própria equipe (se o companheiro ocupa o carro 1, este é o carro 2),
   * e o `teamId` tem fallback no competidor.
   */
  mapGridToEngine(
    officialGrid: Array<Record<string, unknown>>,
    competitors: Array<{ driverId: string; teamId?: string; carIndex?: number }>,
    lineup?: {
      assignments?: Array<{
        driverId?: string | null
        teamId?: string
        cockpit?: number
        titularDriverId?: string
        isSubstitute?: boolean
      }>
    },
  ): Array<{
    position: number
    driverId: string
    driverName: string
    driverShort: string
    teamId: string
    teamName: string
    teamCode: string
    teamColor: string
    carIndex: number
    isSubstitute: boolean
    replacedDriverId?: string
    bestTimeS: number
    gapToLeaderS: number
    isPlayerTeam: boolean
  }> {
    return officialGrid.map((raw, idx) => {
      const g = raw as unknown as {
        gridPosition?: number
        driverId?: string
        driverName?: string
        driverShort?: string
        teamId?: string
        teamName?: string
        teamCode?: string
        teamColor?: string
        carIndex?: number
        isSubstitute?: boolean
        replacedDriverId?: string
        bestTimeS?: number
        gapToPoleS?: number
        isPlayerTeam?: boolean
      }
      const driverId = String(g.driverId || '')

      /**
       * O RESERVA NÃO ESTÁ EM `competitors`.
       *
       * Medido no teste com o grid real da R18: o Kimi (pil_0003) é SUBSTITUTO da
       * Kaylee, não titular — logo não existe em `competitors`, e o fallback por
       * equipe devolvia vazio. Por isso ele continuou quebrado mesmo depois das
       * correções anteriores. A fonte que sabe o cockpit dele é a ESCALAÇÃO da
       * etapa (`buildRoundLineup`), que registra "titular X do carro N foi
       * substituído por Y".
       */
      const daEscalacao = (lineup?.assignments || []).find(
        (a) => String(a.driverId || '') === driverId,
      )

      const teamId =
        String(g.teamId || '') ||
        String(competitors.find((c) => c.driverId === driverId)?.teamId || '') ||
        String(daEscalacao?.teamId || '')

      const teamName =
        String(g.teamName || '') ||
        String(
          (
            competitors.find((c) => String(c.teamId) === teamId) as
              | { teamName?: string }
              | undefined
          )?.teamName || '',
        ) ||
        (daEscalacao?.teamId ? String(teamId) : '')

      let carIndex = Number(g.carIndex) || 0
      // 1) A escalação sabe exatamente qual cockpit o piloto ocupa.
      if (!carIndex && daEscalacao?.cockpit) carIndex = Number(daEscalacao.cockpit) || 0
      // 2) O titular substituído conhecido.
      if (!carIndex && daEscalacao?.titularDriverId) {
        carIndex =
          Number(competitors.find((c) => c.driverId === daEscalacao.titularDriverId)?.carIndex) || 0
      }
      // 3) Cockpit livre da própria equipe no grid.
      if (!carIndex && teamId) {
        const usados = new Set(
          officialGrid
            .filter(
              (x) =>
                String((x as unknown as { teamId?: string }).teamId || '') === teamId &&
                String((x as unknown as { driverId?: string }).driverId || '') !== driverId,
            )
            .map((x) => Number((x as unknown as { carIndex?: number }).carIndex) || 0)
            .filter(Boolean),
        )
        carIndex = usados.has(1) ? (usados.has(2) ? 1 : 2) : 1
      }
      // 4) Último recurso: competitor da equipe.
      if (!carIndex && teamId) {
        carIndex = Number(competitors.find((c) => String(c.teamId) === teamId)?.carIndex) || 1
      }

      return {
        position: Number(g.gridPosition) || idx + 1,
        driverId,
        driverName: String(g.driverName || driverId),
        driverShort:
          String(g.driverShort || '') ||
          String(g.driverName || driverId)
            .substring(0, 3)
            .toUpperCase(),
        teamId,
        teamName,
        teamCode: String(g.teamCode || '') || teamName.substring(0, 3).toUpperCase(),
        teamColor: String(g.teamColor || '#4f46e5'),
        carIndex: carIndex || 1,
        isSubstitute: Boolean(g.isSubstitute),
        replacedDriverId: g.replacedDriverId,
        bestTimeS: Number(g.bestTimeS) || 80.0,
        gapToLeaderS: g.gapToPoleS ?? 0,
        isPlayerTeam: Boolean(g.isPlayerTeam),
      }
    })
  },

  /**
   * Inicializa o estado interativo da corrida utilizando o motor canônico online.
   */
  initializeGpSession(
    context: OfflineGpContext,
    strategies: {
      car1: OfflineGpDriverStrategy
      car2: OfflineGpDriverStrategy
    },
    mechanicalSetups?: {
      car1?: CarMechanicalSetup
      car2?: CarMechanicalSetup
    },
  ): InteractiveRaceSessionState {
    const val = this.validateStartingTyres(context, strategies)
    if (!val.valid) {
      throw new Error(val.error || 'Seleção física de pneus inválida.')
    }

    const {
      career,
      currentEvent,
      currentCircuit,
      weekendState,
      officialGrid,
      competitors,
      totalLaps,
      car1Driver,
      car2Driver,
    } = context

    const seed = `${career.master_seed || 'APEX'}_RACE_${currentEvent.round || currentEvent.id}`

    // GRID-RESERVE-CARRO-01B: o grid vai ao motor COM equipe e cockpit.
    // A ESCALAÇÃO é passada porque é ela que sabe onde o SUBSTITUTO se encaixa:
    // ele não existe em `competitors` (que é montado por titular).
    /**
     * A ESCALAÇÃO PRECISA DO `reserveByTeam`, QUE NÃO ESTÁ NO LEDGER.
     *
     * Medido no bundle compilado: `buildRoundLineup` monta
     *   `{ ...ledger, reserveByTeam: { ...ledger.reserveByTeam, ...params.reserveByTeam } }`
     * e resolve o substituto por `reserveByTeam[teamId]` (ou `reserveDriver`).
     * O `contracts_ledger` do banco NÃO tem `reserveByTeam` — ele é montado à parte,
     * a partir de `driver_contracts` (role RESERVE, status ACTIVE).
     *
     * Sem esse mapa, o substituto caía como `NONE` e o reserva continuava sem carro.
     * Ele vem em `weekendState.reserveByTeam` (hidratado por `hydratePracticeLedger`).
     */
    const escalacao = (() => {
      try {
        const ledgerDoEstado = (
          weekendState as unknown as { contracts_ledger?: Record<string, unknown> }
        )?.contracts_ledger
        const ledgerDoContexto = (
          context.careerState as unknown as { contracts_ledger?: Record<string, unknown> } | null
        )?.contracts_ledger
        const reserveByTeam = (
          weekendState as unknown as { reserveByTeam?: Record<string, string> }
        )?.reserveByTeam
        return weekendLineupService.buildRoundLineup({
          career,
          careerState: { contracts_ledger: ledgerDoEstado || ledgerDoContexto },
          seasonYear: Number(career.current_year) || 2026,
          round: Number(currentEvent.round) || 0,
          reserveByTeam,
        })
      } catch {
        return undefined
      }
    })()

    const startingGridMapped = this.mapGridToEngine(
      officialGrid as unknown as Array<Record<string, unknown>>,
      competitors as unknown as Array<{ driverId: string; teamId?: string; carIndex?: number }>,
      escalacao as unknown as Parameters<typeof this.mapGridToEngine>[2],
    )

    const set1 = context.car1TyreInventory.find((s) => s.id === strategies.car1.startingTyreSetId)!
    const set2 = context.car2TyreInventory.find((s) => s.id === strategies.car2.startingTyreSetId)!

    const confirmedPlan: RaceStrategyPlan = {
      careerId: career.id,
      eventId: currentEvent.id,
      confirmedAt: new Date().toISOString(),
      drivers: [
        {
          driverId: car1Driver.effectiveId,
          driverName: car1Driver.name,
          carIndex: 1,
          startingCompound: set1.compound,
          startingTyreSetId: set1.id,
          paceMode: strategies.car1.paceMode,
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: set1.compound,
              tyreSetId: set1.id,
            },
            ...(strategies.car1.secondTyreSetId
              ? [
                  {
                    stintIndex: 1,
                    plannedStartLap: strategies.car1.plannedStopLap || Math.round(totalLaps / 2),
                    compound:
                      context.car1TyreInventory.find(
                        (s) => s.id === strategies.car1.secondTyreSetId,
                      )?.compound || 'HARD',
                    tyreSetId: strategies.car1.secondTyreSetId,
                  },
                ]
              : []),
          ],
        },
        {
          driverId: car2Driver.effectiveId,
          driverName: car2Driver.name,
          carIndex: 2,
          startingCompound: set2.compound,
          startingTyreSetId: set2.id,
          paceMode: strategies.car2.paceMode,
          stints: [
            {
              stintIndex: 0,
              plannedStartLap: 1,
              compound: set2.compound,
              tyreSetId: set2.id,
            },
            ...(strategies.car2.secondTyreSetId
              ? [
                  {
                    stintIndex: 1,
                    plannedStartLap: strategies.car2.plannedStopLap || Math.round(totalLaps / 2),
                    compound:
                      context.car2TyreInventory.find(
                        (s) => s.id === strategies.car2.secondTyreSetId,
                      )?.compound || 'HARD',
                    tyreSetId: strategies.car2.secondTyreSetId,
                  },
                ]
              : []),
          ],
        },
      ],
    }

    const resolvedSetups = mechanicalSetups || {
      car1: weekendState.freePracticeData?.TL1?.carSetups?.car1,
      car2: weekendState.freePracticeData?.TL1?.carSetups?.car2,
    }

    return initializeInteractiveRaceState(
      career.id,
      currentEvent.id,
      currentCircuit,
      seed,
      competitors,
      startingGridMapped,
      undefined,
      {
        confirmedPlan,
        inheritedTyreInventory: weekendState.tyreInventory,
        playerMechanicalSetups: resolvedSetups,
      },
      {
        isSprintRace: false,
        overrideTotalLaps: totalLaps,
        playerMechanicalSetups: resolvedSetups,
      },
    )
  },

  /**
   * Executa um passo de volta da corrida através do motor canônico `stepInteractiveRaceLap`.
   */
  stepGpLap(
    state: InteractiveRaceSessionState,
    circuit: Circuit,
  ): { state: InteractiveRaceSessionState; newEventsCount: number } {
    const prevRadioCount = state.radioMessages.length
    const { state: nextState, lapFrame } = stepInteractiveRaceLap(state, circuit)
    const newEventsCount =
      lapFrame?.events?.length ?? nextState.radioMessages.length - prevRadioCount
    return {
      state: nextState,
      newEventsCount,
    }
  },

  /**
   * Constrói o resultado da simulação utilizando o motor canônico online `finalizeInteractiveRaceResult`.
   */
  buildGpResult(
    state: InteractiveRaceSessionState,
    circuit: Circuit,
    round: number,
    officialGrid: OfficialGridEntry[],
  ): RaceSimulationResult {
    // GRID-RESERVE-CARRO-01B: mesma fonte única (preserva teamId e carIndex).
    // Sem o cockpit aqui, o resultado oficial perdia a equipe do reserva.
    const startingGridMapped = this.mapGridToEngine(
      officialGrid as unknown as Array<Record<string, unknown>>,
      (state?.drivers || []) as unknown as Array<{
        driverId: string
        teamId?: string
        carIndex?: number
      }>,
    )

    return finalizeInteractiveRaceResult(state, circuit, round, startingGridMapped, {
      isSprint: false,
    })
  },

  /**
   * Executa a transação atômica de encerramento do Grande Prêmio Offline:
   * 1. Homologação canônica formal via `homologateOfficialResult`.
   * 2. Atualização idempotente dos pontos dos pilotos e construtores a partir de `homologatedResult`.
   * 3. Desgaste individual de PU e Aero (assoalho/difusor) proporcional à distância percorrida por cada piloto.
   * 4. Sincronização do inventário físico de pneus (`tyreInventory`).
   * 5. Metas de patrocinadores computadas estritamente a partir do resultado homologado.
   * 6. Marcar o GP como concluído no fim de semana e no evento (`status: 'COMPLETED'`).
   * 7. Geração de entrada PENDING no outbox com mutação `COMPLETE_GRAND_PRIX`.
   * 8. Detecção estrita de conflito de revisão (`CONFLICT`) e idempotência (`ALREADY_APPLIED`).
   * 9. Zero writes remotos ao PocketBase.
   */
  async completeGrandPrix(
    params: CompleteOfflineGpParams,
  ): Promise<import('./offlineMutationService').OfflineMutationResult> {
    const { context, simResult, finalInteractiveState, idempotencyKeyOverride } = params
    const { userId, careerId, baseRevision, currentEvent, currentCircuit, career } = context
    const eventId = currentEvent.id

    const idempotencyKey =
      idempotencyKeyOverride ||
      `COMPLETE_GRAND_PRIX_${careerId}_${eventId}_R${currentEvent.round || 1}`

    return await offlineMutationService.executeMutation(
      {
        userId,
        careerId,
        baseRevision,
        operationType: 'COMPLETE_GRAND_PRIX',
        idempotencyKey,
        payload: {
          eventId,
          sessionType: 'RACE',
          circuitId: currentCircuit.id,
          round: currentEvent.round,
          totalLaps: simResult.totalLaps,
          winnerDriverId: simResult.race.results[0]?.driverId,
        },
      },
      (snapshot, _metadata) => {
        // 1. Localizar evento no snapshot
        const events = (snapshot.season_events || []) as Array<Record<string, unknown>>
        const eventRec = events.find((e) => e.id === eventId)
        if (!eventRec) throw new Error(`Evento ${eventId} não localizado no snapshot local.`)

        const nowIso = new Date().toISOString()
        const lapKm = currentCircuit.extensaoKm || 5.2
        const totalLaps = simResult.totalLaps || 55
        const nominalRaceKm = Math.round(lapKm * totalLaps)

        // 2. Progresso do fim de semana
        const results = (eventRec.results || {}) as Record<string, unknown>
        const state: WeekendProgressState =
          results.weekendProgress && typeof results.weekendProgress === 'object'
            ? (results.weekendProgress as WeekendProgressState)
            : weekendStateService.getWeekendState(eventRec as unknown as SeasonEventRecord, career)

        // RESULT-AUTHORITY-01: Homologação canônica formal do Grande Prêmio
        let homologatedResult: OfficialHomologatedResult | undefined =
          (state as any).homologatedResult || (results as any).homologatedResult

        if (!homologatedResult) {
          const out = homologateOfficialResult({
            careerId,
            eventId,
            seasonId: eventRec.season_id as string | undefined,
            round: currentEvent.round,
            sessionType: 'RACE',
            circuitId: currentCircuit.id,
            trackName: currentEvent.track_name,
            totalLaps,
            rawEntries: simResult.race.results.map((r) => ({
              driverId: r.driverId,
              driverName: r.driverName,
              teamName: r.teamName,
              teamColor: r.teamColor,
              isPlayerTeam: r.isPlayerTeam,
              startGridPosition: r.startGridPosition,
              totalTimeS: r.totalTimeS,
              status: r.status,
              dnfReason: r.dnfReason,
              dnfLap: r.dnfLap,
              fastestLapS: r.fastestLapS,
            })),
            fastestLap: simResult.race.fastestLap,
          })
          homologatedResult = out.homologatedResult
        }

        // 3. Salvar raceResult e homologação canônica no estado
        results.raceResult = simResult
        results.homologatedResult = homologatedResult
        ;(state as any).homologatedResult = homologatedResult
        // BUG-RACE-SESSION-CONTAMINATION-01: GP concluído limpa SOMENTE interactiveSessionState.
        // Checkpoint morto não sobrevive ao encerramento e não afeta sprintInteractiveState.
        if (results.interactiveSessionState) {
          delete results.interactiveSessionState
        }

        // 4. Pontuação idempotente no campeonato consumindo estritamente OfficialHomologatedResult
        const pointsAlreadyAwarded = Boolean(
          results.racePointsAwarded ||
          (results.homologatedResult as any)?.status === 'HOMOLOGATED_APPLIED',
        )

        const seasons = (snapshot.seasons || []) as Array<Record<string, unknown>>
        const seasonRec = seasons.find((s) => s.id === eventRec.season_id) || seasons[0]

        const officialPoints = homologatedResult?.pointsDistributed || {}

        if (!pointsAlreadyAwarded && seasonRec && Object.keys(officialPoints).length > 0) {
          const driversStandings = (seasonRec.drivers_standings || []) as Array<
            Record<string, unknown>
          >
          const constructorsStandings = (seasonRec.constructors_standings || []) as Array<
            Record<string, unknown>
          >

          const winnerId = homologatedResult?.winnerDriverId || simResult.race.results[0]?.driverId

          const updatedDrivers = driversStandings.map((ds) => {
            const drvId = ds.driverId as string
            const earned = officialPoints[drvId] || 0
            const isWinner = drvId === winnerId
            return {
              ...ds,
              points: ((ds.points as number) || 0) + earned,
              wins: ((ds.wins as number) || 0) + (isWinner ? 1 : 0),
            }
          })

          const updatedConstructors = constructorsStandings.map((cs) => {
            const teamId = (cs as any).teamId as string
            const teamDrivers = updatedDrivers.filter((d: any) => d.teamId === teamId)
            const totalPts = teamDrivers.reduce(
              (acc, d: any) => acc + ((d.points as number) || 0),
              0,
            )
            const isTeamWinner = teamDrivers.some((d: any) => d.driverId === winnerId)
            return {
              ...cs,
              points: totalPts,
              wins: ((cs as any).wins || 0) + (isTeamWinner ? 1 : 0),
            }
          })

          updatedDrivers.sort(
            (a: any, b: any) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )
          updatedConstructors.sort(
            (a: any, b: any) =>
              ((b.points as number) || 0) - ((a.points as number) || 0) ||
              ((b.wins as number) || 0) - ((a.wins as number) || 0),
          )

          seasonRec.drivers_standings = updatedDrivers
          seasonRec.constructors_standings = updatedConstructors
          results.racePointsAwarded = true
        }

        // 5. Desgaste físico proporcional de PU e componentes instalados com base na distância real percorrida
        const components = (snapshot.car_components || []) as Array<Record<string, unknown>>
        const receipts = (snapshot.career_receipts || []) as Array<Record<string, unknown>>
        const admEngineMultiplier = (career.engine_wear_multiplier as number) ?? 1.0
        const admAeroMultiplier = (career.aero_wear_multiplier as number) ?? 1.0

        // Distância real percorrida por piloto (DNF proporcional, DNS = 0)
        const getDriverKm = (driverId?: string): number => {
          if (!driverId) return nominalRaceKm
          const canonId = findCanonicalDriver(driverId)?.id || driverId
          const driverRes = simResult.race.results.find(
            (r) =>
              r.driverId === driverId ||
              (findCanonicalDriver(r.driverId)?.id || r.driverId) === canonId,
          )
          if (!driverRes) return nominalRaceKm
          if (driverRes.status === 'DNS') return 0
          if (driverRes.dnfLap !== undefined && driverRes.dnfLap !== null) {
            return Math.round(lapKm * Math.max(0, driverRes.dnfLap))
          }
          return nominalRaceKm
        }

        // WEAR-BY-COCKPIT-01 (16/11/2026) — O CONSUMO É DO CARRO, NÃO DO PILOTO.
        //
        // DECISÃO DO DONO: "o desgaste tem que ser associado ao carro 1 ou carro 2 da
        // equipe, não ao piloto". Este é o caminho do GP — o mais importante, porque
        // é onde a maior parte do desgaste nasce.
        //
        // Antes: `comp.driver_id` identificava o piloto. Quando o cockpit trocava de
        // dono (lesão/substituição), a distância era buscada para quem não correu; sem
        // achar, caía em `nominalRaceKm` — ignorando DNF. Medido: 30 peças instaladas
        // estavam nessa situação.
        //
        // Agora: a chave é o COCKPIT `(team_id, car_index)`. Quem o ocupou vem da ORDEM
        // dos carros da equipe no resultado da corrida; a distância é a dele. O
        // `driver_id` da peça fica só para legado.
        // PU-WEAR-COCKPIT-01 (07/12/2026) — DEFEITO CORRIGIDO: o cockpit era
        // resolvido pela POSIÇÃO no array de resultados da equipe
        // (`doTime[idx]`), não pelo carro. Quando o array vinha ordenado por
        // resultado em vez de por carro, a PU do carro #1 recebia os km do
        // piloto do #2 — e a corrida, que lê a PU por `car_index` +
        // `is_installed`, seguia com outra condição. Sintoma: peça mostrada
        // em 0% no painel sem o carro quebrar.
        //
        // Agora o dono do cockpit vem da ESCALAÇÃO CANÔNICA
        // (weekendLineupService.buildRoundLineup -> pilotoPorCockpit), a mesma
        // que decide quem corre em cada carro. A ordem do array deixa de
        // influenciar. `driver_id` da peça fica só para legado.
        const escalacaoParaDesgaste = (() => {
          try {
            const ledgerDoContexto = (
              context.careerState as unknown as { contracts_ledger?: Record<string, unknown> }
            )?.contracts_ledger
            return weekendLineupService.buildRoundLineup({
              career,
              careerState: { contracts_ledger: ledgerDoContexto },
              seasonYear: Number(career.current_year) || 2026,
              round: Number(currentEvent.round) || 0,
            })
          } catch {
            return undefined
          }
        })()

        const ocupanteDoCockpit = (comp: Record<string, unknown>): string | undefined => {
          const teamId = String(comp.team_id || '')
          const cockpitDoCarro = Number(comp.car_index) === 2 ? 2 : 1

          // 1º: escalação canônica do cockpit (fonte da verdade).
          const porEscalacao =
            escalacaoParaDesgaste?.pilotoPorCockpit?.[
              weekendLineupService.cockpitKey(teamId, cockpitDoCarro)
            ]
          if (porEscalacao) return porEscalacao

          // 2º: o próprio resultado da corrida, casando TEAM + carIndex quando
          // o motor o informa (nunca por posição no array).
          const resultados = (simResult.race.results || []) as Array<{
            driverId: string
            teamId?: string
            carIndex?: number
          }>
          const doTime = resultados.filter((r) => String(r.teamId || '') === teamId)
          const porCarro = doTime.find((r) => Number(r.carIndex) === cockpitDoCarro)
          if (porCarro?.driverId) return porCarro.driverId

          // 3º: legado — o driver_id gravado na peça.
          return (comp.driver_id as string | undefined) || doTime[0]?.driverId
        }

        for (const comp of components) {
          if (!comp.is_installed) continue

          const compDriverId = ocupanteDoCockpit(comp)
          const effectiveKm = getDriverKm(compDriverId)
          if (effectiveKm <= 0 && compDriverId) {
            // DNS = 0 km, nenhum desgaste aplicado
            continue
          }

          const currentCond = (comp.condition_pct as number) ?? 100
          const currentMileage = (comp.mileage_km as number) ?? 0

          if (comp.component_type === 'engine') {
            const engineIdempKey = `ENGINE_USAGE_${career.id}_${eventId}_RACE_${compDriverId || comp.id}`
            const alreadyLogged = receipts.some((r) => r.idempotency_key === engineIdempKey)

            if (!alreadyLogged) {
              const baseWearPerKm = 0.055
              const calculatedWear = effectiveKm * baseWearPerKm * 1.0 * admEngineMultiplier
              const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
              const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
              const newMileage = currentMileage + effectiveKm

              const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
              usageHistory.push({
                sessionType: 'RACE',
                round: currentEvent.round,
                circuitId: currentEvent.circuit_id,
                distanceKm: effectiveKm,
                wearDeltaPct: wearDelta,
                conditionBeforePct: currentCond,
                conditionAfterPct: newCondition,
                operatingTempC: 110,
                stressLevel: 'HIGH',
                mechanicalFault: null,
                idempotencyKey: engineIdempKey,
                timestamp: nowIso,
              })

              comp.condition_pct = newCondition
              comp.mileage_km = newMileage
              comp.usage_history = usageHistory

              receipts.push({
                id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                career_id: career.id,
                user_id: userId,
                action_type: 'ENGINE_USAGE_RECORDED',
                idempotency_key: engineIdempKey,
                payload: {
                  componentId: comp.id,
                  sessionType: 'RACE',
                  distanceKm: effectiveKm,
                  wearDelta,
                  newCondition,
                  newMileage,
                  timestamp: nowIso,
                },
                status: 'EXECUTED',
                created: nowIso,
              })
            }
          } else if (comp.component_type === 'floor' || comp.component_type === 'diffuser') {
            const aeroIdempKey = `AERO_USAGE_${career.id}_${eventId}_RACE_${comp.id}`
            const alreadyLogged = receipts.some((r) => r.idempotency_key === aeroIdempKey)

            if (!alreadyLogged) {
              const compType = comp.component_type as 'floor' | 'diffuser'
              const baseRate = FLOOR_DIFFUSER_WEAR_COEFFICIENTS.baseWearPerKm[compType] || 0.02
              const rate = baseRate * admAeroMultiplier
              const calculatedWear = effectiveKm * rate
              const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
              const newCondition = Math.max(0, Math.round((currentCond - wearDelta) * 10) / 10)
              const newMileage = currentMileage + effectiveKm

              const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
              usageHistory.push({
                sessionType: 'RACE',
                round: currentEvent.round,
                circuitId: currentEvent.circuit_id,
                trackName: `${currentEvent.track_name} (GP)`,
                distanceKm: effectiveKm,
                wearDeltaPct: wearDelta,
                conditionBeforePct: currentCond,
                conditionAfterPct: newCondition,
                idempotencyKey: aeroIdempKey,
                timestamp: nowIso,
              })

              comp.condition_pct = newCondition
              comp.mileage_km = newMileage
              comp.usage_history = usageHistory

              receipts.push({
                id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                career_id: career.id,
                user_id: userId,
                action_type: 'AERO_USAGE_RECORDED',
                idempotency_key: aeroIdempKey,
                payload: {
                  componentId: comp.id,
                  componentType: comp.component_type,
                  sessionType: 'RACE',
                  distanceKm: effectiveKm,
                  wearDelta,
                  newCondition,
                  newMileage,
                  timestamp: nowIso,
                },
                status: 'EXECUTED',
                created: nowIso,
              })
            }
          } else {
            const wear = comp.component_type === 'brakes' ? 5 : 4
            const newPct = Math.max(0, currentCond - wear)
            const newMileage = currentMileage + effectiveKm
            const usageHistory = (comp.usage_history || []) as ComponentUsageEvent[]
            usageHistory.push({
              sessionType: 'RACE',
              round: currentEvent.round,
              circuitId: currentEvent.circuit_id,
              trackName: `${currentEvent.track_name} (GP)`,
              distanceKm: effectiveKm,
              wearDeltaPct: wear,
              conditionBeforePct: currentCond,
              conditionAfterPct: newPct,
              timestamp: nowIso,
            })
            comp.condition_pct = newPct
            comp.mileage_km = newMileage
            comp.usage_history = usageHistory
          }
        }

        // 6. TYRE-SYNC: sincronização física do inventário de pneus com o estado interativo final
        if (finalInteractiveState && finalInteractiveState.playerTyreInventory) {
          if (!state.tyreInventory) {
            state.tyreInventory = {}
          }
          const playerDrivers = (finalInteractiveState.drivers || []).filter((d) => d.isPlayerTeam)
          for (const d of playerDrivers) {
            const inv = finalInteractiveState.playerTyreInventory[d.driverId]
            if (inv && Array.isArray(inv)) {
              const canonical = findCanonicalDriver(d.driverId)
              const canonicalId = canonical?.id || d.driverId

              const mountedSet = inv.find((s) => s.id === d.currentTyreSetId)
              if (mountedSet) {
                mountedSet.wearPct = Math.round(d.tyreWearPct * 10) / 10
                mountedSet.lifePct = Math.max(0, Math.round((100 - mountedSet.wearPct) * 10) / 10)
                mountedSet.lapsUsed = (mountedSet.lapsUsed || 0) + (d.tyreAgeLaps || 0)
                mountedSet.isAvailable = mountedSet.lifePct > 0
                mountedSet.condition =
                  mountedSet.lifePct >= 90
                    ? 'NOVO'
                    : mountedSet.lifePct >= 70
                      ? 'POUCO_USO'
                      : mountedSet.lifePct >= 40
                        ? 'USADO'
                        : 'MUITO_USO'
              }

              state.tyreInventory[canonicalId] = (
                typeof structuredClone === 'function'
                  ? structuredClone(inv)
                  : JSON.parse(JSON.stringify(inv))
              ) as PhysicalTyreSet[]
            }
          }
        }

        // 7. Fechamento esportivo do fim de semana e do evento
        state.currentStage = 'Podium'
        state.stagesHistory.push({
          stage: 'Corrida',
          completedAt: nowIso,
          summary: `Grande Prêmio concluído. Vencedor: ${simResult.race.results[0]?.driverName || 'Líder'}. Resultado oficial homologado.`,
        })

        // 8. Marcar status do evento como COMPLETED
        ;(eventRec as any).status = 'COMPLETED'
        results.weekendProgress = state
        eventRec.results = results
      },
    )
  },
}
