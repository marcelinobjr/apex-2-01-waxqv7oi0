import pb from '@/lib/pocketbase/client'
// RATE-LIMIT-RESILIENCE-01: o bootstrap da carreira cria >180 peças em sequência e batia
// no limite de requisições (429). Cada 429 derrubava uma peça em silêncio e a carreira
// nascia incompleta. `comRetry` repete a criação quando a falha é transitória.
import { comRetry } from '@/lib/pbRetry'
import { engineWearConfigService } from '@/services/engineWearConfigService'
// CONTRACT-SLOT-EXCLUSIVE-01: vaga é exclusiva — contratar demite o anterior.
import { contractSlotService } from '@/services/contractSlotService'
import { circuits, activeCircuits, teams, drivers, structures, type Circuit } from '@/data/game'
import {
  calculateAeroComponentLapPenalty,
  getCircuitAeroSensitivity,
  getTeamAeroFactor,
} from './aeroWearPerformanceService'
import { rdService, facilitiesService } from '@/services/rdService'
// SAVE-PERF-02 (11/11/2026): buildRaceReplay/toPersistedReplay saíram do
// caminho de salvamento — o replay não é mais gravado em results.
import {
  careerService,
  CareerRecord,
  CareerStateRecord,
  type CareerReceiptRecord,
  validateFinancialOperation,
} from './career'
export type { CareerReceiptRecord } from './career'
import { authorizeFinancialExpense } from './financialSpendingService'
import { buildClosingContext, decidirFechamento } from './closingContext'
// P0-IDEMPOTENCIA-RECEIPTS-02: criação de recibos com resolução de conflito de
// chave única (re-simulação de rodada já fechada não pode virar tempestade de 400)
import {
  criarReciboIdempotente,
  criarNoticiaIdempotente,
} from '@/services/careerReceiptIdempotency'
import {
  ECONOMY_COMPONENT_COSTS,
  COMPONENT_EXPENSE_ACTION_TYPES,
} from '@/config/economyComponentCosts'
import { aiSolvencyService, authorizeAndDebitAiExpense } from './aiSolvencyService'
// E3-B2-B: gatilho do ciclo industrial no encerramento oficial dos GPs.
// Fire-and-forget: nunca lança, nunca altera o resultado esportivo homologado.
import { triggerIndustrialCycleAfterOfficialClose } from './industrialCycleTrigger'

export interface SeasonRecord {
  id: string
  career_id: string
  user_id: string
  year: number
  status: 'IN_PROGRESS' | 'COMPLETED'
  current_round: number
  total_rounds: number
  drivers_standings: DriverStanding[]
  constructors_standings: ConstructorStanding[]
  created: string
  updated: string
}

export interface DriverStanding {
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  points: number
  wins: number
  podiums: number
  /**
   * DEAD-HEAT-02 (20/11/2026) — ART. 7.2 DA FIA.
   *
   * Quantas vezes o piloto terminou em 1º, 2º, 3º... nesta temporada, indexado por
   * posição (índice 0 = vitórias, 1 = segundos lugares, 2 = terceiros...).
   *
   * É o que permite desempatar corretamente: com pontos iguais, vence quem tem mais
   * primeiros lugares; se igual, mais segundos; e assim por diante. Antes só havia
   * `wins`, então dois pilotos com os mesmos pontos e as mesmas vitórias ficavam na
   * ordem em que apareceram nos eventos — o que não é critério, é acaso.
   */
  finishCounts?: number[]
}

export interface ConstructorStanding {
  teamId: string
  teamName: string
  teamCode: string
  points: number
  wins: number
  podiums: number
  /** DEAD-HEAT-02: contagem por posição de chegada (índice 0 = 1º lugar). */
  finishCounts?: number[]
}

/**
 * RACE-HOMOLOG-RECOVERY-01: season_events.status é texto livre no schema (sem
 * enum no PocketBase). O fechamento do fim de semana pode gravar RECOVERABLE
 * quando a corrida concluiu mas a homologação não consolidou — e o hub de fim
 * de semana bloqueia a re-inicialização sobre esse estado. Manter a união aqui
 * para que comparações com 'RECOVERABLE' sejam válidas em todo o projeto.
 */
export type SeasonEventStatus = 'SCHEDULED' | 'COMPLETED' | 'RECOVERABLE'

export interface SeasonEventRecord {
  id: string
  career_id: string
  season_id: string
  user_id: string
  round: number
  circuit_id: string
  track_name: string
  country_code: string
  status: SeasonEventStatus
  results?: EventResultPayload
  weather?: {
    condition: 'SECO' | 'CHUVA_LEVE' | 'CHUVA_FORTE' | 'NUBLADO'
    airTempC: number
    trackTempC: number
  }
  weekend_format?: 'CONVENTIONAL' | 'SPRINT'
  sessions_planned?: import('./calendarService').SessionContractMeta[]
  // E3-B2-B-R1: instante oficial do encerramento (relógio do SERVIDOR, gravado
  // no mesmo update do fechamento homologado). Evidência temporal canônica do
  // ciclo industrial; vazio em eventos ainda não encerrados oficialmente.
  official_closed_at?: string
  created: string
  updated: string
}

export interface EventResultPayload {
  raceWinnerDriverId: string
  fastestLapDriverId: string
  podiumDriverIds: string[]
  pointsDistributed: Record<string, number>
  qualifyingResults?: Array<{
    position: number
    driverId: string
    driverName: string
    teamName: string
    bestTimeS: number
    gapToLeaderS: number
  }>
  raceResults?: Array<{
    position: number
    driverId: string
    driverName: string
    teamName: string
    totalTimeS: number
    gapToWinnerS: number
    status: 'FINISHED' | 'DNF_MECHANICAL' | 'DNF_COLLISION' | 'DNS'
    dnfReason?: string
    dnfLap?: number
    points: number
    pitStopsCount: number
  }>
  fastestLapDetails?: {
    driverId: string
    driverName: string
    teamName: string
    lap: number
    timeS: number
  }
  // RACE-LIVE-01: replay determinístico (frames volta a volta + rádio) persistido
  replay?: import('./raceReplay').PersistedReplay
  // Cenário canônico materializado da sessão (preparação do jogador + simulação vinculada)
  sessionScenario?: {
    setups: {
      car1: import('./raceEngine').CarSetupConfig
      car2: import('./raceEngine').CarSetupConfig
    }
    simResult: import('./raceEngine').RaceSimulationResult
    materializedAt: string
  }
  // RACE-LIVE-02A: Estado da sessão interativa (passo a passo + ordens ao vivo)
  interactiveSessionState?: import('./raceInteractiveModel').InteractiveRaceSessionState
  // RACE-STRATEGY-01: Estratégia pré-corrida confirmada (consumida pelo Race Engine)
  strategyPlan?: import('./raceInteractiveModel').RaceStrategyPlan
  strategyConfirmedAt?: string
  pendingDriverDecision?: import('./raceInteractiveModel').PendingPlayerDecision
  // RESULT-AUTHORITY-01: Resultado canônico homologado da sessão
  homologatedResult?: import('./resultAuthorityService').OfficialHomologatedResult
  // WEEKEND-STATE: Estado detalhado do fim de semana persistido na sessão
  weekendProgress?: import('./weekendModel').WeekendProgressState | Record<string, unknown>
}

export type ComponentType =
  | 'front_wing'
  | 'rear_wing'
  | 'floor'
  | 'diffuser'
  | 'sidepods'
  | 'suspension'
  | 'brakes'
  | 'gearbox'
  | 'engine'

export type ComponentOperationalStatus =
  | 'ACTIVE_INSTALLED'
  | 'AVAILABLE_BENCH'
  | 'MAINTENANCE'
  | 'RETIRED'

export interface ComponentUsageEvent {
  eventId?: string
  sessionType: 'FP' | 'QUALIFYING' | 'SPRINT' | 'RACE' | 'TEST'
  round?: number
  circuitId?: string
  trackName?: string
  distanceKm: number
  wearDeltaPct: number
  conditionBeforePct: number
  conditionAfterPct: number
  operatingTempC?: number
  stressLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME' | 'BALANCED'
  mechanicalFault?: string | null
  idempotencyKey?: string
  timestamp: string
}

export interface ComponentInstallationEvent {
  car_index: number
  action:
    | 'INITIAL_INSTALL'
    | 'BENCH_ALLOCATION'
    | 'INSTALLED_TO_CAR'
    | 'REMOVED_TO_BENCH'
    | 'REPAIRED'
  previousUnitId?: string
  timestamp: string
  reason?: string
}

export interface CarComponentRecord {
  id: string
  career_id: string
  user_id: string
  team_id: string
  car_index: number
  component_type: ComponentType
  component_name: string
  level: number
  condition_pct: number
  engine_unit_number?: number
  physical_serial?: string
  season_year?: number
  driver_id?: string
  manufacturer_id?: string
  status?: ComponentOperationalStatus
  mileage_km?: number
  penalty_incurred?: boolean
  usage_history?: ComponentUsageEvent[]
  installation_history?: ComponentInstallationEvent[]
  is_installed?: boolean
  created: string
  updated: string
}

export interface EngineSubstitutionResult {
  uninstalledUnit: CarComponentRecord | null
  installedUnit: CarComponentRecord
  penaltyEvent: {
    incurred: boolean
    unitNumber: number
    driverId?: string
    rulesetVersion: string
    sanctionPending: boolean
    sanctionDescription: string
    gridPenaltyPositions: number
    receiptId?: string
  } | null
}

export interface EngineWearSimulationInput {
  careerId: string
  componentId: string
  sessionType: 'FP' | 'QUALIFYING' | 'SPRINT' | 'RACE' | 'TEST'
  distanceKm: number
  stressLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME' | 'BALANCED'
  operatingTempC?: number
  circuitId?: string
  round?: number
  idempotencyKey: string
}

/**
 * CAR-COMPONENTS-01C1: Coeficientes centralizados e ajustáveis de desgaste de Assoalho e Difusor.
 * - Desgaste base por km de corrida
 * - Assoalho: 0.022%/km (~6.7% por GP convencional de ~305km; ~2.2% por Sprint de ~100km)
 * - Difusor: 0.020%/km (~6.1% por GP convencional de ~305km; ~2.0% por Sprint de ~100km)
 * - Durabilidade média: ~15 GPs em condições nominais (~4.500 km a 5.000 km)
 */
export const FLOOR_DIFFUSER_WEAR_COEFFICIENTS = {
  baseWearPerKm: {
    floor: 0.022,
    diffuser: 0.02,
  },
} as const

export interface FloorDiffuserWearSimulationInput {
  careerId: string
  componentId: string
  sessionType: 'FP' | 'QUALIFYING' | 'SPRINT' | 'RACE'
  distanceKm: number
  circuitId?: string
  round?: number
  trackName?: string
  idempotencyKey: string
}

export interface AiAeroSubstitutionEvent {
  teamId: string
  carIndex: 1 | 2
  componentType: 'floor' | 'diffuser'
  uninstalledId?: string
  uninstalledSerial?: string
  installedId: string
  installedSerial?: string
  conditionBefore: number
  conditionAfter: number
  conditionGainPct: number
  estimatedGainS: number
  receiptIdempotencyKey: string
}

export interface AiAeroManagementResult {
  evaluatedTeamsCount: number
  evaluatedCarsCount: number
  swappedCount: number
  substitutions: AiAeroSubstitutionEvent[]
}

export interface RDProjectRecord {
  id: string
  career_id: string
  user_id: string
  name: string
  category: 'aero' | 'chassis' | 'powertrain' | 'reliability'
  cost: number
  duration_rounds: number
  rounds_remaining: number
  status: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED'
  outcome_quality?: 'EXCELLENT' | 'NORMAL' | 'POOR'
  attribute_boost?: Record<string, number>
  created: string
  updated: string
}

export const teamManagementService = {
  /**
   * LOAD-PAYLOAD-01 (29/12/2026) — A LISTA CANÔNICA DA TEMPORADA, SEM O PESO MORTO.
   *
   * PEDIDO DO DONO: "o jogo está demorando para salvar e carregar, revisa isto".
   *
   * MEDIDO nos logs de produção e contra a API: o servidor responde em 40–100 ms;
   * o tempo está no TAMANHO. `getFullList()` sem projeção devolvia **3.202 KB**
   * para os 24 eventos da temporada, porque cada evento carrega:
   *   - `results.weekendProgress` (1,86 MB no total) — contratos, classificação e
   *     treinos livres COPIADOS dentro de cada evento;
   *   - `results.interactiveSessionState` (1,35 MB) — o livro da corrida ao vivo;
   * e um único evento (Mônaco, 6m2fvzu8vkm31iq) tem 481 KB. Não é CPU do PocketBase:
   * é JSON atravessando a rede a cada abertura de Temporada/WeekendHub.
   *
   * A projeção abaixo foi medida: **223 KB (−93%)** e mantém exatamente o que as
   * telas leem desta lista — o resultado homologado (pódio/mundiais), o
   * `currentStage` do fim de semana, pódio, volta rápida e pontos. Quem precisa do
   * livro completo do fim de semana é o WeekendHubPage, e ele LÊ O EVENTO INTEIRO
   * pelo id (página própria, um registro só) — nada aqui impede aquela leitura.
   */
  SEASON_EVENTS_LIST_PROJECTION: [
    '*',
    'results.homologatedResult',
    'results.homologatedSprintResult',
    'results.raceResults',
    'results.pointsDistributed',
    'results.podiumDriverIds',
    'results.fastestLapDetails',
    'results.fastestLapDriverId',
    'results.raceWinnerDriverId',
    'results.weekendProgress.currentStage',
  ].join(','),

  /**
   * Garante a inicialização da temporada e peças mecânicas se a carreira for nova
   */
  async ensureSeasonInitialized(
    career: CareerRecord,
  ): Promise<{ season: SeasonRecord; events: SeasonEventRecord[] }> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    // 1. Verificar se já existe temporada ativa
    let season: SeasonRecord | null = null
    try {
      season = await pb
        .collection('seasons')
        .getFirstListItem<SeasonRecord>(
          `career_id = "${career.id}" && year = ${career.current_year}`,
        )
    } catch {
      season = null
    }

    if (!season) {
      // Resolução do calendário congelado na carreira ou busca de publicado para o ano (ADM-CALENDAR-01)
      let resolvedCalendarRounds: Array<{
        round: number
        circuit_id: string
        track_name: string
        country_code: string
        format: 'CONVENTIONAL' | 'SPRINT'
        sessions: import('./calendarService').SessionContractMeta[]
      }> = []

      // 1. Snapshot congelado na própria carreira
      if (career.calendar_frozen?.rounds && career.calendar_frozen.rounds.length > 0) {
        resolvedCalendarRounds = career.calendar_frozen.rounds.map((r, i) => ({
          round: i + 1,
          circuit_id: r.circuit_id,
          track_name: r.track_name,
          country_code: r.country_code,
          format: r.format || (r.has_sprint ? 'SPRINT' : 'CONVENTIONAL'),
          sessions: r.sessions || [],
        }))
      } else {
        // 2. Se a carreira não possui calendar_frozen (ex: carreiras anteriores), busca calendário publicado do ano
        try {
          const { officialCalendarService, getWeekendSessions } =
            await import('@/services/calendarService')
          const published = await officialCalendarService.getPublishedCalendar(
            career.current_year,
            career.universe_type,
          )
          if (published && published.rounds.length > 0) {
            resolvedCalendarRounds = published.rounds.map((r, i) => ({
              round: i + 1,
              circuit_id: r.circuit_id,
              track_name: r.track_name,
              country_code: r.country_code,
              format: r.format || (r.has_sprint ? 'SPRINT' : 'CONVENTIONAL'),
              sessions: r.sessions || getWeekendSessions(r.format || 'CONVENTIONAL'),
            }))
          }
        } catch {
          /* intentionally ignored */
        }
      }

      // 3. Fallback canônico preservando Adelaide/Brasília inativos
      if (resolvedCalendarRounds.length === 0) {
        const { getWeekendSessions } = await import('@/services/calendarService')
        const initialRounds = activeCircuits.slice(0, 24)
        resolvedCalendarRounds = initialRounds.map((trk, i) => {
          const hasSprint = [2, 6, 11, 19, 21, 23].includes(i + 1)
          const format = hasSprint ? 'SPRINT' : 'CONVENTIONAL'
          return {
            round: i + 1,
            circuit_id: trk.id,
            track_name: trk.nome,
            country_code: trk.codigoPais,
            format,
            sessions: getWeekendSessions(format),
          }
        })
      }

      // Inicializar tabela de pontuação com equipes congeladas
      const driversStandings: DriverStanding[] = []
      const constructorsStandings: ConstructorStanding[] = []

      const frozenConfigs = career.teams_config_frozen || []
      for (const tc of frozenConfigs) {
        constructorsStandings.push({
          teamId: tc.teamId,
          teamName: tc.teamName,
          teamCode: tc.teamCode,
          points: 0,
          wins: 0,
          podiums: 0,
        })
        const d1 = drivers.find((d) => d.id === tc.driver1Id)
        const d2 = drivers.find((d) => d.id === tc.driver2Id)
        driversStandings.push({
          driverId: tc.driver1Id,
          driverName: d1?.nome || tc.driver1Id,
          teamId: tc.teamId,
          teamName: tc.teamName,
          points: 0,
          wins: 0,
          podiums: 0,
        })
        driversStandings.push({
          driverId: tc.driver2Id,
          driverName: d2?.nome || tc.driver2Id,
          teamId: tc.teamId,
          teamName: tc.teamName,
          points: 0,
          wins: 0,
          podiums: 0,
        })
      }

      season = await pb.collection('seasons').create<SeasonRecord>({
        career_id: career.id,
        user_id: userId,
        year: career.current_year,
        status: 'IN_PROGRESS',
        current_round: 1,
        total_rounds: resolvedCalendarRounds.length,
        drivers_standings: driversStandings,
        constructors_standings: constructorsStandings,
      })

      // Criar eventos do calendário
      for (let i = 0; i < resolvedCalendarRounds.length; i++) {
        const evMeta = resolvedCalendarRounds[i]
        await pb.collection('season_events').create<SeasonEventRecord>({
          career_id: career.id,
          season_id: season.id,
          user_id: userId,
          round: evMeta.round,
          circuit_id: evMeta.circuit_id,
          track_name: evMeta.track_name,
          country_code: evMeta.country_code,
          status: 'SCHEDULED',
          weekend_format: evMeta.format,
          sessions_planned: evMeta.sessions,
          weather: {
            condition: i % 5 === 0 ? 'CHUVA_LEVE' : 'SECO',
            airTempC: 22 + (i % 8),
            trackTempC: 32 + (i % 10),
          },
        })
      }

      // Localizar pilotos e motor da equipe gerenciada a partir de career.teams_config_frozen
      const managedConfig = career.teams_config_frozen?.find(
        (tc) => tc.teamId === career.managed_team_id,
      )
      // Inicializar componentes mecânicos do carro 1 e carro 2 da equipe gerenciada
      await this.initializeCarComponents(
        career.id,
        career.managed_team_id,
        managedConfig?.driver1Id,
        managedConfig?.driver2Id,
        managedConfig?.engineId,
        career.current_year || 2026,
      )

      // CAR-COMPONENTS-01A: Inicializar inventário físico de Assoalho e Difusor para todos os competidores
      await this.ensureAllCompetitorsFloorAndDiffuserInventory(career, career.current_year || 2026)

      // PU-INTEGRITY-B: Inicializar inventário físico de Unidades de Potência para todos os competidores
      await this.ensureAllCompetitorsEngineInventory(career, career.current_year || 2026)

      // PU-INTEGRITY-GENERIC: Inicializar inventário físico de peças genéricas para todos os competidores
      await this.ensureAllCompetitorsGenericComponentsInventory(career, career.current_year || 2026)
    }

    // Carregar eventos da temporada
    // LOAD-PAYLOAD-01: projeção medida (3,2 MB → 223 KB). Ver a constante acima.
    const events = await pb.collection('season_events').getFullList<SeasonEventRecord>({
      filter: `season_id = "${season.id}"`,
      sort: 'round',
      fields: this.SEASON_EVENTS_LIST_PROJECTION,
    })

    return { season, events }
  },

  /**
   * Inicializa o inventário físico de peças (4 motores físicos por piloto conforme Documento Mestre)
   * Agora contemplando todos os componentes obrigatórios (asa diant, asa tras, assoalho, laterais, suspensão, freios, câmbio)
   * e 4 unidades físicas de motor independentes por piloto com números de série permanentes.
   */
  async initializeCarComponents(
    careerId: string,
    teamId: string,
    driver1Id?: string,
    driver2Id?: string,
    engineManufacturerId?: string,
    seasonYear: number = 2026,
  ): Promise<void> {
    const userId = pb.authStore.record?.id
    if (!userId) return

    const shortId = careerId.substring(0, 8)
    const baseComponents: Array<{
      type: ComponentType
      name: string
    }> = [
      { type: 'front_wing', name: 'Asa Dianteira' },
      { type: 'rear_wing', name: 'Asa Traseira' },
      { type: 'floor', name: 'Assoalho Venturi' },
      { type: 'diffuser', name: 'Difusor Traseiro' },
      { type: 'sidepods', name: 'Laterais & Radiadores' },
      { type: 'suspension', name: 'Suspensão Pushrod' },
      { type: 'brakes', name: 'Sistema de Freios Carbono' },
      { type: 'gearbox', name: 'Transmissão & Câmbio 8 Velocidades' },
    ]

    const componentsToCreate: Array<Partial<CarComponentRecord>> = []

    // Carro 1 e Carro 2
    for (const carIdx of [1, 2] as const) {
      const driverId = carIdx === 1 ? driver1Id || '' : driver2Id || ''

      // Componentes estruturais e aerodinâmicos do carro
      for (const comp of baseComponents) {
        componentsToCreate.push({
          car_index: carIdx,
          component_type: comp.type,
          component_name: `${comp.name} C${carIdx}`,
          level: 1,
          condition_pct: 100,
          physical_serial: `PART-${shortId}-${seasonYear}-C${carIdx}-${comp.type.toUpperCase()}`,
          season_year: seasonYear,
          driver_id: driverId,
          manufacturer_id: teamId,
          status: 'ACTIVE_INSTALLED',
          mileage_km: 0,
          penalty_incurred: false,
          is_installed: true,
          usage_history: [],
          installation_history: [
            {
              car_index: carIdx,
              action: 'INITIAL_INSTALL',
              timestamp: new Date().toISOString(),
              reason: 'Montagem inicial de fábrica do chassi',
            },
          ],
        })
      }

      // 4 Unidades físicas de potência por piloto/carro (Documento Mestre 13.3)
      for (let m = 1; m <= 4; m++) {
        const isInitialInstalled = m === 1
        componentsToCreate.push({
          car_index: carIdx,
          component_type: 'engine',
          component_name: `Unidade de Potência F1-PU #${m} (Carro ${carIdx})`,
          level: 1,
          condition_pct: 100,
          engine_unit_number: m,
          physical_serial: `PU-${shortId}-${seasonYear}-C${carIdx}-U${m}`,
          season_year: seasonYear,
          driver_id: driverId,
          manufacturer_id: engineManufacturerId || 'ENG-0005',
          status: isInitialInstalled ? 'ACTIVE_INSTALLED' : 'AVAILABLE_BENCH',
          mileage_km: 0,
          penalty_incurred: false,
          is_installed: isInitialInstalled,
          usage_history: [],
          installation_history: [
            {
              car_index: carIdx,
              action: isInitialInstalled ? 'INITIAL_INSTALL' : 'BENCH_ALLOCATION',
              timestamp: new Date().toISOString(),
              reason: isInitialInstalled
                ? 'Unidade 1 instalada no cockpit para abertura da temporada'
                : `Unidade alocada no banco regulamentar (Quota 4 PUs)`,
            },
          ],
        })
      }
    }

    for (const comp of componentsToCreate) {
      await pb.collection('car_components').create({
        career_id: careerId,
        user_id: userId,
        team_id: teamId,
        ...comp,
      })
    }
  },

  /**
   * Substituição de unidade de potência instalada no carro
   * - Desinstala a unidade atualmente montada no carro para o banco (AVAILABLE_BENCH)
   * - Instala a unidade selecionada (ACTIVE_INSTALLED)
   * - Preserva integralmente o desgaste (condition_pct) e a quilometragem (mileage_km)
   * - Bloqueia se a unidade já estiver montada em outro carro
   * - Se for a 5ª PU física ou superior, emite evento de penalidade regulamentar único no ledger
   */
  async substituteEngineUnit(params: {
    careerId: string
    carIndex: 1 | 2
    targetComponentId: string
    teamId?: string
    reason?: string
  }): Promise<EngineSubstitutionResult> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const { careerId, carIndex, targetComponentId, teamId: paramTeamId, reason } = params

    // Origem da equipe autorizada: se teamId for recebido, use-o; senão obtenha via careerService.getCareerById(careerId) -> managed_team_id
    let authorizedTeamId = paramTeamId
    if (!authorizedTeamId) {
      const career = await careerService.getCareerById(careerId)
      authorizedTeamId = career.managed_team_id
    }

    // 1. Obter a unidade alvo a ser instalada
    const targetUnit = await pb
      .collection('car_components')
      .getOne<CarComponentRecord>(targetComponentId)
    if (!targetUnit || targetUnit.career_id !== careerId) {
      throw new Error('Unidade de potência não encontrada nesta carreira.')
    }
    if (targetUnit.component_type !== 'engine') {
      throw new Error('O componente selecionado não é uma unidade de potência.')
    }

    // Validação estrita de vínculo canônico de equipe: rejeitar legados sem team_id
    if (!targetUnit.team_id) {
      throw new Error(
        `Violação de Integridade de Escopo: A unidade ${targetUnit.physical_serial || targetUnit.id} é um registro legado sem vínculo de equipe (team_id ausente) e não pode ser montada nem operada.`,
      )
    }

    // Validação estrita de equipe e carreira: deve pertencer à equipe autorizada
    if (targetUnit.team_id !== authorizedTeamId) {
      throw new Error(
        `Violação de Integridade de Escopo: A unidade ${targetUnit.physical_serial || targetUnit.id} pertence à equipe ${targetUnit.team_id}, mas a equipe autorizada para a operação é ${authorizedTeamId}.`,
      )
    }

    // 2. Localizar unidade atualmente instalada no carro alvo (com filtro estrito de team_id)
    let currentInstalled: CarComponentRecord | null = null
    const activeUnits = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${careerId}" && team_id = "${authorizedTeamId}" && car_index = ${carIndex} && component_type = "engine" && is_installed = true`,
    })

    if (activeUnits.length > 1) {
      throw new Error(
        `Erro de integridade: mais de uma PU instalada no mesmo escopo (carreira/equipe/carro). Encontradas ${activeUnits.length} PUs ativas para ${authorizedTeamId} Carro #${carIndex}.`,
      )
    } else if (activeUnits.length === 1) {
      currentInstalled = activeUnits[0]
    }

    // Se já estiver instalada neste mesmo carro, não há operação necessária (idempotente)
    if (targetUnit.is_installed && targetUnit.car_index === carIndex) {
      return {
        uninstalledUnit: null,
        installedUnit: targetUnit,
        penaltyEvent: null,
      }
    }

    // Regra: Bloquear instalação simultânea da mesma unidade física em dois carros
    if (targetUnit.is_installed && targetUnit.car_index !== carIndex) {
      throw new Error(
        `Bloqueio de Integridade Física: A unidade ${targetUnit.physical_serial || targetUnit.id} já está instalada no Carro #${targetUnit.car_index}. Remova-a antes de tentar instalar no Carro #${carIndex}.`,
      )
    }

    // 3. Verificar regra da Quinta Unidade e Penalidade FIA (Seção 13.3)
    // "A partir da quinta unidade física nova utilizada pelo mesmo piloto na temporada..."
    // "REGRA FUNDAMENTAL: voltar a utilizar o motor 1 depois de usar o motor 2 NÃO caracteriza uma quinta unidade. O limite refere-se à quantidade de unidades físicas distintas alocadas, não ao número de substituições."
    let penaltyEvent: EngineSubstitutionResult['penaltyEvent'] = null
    const targetUnitNumber = targetUnit.engine_unit_number || 1
    const isNewFifthOrHigher = targetUnitNumber >= 5

    // Se for 5ª unidade nova e ainda não tiver penalidade registrada
    // FIA Sporting Regulations Art. 28.3: 10 posições para 5ª PU, 5 posições para 6ª ou posterior
    if (isNewFifthOrHigher && !targetUnit.penalty_incurred) {
      const rulesFrozen = (await careerService.getCareerById(careerId)).rules_frozen
      const rulesetVersion = rulesFrozen?.rulesetVersion || '2026.1_PROVISIONAL'
      const gridPenaltyPositions =
        targetUnitNumber === 5
          ? (rulesFrozen?.fifthEngineGridPenalty ?? 10)
          : (rulesFrozen?.subsequentEngineGridPenalty ?? 5)

      const idempotencyKey = `PENALTY_FIA_${careerId}_Y${targetUnit.season_year || 2026}_C${carIndex}_PU${targetUnitNumber}_${targetUnit.id}`
      const sanctionDescription =
        targetUnitNumber === 5
          ? `FIA Art. 28.3: Primeira utilização da 5ª PU (+${gridPenaltyPositions} posições no grid do GP)`
          : `FIA Art. 28.3: Utilização de PU adicional #${targetUnitNumber} (+${gridPenaltyPositions} posições no grid do GP)`

      // Registrar evento canônico em career_receipts (idempotente: conflito de
      // idempotency_key = mesma operação já executada, validada e reutilizada)
      const { receipt } = await criarReciboIdempotente({
        career_id: careerId,
        user_id: userId,
        action_type: 'FIA_REGULATORY_PENALTY_INCURRED',
        idempotency_key: idempotencyKey,
        payload: {
          violationType: 'EXCESS_POWER_UNIT_ELEMENTS',
          carIndex,
          driverId: targetUnit.driver_id,
          unitNumber: targetUnitNumber,
          physicalSerial: targetUnit.physical_serial,
          rulesetVersion,
          sanctionPending: false,
          gridPenaltyPositions,
          sanctionDescription,
          timestamp: new Date().toISOString(),
        },
        status: 'EXECUTED',
      })

      penaltyEvent = {
        incurred: true,
        unitNumber: targetUnitNumber,
        driverId: targetUnit.driver_id,
        rulesetVersion,
        sanctionPending: false,
        sanctionDescription,
        gridPenaltyPositions,
        receiptId: receipt.id,
      }
    }

    // 4. Se havia motor instalado, desinstalar primeiro para liberar o slot do carro (evita disparo do hook de conflito)
    let uninstalledRecord: CarComponentRecord | null = null
    if (currentInstalled && currentInstalled.id !== targetUnit.id) {
      const prevInstallHistory: ComponentInstallationEvent[] =
        currentInstalled.installation_history || []
      const updatedHistory: ComponentInstallationEvent[] = [
        ...prevInstallHistory,
        {
          car_index: carIndex,
          action: 'REMOVED_TO_BENCH',
          previousUnitId: currentInstalled.id,
          timestamp: new Date().toISOString(),
          reason: reason || `Removido para entrada da PU #${targetUnitNumber}`,
        },
      ]

      uninstalledRecord = await pb
        .collection('car_components')
        .update<CarComponentRecord>(currentInstalled.id, {
          is_installed: false,
          status: 'AVAILABLE_BENCH',
          installation_history: updatedHistory,
        })
    }

    // 5. Instalar a nova unidade no carro (preservando condição e quilometragem existentes)
    const targetInstallHistory: ComponentInstallationEvent[] = targetUnit.installation_history || []
    const updatedTargetHistory: ComponentInstallationEvent[] = [
      ...targetInstallHistory,
      {
        car_index: carIndex,
        action: 'INSTALLED_TO_CAR',
        previousUnitId: currentInstalled?.id,
        timestamp: new Date().toISOString(),
        reason: reason || `Instalação operacional no cockpit do Carro #${carIndex}`,
      },
    ]

    const updatedTarget = await pb
      .collection('car_components')
      .update<CarComponentRecord>(targetUnit.id, {
        car_index: carIndex,
        is_installed: true,
        status: 'ACTIVE_INSTALLED',
        penalty_incurred: targetUnit.penalty_incurred || (penaltyEvent?.incurred ?? false),
        installation_history: updatedTargetHistory,
      })

    return {
      uninstalledUnit: uninstalledRecord,
      installedUnit: updatedTarget,
      penaltyEvent,
    }
  },

  /**
   * CAR-COMPONENTS-01A: Substituição canônica de peça física (Assoalho ou Difusor).
   * - Desinstala a peça atualmente ativa no carro (movendo-a para AVAILABLE_BENCH).
   * - Instala a peça alvo (tornando-a ACTIVE_INSTALLED e is_installed = true).
   * - Preserva rigorosamente desgaste (condition_pct), quilometragem e histórico de utilização.
   * - Aplica bloqueio de integridade física para impedir uso concomitante em outro chassi.
   */
  async substitutePhysicalComponent(params: {
    careerId: string
    carIndex: 1 | 2
    targetComponentId: string
    reason?: string
    idempotencyKey?: string
    metadata?: Record<string, unknown>
  }): Promise<{
    uninstalledUnit: CarComponentRecord | null
    installedUnit: CarComponentRecord
  }> {
    const userId = pb.authStore.record?.id || ''

    const { careerId, carIndex, targetComponentId, reason, idempotencyKey, metadata } = params

    // Se informada chave de idempotência explícita, verificar se já foi executada
    if (idempotencyKey) {
      try {
        const existingReceipts = await pb
          .collection('career_receipts')
          .getFullList<CareerReceiptRecord>({
            filter: `career_id = "${careerId}" && idempotency_key = "${idempotencyKey}"`,
            limit: 1,
          })
        if (existingReceipts.length > 0) {
          const targetUnit = await pb
            .collection('car_components')
            .getOne<CarComponentRecord>(targetComponentId)
          return {
            uninstalledUnit: null,
            installedUnit: targetUnit,
          }
        }
      } catch {
        /* intentionally ignored */
      }
    }

    // 1. Obter a unidade alvo a ser instalada
    const targetUnit = await pb
      .collection('car_components')
      .getOne<CarComponentRecord>(targetComponentId)
    if (!targetUnit || targetUnit.career_id !== careerId) {
      throw new Error('Componente físico não encontrado nesta carreira.')
    }

    // Se já estiver instalada neste mesmo carro, não há alteração necessária
    if (targetUnit.is_installed && targetUnit.car_index === carIndex) {
      return {
        uninstalledUnit: null,
        installedUnit: targetUnit,
      }
    }

    // Bloqueio de Integridade Física: não permitir instalar peça já montada em outro carro
    if (targetUnit.is_installed && targetUnit.car_index !== carIndex) {
      throw new Error(
        `Bloqueio de Integridade Física: O componente ${targetUnit.physical_serial || targetUnit.id} já está instalado no Carro #${targetUnit.car_index}. Remova-o antes de tentar instalar no Carro #${carIndex}.`,
      )
    }

    // 2. Localizar componente do mesmo tipo atualmente instalado no carro
    let currentInstalled: CarComponentRecord | null = null
    const activeUnits = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${careerId}" && team_id = "${targetUnit.team_id}" && car_index = ${carIndex} && component_type = "${targetUnit.component_type}" && is_installed = true`,
    })
    if (activeUnits.length > 0) {
      currentInstalled = activeUnits[0]
    }

    // 3. Se havia peça instalada, mover para o estoque preservando desgaste e quilometragem
    let uninstalledRecord: CarComponentRecord | null = null
    if (currentInstalled && currentInstalled.id !== targetUnit.id) {
      const prevInstallHistory: ComponentInstallationEvent[] =
        currentInstalled.installation_history || []
      const updatedHistory: ComponentInstallationEvent[] = [
        ...prevInstallHistory,
        {
          car_index: carIndex,
          action: 'REMOVED_TO_BENCH',
          previousUnitId: currentInstalled.id,
          timestamp: new Date().toISOString(),
          reason:
            reason ||
            `Removido para estoque ao instalar ${targetUnit.physical_serial || targetUnit.component_name}`,
        },
      ]

      uninstalledRecord = await pb
        .collection('car_components')
        .update<CarComponentRecord>(currentInstalled.id, {
          is_installed: false,
          status: 'AVAILABLE_BENCH',
          installation_history: updatedHistory,
        })
    }

    // 4. Instalar nova unidade no chassi (preservando condição, km e histórico prévios)
    const targetInstallHistory: ComponentInstallationEvent[] = targetUnit.installation_history || []
    const updatedTargetHistory: ComponentInstallationEvent[] = [
      ...targetInstallHistory,
      {
        car_index: carIndex,
        action: 'INSTALLED_TO_CAR',
        previousUnitId: currentInstalled?.id,
        timestamp: new Date().toISOString(),
        reason: reason || `Instalação operacional no chassi do Carro #${carIndex}`,
      },
    ]

    const updatedTarget = await pb
      .collection('car_components')
      .update<CarComponentRecord>(targetUnit.id, {
        car_index: carIndex,
        is_installed: true,
        status: 'ACTIVE_INSTALLED',
        installation_history: updatedTargetHistory,
      })

    // REC-02 (ECON-BALANCE-01-B): Custo financeiro e lançamento no ledger por substituição de assoalho/difusor
    // Chave canônica de idempotência financeira: FLOOR_REPLACEMENT_{careerId}_{season}_{teamId}_{carNumber}_{componentId}
    const targetTeamId = targetUnit.team_id || ''
    const compType = targetUnit.component_type
    const isAeroFloorDiffuser = compType === 'floor' || compType === 'diffuser'

    if (isAeroFloorDiffuser) {
      try {
        const career = await careerService.getCareerById(careerId)
        const seasonYear = targetUnit.season_year || career.current_year || 2026
        const financialKey = `FLOOR_REPLACEMENT_${careerId}_${seasonYear}_${targetTeamId}_C${carIndex}_${targetUnit.id}`
        const replacementCost = ECONOMY_COMPONENT_COSTS.floorDiffuserReplacement
        const partLabel = compType === 'floor' ? 'assoalho' : 'difusor'
        const desc = `Substituição de ${partLabel} — Carro ${carIndex}`

        // Verificar se este débito de substituição já foi registrado
        const existingCostReceipts = await pb
          .collection('career_receipts')
          .getFullList<CareerReceiptRecord>({
            filter: `career_id = "${careerId}" && idempotency_key = "${financialKey}"`,
            limit: 1,
          })

        if (existingCostReceipts.length === 0) {
          // Para a equipe gerenciada pelo jogador, valida caixa/teto e executa débito atômico
          if (career.managed_team_id && targetTeamId === career.managed_team_id) {
            const state = await careerService.getCareerState(careerId)
            if (state) {
              const auth = authorizeFinancialExpense({
                career,
                careerState: state,
                cost: replacementCost,
                actionType: COMPONENT_EXPENSE_ACTION_TYPES.FLOOR_DIFFUSER_REPLACEMENT,
                teamId: targetTeamId,
                isAiTeam: false,
              })

              if (!auth.allowed) {
                console.warn(
                  `[substitutePhysicalComponent] Aviso de orçamento na substituição: ${auth.reason}`,
                )
              }

              await careerService.executeFinancialOperation({
                careerId,
                idempotencyKey: financialKey,
                actionType: COMPONENT_EXPENSE_ACTION_TYPES.FLOOR_DIFFUSER_REPLACEMENT,
                cost: replacementCost,
                countsAgainstCostCap: true,
                description: desc,
                metadata: {
                  carIndex,
                  targetComponentId: targetUnit.id,
                  targetSerial: targetUnit.physical_serial,
                  previousComponentId: currentInstalled?.id || null,
                  previousSerial: currentInstalled?.physical_serial || null,
                  componentType: compType,
                  cost: replacementCost,
                  seasonYear,
                  teamId: targetTeamId,
                },
              })
            }
          } else {
            // IA: Registrar recibo canônico da despesa (idempotente)
            await criarReciboIdempotente({
              career_id: careerId,
              user_id: userId,
              action_type: COMPONENT_EXPENSE_ACTION_TYPES.FLOOR_DIFFUSER_REPLACEMENT,
              idempotency_key: financialKey,
              status: 'EXECUTED',
              payload: {
                teamId: targetTeamId,
                carIndex,
                componentType: compType,
                targetComponentId: targetUnit.id,
                targetSerial: targetUnit.physical_serial,
                cost: replacementCost,
                isAiTeam: true,
                description: `${desc} (${targetTeamId})`,
                timestamp: new Date().toISOString(),
              },
            })
          }
        }
      } catch (finErr) {
        console.warn(
          '[substitutePhysicalComponent] Falha ao processar débito financeiro da substituição:',
          finErr,
        )
      }
    }

    // Gravar recibo canônico de substituição de componente de piso (AERO_COMPONENT_SUBSTITUTED)
    try {
      const receiptKey = idempotencyKey || `AERO_SUBST_${careerId}_${targetUnit.id}_${Date.now()}`
      await criarReciboIdempotente({
        career_id: careerId,
        user_id: userId,
        action_type: 'AERO_COMPONENT_SUBSTITUTED',
        idempotency_key: receiptKey,
        payload: {
          carIndex,
          targetComponentId: targetUnit.id,
          targetSerial: targetUnit.physical_serial,
          previousComponentId: currentInstalled?.id || null,
          previousSerial: currentInstalled?.physical_serial || null,
          componentType: targetUnit.component_type,
          reason: reason || 'Substituição operacional de componente aerodinâmico',
          ...(metadata || {}),
          timestamp: new Date().toISOString(),
        },
        status: 'EXECUTED',
      })
    } catch {
      // Ignora falha de gravação de recibo avulso para não travar a substituição física
    }

    return {
      uninstalledUnit: uninstalledRecord,
      installedUnit: updatedTarget,
    }
  },

  /**
   * Adiciona nova unidade física de motor à cota do piloto (5ª unidade ou além)
   * Requer aprovação do jogador ou chamada da IA adversária, custo no ledger canônico e gera penalidade regulamentar
   */
  async allocateExtraEngineUnit(params: {
    careerId: string
    carIndex: 1 | 2
    cost?: number
    driverId?: string
    teamId?: string
    isAiTeam?: boolean
    idempotencyKey?: string
  }): Promise<CarComponentRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const {
      careerId,
      carIndex,
      cost: paramCost,
      driverId: paramDriverId,
      teamId: paramTeamId,
      isAiTeam = false,
      idempotencyKey: customIdempotencyKey,
    } = params

    const career = await careerService.getCareerById(careerId)
    const targetTeamId = paramTeamId || career.managed_team_id
    const seasonYear = career.current_year || 2026

    // Cota regulamentar canônica da carreira (Art. 28.3: 4 PUs)
    const canonicalQuota =
      career.rules_frozen?.engineAllocationPerDriver ??
      ECONOMY_COMPONENT_COSTS.canonicalEngineAllocationQuota

    // Custo canônico centralizado (ECONOMY_COMPONENT_COSTS.extraPowerUnit: 4.5M)
    const effectiveCost =
      paramCost ??
      career.rules_frozen?.engineExtraUnitCostUsd ??
      ECONOMY_COMPONENT_COSTS.extraPowerUnit

    // Buscar maior número de unidade já alocado para este carro / piloto nesta temporada
    const filter = paramDriverId
      ? `career_id = "${careerId}" && driver_id = "${paramDriverId}" && component_type = "engine" && season_year = ${seasonYear}`
      : `career_id = "${careerId}" && car_index = ${carIndex} && component_type = "engine" && season_year = ${seasonYear}`

    const existingPUs = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter,
      sort: '-engine_unit_number',
    })
    const nextUnitNumber = (existingPUs[0]?.engine_unit_number || canonicalQuota) + 1

    // Idempotência estrita baseada na carreira, ano, equipe, carro e número sequencial da unidade
    // REC-02 chave canônica: EXTRA_PU_{careerId}_{season}_{teamId}_{carNumber}_{unitId} ou PU_BUY_{careerId}_Y{seasonYear}_C{carIndex}_U{nextUnitNumber}
    const opIdempotencyKey =
      customIdempotencyKey ||
      `EXTRA_PU_${careerId}_${seasonYear}_${targetTeamId}_C${carIndex}_U${nextUnitNumber}`

    // 1. Verificar se esta exata aquisição já foi registrada no ledger
    const existingBuyReceipts = await pb
      .collection('career_receipts')
      .getFullList<CareerReceiptRecord>({
        filter: `career_id = "${careerId}" && (idempotency_key = "${opIdempotencyKey}" || idempotency_key = "PU_BUY_${careerId}_Y${seasonYear}_C${carIndex}_U${nextUnitNumber}")`,
        limit: 1,
      })

    if (existingBuyReceipts.length > 0) {
      // Recibo já existe: buscar a unidade física correspondente já criada
      const alreadyCreated = existingPUs.find(
        (u) =>
          u.engine_unit_number === nextUnitNumber - 1 || u.engine_unit_number === nextUnitNumber,
      )
      if (alreadyCreated) {
        return alreadyCreated
      }
    }

    const puDescription = `Power Unit adicional — Carro ${carIndex} — PU #${nextUnitNumber}`

    // Para a equipe do jogador, valida caixa e teto de gastos rigorosamente
    if (!isAiTeam && targetTeamId === career.managed_team_id) {
      const state = await careerService.getCareerState(careerId)
      if (!state) throw new Error('Estado da carreira não encontrado')

      // INV-04 / INV-05 e FIN-01B2B: Validação financeira da compra da unidade adicional com controle de dívidas
      const auth = authorizeFinancialExpense({
        career,
        careerState: state,
        cost: effectiveCost,
        actionType: COMPONENT_EXPENSE_ACTION_TYPES.EXTRA_POWER_UNIT,
        teamId: targetTeamId,
        isAiTeam: false,
      })

      if (!auth.allowed) {
        throw new Error(
          auth.reason || 'Saldo insuficiente ou estouro de teto para compra de nova PU física.',
        )
      }

      // Debita o valor no ledger financeiro de forma atômica e idempotente
      await careerService.executeFinancialOperation({
        careerId,
        idempotencyKey: opIdempotencyKey,
        actionType: COMPONENT_EXPENSE_ACTION_TYPES.EXTRA_POWER_UNIT,
        cost: effectiveCost,
        countsAgainstCostCap: true,
        description: puDescription,
        metadata: {
          carIndex,
          unitNumber: nextUnitNumber,
          cost: effectiveCost,
          seasonYear,
          teamId: targetTeamId,
          canonicalQuota,
        },
      })
    } else if (isAiTeam) {
      // IA: Registrar recibo canônico da compra da PU extra (idempotente)
      await criarReciboIdempotente({
        career_id: careerId,
        user_id: userId,
        action_type: COMPONENT_EXPENSE_ACTION_TYPES.EXTRA_POWER_UNIT,
        idempotency_key: opIdempotencyKey,
        status: 'EXECUTED',
        payload: {
          teamId: targetTeamId,
          carIndex,
          unitNumber: nextUnitNumber,
          cost: effectiveCost,
          seasonYear,
          isAiTeam: true,
          description: `${puDescription} (${targetTeamId})`,
          timestamp: new Date().toISOString(),
        },
      })
    }

    const shortId = careerId.substring(0, 8)
    const resolvedDriverId =
      paramDriverId ||
      existingPUs[0]?.driver_id ||
      (carIndex === 1
        ? career.teams_config_frozen?.find((t) => t.teamId === targetTeamId)?.driver1Id
        : career.teams_config_frozen?.find((t) => t.teamId === targetTeamId)?.driver2Id) ||
      ''
    const resolvedManufacturerId = existingPUs[0]?.manufacturer_id || 'ENG-0005'
    const serial = `PU-${shortId}-${seasonYear}-C${carIndex}-U${nextUnitNumber}-${resolvedDriverId.replace('driver_', '')}`

    // Cria a nova unidade física independente no banco de reservas
    const newUnit = await pb.collection('car_components').create<CarComponentRecord>({
      career_id: careerId,
      user_id: userId,
      team_id: targetTeamId,
      car_index: carIndex,
      component_type: 'engine',
      component_name: `Unidade de Potência F1-PU #${nextUnitNumber} (${targetTeamId})`,
      level: 1,
      condition_pct: 100,
      engine_unit_number: nextUnitNumber,
      physical_serial: serial,
      season_year: seasonYear,
      driver_id: resolvedDriverId,
      manufacturer_id: resolvedManufacturerId,
      status: 'AVAILABLE_BENCH',
      mileage_km: 0,
      penalty_incurred: false,
      is_installed: false,
      usage_history: [],
      installation_history: [
        {
          car_index: carIndex,
          action: 'BENCH_ALLOCATION',
          timestamp: new Date().toISOString(),
          reason: `Alocação de nova PU física extra #${nextUnitNumber} (Sujeita a sanção na primeira instalação)`,
        },
      ],
    })

    return newUnit
  },

  /**
   * PU-INTEGRITY-B: Garante inventário físico de Unidades de Potência (4 PUs por carro)
   * para TODOS os competidores de todas as equipes de qualquer universo (22, 44 ou 66 carros).
   * Mapeamento canônico via career.teams_config_frozen:
   * - driver1Id -> car_index 1, driver2Id -> car_index 2, team_id = cfg.teamId.
   * - Escopo estrito: career_id + team_id + car_index + component_type="engine" + season_year.
   * - Registros legados sem team_id não satisfazem a cota de nenhuma equipe e são contabilizados em unattributedCount.
   * - Para cada carro: se houver < 4 unidades, cria as faltantes preservando unidades existentes (usadas/esgotadas).
   * - Se não houver unidade instalada no cockpit, a primeira nova unidade recebe ACTIVE_INSTALLED (INITIAL_INSTALL).
   * - Idempotente: reexecuções não duplicam unidades, não resetam condição/km e não alteram a unidade do jogador.
   */
  async ensureAllCompetitorsEngineInventory(
    career: CareerRecord,
    seasonYear: number = 2026,
  ): Promise<{ createdCount: number; unattributedCount: number }> {
    const userId = pb.authStore.record?.id
    if (!userId) return { createdCount: 0, unattributedCount: 0 }

    const shortId = career.id.substring(0, 8)

    // Buscar todos os motores já registrados nesta temporada
    const existingEngines = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && component_type = "engine" && season_year = ${seasonYear}`,
    })

    // Contabilizar legados sem team_id (não pertencem a nenhuma equipe e não satisfazem cota)
    let unattributedCount = 0
    for (const eng of existingEngines) {
      if (!eng.team_id) {
        unattributedCount++
      }
    }

    const configs = career.teams_config_frozen || []
    let createdCount = 0

    for (const cfg of configs) {
      const drivers = [
        { dId: cfg.driver1Id, carIdx: 1 as const },
        { dId: cfg.driver2Id, carIdx: 2 as const },
      ]

      for (const d of drivers) {
        // Filtrar estritamente por team_id + car_index + component_type + season_year
        const carEngines = existingEngines.filter(
          (c) =>
            c.team_id === cfg.teamId &&
            c.car_index === d.carIdx &&
            c.component_type === 'engine' &&
            (c.season_year || 2026) === seasonYear,
        )

        const existingUnitsCount = carEngines.length
        const hasInstalled = carEngines.some((c) => c.is_installed)

        if (existingUnitsCount < 4) {
          const unitsNeeded = 4 - existingUnitsCount
          for (let i = 0; i < unitsNeeded; i++) {
            const unitNumber = existingUnitsCount + i + 1
            const isInstalled = !hasInstalled && i === 0

            const driverSuffix = d.dId ? d.dId.replace('driver_', '') : `C${d.carIdx}`
            const serial = `PU-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-U${unitNumber}-${driverSuffix}`

            const newUnit = await comRetry(() =>
              pb.collection('car_components').create<CarComponentRecord>({
                career_id: career.id,
                user_id: userId,
                team_id: cfg.teamId,
                car_index: d.carIdx,
                component_type: 'engine',
                component_name: `Unidade de Potência F1-PU #${unitNumber} (${cfg.teamCode})`,
                level: 1,
                condition_pct: 100,
                engine_unit_number: unitNumber,
                physical_serial: serial,
                season_year: seasonYear,
                driver_id: d.dId || '',
                manufacturer_id: cfg.engineId || 'ENG-0005',
                status: isInstalled ? 'ACTIVE_INSTALLED' : 'AVAILABLE_BENCH',
                mileage_km: 0,
                penalty_incurred: false,
                is_installed: isInstalled,
                usage_history: [],
                installation_history: [
                  {
                    car_index: d.carIdx,
                    action: isInstalled ? 'INITIAL_INSTALL' : 'BENCH_ALLOCATION',
                    timestamp: new Date().toISOString(),
                    reason: isInstalled
                      ? 'Unidade inicial montada no cockpit'
                      : `Unidade alocada no banco regulamentar (Quota 4 PUs)`,
                  },
                ],
              }),
            )
            createdCount++
            carEngines.push(newUnit)
            existingEngines.push(newUnit)
          }
        }
      }
    }

    return { createdCount, unattributedCount }
  },

  /**
   * CAR-COMPONENTS-01A: Garante inventário físico de Assoalho e Difusor para TODOS os carros
   * de todas as equipes de qualquer universo regulamentar (22, 44 ou 66 pilotos).
   * Criação idempotente: cada carro recebe 1 unidade ativa instalada (ACTIVE_INSTALLED)
   * e 1 unidade de reserva em estoque (AVAILABLE_BENCH) com identificação física e serial permanente.
   * Se já existirem registros para o carro e tipo, preserva integralmente.
   */
  async ensureAllCompetitorsFloorAndDiffuserInventory(
    career: CareerRecord,
    seasonYear: number = 2026,
  ): Promise<{ createdCount: number }> {
    const userId = pb.authStore.record?.id
    if (!userId) return { createdCount: 0 }

    const { buildCompetitorsList } = await import('./raceEngine')
    const competitors = buildCompetitorsList(career)
    const shortId = career.id.substring(0, 8)

    // Buscar componentes aero de piso já registrados nesta temporada
    const existingPiso = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && (component_type = "floor" || component_type = "diffuser") && season_year = ${seasonYear}`,
    })

    const aeroParts: Array<{ type: 'floor' | 'diffuser'; name: string; typeCode: string }> = [
      { type: 'floor', name: 'Assoalho Venturi', typeCode: 'FLOOR' },
      { type: 'diffuser', name: 'Difusor Traseiro', typeCode: 'DIFFUSER' },
    ]

    const configs = career.teams_config_frozen || []
    let createdCount = 0

    for (const cfg of configs) {
      const drivers = [
        { dId: cfg.driver1Id, carIdx: 1 as const },
        { dId: cfg.driver2Id, carIdx: 2 as const },
      ]

      for (const d of drivers) {
        for (const part of aeroParts) {
          const carParts = existingPiso.filter(
            (c) =>
              c.team_id === cfg.teamId &&
              c.car_index === d.carIdx &&
              c.component_type === part.type,
          )

          // 1. Unidade instalada no carro (ACTIVE_INSTALLED)
          const hasInstalled = carParts.some((c) => c.is_installed)
          if (!hasInstalled) {
            const serialU1 = `PART-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-${part.typeCode}-U1`
            await comRetry(() =>
              pb.collection('car_components').create({
                career_id: career.id,
                user_id: userId,
                team_id: cfg.teamId,
                car_index: d.carIdx,
                component_type: part.type,
                component_name: `${part.name} C${d.carIdx} (#1)`,
                level: 1,
                condition_pct: 100,
                physical_serial: serialU1,
                season_year: seasonYear,
                driver_id: d.dId,
                manufacturer_id: cfg.teamId,
                status: 'ACTIVE_INSTALLED',
                mileage_km: 0,
                penalty_incurred: false,
                is_installed: true,
                usage_history: [],
                installation_history: [
                  {
                    car_index: d.carIdx,
                    action: 'INITIAL_INSTALL',
                    timestamp: new Date().toISOString(),
                    reason: `Instalação de fábrica: ${part.name} montado no chassi C${d.carIdx}`,
                  },
                ],
              }),
            )
            createdCount++
          }

          // 2. Unidade sobressalente no estoque (AVAILABLE_BENCH)
          const hasBench = carParts.some((c) => !c.is_installed && c.status === 'AVAILABLE_BENCH')
          if (!hasBench) {
            const serialU2 = `PART-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-${part.typeCode}-U2`
            await comRetry(() =>
              pb.collection('car_components').create({
                career_id: career.id,
                user_id: userId,
                team_id: cfg.teamId,
                car_index: d.carIdx,
                component_type: part.type,
                component_name: `${part.name} Reserva C${d.carIdx} (#2)`,
                level: 1,
                condition_pct: 100,
                physical_serial: serialU2,
                season_year: seasonYear,
                driver_id: d.dId,
                manufacturer_id: cfg.teamId,
                status: 'AVAILABLE_BENCH',
                mileage_km: 0,
                penalty_incurred: false,
                is_installed: false,
                usage_history: [],
                installation_history: [
                  {
                    car_index: d.carIdx,
                    action: 'BENCH_ALLOCATION',
                    timestamp: new Date().toISOString(),
                    reason: `Peça reserva em estoque: ${part.name} Carro #${d.carIdx}`,
                  },
                ],
              }),
            )
            createdCount++
          }
        }
      }
    }

    return { createdCount }
  },

  /**
   * PU-INTEGRITY-GENERIC: Garante inventário físico de Componentes Genéricos
   * (front_wing, rear_wing, gearbox, suspension, brakes, sidepods)
   * para TODOS os competidores de todas as equipes de qualquer universo (22, 44 ou 66 carros).
   * Mapeamento canônico via career.teams_config_frozen:
   * - driver1Id -> car_index 1, driver2Id -> car_index 2, team_id = cfg.teamId.
   * - Escopo estrito: career_id + team_id + car_index + component_type + season_year.
   * - Criação idempotente compatível com saves legados (defaults 100% de condição,
   *   sem migração destrutiva, sem recriar a cada abertura).
   * - Cada carro recebe 1 unidade ACTIVE_INSTALLED para cada tipo genérico.
   */
  async ensureAllCompetitorsGenericComponentsInventory(
    career: CareerRecord,
    seasonYear: number = 2026,
  ): Promise<{ createdCount: number }> {
    const userId = pb.authStore.record?.id
    if (!userId) return { createdCount: 0 }

    const shortId = career.id.substring(0, 8)
    const genericTypes: Array<{ type: ComponentType; name: string; code: string }> = [
      { type: 'front_wing', name: 'Asa Dianteira', code: 'FWING' },
      { type: 'rear_wing', name: 'Asa Traseira', code: 'RWING' },
      { type: 'gearbox', name: 'Transmissão & Câmbio 8 Velocidades', code: 'GEARBOX' },
      { type: 'suspension', name: 'Suspensão Pushrod', code: 'SUSP' },
      { type: 'brakes', name: 'Sistema de Freios Carbono', code: 'BRAKES' },
      { type: 'sidepods', name: 'Laterais & Radiadores', code: 'SIDEPODS' },
    ]

    const existingGeneric = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && component_type != "engine" && component_type != "floor" && component_type != "diffuser" && season_year = ${seasonYear}`,
    })

    const configs = career.teams_config_frozen || []
    let createdCount = 0

    for (const cfg of configs) {
      const drivers = [
        { dId: cfg.driver1Id, carIdx: 1 as const },
        { dId: cfg.driver2Id, carIdx: 2 as const },
      ]

      for (const d of drivers) {
        for (const gen of genericTypes) {
          const hasInstalled = existingGeneric.some(
            (c) =>
              c.team_id === cfg.teamId &&
              c.car_index === d.carIdx &&
              c.component_type === gen.type &&
              c.is_installed,
          )

          if (!hasInstalled) {
            const serial = `PART-${shortId}-${seasonYear}-${cfg.teamCode}-C${d.carIdx}-${gen.code}-U1`
            const newUnit = await comRetry(() =>
              pb.collection('car_components').create<CarComponentRecord>({
                career_id: career.id,
                user_id: userId,
                team_id: cfg.teamId,
                car_index: d.carIdx,
                component_type: gen.type,
                component_name: `${gen.name} C${d.carIdx} (${cfg.teamCode})`,
                level: 1,
                condition_pct: 100,
                physical_serial: serial,
                season_year: seasonYear,
                driver_id: d.dId || '',
                manufacturer_id: cfg.teamId,
                status: 'ACTIVE_INSTALLED',
                mileage_km: 0,
                penalty_incurred: false,
                is_installed: true,
                usage_history: [],
                installation_history: [
                  {
                    car_index: d.carIdx,
                    action: 'INITIAL_INSTALL',
                    timestamp: new Date().toISOString(),
                    reason: `Montagem de fábrica: ${gen.name} Carro #${d.carIdx}`,
                  },
                ],
              }),
            )
            createdCount++
            existingGeneric.push(newUnit)
          }
        }
      }
    }

    return { createdCount }
  },

  /**
   * Administrador Inteligente de Inventário de PUs para Adversários (IA):
   * Executa a gestão autônoma de motores para as equipes não-gerenciadas pelo jogador.
   * Regras (PU-CONDITION-RACE-01 / REC-02 / ECON-AI-SOLVENCY-01):
   * 1. Acompanha o desgaste da PU ativa de cada adversário.
   * 2. Avalia risco de falha: se a condição da PU instalada cair abaixo de 35% (ou 25% em fim de semana crítico),
   *    busca no banco uma PU existente com melhor condição (>50%).
   * 3. Se nenhuma unidade do pool tiver condição aceitável (>40%), a IA decide solicitar uma nova unidade
   *    (5ª PU ou posterior), custando exatamente ECONOMY_COMPONENT_COSTS.extraPowerUnit (US$ 4.500.000).
   * 4. Valida e debita da carteira real da equipe IA via aiSolvencyService (HEALTHY/WATCH/DISTRESSED/INSOLVENT/RECOVERY/FAILED).
   *    Se a equipe não tiver recursos nem linha de crédito/emergency funding para a compra e não puder pagar,
   *    ela NÃO recebe peça grátis e segue com a PU degradada sofrendo as consequências esportivas.
   * 5. Se reinstalar uma unidade existente do banco, NÃO incorre em nova penalidade.
   * 6. Nunca toca nos carros ou motores da equipe gerenciada pelo jogador (escolha 100% humana).
   * 7. Compras e trocas registradas uma única vez com recibos idempotentes canônicos.
   */
  async processAiTeamsEngineManagement(params: {
    career: CareerRecord
    seasonEvent: SeasonEventRecord
  }): Promise<{
    swappedCount: number
    extraAllocatedCount: number
    penaltiesIncurred: Array<{ driverId: string; unitNumber: number; penaltyPositions: number }>
    insolvencyBlockedCount?: number
  }> {
    const { career, seasonEvent } = params
    const seasonYear = career.current_year || 2026
    const managedTeamId = career.managed_team_id
    const extraPuCost = ECONOMY_COMPONENT_COSTS.extraPowerUnit // US$ 4.500.000 canônico

    // Garante que todos os competidores possuem pool de 4 motores e peças genéricas
    await this.ensureAllCompetitorsEngineInventory(career, seasonYear)
    await this.ensureAllCompetitorsGenericComponentsInventory(career, seasonYear)

    // Obter estado de carreira para acesso às carteiras da IA via aiSolvencyService
    let careerState: CareerStateRecord | null =
      (career as any).careerState || (career as any).state || null
    if (!careerState) {
      try {
        careerState = await careerService.getCareerState(career.id)
      } catch {
        careerState = null
      }
    }

    // Buscar todos os motores ativos da temporada
    const allEngines = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && component_type = "engine" && season_year = ${seasonYear}`,
    })

    const enginesByDriver = new Map<string, CarComponentRecord[]>()
    for (const eng of allEngines) {
      if (eng.driver_id) {
        const list = enginesByDriver.get(eng.driver_id) || []
        list.push(eng)
        enginesByDriver.set(eng.driver_id, list)
      }
    }

    let swappedCount = 0
    let extraAllocatedCount = 0
    let insolvencyBlockedCount = 0
    const penaltiesIncurred: Array<{
      driverId: string
      unitNumber: number
      penaltyPositions: number
    }> = []

    for (const [driverId, driverPUs] of enginesByDriver.entries()) {
      const activeUnit = driverPUs.find((u) => u.is_installed)
      if (!activeUnit) continue

      // Proteção estrita do jogador: nunca alterar carros da equipe humana
      if (activeUnit.team_id === managedTeamId) continue

      const activeCondition = activeUnit.condition_pct ?? 100

      // Se o motor ativo estiver saudável (>= 35%), a IA mantém em uso
      if (activeCondition >= 35) continue

      // A IA precisa substituir o motor desgastado.
      // Procura se há no banco uma unidade já alocada com condição >= 50%
      const benchUsableUnits = driverPUs
        .filter((u) => !u.is_installed && (u.condition_pct ?? 100) >= 50 && u.status !== 'RETIRED')
        .sort((a, b) => (b.condition_pct ?? 100) - (a.condition_pct ?? 100))

      if (benchUsableUnits.length > 0) {
        // Reutiliza a melhor unidade disponível no banco (NÃO gera penalidade se já foi utilizada ou <= 4)
        const bestBench = benchUsableUnits[0]
        const swapRes = await this.substituteEngineUnit({
          careerId: career.id,
          carIndex: (activeUnit.car_index as 1 | 2) || 1,
          targetComponentId: bestBench.id,
          teamId: activeUnit.team_id,
          reason: `Decisão de IA: Substituição de motor degradado (${activeCondition}%) por PU #${bestBench.engine_unit_number} (${bestBench.condition_pct}%)`,
        })
        swappedCount++
        if (swapRes.penaltyEvent?.incurred) {
          penaltiesIncurred.push({
            driverId,
            unitNumber: swapRes.penaltyEvent.unitNumber,
            penaltyPositions: swapRes.penaltyEvent.gridPenaltyPositions,
          })
        }
      } else {
        // Todas as unidades do pool estão degradadas (<50%). A IA decide adquirir uma 5ª (ou posterior) unidade adicional.
        // Validação e débito rigoroso via aiSolvencyService: a IA não ganha PU de graça!
        const teamId = activeUnit.team_id
        let isAuthorized = true

        if (careerState && teamId) {
          const { wallet } = await aiSolvencyService.getOrCreateAiWallet({
            career,
            careerState,
            teamId,
          })

          const authResult = authorizeAndDebitAiExpense(
            wallet,
            {
              costUsd: extraPuCost,
              priority: 'RACE_COMPONENTS',
              actionType: COMPONENT_EXPENSE_ACTION_TYPES.EXTRA_POWER_UNIT,
              isEssentialComponent: true,
              description: `Compra de Power Unit física adicional (PU 5+) para piloto ${driverId}`,
              round: seasonEvent.round,
            },
            career.id,
            seasonYear,
          )

          if (authResult.authorized) {
            careerState = await aiSolvencyService.saveAiWallet(careerState, authResult.newWallet)
            if ((career as any).careerState) (career as any).careerState = careerState
            if ((career as any).state) (career as any).state = careerState
          } else {
            // Equipe não tem recursos nem crédito para cobrir a compra de nova PU
            isAuthorized = false
            insolvencyBlockedCount++
          }
        }

        if (isAuthorized) {
          const nextExtra = await this.allocateExtraEngineUnit({
            careerId: career.id,
            carIndex: (activeUnit.car_index as 1 | 2) || 1,
            cost: extraPuCost,
            driverId,
            teamId: activeUnit.team_id,
            isAiTeam: true,
          })
          extraAllocatedCount++

          // Instala a nova unidade no cockpit, incorrendo na penalidade FIA oficial
          const swapRes = await this.substituteEngineUnit({
            careerId: career.id,
            carIndex: (activeUnit.car_index as 1 | 2) || 1,
            targetComponentId: nextExtra.id,
            teamId: activeUnit.team_id,
            reason: `Decisão de IA: Alocação e instalação de nova PU física #${nextExtra.engine_unit_number} por exaustão do inventário`,
          })
          swappedCount++
          if (swapRes.penaltyEvent?.incurred) {
            penaltiesIncurred.push({
              driverId,
              unitNumber: swapRes.penaltyEvent.unitNumber,
              penaltyPositions: swapRes.penaltyEvent.gridPenaltyPositions,
            })
          }
        } else {
          // Bloqueio por solvência: segue com o motor degradado existente (<35%), sofrendo perda de potência e risco de quebra na corrida
          console.warn(
            `[AI-SOLVENCY] Equipe ${teamId} não possui liquidez nem crédito para adquirir PU extra de US$ 4.5M. Piloto ${driverId} segue com PU degradada (${activeCondition}%).`,
          )
        }
      }
    }

    return { swappedCount, extraAllocatedCount, penaltiesIncurred, insolvencyBlockedCount }
  },

  /**
   * AERO-TL/CAR-COMPONENTS-01D1A: Gestão estratégica autônoma de assoalho e difusor pela IA.
   * - Itera todas as equipes controladas pela IA (adversários) e avalia cada um dos seus 2 carros.
   * - NUNCA modifica os carros da equipe gerenciada pelo jogador (managed_team_id).
   * - Avalia peças atualmente instaladas vs reservas reais do inventário (sem fabricação gratuita).
   * - Calcula a penalização aerodinâmica atual usando calculateAeroComponentLapPenalty (canônica com
   *   deadband 8%, tetos 0,72s/0,44s, sensibilidade do circuito e fator aerodinâmico da equipe).
   * - Autoriza a substituição somente se TODAS as condições forem satisfeitas:
   *   1. Ganho estimado >= 0,12 segundo por volta;
   *   2. Diferença de condição superior a 20 pontos percentuais;
   *   3. Troca permitida pelo regulamento (!isParcFerme);
   *   4. Reserva física disponível e operacional.
   * - Executa a troca exclusivamente via substitutePhysicalComponent (preservando condição, km, serial e histórico).
   * - Idempotência estrita: AI_AERO_MGMT_{carreira}_{evento}_{rodada}_{equipe}_C{carro}_{componente}.
   */
  async processAiTeamsFloorDiffuserManagement(params: {
    career: CareerRecord
    seasonEvent: SeasonEventRecord
    circuit?: Circuit | string | null
    isParcFerme?: boolean
  }): Promise<AiAeroManagementResult> {
    const { career, seasonEvent, circuit: paramCircuit, isParcFerme = false } = params
    const seasonYear = career.current_year || 2026
    const managedTeamId = career.managed_team_id
    const round = seasonEvent.round ?? 1
    const eventId = seasonEvent.id || 'E1'

    // 1. Garante inventário físico de assoalho e difusor inicializado para todos os competidores
    await this.ensureAllCompetitorsFloorAndDiffuserInventory(career, seasonYear)

    // 2. Se parque fechado estiver ativo, o regulamento veda qualquer intervenção
    if (isParcFerme) {
      return {
        evaluatedTeamsCount: 0,
        evaluatedCarsCount: 0,
        swappedCount: 0,
        substitutions: [],
      }
    }

    // 3. Buscar todos os componentes de assoalho e difusor da temporada ativa nesta carreira
    // SIM-WEEKEND-DEADLOCK-01: resultado da query nunca pode vir undefined para os .find/.filter abaixo.
    const allAeroComps =
      (await pb.collection('car_components').getFullList<CarComponentRecord>({
        filter: `career_id = "${career.id}" && (component_type = "floor" || component_type = "diffuser") && season_year = ${seasonYear}`,
      })) || []

    // 4. Resolver sensibilidade aerodinâmica do circuito canônico
    const resolvedCircuit =
      paramCircuit ||
      circuits.find((c) => c.id === seasonEvent.circuit_id) ||
      seasonEvent.circuit_id
    const circuitSens = getCircuitAeroSensitivity(resolvedCircuit)

    // 5. Identificar equipes da IA (ignorando estritamente a equipe do jogador)
    const teamsInInventory = Array.from(new Set(allAeroComps.map((c) => c.team_id).filter(Boolean)))
    const aiTeamIds = teamsInInventory.filter((tId) => tId !== managedTeamId)

    let evaluatedTeamsCount = 0
    let evaluatedCarsCount = 0
    let swappedCount = 0
    const substitutions: AiAeroSubstitutionEvent[] = []

    const partTypes: Array<'floor' | 'diffuser'> = ['floor', 'diffuser']

    // AERO-MGMT-429-01: os recibos desta rodada, carregados UMA vez.
    // Antes: uma consulta por peça (44 consultas). Agora: uma só, com o prefixo
    // da rodada. Se a consulta falhar, o Set fica vazio e o comportamento é o
    // antigo (tenta, e a chave única do recibo decide) — nunca bloqueia.
    const recibosDaIaAeroNestaRodada = new Set<string>()
    try {
      const prefixo = `AI_AERO_MGMT_${career.id}_${eventId}_${round}_`
      const recibos = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
        filter: `career_id = "${career.id}" && idempotency_key ~ "${prefixo}"`,
        fields: 'idempotency_key',
      })
      for (const r of recibos) {
        if (r.idempotency_key) recibosDaIaAeroNestaRodada.add(r.idempotency_key)
      }
    } catch {
      /* sem a lista, segue o caminho antigo: a chave única decide */
    }

    for (const teamId of aiTeamIds) {
      evaluatedTeamsCount++

      // Fator aerodinâmico de downforce da equipe adversária
      const teamDef = teams.find((t) => t.id === teamId)
      const teamAeroDownforce = teamDef?.carBaseline?.aeroDownforce ?? 80
      const teamAeroFactor = getTeamAeroFactor(teamAeroDownforce)

      for (const carIndex of [1, 2] as const) {
        evaluatedCarsCount++

        // Localizar as peças ativas atuais deste carro
        let activeFloor = allAeroComps.find(
          (c) =>
            c.team_id === teamId &&
            c.car_index === carIndex &&
            c.component_type === 'floor' &&
            c.is_installed,
        )
        let activeDiffuser = allAeroComps.find(
          (c) =>
            c.team_id === teamId &&
            c.car_index === carIndex &&
            c.component_type === 'diffuser' &&
            c.is_installed,
        )

        for (const partType of partTypes) {
          const activePart = partType === 'floor' ? activeFloor : activeDiffuser
          if (!activePart) continue

          const idempotencyKey = `AI_AERO_MGMT_${career.id}_${eventId}_${round}_${teamId}_C${carIndex}_${partType}`

          // AERO-MGMT-429-01 (26/12/2026) — ESTA CONSULTA, NO LAÇO, ESTOURAVA O LIMITE.
          //
          // MEDIDO nos logs de 25/12/2026 22:52: centenas de
          // "PATCH /api/collections/car_components/records/... -> 429 Too Many Requests".
          // A varredura é 11 equipes x 2 carros x 2 peças = 44 itens, e CADA item
          // fazia uma consulta de recibo AQUI + ~5 chamadas dentro de
          // `substitutePhysicalComponent` (busca, update, 2 consultas de custo,
          // lançamento). São ~260 requisições em sequência, sem pausa: o
          // PocketBase responde 429 e o fechamento do GP fica minutos travado.
          //
          // A consulta por item virou UMA consulta por execução: os recibos desta
          // rodada são carregados de uma vez, acima do laço, e o `Set` responde.
          // Idempotência preservada — o critério é o mesmo `idempotency_key`.
          if (recibosDaIaAeroNestaRodada.has(idempotencyKey)) {
            continue
          }

          const activeCondition = activePart.condition_pct ?? 100

          // Consultar exclusivamente as peças reservas reais do inventário deste carro
          const benchUnits = allAeroComps.filter(
            (c) =>
              c.team_id === teamId &&
              c.component_type === partType &&
              !c.is_installed &&
              (c.car_index === carIndex || !c.car_index) &&
              c.status !== 'RETIRED' &&
              (c.condition_pct ?? 100) > 0,
          )

          if (benchUnits.length === 0) {
            continue
          }

          // Penalização atual do carro com o conjunto instalado
          const curFloorWear = Math.max(0, 100 - (activeFloor?.condition_pct ?? 100))
          const curDiffWear = Math.max(0, 100 - (activeDiffuser?.condition_pct ?? 100))
          const currentPenalty = calculateAeroComponentLapPenalty(
            curFloorWear,
            curDiffWear,
            circuitSens,
            teamAeroFactor,
          )

          // Avaliar melhor reserva elegível
          let bestBench: CarComponentRecord | null = null
          let bestGain = 0
          let bestCondDiff = 0

          for (const bench of benchUnits) {
            const benchCondition = bench.condition_pct ?? 100
            const condDiff = benchCondition - activeCondition

            // Condição 2: Diferença de condição superior a 20 pontos percentuais
            if (condDiff <= 20) continue

            const benchWear = Math.max(0, 100 - benchCondition)
            const candidatePenalty =
              partType === 'floor'
                ? calculateAeroComponentLapPenalty(
                    benchWear,
                    curDiffWear,
                    circuitSens,
                    teamAeroFactor,
                  )
                : calculateAeroComponentLapPenalty(
                    curFloorWear,
                    benchWear,
                    circuitSens,
                    teamAeroFactor,
                  )

            const estimatedGain = Math.round((currentPenalty - candidatePenalty) * 1000) / 1000

            // Condição 1: Ganho estimado >= 0,12 segundo por volta
            if (estimatedGain >= 0.12 && estimatedGain > bestGain) {
              bestGain = estimatedGain
              bestBench = bench
              bestCondDiff = condDiff
            }
          }

          // Se nenhuma reserva atende a todas as condições, mantém a peça atual
          if (!bestBench || bestGain < 0.12) {
            continue
          }

          // Executar substituição via serviço canônico com recibo e integridade
          const partLabel = partType === 'floor' ? 'Assoalho' : 'Difusor'
          const swapRes = await this.substitutePhysicalComponent({
            careerId: career.id,
            carIndex,
            targetComponentId: bestBench.id,
            reason: `Decisão de IA: Substituição de ${partLabel} degradado (${activeCondition}%) por reserva #${bestBench.physical_serial || bestBench.id} (${bestBench.condition_pct}%) — ganho estimado +${bestGain.toFixed(3)}s/volta`,
            idempotencyKey,
            metadata: {
              decisionOrigin: 'AI_STRATEGIC_MANAGEMENT',
              careerId: career.id,
              eventId,
              round,
              teamId,
              carIndex,
              componentType: partType,
              conditionBefore: activeCondition,
              conditionAfter: bestBench.condition_pct,
              conditionGainPct: bestCondDiff,
              estimatedLapGainS: bestGain,
              circuitSensitivity: circuitSens,
              teamAeroFactor,
            },
          })

          swappedCount++

          // Atualizar referências locais ativas para a próxima peça
          if (partType === 'floor') {
            activeFloor = swapRes.installedUnit
          } else {
            activeDiffuser = swapRes.installedUnit
          }

          // Atualizar o pool local em memória
          const oldIdx = allAeroComps.findIndex((c) => c.id === activePart.id)
          if (oldIdx >= 0 && swapRes.uninstalledUnit) {
            allAeroComps[oldIdx] = swapRes.uninstalledUnit
          }
          const newIdx = allAeroComps.findIndex((c) => c.id === bestBench.id)
          if (newIdx >= 0) {
            allAeroComps[newIdx] = swapRes.installedUnit
          }

          substitutions.push({
            teamId,
            carIndex,
            componentType: partType,
            uninstalledId: swapRes.uninstalledUnit?.id,
            uninstalledSerial: swapRes.uninstalledUnit?.physical_serial,
            installedId: swapRes.installedUnit.id,
            installedSerial: swapRes.installedUnit.physical_serial,
            conditionBefore: activeCondition,
            conditionAfter: bestBench.condition_pct,
            conditionGainPct: bestCondDiff,
            estimatedGainS: bestGain,
            receiptIdempotencyKey: idempotencyKey,
          })
        }
      }
    }

    return {
      evaluatedTeamsCount,
      evaluatedCarsCount,
      swappedCount,
      substitutions,
    }
  },

  /**
   * Contrato de integração para o futuro Race Engine:
   * Registra a utilização controlada e o desgaste de uma unidade de potência com persistência atômica e idempotente.
   */
  /**
   * Recupera o histórico canônico de utilização de uma PU em sessões de pista,
   * distinguindo-o estritamente do histórico de instalações/remoções.
   */
  getEngineUsageHistory(comp: CarComponentRecord): ComponentUsageEvent[] {
    if (!comp.usage_history) return []
    if (Array.isArray(comp.usage_history)) return comp.usage_history
    if (typeof comp.usage_history === 'string') {
      try {
        return JSON.parse(comp.usage_history)
      } catch {
        return []
      }
    }
    return []
  },

  /**
   * Contrato de integração para o Race Engine:
   * Registra a utilização controlada e o desgaste de uma unidade de potência com persistência atômica e idempotente.
   * Suporta chamada com objeto canônico EngineWearSimulationInput ou assinatura posicional legada.
   */
  async recordEngineUsage(
    inputOrCareerId: EngineWearSimulationInput | string,
    legacyCompId?: string,
    legacyOpts?: Partial<EngineWearSimulationInput>,
    legacyIdKey?: string,
  ): Promise<CarComponentRecord> {
    const input: EngineWearSimulationInput =
      typeof inputOrCareerId === 'string'
        ? {
            careerId: inputOrCareerId,
            componentId: legacyCompId || '',
            sessionType: legacyOpts?.sessionType || 'RACE',
            distanceKm: legacyOpts?.distanceKm ?? 0,
            stressLevel: legacyOpts?.stressLevel || 'BALANCED',
            operatingTempC: legacyOpts?.operatingTempC || 110,
            circuitId: legacyOpts?.circuitId,
            round: legacyOpts?.round,
            idempotencyKey:
              legacyIdKey || `ENGINE_USAGE_${inputOrCareerId}_${legacyCompId}_${Date.now()}`,
          }
        : inputOrCareerId

    const {
      careerId,
      componentId,
      sessionType,
      distanceKm,
      stressLevel = 'MEDIUM',
      operatingTempC = 110,
      circuitId,
      round,
      idempotencyKey,
    } = input

    // 1. Verificar idempotência via recibo
    const existingReceipt = await pb
      .collection('career_receipts')
      .getFullList<CareerReceiptRecord>({
        filter: `idempotency_key = "${idempotencyKey}"`,
      })

    const unit = await pb.collection('car_components').getOne<CarComponentRecord>(componentId)
    if (!unit || unit.career_id !== careerId) {
      throw new Error('Componente físico de motor não encontrado.')
    }

    if (existingReceipt.length > 0) {
      // Já processado (idempotente)
      return unit
    }

    // Se a distância for comprovadamente zero ou negativa (ex: DNS), o desgaste é estritamente nulo
    if (distanceKm <= 0) {
      return unit
    }

    // 2. Obter o multiplicador regulamentar publicado/snapshot da carreira
    const admWearMultiplier =
      await engineWearConfigService.getEffectiveMultiplierForCareer(careerId)

    // 3. Calcular desgaste calibrado para durabilidade média de 4–6 fins de semana completos por PU
    // Um fim de semana padrão totaliza ~380km (Treinos ~50km, Quali ~30km, GP ~300km)
    // Consumo médio calibrado por GP: ~15% a ~19% (GP 300km) + Treinos/Quali (~3% a ~4%) = ~18-22% por fim de semana
    // 100% / ~20% = ~5 fins de semana de vida útil média (4 fins de semana em modo agressivo/quente; 6 em modo conservador)
    const baseWearPerKm = 0.055 // ~16.5% por 300km de corrida em esforço padrão
    let stressMultiplier = 1.0
    if (stressLevel === 'LOW') stressMultiplier = 0.78 // Conservador: dura ~5.5-6.5 fins de semana
    if (stressLevel === 'HIGH') stressMultiplier = 1.28 // Agressivo: dura ~4 fins de semana
    if (stressLevel === 'EXTREME') stressMultiplier = 1.55 // Extremo: risco elevado e aceleração de desgaste

    // Temperatura de operação (temperaturas acima de 115°C penalizam termicamente a unidade)
    let tempFactor = 1.0
    if (operatingTempC > 125) {
      tempFactor = 1.3
    } else if (operatingTempC > 115) {
      tempFactor = 1.15
    } else if (operatingTempC < 100) {
      tempFactor = 0.95
    }

    const calculatedWear =
      distanceKm * baseWearPerKm * stressMultiplier * tempFactor * admWearMultiplier
    const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
    const newCondition = Math.max(0, Math.round((unit.condition_pct - wearDelta) * 10) / 10)
    const newMileage = (unit.mileage_km || 0) + distanceKm

    // Diagnóstico de falha e perda de rendimento progressiva
    let mechanicalFault: string | null = null
    if (newCondition < 15) {
      mechanicalFault =
        'Degradação crítica: Perda severa de potência (~15-20%) e alto risco de quebra mecânica súbita'
    } else if (newCondition < 30) {
      mechanicalFault =
        'Desgaste elevado: Perda perceptível de potência (~5-8%) e risco moderado de falha de ignição'
    } else if (newCondition < 50) {
      mechanicalFault = 'Desgaste moderado: Leve perda de rendimento em altas rotações (~2-3%)'
    }

    const usageEvent: ComponentUsageEvent = {
      sessionType,
      round,
      circuitId,
      distanceKm,
      wearDeltaPct: wearDelta,
      conditionBeforePct: unit.condition_pct,
      conditionAfterPct: newCondition,
      operatingTempC,
      stressLevel,
      mechanicalFault,
      idempotencyKey,
      timestamp: new Date().toISOString(),
    }

    const prevHistory = unit.usage_history || []
    const updatedHistory = [...prevHistory, usageEvent]

    // 3. Persistir histórico e novo desgaste no componente
    const updatedUnit = await pb.collection('car_components').update<CarComponentRecord>(unit.id, {
      condition_pct: newCondition,
      mileage_km: newMileage,
      usage_history: updatedHistory,
    })

    // 4. Gravar recibo canônico de idempotência (P0-IDEMPOTENCIA-RECEIPTS-01:
    // conflito de chave única vira replay idempotente; outro 400 sobe como erro)
    const userId = pb.authStore.record?.id || ''
    await criarReciboIdempotente({
      career_id: careerId,
      user_id: userId,
      action_type: 'ENGINE_USAGE_RECORDED',
      idempotency_key: idempotencyKey,
      payload: {
        componentId,
        serial: unit.physical_serial,
        sessionType,
        distanceKm,
        wearDelta,
        previousCondition: unit.condition_pct,
        newCondition,
        newMileage,
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED',
    })

    return updatedUnit
  },

  /**
   * CAR-COMPONENTS-01C1: Registro canônico de desgaste físico de Assoalho e Difusor.
   * - Identifica peça fisicamente instalada (is_installed = true). Peças no estoque são ignoradas.
   * - Aplica taxa por km centralizada de FLOOR_DIFFUSER_WEAR_COEFFICIENTS.
   * - Preserva histórico e quilometragem sem restauração indevida.
   * - Idempotente via career_receipts.
   */
  async recordFloorDiffuserUsage(
    input: FloorDiffuserWearSimulationInput,
  ): Promise<CarComponentRecord> {
    const {
      careerId,
      componentId,
      sessionType,
      distanceKm,
      circuitId,
      round,
      trackName,
      idempotencyKey,
    } = input

    // 1. Verificar idempotência via recibo
    const existingReceipt = await pb
      .collection('career_receipts')
      .getFullList<CareerReceiptRecord>({
        filter: `idempotency_key = "${idempotencyKey}"`,
      })

    const unit = await pb.collection('car_components').getOne<CarComponentRecord>(componentId)
    if (!unit || unit.career_id !== careerId) {
      throw new Error('Componente físico de assoalho/difusor não encontrado.')
    }

    if (existingReceipt.length > 0) {
      // Já processado (idempotente)
      return unit
    }

    // Apenas componentes fisicamente montados no carro sofrem desgaste
    if (!unit.is_installed) {
      return unit
    }

    // Se distância for zero (ex: DNS), desgaste é nulo
    if (distanceKm <= 0) {
      return unit
    }

    // Resolução do multiplicador canônico publicado / snapshot por carreira (ADM-COMPONENT-WEAR-TUNING-01)
    let aeroMultiplier = 1.0
    try {
      const { aeroWearConfigService } = await import('@/services/aeroWearConfigService')
      aeroMultiplier = await aeroWearConfigService.getEffectiveMultiplierForCareer(careerId)
    } catch {
      aeroMultiplier = 1.0
    }

    const compType = unit.component_type as 'floor' | 'diffuser'
    const baseRate = FLOOR_DIFFUSER_WEAR_COEFFICIENTS.baseWearPerKm[compType] || 0.02
    const rate = baseRate * aeroMultiplier
    const calculatedWear = distanceKm * rate
    const wearDelta = Math.min(100, Math.max(0.1, Math.round(calculatedWear * 10) / 10))
    const newCondition = Math.max(0, Math.round((unit.condition_pct - wearDelta) * 10) / 10)
    const newMileage = (unit.mileage_km || 0) + distanceKm

    const usageEvent: ComponentUsageEvent = {
      sessionType,
      round,
      circuitId,
      trackName,
      distanceKm,
      wearDeltaPct: wearDelta,
      conditionBeforePct: unit.condition_pct,
      conditionAfterPct: newCondition,
      idempotencyKey,
      timestamp: new Date().toISOString(),
    }

    const prevHistory = unit.usage_history || []
    const updatedHistory = [...prevHistory, usageEvent]

    // Atualizar no banco
    const updatedUnit = await pb.collection('car_components').update<CarComponentRecord>(unit.id, {
      condition_pct: newCondition,
      mileage_km: newMileage,
      usage_history: updatedHistory,
    })

    // Gravar recibo canônico de idempotência (P0-IDEMPOTENCIA-RECEIPTS-01)
    const userId = pb.authStore.record?.id || ''
    await criarReciboIdempotente({
      career_id: careerId,
      user_id: userId,
      action_type: 'AERO_USAGE_RECORDED',
      idempotency_key: idempotencyKey,
      payload: {
        componentId,
        serial: unit.physical_serial,
        componentType: unit.component_type,
        sessionType,
        distanceKm,
        wearDelta,
        previousCondition: unit.condition_pct,
        newCondition,
        newMileage,
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED',
    })

    return updatedUnit
  },

  /**
   * CAR-COMPONENTS-01C1: Processamento centralizado de desgaste de assoalho e difusor para todos
   * os competidores do evento (jogador e IA, cobrindo universos de 22, 44 e 66 pilotos).
   * - Considera apenas peças instaladas (is_installed = true).
   * - Corrida completa = distância nominal total.
   * - DNF = proporcional às voltas efetivamente completadas.
   * - DNS = 0 km (desgaste zero).
   * - Bandeira vermelha / suspensão = km efetivamente completados até a interrupção (nenhum consumo no relógio parado).
   * - Idempotência canônica garantida por recibo por evento e peça.
   */
  /**
   * PU-INTEGRITY-C1: Processamento centralizado de desgaste de Unidades de Potência (motores)
   * para todos os competidores do evento (jogador e IA, cobrindo universos de 22, 44 e 66 pilotos).
   * - Considera apenas a PU instalada na sessão de corrida para cada carro.
   * - Corrida completa = distância nominal total percorrida pelo piloto.
   * - DNF = proporcional às voltas efetivamente completadas pelo piloto (voltas × extensão do circuito).
   * - DNS = 0 km (desgaste rigorosamente zero, sem uso fictício).
   * - Desclassificação (DSQ) não apaga os km rodados.
   * - Bandeira vermelha / suspensão = km efetivamente completados até a interrupção.
   * - Idempotência canônica garantida por recibo ENGINE_USAGE_RECORDED.
   */
  async processEngineWearForEvent(params: {
    career: CareerRecord
    event: SeasonEventRecord
    sessionType: 'RACE'
    circuitLaps: number
    lapKm: number
    driverResults?: Array<{
      driverId: string
      status: string
      dnfLap?: number | null
      lapsCompleted?: number | null
      effectiveDistanceKm?: number | null
    }>
    effectiveDistanceKm?: number
    terminationLap?: number
    customIdempotencyPrefix?: string
    operatingTempC?: number
    stressLevel?: 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME' | 'BALANCED'
  }): Promise<{ updatedCount: number; receiptsCreated: number }> {
    const {
      career,
      event,
      sessionType,
      circuitLaps,
      lapKm,
      driverResults = [],
      effectiveDistanceKm,
      terminationLap,
      customIdempotencyPrefix,
      operatingTempC = 110,
      stressLevel = 'BALANCED',
    } = params

    const seasonYear = career.current_year || 2026
    await this.ensureAllCompetitorsEngineInventory(career, seasonYear)

    // Buscar todos os motores instalados nesta temporada
    const installedEngines = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && component_type = "engine" && is_installed = true && season_year = ${seasonYear}`,
    })

    const nominalKm =
      effectiveDistanceKm !== undefined
        ? effectiveDistanceKm
        : Math.round(lapKm * (terminationLap !== undefined ? terminationLap : circuitLaps))

    let updatedCount = 0
    let receiptsCreated = 0
    const prefix = customIdempotencyPrefix || 'ENGINE_USAGE'

    for (const comp of installedEngines) {
      if (!comp.is_installed) continue

      let effectiveKm = nominalKm
      const driverRes = driverResults.find((r) => r.driverId === comp.driver_id)

      if (driverRes) {
        if (driverRes.status === 'DNS') {
          effectiveKm = 0
        } else if (
          driverRes.effectiveDistanceKm !== undefined &&
          driverRes.effectiveDistanceKm !== null
        ) {
          // Distância individual efetiva explícita (maior precisão registrada)
          effectiveKm = Math.round(driverRes.effectiveDistanceKm)
        } else if (
          driverRes.status === 'DNF_MECHANICAL' ||
          driverRes.status === 'DNF_COLLISION' ||
          (driverRes.dnfLap !== undefined &&
            driverRes.dnfLap !== null &&
            driverRes.status !== 'FINISHED')
        ) {
          const completedLaps = Math.max(0, driverRes.dnfLap || 0)
          const validLaps =
            terminationLap !== undefined ? Math.min(completedLaps, terminationLap) : completedLaps
          effectiveKm = Math.round(lapKm * validLaps)
        } else if (driverRes.lapsCompleted !== undefined && driverRes.lapsCompleted !== null) {
          // Piloto classificado/retardatário com registro explícito de voltas completadas
          const completedLaps = Math.max(0, driverRes.lapsCompleted)
          const validLaps =
            terminationLap !== undefined ? Math.min(completedLaps, terminationLap) : completedLaps
          effectiveKm = Math.round(lapKm * validLaps)
        } else if (terminationLap !== undefined) {
          effectiveKm = Math.round(lapKm * terminationLap)
        }
      } else if (terminationLap !== undefined) {
        effectiveKm = Math.round(lapKm * terminationLap)
      }

      if (effectiveKm <= 0) {
        // DNS ou 0 voltas: desgaste estritamente zero
        continue
      }

      const idempotencyKey = `${prefix}_${career.id}_${event.id}_${sessionType}_${comp.id}`

      try {
        await this.recordEngineUsage({
          careerId: career.id,
          componentId: comp.id,
          sessionType,
          distanceKm: effectiveKm,
          stressLevel,
          operatingTempC,
          circuitId: event.circuit_id,
          round: event.round,
          idempotencyKey,
        })
        updatedCount++
        receiptsCreated++
      } catch (err) {
        console.warn(`Aviso: falha ao registrar desgaste de motor para componente ${comp.id}:`, err)
      }
    }

    return { updatedCount, receiptsCreated }
  },

  async processFloorDiffuserWearForEvent(params: {
    career: CareerRecord
    event: SeasonEventRecord
    sessionType: 'SPRINT' | 'RACE'
    circuitLaps: number
    lapKm: number
    driverResults?: Array<{
      driverId: string
      status: string
      dnfLap?: number | null
      lapsCompleted?: number | null
      effectiveDistanceKm?: number | null
    }>
    effectiveDistanceKm?: number
    terminationLap?: number
    customIdempotencyPrefix?: string
  }): Promise<{ updatedCount: number; receiptsCreated: number }> {
    const {
      career,
      event,
      sessionType,
      circuitLaps,
      lapKm,
      driverResults = [],
      effectiveDistanceKm,
      terminationLap,
      customIdempotencyPrefix,
    } = params

    const seasonYear = career.current_year || 2026
    // Garante que o inventário físico de todos os competidores exista
    await this.ensureAllCompetitorsFloorAndDiffuserInventory(career, seasonYear)
    await this.ensureAllCompetitorsEngineInventory(career, seasonYear)

    // Buscar componentes de assoalho e difusor instalados
    const installedAero = await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${career.id}" && (component_type = "floor" || component_type = "diffuser") && is_installed = true && season_year = ${seasonYear}`,
    })

    const nominalKm =
      effectiveDistanceKm !== undefined
        ? effectiveDistanceKm
        : Math.round(lapKm * (terminationLap !== undefined ? terminationLap : circuitLaps))

    let updatedCount = 0
    let receiptsCreated = 0

    const prefix = customIdempotencyPrefix || 'AERO_USAGE'

    for (const comp of installedAero) {
      if (!comp.is_installed) continue

      // Determinar quilometragem percorrida pelo piloto deste carro
      let effectiveKm = nominalKm
      const driverRes = driverResults.find((r) => r.driverId === comp.driver_id)

      if (driverRes) {
        if (driverRes.status === 'DNS') {
          effectiveKm = 0
        } else if (
          driverRes.effectiveDistanceKm !== undefined &&
          driverRes.effectiveDistanceKm !== null
        ) {
          effectiveKm = Math.round(driverRes.effectiveDistanceKm)
        } else if (
          driverRes.status === 'DNF_MECHANICAL' ||
          driverRes.status === 'DNF_COLLISION' ||
          (driverRes.dnfLap !== undefined &&
            driverRes.dnfLap !== null &&
            driverRes.status !== 'FINISHED')
        ) {
          const completedLaps = Math.max(0, driverRes.dnfLap || 0)
          const validLaps =
            terminationLap !== undefined ? Math.min(completedLaps, terminationLap) : completedLaps
          effectiveKm = Math.round(lapKm * validLaps)
        } else if (driverRes.lapsCompleted !== undefined && driverRes.lapsCompleted !== null) {
          const completedLaps = Math.max(0, driverRes.lapsCompleted)
          const validLaps =
            terminationLap !== undefined ? Math.min(completedLaps, terminationLap) : completedLaps
          effectiveKm = Math.round(lapKm * validLaps)
        } else if (terminationLap !== undefined) {
          effectiveKm = Math.round(lapKm * terminationLap)
        }
      } else if (terminationLap !== undefined) {
        effectiveKm = Math.round(lapKm * terminationLap)
      }

      if (effectiveKm <= 0) {
        // DNS ou 0 voltas: desgaste estritamente zero
        continue
      }

      const idempotencyKey = `${prefix}_${career.id}_${event.id}_${sessionType}_${comp.id}`

      try {
        await this.recordFloorDiffuserUsage({
          careerId: career.id,
          componentId: comp.id,
          sessionType,
          distanceKm: effectiveKm,
          circuitId: event.circuit_id,
          round: event.round,
          trackName: event.track_name,
          idempotencyKey,
        })
        updatedCount++
        receiptsCreated++
      } catch (err) {
        console.warn(`Aviso: falha ao registrar desgaste aero para componente ${comp.id}:`, err)
      }
    }

    return { updatedCount, receiptsCreated }
  },

  /**
   * CAR-PAGE-LOAD-PERF-01: Lista os componentes mecânicos da carreira do jogador
   * Suporta filtros opcionais por seasonYear e teamId, além de projeção leve (omitHistory)
   * que evita baixar usage_history/installation_history pesados na listagem de inventário.
   */
  async getCarComponents(
    careerId: string,
    teamIdOrSeasonYear?: string | number,
    omitHistoryOrOptions?:
      | boolean
      | {
          teamId?: string
          omitHistory?: boolean
        },
    seasonYearParam?: number,
  ): Promise<CarComponentRecord[]> {
    let resolvedSeasonYear: number | undefined
    let resolvedTeamId: string | undefined
    let resolvedOmitHistory = false

    if (typeof teamIdOrSeasonYear === 'string') {
      // Chamada moderna: getCarComponents(careerId, teamId, omitHistory?, seasonYear?)
      resolvedTeamId = teamIdOrSeasonYear
      if (typeof omitHistoryOrOptions === 'boolean') {
        resolvedOmitHistory = omitHistoryOrOptions
      } else if (typeof omitHistoryOrOptions === 'object' && omitHistoryOrOptions !== null) {
        resolvedOmitHistory = !!omitHistoryOrOptions.omitHistory
        if (omitHistoryOrOptions.teamId) resolvedTeamId = omitHistoryOrOptions.teamId
      }
      resolvedSeasonYear = seasonYearParam
    } else if (typeof teamIdOrSeasonYear === 'number') {
      // Chamada legada: getCarComponents(careerId, seasonYear?, options?)
      resolvedSeasonYear = teamIdOrSeasonYear
      if (typeof omitHistoryOrOptions === 'object' && omitHistoryOrOptions !== null) {
        resolvedTeamId = omitHistoryOrOptions.teamId
        resolvedOmitHistory = !!omitHistoryOrOptions.omitHistory
      } else if (typeof omitHistoryOrOptions === 'boolean') {
        resolvedOmitHistory = omitHistoryOrOptions
      }
    } else if (typeof omitHistoryOrOptions === 'object' && omitHistoryOrOptions !== null) {
      resolvedTeamId = omitHistoryOrOptions.teamId
      resolvedOmitHistory = !!omitHistoryOrOptions.omitHistory
    }

    const filterParts: string[] = [`career_id = "${careerId}"`]
    if (resolvedSeasonYear) {
      filterParts.push(`season_year = ${resolvedSeasonYear}`)
    }
    if (resolvedTeamId) {
      filterParts.push(`team_id = "${resolvedTeamId}"`)
    }

    const queryOptions: Record<string, any> = {
      filter: filterParts.join(' && '),
      sort: 'car_index,component_type,engine_unit_number',
    }

    if (resolvedOmitHistory) {
      queryOptions.fields =
        'id,career_id,user_id,team_id,car_index,component_type,component_name,level,condition_pct,engine_unit_number,physical_serial,season_year,driver_id,manufacturer_id,status,mileage_km,penalty_incurred,is_installed,created,updated'
    }

    return await pb.collection('car_components').getFullList<CarComponentRecord>(queryOptions)
  },

  /**
   * Revisa ou troca peça mecânica (aplica custo no ledger canônico)
   */
  async repairComponent(
    componentId: string,
    careerId: string,
    cost: number,
  ): Promise<CarComponentRecord> {
    const state = await careerService.getCareerState(careerId)
    if (!state) throw new Error('Estado financeiro não encontrado')

    // INV-04 / INV-05 e FIN-01B2B: Reparo de componente é despesa operacional essencial para continuidade do carro
    const career = await careerService.getCareerById(careerId)
    const check = authorizeFinancialExpense({
      career,
      careerState: state,
      cost,
      actionType: 'COMPONENT_REPAIR',
      explicitNature: 'OPERATIONAL_ESSENTIAL',
    })

    if (!check.allowed) {
      throw new Error(check.reason || 'Operação financeira não permitida pelas regras da FIA.')
    }

    const idempotencyKey = `REPAIR_${careerId}_${componentId}_${Date.now()}`

    // Executa operação financeira atômica no servidor
    await careerService.executeFinancialOperation({
      careerId,
      idempotencyKey,
      actionType: 'COMPONENT_REPAIR',
      cost,
      countsAgainstCostCap: true,
      description: `Revisão de componente mecânico ${componentId}`,
      metadata: { componentId, cost },
    })

    // Restaura condição para 100%
    return await pb.collection('car_components').update<CarComponentRecord>(componentId, {
      condition_pct: 100,
    })
  },

  /**
   * Lista projetos de P&D ativos e concluídos
   */
  async getRDProjects(careerId: string): Promise<RDProjectRecord[]> {
    return await pb.collection('rd_projects').getFullList<RDProjectRecord>({
      filter: `career_id = "${careerId}"`,
      sort: '-created',
    })
  },

  /**
   * Inicia novo projeto de P&D com sorte técnica 70/25/5% (bom/normal/ruim) conforme Documento Mestre
   */
  async startRDProject(
    careerId: string,
    input: {
      name: string
      category: 'aero' | 'chassis' | 'powertrain' | 'reliability'
      cost: number
      durationRounds: number
    },
  ): Promise<RDProjectRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const state = await careerService.getCareerState(careerId)
    if (!state) throw new Error('Estado da carreira não encontrado')

    // INV-04 / INV-05 e FIN-01B2B: Validador canônico de gastos discricionários com controle de dívidas
    const career = await careerService.getCareerById(careerId)
    const check = authorizeFinancialExpense({
      career,
      careerState: state,
      cost: input.cost,
      actionType: 'RD_PROJECT_STARTED',
    })

    if (!check.allowed) {
      throw new Error(
        check.reason ||
          `Bloqueio regulamentar: o projeto não atende aos requisitos de caixa ou teto anual.`,
      )
    }

    // Sorte técnica com probabilidades canônicas: 70% normal, 25% excelente, 5% ruim
    const roll = Math.random() * 100
    let outcome: 'EXCELLENT' | 'NORMAL' | 'POOR' = 'NORMAL'
    let boostVal = 8
    if (roll < 25) {
      outcome = 'EXCELLENT'
      boostVal = 15
    } else if (roll > 95) {
      outcome = 'POOR'
      boostVal = 2
    }

    const idempotencyKey = `RD_${careerId}_${input.category}_${Date.now()}`

    // 1. Debita financeiro de forma atômica no servidor com validação do ledger
    await careerService.executeFinancialOperation({
      careerId,
      idempotencyKey,
      actionType: 'RD_PROJECT_STARTED',
      cost: input.cost,
      countsAgainstCostCap: true,
      description: `Início de Projeto de P&D: ${input.name} (${input.category})`,
      metadata: {
        name: input.name,
        category: input.category,
        durationRounds: input.durationRounds,
        outcome,
      },
    })

    // 2. Grava projeto de P&D
    const project = await pb.collection('rd_projects').create<RDProjectRecord>({
      career_id: careerId,
      user_id: userId,
      name: input.name,
      category: input.category,
      cost: input.cost,
      duration_rounds: input.durationRounds,
      rounds_remaining: input.durationRounds,
      status: 'IN_PROGRESS',
      outcome_quality: outcome,
      attribute_boost: { [input.category]: boostVal },
    })

    return project
  },

  /**
   * Upgrade de instalações com custo real consumido pelo ledger canônico (INV-06)
   */
  async upgradeFacility(
    careerId: string,
    facilityCode: string,
    targetLevel: number,
  ): Promise<CareerStateRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const state = await careerService.getCareerState(careerId)
    if (!state) throw new Error('Estado da carreira não encontrado')

    const currentLevel = (state.facilities_state?.[facilityCode] || 1) as number
    if (targetLevel <= currentLevel) {
      throw new Error(`A instalação já está no nível ${currentLevel}.`)
    }
    if (targetLevel > 5) {
      throw new Error('Nível máximo da instalação é 5.')
    }

    // Custo de upgrade exponencial conforme Documento Mestre: Nível 2 = $4M, 3 = $8M, 4 = $15M, 5 = $25M
    const costMap: Record<number, number> = {
      2: 4_000_000,
      3: 8_000_000,
      4: 15_000_000,
      5: 25_000_000,
    }
    const cost = costMap[targetLevel] || 10_000_000

    // Validação independente de teto, caixa e dívidas (FIN-01B2B) no cliente
    const career = await careerService.getCareerById(careerId)
    const check = authorizeFinancialExpense({
      career,
      careerState: state,
      cost,
      actionType: 'FACILITY_UPGRADED',
    })

    if (!check.allowed) {
      throw new Error(
        check.reason ||
          'Bloqueio regulamentar: o upgrade excede o teto orçamentário ou saldo disponível.',
      )
    }

    const idempotencyKey = `FAC_${careerId}_${facilityCode}_L${targetLevel}_${Date.now()}`

    // 1. Executa operação financeira no servidor
    const finRes = await careerService.executeFinancialOperation({
      careerId,
      idempotencyKey,
      actionType: 'FACILITY_UPGRADED',
      cost,
      countsAgainstCostCap: true,
      description: `Upgrade de Instalação: ${facilityCode} para Nível ${targetLevel}`,
      metadata: { facilityCode, targetLevel, cost },
    })

    const updatedFacilities = {
      ...(state.facilities_state || {}),
      [facilityCode]: targetLevel,
    }

    // 2. Atualiza os níveis de instalações e moral no career_state
    const updatedState = await pb.collection('career_state').update<CareerStateRecord>(state.id, {
      facilities_state: updatedFacilities,
      team_morale: Math.min(100, state.team_morale + 4), // Bônus de moral com nova infraestrutura
    })

    return {
      ...updatedState,
      cash_balance: finRes.state.cash_balance,
      cost_cap_spent: finRes.state.cost_cap_spent,
    }
  },

  /**
   * Renovação ou rescisão de contrato de piloto (INV-04, INV-05)
   */
  async updateDriverContract(
    careerId: string,
    slot: 'driver1' | 'driver2',
    newDriverId: string,
    salaryAnnual: number,
    durationYears: number,
  ): Promise<CareerStateRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const state = await careerService.getCareerState(careerId)
    if (!state) throw new Error('Estado da carreira não encontrado')

    const previousContract = state.contracts_ledger?.[slot]
    const previousSalary = previousContract?.salaryAnnual || 0

    // Reserva financeira de compromisso futuro para o salário contratado
    // Nova reserva é a diferença se houver aumento de compromisso
    const salaryDiff = Math.max(0, salaryAnnual - previousSalary)
    const currentReservedCash = state.reserved_cash || 0
    const newReservedCash = currentReservedCash + salaryDiff

    // Validação preventiva se o caixa suporta a reserva de compromisso
    if (state.cash_balance < newReservedCash) {
      throw new Error(
        `Saldo insuficiente para reservar compromisso salarial de $${(salaryAnnual / 1_000_000).toFixed(1)}M/ano.`,
      )
    }

    const newLedger = {
      ...state.contracts_ledger,
      [slot]: {
        driverId: newDriverId,
        salaryAnnual,
        durationYears,
      },
    }

    const idempotencyKey = `CONTRACT_${careerId}_${slot}_${newDriverId}_${Date.now()}`

    // Registra recibo da contratação/renovação
    await pb.collection('career_receipts').create<CareerReceiptRecord>({
      career_id: careerId,
      user_id: userId,
      action_type: 'DRIVER_CONTRACT_UPDATED',
      idempotency_key: idempotencyKey,
      payload: {
        slot,
        newDriverId,
        previousDriverId: previousContract?.driverId,
        salaryAnnual,
        durationYears,
        reservedCashAdded: salaryDiff,
      },
      status: 'EXECUTED',
    })

    return await pb.collection('career_state').update<CareerStateRecord>(state.id, {
      contracts_ledger: newLedger,
      reserved_cash: newReservedCash,
    })
  },

  /**
   * Simulação oficial de sessão de corrida (INV-01, INV-03)
   * Executa exatamente uma vez por rodada, gera pontos oficiais canônicos e atualiza desgaste mecânico
   */
  /**
   * RACE-CONTROL-01C2C3B1: Encerramento e homologação definitiva de corrida suspensa com pontuação regulamentar
   * Idempotente: não duplica pontos, não gera novo resultado se já encerrada/concluída, não desgasta peças durante a suspensão.
   */
  async terminateAndHomologateSuspendedRound(
    career: CareerRecord,
    season: SeasonRecord,
    currentEvent: SeasonEventRecord,
    terminationData: {
      receipt: import('./raceIncidentModel').TerminationReceipt
      simResult: import('./raceEngine').RaceSimulationResult
      effectiveDistanceKm?: number
    },
  ): Promise<{
    updatedSeason: SeasonRecord
    updatedEvent: SeasonEventRecord
    simResult: import('./raceEngine').RaceSimulationResult
    receipt: import('./raceIncidentModel').TerminationReceipt
  }> {
    const userId = pb.authStore.record?.id
    const idempotencyKey = `RACE_TERMINATED_${career.id}_${season.id}_R${currentEvent.round}`

    // 1. Verificar idempotência estrita (INV-01)
    let alreadyExecuted = false
    try {
      const existing = await pb
        .collection('career_receipts')
        .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${idempotencyKey}"`)
      if (existing && existing.status === 'EXECUTED') {
        alreadyExecuted = true
      }
    } catch {
      // Segue
    }

    if (alreadyExecuted || currentEvent.status === 'COMPLETED') {
      return {
        updatedSeason: season,
        updatedEvent: currentEvent,
        simResult: terminationData.simResult,
        receipt: terminationData.receipt,
      }
    }

    const { simResult, receipt } = terminationData

    // RESULT-AUTHORITY-01: Homologação canônica da corrida encerrada antecipadamente
    const { homologateOfficialResult } = await import('./resultAuthorityService')
    const existingHomologated = (currentEvent.results as any)?.homologatedResult || null

    // ENTREGA-01: a pontuação desta apuração vem do regulamento CONGELADO da
    // carreira, não de constante de código. `resolveScoringPolicy` devolve a
    // FIA 2026 quando o snapshot não tem política — logo carreiras antigas
    // continuam pontuando exatamente como antes.
    const { resolveScoringPolicy } = await import('./scoringPolicyService')
    const eventScoringPolicy = resolveScoringPolicy(
      (career as unknown as { rules_frozen?: unknown }).rules_frozen,
    )

    const { homologatedResult } = homologateOfficialResult({
      scoringPolicy: eventScoringPolicy,
      poleSitterDriverId: (() => {
        const grid = (
          simResult as unknown as { qualifying?: { startingGrid?: Array<{ driverId: string }> } }
        )?.qualifying?.startingGrid
        return grid && grid.length > 0 ? grid[0].driverId : undefined
      })(),
      careerId: career.id,
      eventId: currentEvent.id,
      seasonId: season.id,
      round: currentEvent.round,
      sessionType: 'RACE',
      circuitId: currentEvent.circuit_id,
      trackName: currentEvent.track_name,
      totalLaps: simResult.totalLaps,
      rawEntries: simResult.race.results.map((r) => ({
        driverId: r.driverId,
        driverName: r.driverName,
        driverShort: r.driverShort,
        teamId: r.teamId,
        teamName: r.teamName,
        teamCode: r.teamCode,
        teamColor: r.teamColor,
        isPlayerTeam: r.isPlayerTeam,
        startGridPosition: r.startGridPosition,
        totalTimeS: r.totalTimeS,
        status: r.status,
        dnfReason: r.dnfReason,
        dnfLap: r.dnfLap,
        fastestLapS: r.fastestLapS,
        pitStopsCount: r.pitStopsCount,
        tyresUsed: r.tyresUsed,
        // TYRE-WEAR-LEDGER-02: livro de pneus da corrida segue para a homologação.
        stintLedger: r.stintLedger,
      })),
      fastestLap: simResult.race.fastestLap,
      existingResult: existingHomologated,
      isSuspendedTermination: true,
      overridePointsDistributed: receipt.pointsDistributed || {},
    })

    const pointsDistributed: Record<string, number> = { ...homologatedResult.pointsDistributed }
    const officialClassification = homologatedResult.classification
    const winnerItem = officialClassification[0]
    const fastestLapDriverId =
      homologatedResult.fastestLap?.driverId || simResult.race.fastestLap?.driverId || ''
    const podiumDriverIds = [...homologatedResult.podiumDriverIds]

    // STANDINGS-ACCUM-01: Reconstruir standings canonicamente a partir de todos os resultados oficiais
    // CAREER-02 §4/§5 (B2): contexto do fechamento e decisão resultante.
    let updatedDrivers = season.drivers_standings
    let updatedConstructors = season.constructors_standings
    const ctxFechamento = buildClosingContext({
      career,
      season,
      currentEvent,
      championshipId: 'F1',
    })
    let decisaoFechamento:
      | { tipo: 'SUBSTITUIR'; motivo: string; pendencias: string[] }
      | { tipo: 'RECONCILIAR'; motivo: string; pendencias: string[] }
      | { tipo: 'RECUSAR'; motivo: string } = {
      tipo: 'RECONCILIAR',
      motivo: 'fechamento não executou a reconstrução',
      pendencias: [],
    }
    // §5: a pendência precisa sobreviver ao fechamento para tratamento posterior.
    // Vai dentro de `results` (campo JSON já existente) — sem migração.
    let standingsReconcilePending: {
      decision: string
      reason: string
      pending: string[]
      at: string
    } | null = null

    try {
      const { rebuildSeasonStandingsFromOfficialResults } =
        await import('./seasonStandingsAccumulator')
      // STANDINGS-ORDER-FIX-01 (13/11/2026): o agregador precisa RECEBER a corrida que
      // está sendo fechada. `trustedEventIds` só dispensava o recibo; o artefato
      // (`homologatedResult`) ainda não existe no banco neste ponto — ele é gravado ~200
      // linhas abaixo. Sem o override, o cálculo lê o evento sem resultado, ignora a
      // rodada corrente e o Mundial congela (medido: R9 não pontuou, 852 em vez de 954).
      const rebuilt = await rebuildSeasonStandingsFromOfficialResults(career.id, season, {
        trustedEventIds: [currentEvent.id],
        eventOverride: {
          eventId: currentEvent.id,
          round: currentEvent.round,
          trackName: currentEvent.track_name,
          status: 'COMPLETED',
          results: {
            ...((currentEvent.results || {}) as Record<string, unknown>),
            homologatedResult,
            pointsDistributed,
            podiumDriverIds,
            raceWinnerDriverId: winnerItem?.driverId || '',
            fastestLapDriverId,
          } as never,
        },
        // CAREER-02 §4 / B2: contexto efetivo de fechamento. `careerId` NAO e opcao
        // deste acumulador (ele ja recebe a carreira no 1o argumento).
        // `expectedParticipantsByRound` fica de fora DE PROPOSITO: o grid da
        // temporada nao prova quem correu em cada sessao e converteria substituicao
        // legitima em INESPERADO_SEM_REGISTRO (a rodada nao pontuaria).
        championshipId: ctxFechamento.championshipId,
        calendar: ctxFechamento.calendar,
        upToRound: ctxFechamento.upToRound,
      })
      if (rebuilt.unresolvedIdentities.length > 0) {
        console.warn(
          '[STANDINGS-ACCUM-01] UNRESOLVED_IDENTITY detectada no fechamento:',
          rebuilt.unresolvedIdentities,
        )
      }
      // CAREER-02 §5: a decisao do acumulador manda na persistencia.
      //   SUBSTITUIR  -> usa a reconstrucao (pontos contados uma unica vez)
      //   RECONCILIAR -> PRESERVA a classificacao vigente e registra pendencia
      //   RECUSAR     -> PRESERVA e registra inconsistencia
      // Em nenhum caso ha fallback incremental (que somaria pontos por cima).
      decisaoFechamento = decidirFechamento({ rebuilt })
      // B2-FIX-01: a pendência é registrada SEMPRE que existir, inclusive quando a
      // reconstrução substitui. Integridade não provada não impede substituir.
      if (decisaoFechamento.tipo !== 'RECUSAR' && decisaoFechamento.pendencias.length > 0) {
        standingsReconcilePending = {
          decision: decisaoFechamento.tipo,
          reason: decisaoFechamento.motivo,
          pending: decisaoFechamento.pendencias,
          at: new Date().toISOString(),
        }
      }
      if (decisaoFechamento.tipo === 'SUBSTITUIR') {
        updatedDrivers = rebuilt.driversStandings
        updatedConstructors = rebuilt.constructorsStandings
      } else {
        // Preserva o que esta gravado. Nao apaga pontos historicos.
        console.warn(
          `[STANDINGS-ACCUM-01] Fechamento ${decisaoFechamento.tipo}: ${decisaoFechamento.motivo}`,
        )
        updatedDrivers = season.drivers_standings
        updatedConstructors = season.constructors_standings
      }
    } catch (accumErr) {
      console.warn(
        '[STANDINGS-ACCUM-01] Falha na reconstrucao do Mundial no fechamento - classificacao vigente preservada:',
        accumErr,
      )
      // Sem fallback incremental: preserva o acumulado. O fechamento da rodada
      // continua (a carreira nao trava); a pendencia fica registrada.
      decisaoFechamento = {
        tipo: 'RECONCILIAR',
        motivo: 'falha na reconstrução',
        pendencias: [String((accumErr as Error)?.message || accumErr)],
      }
      standingsReconcilePending = {
        decision: 'RECONCILIAR',
        reason: 'falha na reconstrução',
        pending: [String((accumErr as Error)?.message || accumErr)],
        at: new Date().toISOString(),
      }
      updatedDrivers = season.drivers_standings
      updatedConstructors = season.constructors_standings
    }

    // Desgaste proporcional: nenhum componente sofre desgaste durante a suspensão
    // Apenas a quilometragem percorrida ATÉ a interrupção/volta regulamentar é computada
    const circuitObj = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]
    const lapKm = circuitObj.extensaoKm || 5.2
    const effectiveKm =
      terminationData.effectiveDistanceKm !== undefined
        ? terminationData.effectiveDistanceKm
        : Math.round(lapKm * receipt.regulatoryReferenceLap)

    // PU-INTEGRITY-C1: Processar desgaste individual de motor para todos os competidores (jogador e IA)
    // na corrida encerrada proporcionalmente às voltas de cada participante
    try {
      await this.processEngineWearForEvent({
        career,
        event: currentEvent,
        sessionType: 'RACE',
        circuitLaps: circuitObj.voltas || 55,
        lapKm,
        driverResults: simResult.race.results,
        effectiveDistanceKm: terminationData.effectiveDistanceKm,
        terminationLap: receipt.regulatoryReferenceLap,
        customIdempotencyPrefix: 'RACE_TERMINATED',
        operatingTempC: 105,
        stressLevel: 'BALANCED',
      })
    } catch (eEngine) {
      console.warn('Aviso: falha ao processar desgaste de motor na corrida suspensa:', eEngine)
    }

    // Desgaste das demais peças mecânicas (freios, suspensão, etc.) para TODOS os competidores (jogador e IA)
    try {
      const allInstalledGeneric = await pb
        .collection('car_components')
        .getFullList<CarComponentRecord>({
          filter: `career_id = "${career.id}" && is_installed = true && component_type != "engine" && component_type != "floor" && component_type != "diffuser"`,
        })
      for (const comp of allInstalledGeneric) {
        if (comp.is_installed && effectiveKm > 0) {
          const fullWear = comp.component_type === 'brakes' ? 9 : 6
          const totalVoltas = circuitObj.voltas || 55
          const wearRatio = Math.min(1, receipt.regulatoryReferenceLap / totalVoltas)
          const wear = Math.max(1, Math.round(fullWear * wearRatio))
          const newPct = Math.max(0, comp.condition_pct - wear)
          const newMileage = (comp.mileage_km || 0) + effectiveKm
          const usageEvt: ComponentUsageEvent = {
            sessionType: 'RACE',
            round: currentEvent.round,
            circuitId: currentEvent.circuit_id,
            trackName: `${currentEvent.track_name} (Encerrada Volta ${receipt.regulatoryReferenceLap})`,
            distanceKm: effectiveKm,
            wearDeltaPct: wear,
            conditionBeforePct: comp.condition_pct,
            conditionAfterPct: newPct,
            timestamp: new Date().toISOString(),
          }
          const updatedHistory = [...(comp.usage_history || []), usageEvt]
          await pb.collection('car_components').update(comp.id, {
            condition_pct: newPct,
            mileage_km: newMileage,
            usage_history: updatedHistory,
          })
        }
      }
    } catch (eComps) {
      console.warn(
        'Aviso: falha ao atualizar componentes genéricos para encerramento de corrida:',
        eComps,
      )
    }

    // CAR-COMPONENTS-01C1: Processar desgaste de assoalho e difusor de todos os competidores na corrida encerrada
    try {
      await this.processFloorDiffuserWearForEvent({
        career,
        event: currentEvent,
        sessionType: 'RACE',
        circuitLaps: circuitObj.voltas || 55,
        lapKm,
        driverResults: simResult.race.results,
        effectiveDistanceKm: terminationData.effectiveDistanceKm,
        terminationLap: receipt.regulatoryReferenceLap,
        customIdempotencyPrefix: 'AERO_TERMINATED',
      })
    } catch (eAero) {
      console.warn('Aviso: falha ao processar desgaste aero para encerramento de corrida:', eAero)
    }

    // Atualizar evento com os resultados oficiais e o recibo de encerramento
    const currentResults = (currentEvent.results || {}) as Record<string, unknown>
    const updatedEvent = await pb
      .collection('season_events')
      .update<SeasonEventRecord>(currentEvent.id, {
        status: 'COMPLETED',
        // E3-B2-B-R1: INSTANTE OFICIAL DO ENCERRAMENTO, gravado no MESMO update
        // do fechamento homologado — evidência temporal canônica do ciclo
        // industrial (o relógio do SERVIDOR, jamais horário informado pelo
        // cliente e jamais o campo `updated`).
        // E3-B2-B-R2A: idempotente — reprocessamento/reabertura NUNCA move o
        // instante original (o hook server-side preserva o primeiro valor).
        officialClosedAt: currentEvent.official_closed_at || new Date().toISOString(),
        results: {
          ...currentResults,
          // §5: pendencia de reconciliacao (null quando substituiu).
          standingsReconcilePending,
          raceWinnerDriverId: winnerItem?.driverId || '',
          fastestLapDriverId: fastestLapDriverId || '',
          podiumDriverIds,
          pointsDistributed,
          qualifyingResults: simResult.qualifying.startingGrid.map((q) => ({
            position: q.position,
            driverId: q.driverId,
            driverName: q.driverName,
            teamName: q.teamName,
            bestTimeS: q.bestTimeS,
            gapToLeaderS: q.gapToLeaderS,
          })),
          raceResults: officialClassification.map((r) => ({
            position: r.position,
            driverId: r.driverId,
            driverName: r.driverName,
            teamName: r.teamName,
            totalTimeS: r.totalTimeS,
            gapToWinnerS: r.gapToWinnerS,
            status: r.status,
            classificationStatus: r.classificationStatus,
            classified: r.classified,
            points: r.points,
            pitStopsCount: r.pitStopsCount ?? 0,
          })),
          fastestLapDetails: simResult.race.fastestLap,
          homologatedResult,
          terminationReceipt: receipt,
          isTerminatedEarly: true,
          terminationReason: receipt.reason,
          regulatoryReferenceLap: receipt.regulatoryReferenceLap,
          pointsTier: receipt.pointsTier,
        },
      })

    // E3-B2-B — GATILHO INDUSTRIAL NO ENCERRAMENTO HOMOLOGADO (corrida suspensa
    // encerrada oficialmente). Onde: logo após a persistência do evento com
    // status COMPLETED + homologatedResult + RACE_TERMINATED. Fire-and-forget:
    // o fechamento esportivo segue mesmo se o gatilho falhar. A saída
    // idempotente no topo (alreadyExecuted/evento já COMPLETED) não dispara.
    triggerIndustrialCycleAfterOfficialClose({
      careerId: career.id,
      teamId: career.managed_team_id,
      seasonYear: season.year,
      round: currentEvent.round,
    })

    // Atualizar temporada
    const nextRound = season.current_round + 1
    // INJURY-SYSTEM-01: curar quem cumpriu a recuperação ANTES da próxima etapa.
    // Determinístico e idempotente (recibo por etapa); só na transição de etapa.
    try {
      const { healInjuriesAtRound, injuryHealKey } = await import('./injuryService')
      const st = await careerService.getCareerState(career.id)
      if (st) {
        const healKey = injuryHealKey(career.id, season.year, nextRound)
        let jaCurei = false
        try {
          const existentes = await pb
            .collection('career_receipts')
            .getFullList<CareerReceiptRecord>({
              filter: `career_id = "${career.id}" && idempotency_key = "${healKey}"`,
            })
          jaCurei = existentes.length > 0
        } catch {
          jaCurei = false
        }
        const heal = healInjuriesAtRound({
          career,
          careerState: st,
          seasonYear: season.year,
          round: nextRound,
          alreadyHealed: jaCurei,
        })
        if (!jaCurei && heal.healed.length > 0) {
          await pb.collection('career_state').update(st.id, {
            contracts_ledger: {
              ...((st.contracts_ledger || {}) as Record<string, unknown>),
              injuryLedger: heal.ledger,
            },
          })
          for (const rec of heal.receipts) {
            // P0-IDEMPOTENCIA-RECEIPTS-01: conflito de chave única = replay
            // idempotente; 400 legítimo (ou outro erro) sobe e é registrado no
            // warn abaixo — nunca mais engolido por .catch(() => undefined).
            await criarReciboIdempotente({
              career_id: career.id,
              user_id: userId,
              action_type: 'INJURY_HEAL',
              idempotency_key: rec.key,
              payload: rec.payload,
              status: 'EXECUTED',
            })
          }
        }
      }
    } catch (healErr) {
      console.warn('INJURY-SYSTEM-01: falha ao curar lesões na transição:', healErr)
    }

    const isSeasonCompleted = nextRound > season.total_rounds
    const updatedSeason = await pb.collection('seasons').update<SeasonRecord>(season.id, {
      current_round: Math.min(nextRound, season.total_rounds),
      status: isSeasonCompleted ? 'COMPLETED' : 'IN_PROGRESS',
      drivers_standings: updatedDrivers,
      constructors_standings: updatedConstructors,
    })

    // ENTREGA-04, item 3 — CHALLENGER AUTOMÁTICA
    // ------------------------------------------
    // A Challenger anda junto com a F1, sem o jogador precisar abrir a tela da
    // categoria. Aqui, logo depois de a temporada avançar, processamos as provas
    // cuja etapa já foi concluída.
    //
    // Try/catch obrigatório: a Challenger é campeonato PARALELO. Um problema
    // nela não pode impedir o fechamento de uma etapa da F1.
    try {
      const { syncAfterF1Round } = await import('@/services/challengerSyncService')
      await syncAfterF1Round({
        career,
        season: updatedSeason,
        seasonYear: updatedSeason.year,
      })
    } catch (chErr) {
      console.warn('[CHALLENGER-SYNC] falha ao sincronizar após a etapa:', chErr)
    }
    // CHALLENGER-SYNC-closeWeekend OK

    // Gravar recibo canônico no ledger de recibos (P0-IDEMPOTENCIA-RECEIPTS-01:
    // re-execução do fechamento de rodada suspensa vira replay, não tempestade de 400)
    if (userId) {
      await criarReciboIdempotente({
        career_id: career.id,
        user_id: userId,
        action_type: 'RACE_TERMINATED',
        idempotency_key: idempotencyKey,
        payload: {
          round: currentEvent.round,
          winner: winnerItem?.driverId,
          isSeasonCompleted,
          receipt,
        },
        status: 'EXECUTED',
      })
    }

    return {
      updatedSeason,
      updatedEvent,
      simResult,
      receipt,
    }
  },

  async advanceNextRound(
    career: CareerRecord,
    season: SeasonRecord,
    currentEvent: SeasonEventRecord,
    customSimulationResult?: import('./raceEngine').RaceSimulationResult,
    playerSetups?: {
      car1?: import('./raceEngine').CarSetupConfig
      car2?: import('./raceEngine').CarSetupConfig
    },
  ): Promise<{
    updatedSeason: SeasonRecord
    updatedEvent: SeasonEventRecord
    simResult: import('./raceEngine').RaceSimulationResult
  }> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado')

    const baseIdempotencyKey = `RACE_OFFICIAL_${career.id}_${season.id}_R${currentEvent.round}`
    let effectiveReceiptKey = baseIdempotencyKey

    // 1. Verificar recibo de idempotência e suportar re-homologação após VOIDED (_RERUN)
    try {
      const existingReceipts = await pb
        .collection('career_receipts')
        .getFullList<CareerReceiptRecord>({
          filter: `career_id = "${career.id}" && idempotency_key ~ "${baseIdempotencyKey}"`,
          sort: '-created',
        })

      if (existingReceipts.length > 0) {
        // Se existir recibo EXECUTED ativo, bloqueia duplicidade
        const activeExecuted = existingReceipts.find(
          (r) => r.status === 'EXECUTED' && !r.idempotency_key.includes('VOID'),
        )
        if (activeExecuted) {
          throw new Error('Esta rodada já teve seu resultado oficial processado (INV-01).')
        }

        // Se existirem recibos anteriores VOIDED, gerar nova chave _RERUN determinística
        const voidedCount = existingReceipts.filter(
          (r) => r.status === 'VOIDED' || r.idempotency_key.startsWith(baseIdempotencyKey),
        ).length
        if (voidedCount === 1) {
          effectiveReceiptKey = `${baseIdempotencyKey}_RERUN`
        } else if (voidedCount > 1) {
          effectiveReceiptKey = `${baseIdempotencyKey}_RERUN_${voidedCount}`
        }
      }
    } catch (e: unknown) {
      if (e instanceof Error && e.message.includes('INV-01')) throw e
      // Segue fluxo normal
    }

    // 2. Carregar componentes da equipe gerenciada e circuito do evento
    const comps = await this.getCarComponents(career.id)
    const circuitObj = circuits.find((c) => c.id === currentEvent.circuit_id) || circuits[0]

    // Importar dinamicamente e executar Race Engine determinístico se não fornecido
    const { simulateFullGrandPrix } = await import('./raceEngine')
    const simResult =
      customSimulationResult ||
      simulateFullGrandPrix(
        career,
        circuitObj,
        currentEvent.round,
        season.year,
        comps,
        playerSetups,
      )

    // 3. RESULT-AUTHORITY-01: Homologação canônica do resultado oficial antes da distribuição de efeitos permanentes
    const { homologateOfficialResult } = await import('./resultAuthorityService')
    const existingHomologated = (currentEvent.results as any)?.homologatedResult || null

    // Se o resultado existente estiver VOIDED, não usá-lo como base de congelamento
    const activeExistingHomologated =
      existingHomologated && existingHomologated.status === 'VOIDED' ? null : existingHomologated

    // ENTREGA-01: mesma política congelada da carreira, aplicada também neste
    // caminho de fechamento. Sem isso, simulação automática e corrida interativa
    // poderiam pontuar diferente — que é justamente o que a entrega precisa
    // garantir que NÃO acontece.
    const { resolveScoringPolicy } = await import('./scoringPolicyService')
    const eventScoringPolicy = resolveScoringPolicy(
      (career as unknown as { rules_frozen?: unknown }).rules_frozen,
    )

    // ENTREGA-02 — POLE POSITION NO FECHAMENTO INTERATIVO.
    //
    // O dono foi específico: o bônus de pole usa o resultado OFICIAL DA
    // CLASSIFICAÇÃO, não a posição no grid após penalidades. Um piloto
    // penalizado pode sair do P1 do grid e continuar sendo o pole da sessão.
    //
    // Fonte: `results.qualifyingResults` — o grid oficial congelado da
    // classificação, gravado ANTES de qualquer penalidade de grid. Se o campo
    // não existir, não inventamos pole: o bônus simplesmente não é atribuído.
    // Como `poleBonus` é 0 nas duas políticas vigentes, isto não altera nenhuma
    // pontuação hoje — passa a valer no dia em que o bônus for ligado.
    const poleDaClassificacao = (() => {
      const raw = (currentEvent.results as unknown as Record<string, unknown> | undefined)
        ?.qualifyingResults
      if (!Array.isArray(raw) || raw.length === 0) return undefined
      const ordenada = [...(raw as Array<{ driverId?: string; position?: number }>)].sort(
        (a, b) => (Number(a.position) || 99) - (Number(b.position) || 99),
      )
      return ordenada[0]?.driverId || undefined
    })()

    const { homologatedResult } = homologateOfficialResult({
      scoringPolicy: eventScoringPolicy,
      poleSitterDriverId: poleDaClassificacao,
      careerId: career.id,
      eventId: currentEvent.id,
      seasonId: season.id,
      round: currentEvent.round,
      sessionType: 'RACE',
      circuitId: circuitObj.id,
      trackName: currentEvent.track_name,
      totalLaps: simResult.totalLaps,
      rawEntries: simResult.race.results.map((r) => ({
        driverId: r.driverId,
        driverName: r.driverName,
        driverShort: r.driverShort,
        teamId: r.teamId,
        teamName: r.teamName,
        teamCode: r.teamCode,
        teamColor: r.teamColor,
        isPlayerTeam: r.isPlayerTeam,
        startGridPosition: r.startGridPosition,
        totalTimeS: r.totalTimeS,
        status: r.status,
        dnfReason: r.dnfReason,
        dnfLap: r.dnfLap,
        fastestLapS: r.fastestLapS,
        pitStopsCount: r.pitStopsCount,
        tyresUsed: r.tyresUsed,
        // TYRE-WEAR-LEDGER-02: livro de pneus da corrida segue para a homologação.
        stintLedger: r.stintLedger,
      })),
      fastestLap: simResult.race.fastestLap,
      existingResult: activeExistingHomologated,
      idempotencyKeyOverride: effectiveReceiptKey,
    })

    // Autoridade Canônica: Pontuações e classificações extraídas exclusivamente do resultado homologado
    const pointsDistributed: Record<string, number> = { ...homologatedResult.pointsDistributed }
    const officialClassification = homologatedResult.classification
    const winnerItem = officialClassification[0]
    const fastestLapDriverId =
      homologatedResult.fastestLap?.driverId || simResult.race.fastestLap.driverId
    const podiumDriverIds = [...homologatedResult.podiumDriverIds]

    // STANDINGS-ACCUM-01: Reconstruir standings canonicamente a partir de TODOS os resultados oficiais
    // da temporada (incluindo o evento atual via trustedEventIds).
    // Evita perda de pontuação de rodadas anteriores e garante consistência histórica.
    // CAREER-02 §4/§5 (B2): contexto do fechamento e decisão resultante.
    let updatedDrivers = season.drivers_standings
    let updatedConstructors = season.constructors_standings
    const ctxFechamento = buildClosingContext({
      career,
      season,
      currentEvent,
      championshipId: 'F1',
    })
    let decisaoFechamento:
      | { tipo: 'SUBSTITUIR'; motivo: string; pendencias: string[] }
      | { tipo: 'RECONCILIAR'; motivo: string; pendencias: string[] }
      | { tipo: 'RECUSAR'; motivo: string } = {
      tipo: 'RECONCILIAR',
      motivo: 'fechamento não executou a reconstrução',
      pendencias: [],
    }
    // §5: a pendência precisa sobreviver ao fechamento para tratamento posterior.
    // Vai dentro de `results` (campo JSON já existente) — sem migração.
    let standingsReconcilePending: {
      decision: string
      reason: string
      pending: string[]
      at: string
    } | null = null

    try {
      const { rebuildSeasonStandingsFromOfficialResults } =
        await import('./seasonStandingsAccumulator')
      // STANDINGS-ORDER-FIX-01: mesma correção do fechamento normal — a corrida
      // suspensa/encerrada também precisa ser entregue em memória ao agregador.
      const rebuilt = await rebuildSeasonStandingsFromOfficialResults(career.id, season, {
        trustedEventIds: [currentEvent.id],
        eventOverride: {
          eventId: currentEvent.id,
          round: currentEvent.round,
          trackName: currentEvent.track_name,
          status: 'COMPLETED',
          results: {
            ...((currentEvent.results || {}) as Record<string, unknown>),
            homologatedResult,
            pointsDistributed,
            podiumDriverIds,
            raceWinnerDriverId: winnerItem?.driverId || '',
            fastestLapDriverId,
          } as never,
        },
        // CAREER-02 §4 / B2: contexto efetivo de fechamento. `careerId` NAO e opcao
        // deste acumulador (ele ja recebe a carreira no 1o argumento).
        // `expectedParticipantsByRound` fica de fora DE PROPOSITO: o grid da
        // temporada nao prova quem correu em cada sessao e converteria substituicao
        // legitima em INESPERADO_SEM_REGISTRO (a rodada nao pontuaria).
        championshipId: ctxFechamento.championshipId,
        calendar: ctxFechamento.calendar,
        upToRound: ctxFechamento.upToRound,
      })
      if (rebuilt.unresolvedIdentities.length > 0) {
        console.warn(
          '[STANDINGS-ACCUM-01] UNRESOLVED_IDENTITY detectada no fechamento:',
          rebuilt.unresolvedIdentities,
        )
      }
      // CAREER-02 §5: a decisao do acumulador manda na persistencia.
      decisaoFechamento = decidirFechamento({ rebuilt })
      // B2-FIX-01: a pendência é registrada SEMPRE que existir, inclusive quando a
      // reconstrução substitui. Integridade não provada não impede substituir.
      if (decisaoFechamento.tipo !== 'RECUSAR' && decisaoFechamento.pendencias.length > 0) {
        standingsReconcilePending = {
          decision: decisaoFechamento.tipo,
          reason: decisaoFechamento.motivo,
          pending: decisaoFechamento.pendencias,
          at: new Date().toISOString(),
        }
      }
      if (decisaoFechamento.tipo === 'SUBSTITUIR') {
        updatedDrivers = rebuilt.driversStandings
        updatedConstructors = rebuilt.constructorsStandings
      } else {
        console.warn(
          `[STANDINGS-ACCUM-01] Fechamento ${decisaoFechamento.tipo}: ${decisaoFechamento.motivo}`,
        )
        updatedDrivers = season.drivers_standings
        updatedConstructors = season.constructors_standings
      }
    } catch (accumErr) {
      console.warn(
        '[STANDINGS-ACCUM-01] Falha na reconstrucao do Mundial no fechamento - classificacao vigente preservada:',
        accumErr,
      )
      decisaoFechamento = {
        tipo: 'RECONCILIAR',
        motivo: 'falha na reconstrução',
        pendencias: [String((accumErr as Error)?.message || accumErr)],
      }
      standingsReconcilePending = {
        decision: 'RECONCILIAR',
        reason: 'falha na reconstrução',
        pending: [String((accumErr as Error)?.message || accumErr)],
        at: new Date().toISOString(),
      }
      updatedDrivers = season.drivers_standings
      updatedConstructors = season.constructors_standings
    }

    // 4. Desgaste de peças mecânicas (INV-03, ENGINE-WEAR-01A e PU-INTEGRITY-C1)
    // REGRA FUNDAMENTAL: Apenas peças ATIVAMENTE instaladas no carro sofrem desgaste.
    // Motores no banco de reservas (is_installed = false) NÃO sofrem desgaste!
    // PU-INTEGRITY-C1: Cada piloto recebe desgaste proporcional aos seus km reais rodados
    // (DNS = 0 km; DNF = voltas completadas × extensão da pista; FINISHED = distância total).
    const gpKm = Math.round((circuitObj.extensaoKm || 5.2) * (circuitObj.voltas || 55))

    // Processar desgaste das unidades de potência de todos os competidores (jogador e IA)
    try {
      await this.processEngineWearForEvent({
        career,
        event: currentEvent,
        sessionType: 'RACE',
        circuitLaps: circuitObj.voltas || 55,
        lapKm: circuitObj.extensaoKm || 5.2,
        driverResults: officialClassification,
        operatingTempC: 110,
        stressLevel: 'BALANCED',
      })
    } catch (eEngine) {
      console.warn('Aviso: falha ao processar desgaste de motor na corrida oficial:', eEngine)
    }

    // Processar desgaste das demais peças mecânicas (freios, suspensão, etc.) para TODOS os competidores (jogador e IA)
    try {
      const allInstalledGeneric = await pb
        .collection('car_components')
        .getFullList<CarComponentRecord>({
          filter: `career_id = "${career.id}" && is_installed = true && component_type != "engine" && component_type != "floor" && component_type != "diffuser"`,
        })

      for (const comp of allInstalledGeneric) {
        // Encontrar resultado do piloto deste carro para aplicar desgaste proporcional às voltas completadas
        const driverResult = officialClassification.find((r) => r.driverId === comp.driver_id)
        let effectiveGenericKm = gpKm
        let lapRatio = 1.0

        if (driverResult) {
          const resStatus = driverResult.status as string
          if (resStatus === 'DNS') {
            effectiveGenericKm = 0
            lapRatio = 0
          } else if (resStatus === 'DNF' || resStatus.startsWith('DNF')) {
            const completedLaps = driverResult.dnfLap ? Math.max(0, driverResult.dnfLap - 1) : 0
            lapRatio = Math.min(1, completedLaps / (circuitObj.voltas || 55))
            effectiveGenericKm = Math.round(completedLaps * (circuitObj.extensaoKm || 5.2))
          }
        }

        if (effectiveGenericKm <= 0) continue

        const fullWear = comp.component_type === 'brakes' ? 9 : 6
        const wear = Math.max(1, Math.round(fullWear * lapRatio))
        const newPct = Math.max(0, comp.condition_pct - wear)
        const newMileage = (comp.mileage_km || 0) + effectiveGenericKm

        const usageEvt: ComponentUsageEvent = {
          sessionType: 'RACE',
          round: currentEvent.round,
          circuitId: currentEvent.circuit_id,
          trackName: currentEvent.track_name,
          distanceKm: effectiveGenericKm,
          wearDeltaPct: wear,
          conditionBeforePct: comp.condition_pct,
          conditionAfterPct: newPct,
          timestamp: new Date().toISOString(),
        }
        const updatedHistory = [...(comp.usage_history || []), usageEvt]
        await pb.collection('car_components').update(comp.id, {
          condition_pct: newPct,
          mileage_km: newMileage,
          usage_history: updatedHistory,
        })
      }
    } catch (eGeneric) {
      console.warn(
        'Aviso: falha ao processar desgaste de componentes genéricos na corrida oficial:',
        eGeneric,
      )
    }

    // CAR-COMPONENTS-01C1: Processar desgaste físico de Assoalho e Difusor para todos os carros (jogador e IA)
    try {
      await this.processFloorDiffuserWearForEvent({
        career,
        event: currentEvent,
        sessionType: 'RACE',
        circuitLaps: circuitObj.voltas || 55,
        lapKm: circuitObj.extensaoKm || 5.2,
        driverResults: officialClassification,
      })
    } catch (eAero) {
      console.warn('Aviso: falha ao processar desgaste aero na corrida oficial:', eAero)
    }

    // 4. Progresso de P&D (ciclo canônico 05C3) e das obras de instalação
    // RD-BLOCK-FIX-01: Blindagem estrutural contra falhas de PATCH em rd_projects.
    // Try/catch granular por projeto garantindo que uma falha em P&D jamais aborte o fechamento do GP.
    // Captura e registra resposta real do servidor em console.error.
    try {
      const activeProjects = await pb.collection('rd_projects').getFullList<RDProjectRecord>({
        filter: `career_id = "${career.id}" && status = "IN_PROGRESS" && status_canonical != ""`,
      })
      for (const proj of activeProjects) {
        try {
          const canonical =
            (proj as unknown as { status_canonical?: string }).status_canonical || ''
          const nextRemaining = Math.max(0, (proj.rounds_remaining ?? 1) - 1)
          if (nextRemaining > 0) {
            await pb.collection('rd_projects').update(proj.id, {
              rounds_remaining: nextRemaining,
            })
            continue
          }
          await pb.collection('rd_projects').update(proj.id, { rounds_remaining: 0 })
          if (canonical === 'RESEARCHING') {
            // Sorte técnico único, executado uma única vez e persistido no servidor
            try {
              await rdService.completeResearch(career.id, proj.id)
            } catch (err) {
              console.warn('[RD-BLOCK-FIX-01] Falha ao concluir pesquisa do projeto', proj.id, err)
            }
          } else if (canonical === 'MANUFACTURING') {
            try {
              await rdService.completeManufacturing(career.id, proj.id)
            } catch (err) {
              console.warn(
                '[RD-BLOCK-FIX-01] Falha ao concluir fabricação do projeto',
                proj.id,
                err,
              )
            }
          }
        } catch (projErr: unknown) {
          const errDetail =
            projErr && typeof projErr === 'object' && 'response' in projErr
              ? JSON.stringify((projErr as { response?: unknown }).response)
              : String(projErr)
          console.error(
            `[RD-BLOCK-FIX-01] Falha isolada ao atualizar projeto P&D ${proj.id} (${proj.name || 'sem nome'}):`,
            errDetail,
            projErr,
          )
        }
      }
    } catch (listProjectsErr) {
      console.error('[RD-BLOCK-FIX-01] Falha ao listar projetos ativos de P&D:', listProjectsErr)
    }

    // 4b. Avançar obras de instalação (confirma despesa e aplica o nível ao concluir)
    try {
      await facilitiesService.advanceRound(career.id)
    } catch (err) {
      console.warn('Falha ao avançar obras de instalação', err)
    }

    // 5. Atualizar evento do calendário
    //
    // SPRINT-PERSIST-01 (12/11/2026): `results` era SUBSTITUÍDO inteiro aqui, não mesclado.
    // Isso apagava os artefatos das sessões anteriores do mesmo fim de semana — sobretudo
    // `homologatedSprintResult`, `sprintResult` e `weekendProgress` gravados por
    // completeSprintRace(). Como a Sprint não é regravada em nenhum outro ponto do
    // fechamento, o resultado dela se perdia e os pontos de sprint (8-7-6-5-4-3-2-1)
    // sumiam do Mundial. O GP sobrevivia porque é regravado logo abaixo.
    //
    // Agora parte do que já está persistido e sobrescreve apenas as chaves do GP.
    const persistedResults = (currentEvent.results || {}) as Record<string, unknown>
    const updatedEvent = await pb
      .collection('season_events')
      .update<SeasonEventRecord>(currentEvent.id, {
        status: 'COMPLETED',
        // E3-B2-B-R1: INSTANTE OFICIAL DO ENCERRAMENTO, gravado no MESMO update
        // do fechamento homologado — evidência temporal canônica do ciclo
        // industrial (o relógio do SERVIDOR, jamais horário informado pelo
        // cliente e jamais o campo `updated`).
        // E3-B2-B-R2A: idempotente — reprocessamento/reabertura NUNCA move o
        // instante original (o hook server-side preserva o primeiro valor).
        officialClosedAt: currentEvent.official_closed_at || new Date().toISOString(),
        results: {
          ...persistedResults,
          // §5: pendencia de reconciliacao (null quando substituiu).
          standingsReconcilePending,
          raceWinnerDriverId: winnerItem?.driverId || '',
          fastestLapDriverId: fastestLapDriverId || '',
          podiumDriverIds,
          pointsDistributed,
          qualifyingResults: simResult.qualifying.startingGrid.map((q) => ({
            position: q.position,
            driverId: q.driverId,
            driverName: q.driverName,
            teamName: q.teamName,
            bestTimeS: q.bestTimeS,
            gapToLeaderS: q.gapToLeaderS,
          })),
          raceResults: officialClassification.map((r) => ({
            position: r.position,
            driverId: r.driverId,
            driverName: r.driverName,
            teamName: r.teamName,
            totalTimeS: r.totalTimeS,
            gapToWinnerS: r.gapToWinnerS,
            status: r.status,
            classificationStatus: r.classificationStatus,
            classified: r.classified,
            points: r.points,
            pitStopsCount: r.pitStopsCount ?? 0,
          })),
          fastestLapDetails: simResult.race.fastestLap,
          homologatedResult,
          // SAVE-PERF-02 (11/11/2026) — REPLAY FORA DO SALVAMENTO.
          // O replay determinístico era ~95% do peso de um evento concluído
          // (até 470 KB cada, 24,8 MB na carreira) e era gravado DENTRO da mesma
          // transação que fecha o fim de semana. Removido a pedido do dono do
          // produto: o tempo de salvamento cai e o histórico permanece intacto.
          //
          // PERMANECE INTACTO: pontos, raceResults, sprintResults,
          // homologatedResult, qualifyingResults, podiumDriverIds,
          // fastestLapDetails, weekendProgress, interactiveSessionState e,
          // nas peças, usage_history + installation_history + condition_pct.
          //
          // NÃO é recalculável depois: buildRaceReplay() deriva os frames do
          // RaceSimulationResult em memória, que não é persistido. O replay de
          // corridas passadas deixa de existir; a classificação continua completa.
          replayRemovedAt: new Date().toISOString(),
        },
      })

    // BUG-RACE-SESSION-CONTAMINATION-01: GP concluído limpa SOMENTE interactiveSessionState
    // Preserva sprintInteractiveState e demais dados das sessões anteriores.
    if ((updatedEvent.results as any)?.interactiveSessionState) {
      delete (updatedEvent.results as any).interactiveSessionState
      await pb
        .collection('season_events')
        .update(currentEvent.id, {
          'results.interactiveSessionState': null,
        })
        .catch((cleanErr) => {
          console.warn('Aviso: falha ao limpar interactiveSessionState pós-GP:', cleanErr)
        })
    }

    // E3-B2-B — GATILHO INDUSTRIAL NO ENCERRAMENTO OFICIAL.
    // Onde: AQUI, depois de season_events estar persistido com status COMPLETED +
    // results.homologatedResult (RESULT-AUTHORITY-01). Cobre a corrida interativa
    // e a simulação automática — ambas passam por advanceNextRound.
    // NÃO ligar em completeSprintRace (Sprint não fecha rodada — o fim de semana
    // Sprint produz exatamente um ciclo, neste ponto). Fire-and-forget: o
    // encerramento esportivo segue mesmo se o gatilho falhar.
    triggerIndustrialCycleAfterOfficialClose({
      careerId: career.id,
      teamId: career.managed_team_id,
      seasonYear: season.year,
      round: currentEvent.round,
    })

    // 6. Atualizar temporada
    const nextRound = season.current_round + 1
    const isSeasonCompleted = nextRound > season.total_rounds
    const updatedSeason = await pb.collection('seasons').update<SeasonRecord>(season.id, {
      current_round: Math.min(nextRound, season.total_rounds),
      status: isSeasonCompleted ? 'COMPLETED' : 'IN_PROGRESS',
      drivers_standings: updatedDrivers,
      constructors_standings: updatedConstructors,
    })

    // ENTREGA-04, item 3 — CHALLENGER AUTOMÁTICA (mesmo motivo do closeWeekend).
    // Sem try/catch aqui, uma falha da Challenger abortaria o fechamento da F1.
    try {
      const { syncAfterF1Round } = await import('@/services/challengerSyncService')
      await syncAfterF1Round({
        career,
        season: updatedSeason,
        seasonYear: updatedSeason.year,
      })
    } catch (chErr) {
      console.warn('[CHALLENGER-SYNC] falha ao sincronizar após a etapa:', chErr)
    }
    // CHALLENGER-SYNC-advanceNextRound OK

    // 7. Gravar recibo oficial (utilizando chave efetiva com sufixo _RERUN caso tenha havido reparo de contaminação)
    // P0-IDEMPOTENCIA-RECEIPTS-02: re-simulação de rodada já fechada não pode virar
    // tempestade de 400 — conflito da chave única é resolvido como replay idempotente;
    // qualquer outro 400 continua subindo como erro.
    await criarReciboIdempotente({
      career_id: career.id,
      user_id: userId,
      action_type: 'RACE_COMPLETED',
      idempotency_key: effectiveReceiptKey,
      payload: {
        round: currentEvent.round,
        winner: winnerItem?.driverId,
        isSeasonCompleted,
        fastestLap: simResult.race.fastestLap,
        isRerun: effectiveReceiptKey !== baseIdempotencyKey,
      },
      status: 'EXECUTED',
    })

    // 7a. INJURY-SYSTEM-01 (14/11/2026): decidir lesões da etapa homologada.
    //
    // Onde: AQUI, na homologação — decisão do dono (14/11). Não no acidente ao
    // vivo, porque `incidentsHistory` não é persistido no evento (medido: 0 de
    // 48 eventos). O `dnfReason` do resultado homologado sobrevive e é o mesmo
    // para o jogador e para a IA.
    //
    // Guardas: só acidente lesiona (mecânica não); sorteio determinístico por
    // carreira+temporada+etapa+piloto; recibo idempotente por etapa; nenhuma
    // lesão em etapa já avaliada antes desta versão (não retroativo, porque
    // esses eventos já estão COMPLETED e não passam mais por aqui).
    try {
      const { decideInjuriesForRound, injuryDecisionKey } = await import('./injuryService')
      const injuryState = await careerService.getCareerState(career.id)
      if (injuryState) {
        const receiptsCol = pb.collection('career_receipts')
        const decisionKey = injuryDecisionKey(career.id, season.year, currentEvent.round)
        let jaDecidida = false
        try {
          const existentes = await receiptsCol.getFullList<CareerReceiptRecord>({
            filter: `career_id = "${career.id}" && idempotency_key = "${decisionKey}"`,
          })
          jaDecidida = existentes.length > 0
        } catch {
          jaDecidida = false
        }

        const decision = decideInjuriesForRound({
          career,
          careerState: injuryState,
          seasonYear: season.year,
          round: currentEvent.round,
          totalRounds: season.total_rounds,
          classification: (homologatedResult.classification || []) as Array<{
            driverId?: string
            driverName?: string
            teamId?: string
            teamName?: string
            classificationStatus?: string
            classified?: boolean
            dnfReason?: string
            isPlayerTeam?: boolean
          }>,
          alreadyDecided: jaDecidida,
        })

        if (!jaDecidida) {
          const ledgerNow = {
            ...((injuryState.contracts_ledger || {}) as Record<string, unknown>),
            injuryLedger: decision.ledger,
          }
          await pb.collection('career_state').update(injuryState.id, {
            contracts_ledger: ledgerNow,
          })

          for (const rec of decision.receipts) {
            // P0-IDEMPOTENCIA-RECEIPTS-02: conflito de chave única = replay idempotente;
            // outro 400 (validação real) continua sendo logado como falha, não engolido.
            await criarReciboIdempotente({
              career_id: career.id,
              user_id: userId,
              action_type: 'INJURY_DECISION',
              idempotency_key: rec.key,
              payload: rec.payload,
              status: 'EXECUTED',
            }).catch((recErr) => {
              console.warn('Aviso: falha ao gravar recibo de lesão:', recErr)
            })
          }

          // Notícia automática (paddock_news, via rota do servidor).
          //
          // INJURY-NEWS-01: roda SEMPRE que a etapa foi avaliada, não só quando
          // houve lesão. O recibo INJURY_ROLL é gravado para todo acidente,
          // inclusive quando o piloto sai ileso — e é justamente essa notícia
          // ("sai ileso") que o dono pediu. Chamar só com newInjuries.length > 0
          // deixava o caso ileso sem notícia nenhuma.
          try {
            await pb.send('/backend/v1/paddock/sync', {
              method: 'POST',
              body: { career_id: career.id },
            })
          } catch {
            // notícia é acessório: a lesão já está gravada
          }
        }
      }
    } catch (injuryErr) {
      // A lesão nunca pode impedir o fechamento da etapa já homologada.
      console.warn('INJURY-SYSTEM-01: falha ao decidir lesões da etapa:', injuryErr)
    }

    // 7a-bis. CONTRACT-WINDOW-01 (15/11/2026): janela de contratos da segunda
    // metade do campeonato. Quem está em último ano procura o manager; a IA
    // renova e vai atrás de pilotos livres para o ano seguinte. O time do
    // JOGADOR nunca é decidido aqui — ele recebe a proposta e decide.
    //
    // Idempotente por recibo: reexecutar a etapa não duplica proposta nem notícia.
    try {
      const { midSeasonContractWindow } = await import('./midSeasonContractWindow')
      const { driverMoraleService } = await import('./driverMoraleService')

      // ATENÇÃO: a coleção `seasons` usa o campo `year`, NÃO `season_year`
      // (medido em 15/11). O código vizinho ainda lê `season.season_year` e
      // grava `undefined` — origem do ano errado nas notícias. Aqui leio certo.
      const seasonJanela = season as unknown as { year?: number; total_rounds?: number } | null
      const janela = midSeasonContractWindow.evaluateWindow({
        round: Number(currentEvent.round) || 0,
        totalRounds: Number(seasonJanela?.total_rounds) || 24,
        seasonYear: Number(seasonJanela?.year) || Number(career.current_year) || 2026,
      })

      if (janela.open) {
        const chaveJanela = `CONTRACT_WINDOW_${career.id}_${janela.seasonYear}_R${janela.round}`
        const jaRodou = await pb
          .collection('career_receipts')
          .getFullList({
            filter: `career_id = "${career.id}" && idempotency_key = "${chaveJanela}"`,
            requestKey: null,
          })
          .catch(() => [])

        if (jaRodou.length === 0) {
          const estadoJanela = await careerService.getCareerState(career.id)
          const contratosJanela = await pb
            .collection('driver_contracts')
            .getFullList({
              filter: `career_id = "${career.id}" && contract_status = "ACTIVE"`,
              requestKey: null,
            })
            .catch(() => [])

          const tabelaJanela =
            ((season as unknown as { drivers_standings?: unknown })?.drivers_standings as
              | Array<{ driverId: string; driverName?: string; points?: number; teamId?: string }>
              | undefined) || []

          const quadroMoral = driverMoraleService.computeMoraleBoard({
            career,
            seasonYear: janela.seasonYear,
            teamMorale: Number(estadoJanela?.team_morale) || undefined,
            contracts: contratosJanela as never[],
            standings: tabelaJanela,
          })
          const moralPorPiloto = new Map(quadroMoral.map((m) => [m.driverId, m]))

          const decisoes: Array<
            ReturnType<typeof midSeasonContractWindow.decideForExpiringDriver>
          > = []
          for (const c of contratosJanela as unknown as Array<{
            driver_id: string
            team_id: string
            role?: string
            salary_annual?: number
            end_season?: number
          }>) {
            // Só quem está em ÚLTIMO ano (expira ao fim desta temporada).
            if (Number(c.end_season) !== janela.seasonYear) continue
            const moral = moralPorPiloto.get(c.driver_id)
            if (!moral) continue
            const cfgEquipe = (career.teams_config_frozen || []).find((t) => t.teamId === c.team_id)
            decisoes.push(
              midSeasonContractWindow.decideForExpiringDriver({
                driverId: c.driver_id,
                driverName: moral.driverName,
                teamId: c.team_id,
                isPlayerTeam: c.team_id === career.managed_team_id,
                morale: moral.morale,
                intent: moral.intent,
                salaryAnnual: Number(c.salary_annual) || 0,
                seasonYear: janela.seasonYear,
                teamName: cfgEquipe?.teamName,
              }),
            )
          }

          // Grava as decisões: recibo por piloto + histórico no ledger.
          const userIdJanela = pb.authStore.record?.id
          let renovacoes = 0
          let pendentes = 0
          for (const d of decisoes) {
            try {
              await criarReciboIdempotente({
                career_id: career.id,
                user_id: userIdJanela,
                action_type: 'CONTRACT_WINDOW_DECISION',
                idempotency_key: `CONTRACT_DECISION_${career.id}_${janela.seasonYear}_R${janela.round}_${d.driverId}`,
                payload: {
                  kind: d.kind,
                  driverId: d.driverId,
                  teamId: d.teamId,
                  effectiveSeason: d.effectiveSeason,
                  salaryAnnual: d.salaryAnnual,
                  morale: d.morale,
                  intent: d.intent,
                },
                status: 'EXECUTED',
              })
              if (d.kind === 'AI_RENEWED') renovacoes++
              if (d.kind === 'PLAYER_OFFER_PENDING') pendentes++
            } catch {
              // recibo já existente ou falha real: não impede a janela
            }
          }

          // Renovação da IA vale de verdade: estende o contrato no banco.
          // (Decisão do dono: renovar NÃO debita caixa agora.)
          for (const d of decisoes) {
            if (d.kind !== 'AI_RENEWED') continue
            try {
              const atual = (
                contratosJanela as unknown as Array<{
                  id: string
                  driver_id: string
                  team_id: string
                }>
              ).find((c) => c.driver_id === d.driverId && c.team_id === d.teamId)
              if (!atual) continue
              await pb.collection('driver_contracts').update(atual.id, {
                end_season: d.effectiveSeason,
                salary_annual: d.salaryAnnual,
              })
            } catch (renErr) {
              console.warn('[CONTRACT-WINDOW-01] falha ao estender contrato:', renErr)
            }
          }

          await criarReciboIdempotente({
            career_id: career.id,
            user_id: userIdJanela,
            action_type: 'CONTRACT_WINDOW_OPENED',
            idempotency_key: chaveJanela,
            payload: {
              round: janela.round,
              seasonYear: janela.seasonYear,
              decisoes: decisoes.length,
              renovacoes,
              pendentes,
            },
            status: 'EXECUTED',
          })

          // A IA vai atrás de piloto livre para o ano seguinte. Só entram as
          // equipes que VÃO abrir vaga (alguém saiu/recusou) e nunca a do
          // jogador — ele contrata o que quiser na Central de Transferências.
          let assinaturas = 0
          try {
            const equipesComVaga = new Set(
              decisoes
                .filter((d) => d.kind === 'RENEW_REFUSED' && d.teamId !== career.managed_team_id)
                .map((d) => d.teamId),
            )
            if (equipesComVaga.size > 0) {
              // Pilotos livres: sem contrato ACTIVE nesta carreira.
              const ocupados = new Set(
                (contratosJanela as unknown as Array<{ driver_id: string }>).map(
                  (c) => c.driver_id,
                ),
              )
              const livres = quadroMoral
                .filter((m) => !ocupados.has(m.driverId))
                .map((m) => ({
                  driverId: m.driverId,
                  driverName: m.driverName,
                  morale: m.morale,
                }))
              // Catálogo de pilotos para completar o pool (o quadro só tem quem
              // já tem contrato).
              let catalogo: Array<{ driver_id: string; display_name: string }> = []
              try {
                catalogo = (await pb.collection('drivers').getFullList({
                  filter: 'active = true',
                  requestKey: null,
                })) as unknown as Array<{ driver_id: string; display_name: string }>
              } catch {
                catalogo = []
              }
              const livresDoCatalogo = catalogo
                .filter((d) => d.driver_id && !ocupados.has(d.driver_id))
                .map((d) => ({
                  driverId: d.driver_id,
                  driverName: d.display_name,
                  morale: 60,
                  salaryAnnual: 4_000_000,
                }))

              const pool = [...livresDoCatalogo, ...livres].slice(0, 40)
              const posEquipe = new Map<string, number>()
              Array.from(equipesComVaga).forEach((t, i) => posEquipe.set(t, i + 1))

              // CONTRACT-ROLE-SLOTS-01 (16/11/2026) — CADA VAGA TEM SEU CARGO.
              //
              // DEFEITO MEDIDO: a versão anterior gravava `role: 'PRIMARY_1'` para TODA
              // contratação da IA. Em 16/11 isso criou 30 contratos para 2028, todos
              // como titular 1 — equipes ficaram com **4 e 5 pilotos PRIMARY_1**.
              //
              // REGRA DO DONO: cada equipe tem **2 titulares (P1 e P2) + 1 reserva**.
              // Agora a vaga vem do que a equipe realmente precisa, nesta ordem:
              //   1. PRIMARY_1 (se não houver)
              //   2. PRIMARY_2 (se não houver)
              //   3. RESERVE    (se não houver)
              // e nenhum cargo é preenchido duas vezes.
              const ocupacao = (teamId: string, ano: number) => {
                const contagem: Record<string, number> = {
                  PRIMARY_1: 0,
                  PRIMARY_2: 0,
                  RESERVE: 0,
                }
                for (const c of contratosJanela as unknown as Array<Record<string, unknown>>) {
                  const st = String(c.contract_status || '').toUpperCase()
                  if (st !== 'ACTIVE' && st !== 'FUTURE') continue
                  if (String(c.team_id) !== teamId) continue
                  const s = Number(c.start_season) || 0
                  const e = Number(c.end_season) || 0
                  if (!(s <= ano && ano <= e)) continue
                  const papel = String(c.role || '')
                  if (contagem[papel] !== undefined) contagem[papel]++
                }
                return contagem
              }

              const vagasDaEquipe = (teamId: string, ano: number): string[] => {
                const oc = ocupacao(teamId, ano)
                const vagas: string[] = []
                if (oc.PRIMARY_1 < 1) vagas.push('PRIMARY_1')
                if (oc.PRIMARY_2 < 1) vagas.push('PRIMARY_2')
                if (oc.RESERVE < 1) vagas.push('RESERVE')
                return vagas
              }

              for (const teamId of equipesComVaga) {
                const anoAlvo = janela.seasonYear + 1
                const vagas = vagasDaEquipe(teamId, anoAlvo)
                // Sem vaga real: não contrata ninguém (era o que inflava o grid).
                if (vagas.length === 0) continue

                const escolha = midSeasonContractWindow.pickFreeAgentForTeam({
                  teamId,
                  teamPosition: posEquipe.get(teamId),
                  constructorCount: equipesComVaga.size,
                  candidates: pool,
                })
                if (!escolha) continue
                // Não contrata duas vezes o mesmo piloto.
                const idx = pool.findIndex((p) => p.driverId === escolha.driverId)
                if (idx >= 0) pool.splice(idx, 1)

                // Um contrato por vaga, respeitando a ordem P1 -> P2 -> RESERVE.
                const papel = vagas[0]

                try {
                  // CONTRACT-SLOT-EXCLUSIVE-01 (19/11/2026) — REGRA DO DONO:
                  // "se contratar um novo piloto o anterior é demitido".
                  //
                  // Antes este ponto só CRIAVA o contrato. Quem já ocupava a vaga
                  // seguia ativo, e a equipe acumulava titulares — em 16/11 a janela
                  // da IA deixou equipes com 4 e 5 PRIMARY_1 para 2028, e a Audi foi
                  // para 2028 com dois PRIMARY_2 (Câmara e Antonelli), fazendo a
                  // virada escalar o piloto antigo no lugar do novo.
                  //
                  // Agora a vaga é exclusiva: assinar demite quem estava.
                  await contractSlotService.assinarParaVaga({
                    careerId: career.id,
                    userId: userIdJanela,
                    teamId,
                    driverId: escolha.driverId,
                    role: papel as 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE',
                    seasonYear: janela.seasonYear + 1,
                    endSeason: janela.seasonYear + 1,
                    // Reserva ganha menos que titular — é o que a economia do jogo
                    // pratica nos contratos iniciais (reservas do grid: US$ 3,4M).
                    salaryAnnual:
                      papel === 'RESERVE'
                        ? Math.round(escolha.salaryAnnual * 0.55)
                        : escolha.salaryAnnual,
                    signingBonus: 0,
                    buyoutClause: Math.round(escolha.salaryAnnual * 0.5),
                    source: 'AI_TRANSFER',
                    motivoSubstituicao:
                      `Contratado pela IA para a vaga ${papel} da equipe ${teamId} em ` +
                      `${janela.seasonYear + 1}`,
                  })
                  await criarReciboIdempotente({
                    career_id: career.id,
                    user_id: userIdJanela,
                    action_type: 'CONTRACT_WINDOW_DECISION',
                    idempotency_key: `CONTRACT_SIGNED_${career.id}_${janela.seasonYear}_R${janela.round}_${teamId}_${escolha.driverId}`,
                    payload: {
                      kind: 'AI_SIGNED_FREE_AGENT',
                      driverId: escolha.driverId,
                      teamId,
                      effectiveSeason: janela.seasonYear + 1,
                      salaryAnnual: escolha.salaryAnnual,
                      seasonYear: janela.seasonYear,
                    },
                    status: 'EXECUTED',
                  })
                  assinaturas++
                } catch (signErr) {
                  console.warn('[CONTRACT-WINDOW-01] falha ao assinar piloto livre:', signErr)
                }
              }
            }
          } catch (mercadoErr) {
            console.warn('[CONTRACT-WINDOW-01] falha na busca de pilotos livres:', mercadoErr)
          }

          console.info(
            `[CONTRACT-WINDOW-01] janela R${janela.round}: ${decisoes.length} decisões, ` +
              `${renovacoes} renovações da IA, ${pendentes} propostas ao jogador, ` +
              `${assinaturas} contratações de piloto livre`,
          )

          // Notícias: a rota do paddock lê os recibos e publica.
          try {
            await pb.send('/backend/v1/paddock/sync', {
              method: 'POST',
              body: { career_id: career.id },
            })
          } catch {
            // notícia é acessório: as decisões já estão gravadas
          }
        }
      }
    } catch (janelaErr) {
      // A janela nunca pode impedir o fechamento da etapa já homologada.
      console.warn('CONTRACT-WINDOW-01: falha ao processar a janela de contratos:', janelaErr)
    }

    // 7b. FIN-SPONSOR-01: Processar receitas canônicas e bônus de desempenho de patrocínios do GP
    try {
      const { processRaceSponsorRevenues } = await import('./sponsorRevenueService')
      const careerState = await careerService.getCareerState(career.id)
      if (careerState) {
        await processRaceSponsorRevenues({
          career,
          careerState,
          teamId: career.managed_team_id,
          round: currentEvent.round,
          eventId: currentEvent.id,
          raceOutcome: {
            eventId: currentEvent.id,
            round: currentEvent.round,
            teamId: career.managed_team_id,
            driverResults: officialClassification.map((r) => ({
              driverId: r.driverId,
              teamId: r.teamName, // Se mapeado
              position: r.position,
              status: r.status,
              points: r.points,
            })),
            qualifyingResults: simResult.qualifying.startingGrid.map((q) => ({
              driverId: q.driverId,
              teamId: q.teamName,
              position: q.position,
            })),
            poleDriverId: simResult.qualifying.startingGrid[0]?.driverId,
          },
        })
      }
    } catch (sponsorErr) {
      console.warn('Aviso ao processar receitas de patrocínio do GP:', sponsorErr)
    }

    // 7b-2. REC-05: Receitas comerciais complementares do evento (Merchandising e Hospitality) e mensal (Licensing)
    try {
      const {
        processRaceCommercialRevenues,
        processMonthlyCommercialRevenues,
        processMidSeasonCommercialRevenues,
        processAiTeamsCommercialRevenues,
      } = await import('./commercialRevenueService')
      const latestStateForComm = await careerService.getCareerState(career.id)
      if (latestStateForComm) {
        // Receitas do evento (jogador)
        await processRaceCommercialRevenues({
          career,
          teamId: career.managed_team_id,
          round: currentEvent.round,
          eventId: currentEvent.id,
          seasonYear: season.year || career.current_year || 2026,
        })

        // Estimativa do mês do calendário baseado na rodada
        const roundMonthMapping = [
          3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12,
        ]
        const currentMonth =
          roundMonthMapping[Math.min(currentEvent.round - 1, roundMonthMapping.length - 1)] || 3
        const currentYear = season.year || career.current_year || 2026

        // Receitas mensais comerciais (Licensing)
        await processMonthlyCommercialRevenues({
          career,
          teamId: career.managed_team_id,
          month: currentMonth,
          year: currentYear,
        })

        // REC-05-FIX: Receitas sazonais comerciais (Eventos Comerciais) no meio do calendário
        // Calcula o meio dinamicamente a partir do total de etapas da temporada atual (ex: rodada 12 de 24)
        const totalSeasonRounds = season.total_rounds || 24
        const midSeasonRound = Math.floor(totalSeasonRounds / 2)
        if (currentEvent.round === midSeasonRound) {
          await processMidSeasonCommercialRevenues({
            career,
            teamId: career.managed_team_id,
            year: currentYear,
          })
        }

        // CONTRACT-WINDOW-01-LIVE (15/11/2026) — A JANELA DE CONTRATOS NUNCA RODAVA.
        //
        // MEDIDO: `midSeasonContractWindow` existia desde 15/11 e o bundle até tinha
        // `evaluateWindow`, mas **nenhum arquivo do projeto o importava**. Resultado:
        // zero recibos `CONTRACT_WINDOW`, e o dono na R17/24 vendo "as transferências
        // não estão rolando". O serviço estava pronto e desconectado.
        //
        // Aqui ele passa a rodar a cada fechamento de rodada a partir da metade da
        // temporada (R12 de 24). Idempotente por recibo: reexecutar não duplica.
        try {
          const { midSeasonContractWindow } = await import('./midSeasonContractWindow')
          const janela = midSeasonContractWindow.evaluateWindow({
            round: currentEvent.round,
            totalRounds: totalSeasonRounds,
            seasonYear: currentYear,
          })
          if (janela.open) {
            const chaveJanela = `CONTRACT_WINDOW_${career.id}_${janela.seasonYear}_R${currentEvent.round}`
            let jaRodou = false
            try {
              const existente = await pb
                .collection('career_receipts')
                .getFirstListItem(`idempotency_key = "${chaveJanela}"`)
              jaRodou = Boolean(existente)
            } catch {
              jaRodou = false
            }

            if (!jaRodou) {
              const { driverMoraleService } = await import('./driverMoraleService')
              const estadoJanela = await careerService.getCareerState(career.id)
              const contratos = await pb
                .collection('driver_contracts')
                .getFullList<Record<string, unknown>>({
                  filter: `career_id = "${career.id}" && status = "ACTIVE"`,
                })
              const seasonRec = await pb
                .collection('seasons')
                .getFirstListItem<{ drivers_standings?: unknown[] }>(
                  `career_id = "${career.id}" && year = ${currentYear}`,
                )
              const standings = (
                (seasonRec?.drivers_standings || []) as Array<{
                  driverId?: string
                  driverName?: string
                  points?: number
                  teamId?: string
                }>
              ).map((d) => ({
                driverId: String(d.driverId || ''),
                driverName: d.driverName,
                points: Number(d.points) || 0,
                teamId: String(d.teamId || ''),
              }))

              const quadros = driverMoraleService.computeMoraleBoard({
                career,
                seasonYear: currentYear,
                teamMorale:
                  Number((estadoJanela as { team_morale?: number } | null)?.team_morale) || 0,
                contracts: contratos.map((ct) => ({
                  driver_id: String(ct.driver_id || ''),
                  team_id: String(ct.team_id || ''),
                  role: ct.role as string | undefined,
                  salary_annual: Number(ct.salary_annual) || 0,
                  end_season: Number(ct.end_season) || 0,
                  start_season: Number(ct.start_season) || 0,
                })),
                standings,
              })

              const decisoes = quadros
                .filter((m) => {
                  const ct = contratos.find((x) => String(x.driver_id) === m.driverId)
                  const fim = Number(ct?.end_season) || 0
                  // Só quem está em ÚLTIMO ANO entra na janela.
                  return fim > 0 && fim <= currentYear
                })
                .map((m) => {
                  const ct = contratos.find((x) => String(x.driver_id) === m.driverId)
                  return midSeasonContractWindow.decideForExpiringDriver({
                    driverId: m.driverId,
                    driverName: m.driverName,
                    teamId: m.teamId,
                    isPlayerTeam: String(m.teamId) === String(career.managed_team_id || ''),
                    morale: m.morale,
                    intent: m.intent,
                    salaryAnnual: Number(ct?.salary_annual) || 0,
                    seasonYear: currentYear,
                    teamName: m.teamName,
                  })
                })

              // Publica as notícias da janela (o dono pediu: "tudo isso noticiado").
              try {
                for (const dec of decisoes) {
                  // P0-IDEMPOTENCIA-RECEIPTS-02: notícia idempotente por source_key —
                  // reabrir o resultado não duplica a notícia da janela.
                  await criarNoticiaIdempotente({
                    career_id: career.id,
                    user_id: pb.authStore.record?.id || '',
                    headline: dec.headline,
                    body: dec.body,
                    category: 'TRANSFER',
                    news_type: 'TRANSFER',
                    severity: 'info',
                    published_at: new Date().toISOString(),
                    season_year: currentYear,
                    round_number: currentEvent.round,
                    track_name: currentEvent.track_name,
                    driver_id: dec.driverId,
                    driver_name: dec.driverName,
                    team_id: dec.teamId,
                    source_key: `CONTRACT_WINDOW_${career.id}_${currentYear}_R${currentEvent.round}_${dec.driverId}`,
                  })
                }
              } catch (noticiaErr) {
                console.warn('[CONTRACT-WINDOW-01] falha ao publicar notícias:', noticiaErr)
              }

              await criarReciboIdempotente({
                career_id: career.id,
                user_id: pb.authStore.record?.id || '',
                action_type: 'CONTRACT_WINDOW_OPENED',
                idempotency_key: chaveJanela,
                payload: {
                  round: janela.round,
                  seasonYear: janela.seasonYear,
                  decisoes: decisoes.map((d) => ({
                    kind: d.kind,
                    driverId: d.driverId,
                    teamId: d.teamId,
                  })),
                },
                status: 'EXECUTED',
              })

              console.info(
                '[CONTRACT-WINDOW-01] janela aberta na R' +
                  currentEvent.round +
                  ': ' +
                  decisoes.length +
                  ' decisões',
              )
            }
          }
        } catch (janelaErr) {
          console.warn('[CONTRACT-WINDOW-01] falha ao processar janela de contratos:', janelaErr)
        }

        // Receitas comerciais das equipes de IA (paridade plena REC-05 / aiSolvencyService)
        await processAiTeamsCommercialRevenues({
          career,
          careerState: latestStateForComm,
          round: currentEvent.round,
          seasonYear: currentYear,
        })
      }
    } catch (commRevErr) {
      console.warn('Aviso ao processar receitas comerciais complementares (REC-05):', commRevErr)
    }

    // 7b-3. AI-MAINTENANCE-01 (28/12/2026) — A EQUIPE DE IA REVISA O CARRO.
    //
    // MEDIDO no GP do Canadá (R7): 15 de 22 carros abandonaram, 14 por falha de
    // freio. A condição média dos freios instalados era 14,9% contra ~51% das
    // outras oito peças. A causa: `repairComponent` só é chamado pela TeamCarPage,
    // que é a tela do jogador — nenhuma equipe de IA tinha a ação de revisar.
    //
    // Aqui a manutenção entra no fechamento do GP, depois das receitas (a equipe
    // precisa do dinheiro do patrocínio antes de gastar com peça) e antes dos
    // custos estruturais. O débito sai da carteira real de cada equipe, com a
    // prioridade MINIMAL_MAINTENANCE.
    try {
      const { runAiTeamMaintenance } = await import('./aiMaintenanceService')
      const estadoParaManutencao = await careerService.getCareerState(career.id)
      if (estadoParaManutencao) {
        const manutencao = await runAiTeamMaintenance({
          career,
          careerState: estadoParaManutencao,
          round: currentEvent.round,
        })
        if (manutencao.componentsRepaired > 0 || manutencao.blockedByCash > 0) {
          console.info(
            `[AI-MAINTENANCE-01] R${currentEvent.round}: ${manutencao.componentsRepaired} peça(s) revisada(s) em ${manutencao.teamsProcessed} equipe(s) · US$ ${manutencao.totalSpentUsd.toLocaleString('pt-BR')} · ${manutencao.blockedByCash} bloqueada(s) por caixa.`,
          )
        }
      }
    } catch (maintErr) {
      console.warn('Aviso ao processar manutenção das equipes de IA:', maintErr)
    }

    // 7c. REC-04 (ECON-BALANCE-01-D): Custos operacionais estruturais recorrentes
    // - RACE_LOGISTICS: debitada uma única vez por evento oficial do calendário (Sprint dentro do evento não duplica)
    // - Custos mensais (TEAM_OPERATIONS, FACILITY_MAINTENANCE, RND_OPERATIONS): debitados para o mês do evento
    try {
      const { processEventRaceLogistics, processMonthlyStructuralCosts } =
        await import('./operatingCostsService')
      const latestState = await careerService.getCareerState(career.id)
      if (latestState) {
        // Logística do evento (GP)
        await processEventRaceLogistics({
          career,
          careerState: latestState,
          teamId: career.managed_team_id,
          eventId: currentEvent.id,
          round: currentEvent.round,
          eventName: currentEvent.track_name,
        })

        // Estimativa do mês do calendário baseado na rodada (março a novembro para 24 etapas)
        const roundMonthMapping = [
          3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12,
        ]
        const currentMonth =
          roundMonthMapping[Math.min(currentEvent.round - 1, roundMonthMapping.length - 1)] || 3
        const currentYear = season.year || career.current_year || 2026

        // Custos estruturais mensais (idempotentes por mês/ano)
        await processMonthlyStructuralCosts({
          career,
          careerState: latestState,
          teamId: career.managed_team_id,
          month: currentMonth,
          year: currentYear,
        })
      }
    } catch (opsErr) {
      console.warn('Aviso ao processar custos estruturais operacionais (REC-04):', opsErr)
    }

    // 7d. ACADEMY-CONTRACT-BALANCE-01: Custeio mensal canônico de contratos da Academia
    try {
      const { academyContractService } = await import('./academyContractService')
      const latestStateForAcad = await careerService.getCareerState(career.id)
      if (latestStateForAcad) {
        const roundMonthMapping = [
          3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12,
        ]
        const currentMonth =
          roundMonthMapping[Math.min(currentEvent.round - 1, roundMonthMapping.length - 1)] || 3
        const currentYear = season.year || career.current_year || 2026
        const periodKey = `${currentYear}_${String(currentMonth).padStart(2, '0')}`

        await academyContractService.processPeriodicAcademyContractPayments({
          career,
          careerState: latestStateForAcad,
          teamId: career.managed_team_id,
          periodKey,
          periodDescription: `Mês ${currentMonth}/${currentYear}`,
          isMonthly: true,
        })
      }
    } catch (acadPayErr) {
      console.warn('Aviso ao processar pagamentos de contratos da Academia:', acadPayErr)
    }

    // 7e. FEEDER-PROGRESSIVE-01: Simulação progressiva de rodadas de F3 e F2
    // Se a etapa da F1 atual coincide com uma rodada do calendário de F3 ou F2, simula e persiste standings vivos
    try {
      const { feederSeriesService } = await import('./feederSeriesService')
      const latestStateForFeeder = await careerService.getCareerState(career.id)
      if (latestStateForFeeder) {
        const currentYear = season.year || career.current_year || 2026
        await feederSeriesService.processFeederProgressiveRound({
          career,
          seasonYear: currentYear,
          f1Round: currentEvent.round,
          careerState: latestStateForFeeder,
          adapter: {
            findReceiptByIdempotencyKey: async (key) => {
              try {
                const userId = pb.authStore.record?.id
                const userFilter = userId ? ` && user_id = "${userId}"` : ''
                const recs = await pb.collection('career_receipts').getFullList({
                  filter: `career_id = "${career.id}" && idempotency_key = "${key}"${userFilter}`,
                })
                return recs[0] || null
              } catch {
                return null
              }
            },
            createReceipt: async (rec) => {
              // P0-IDEMPOTENCIA-RECEIPTS-02: conflito de chave única = replay;
              // outro 400 (validação real) sobe e é logado pelo chamador.
              return await criarReciboIdempotente(rec as never).catch(() => null)
            },
            updateCareerState: async (id, changes) => {
              return await pb.collection('career_state').update(id, changes)
            },
            getCareerState: async (id) => {
              return await careerService.getCareerState(id)
            },
          },
        })
      }
    } catch (feederProgErr) {
      console.warn(
        'Aviso ao processar avanço progressivo das categorias de base (F3/F2):',
        feederProgErr,
      )
    }

    // 7f. ACADEMY-PROGRESSIVE-01: Simulação progressiva de rodadas da F1 Academy
    // Se a etapa da F1 atual está agendada no f1RoundsSchedule da Academy (ou há catch-up pendente),
    // simula e persiste os resultados da rodada e standings vivos da temporada em contracts_ledger.
    try {
      const { academySeriesService } = await import('./academySeriesService')
      const latestStateForAcademy = await careerService.getCareerState(career.id)
      if (latestStateForAcademy) {
        const currentYear = season.year || career.current_year || 2026
        await academySeriesService.processAcademyProgressiveRound({
          career,
          seasonYear: currentYear,
          f1Round: currentEvent.round,
          careerState: latestStateForAcademy,
          adapter: {
            findReceiptByIdempotencyKey: async (key) => {
              try {
                const userId = pb.authStore.record?.id
                const userFilter = userId ? ` && user_id = "${userId}"` : ''
                const recs = await pb.collection('career_receipts').getFullList({
                  filter: `career_id = "${career.id}" && idempotency_key = "${key}"${userFilter}`,
                })
                return recs[0] || null
              } catch {
                return null
              }
            },
            createReceipt: async (rec) => {
              // P0-IDEMPOTENCIA-RECEIPTS-02: conflito de chave única = replay;
              // outro 400 (validação real) sobe e é logado pelo chamador.
              return await criarReciboIdempotente(rec as never).catch(() => null)
            },
            updateCareerState: async (id, changes) => {
              return await pb.collection('career_state').update(id, changes)
            },
            getCareerState: async (id) => {
              return await careerService.getCareerState(id)
            },
          },
        })
      }
    } catch (academyProgErr) {
      console.warn('Aviso ao processar avanço progressivo da F1 Academy:', academyProgErr)
    }

    return { updatedSeason, updatedEvent, simResult }
  },

  /**
   * Transição anual de temporada e reinicialização de inventário (SEASON-RESET-01, INV-02)
   * Garante idempotência rigorosa via recibo canônico.
   * Regras:
   * 1. Preservar integralmente o histórico da temporada encerrada (desgaste, km, penalidades).
   * 2. Arquivar os componentes da temporada anterior como 'RETIRED' e is_installed = false.
   * 3. Calcular bônus de desenvolvimento técnico conquistado em P&D para o novo carro.
   * 4. Gerar novos componentes estruturais e 4 novas unidades físicas de potência por piloto (ano novo).
   * 5. Reiniciar quilometragem em 0 km, condição em 100% (desgaste 0%) e contadores em zero.
   * 6. Executar exatamente uma vez por virada; se chamada repetidamente, retorna sem duplicar.
   */
  async closeAndTransitionSeason(
    career: CareerRecord,
    currentSeason: SeasonRecord,
    persistenceAdapter?: import('./seasonTransitionAdapter').SeasonTransitionPersistenceAdapter,
  ): Promise<{ newYear: number; componentsCreated: number }> {
    const { defaultSeasonTransitionAdapter } = await import('./seasonTransitionAdapter')
    const adapter = persistenceAdapter || defaultSeasonTransitionAdapter

    const userId = adapter.getUserId()

    const nextYear = currentSeason.year + 1
    const idempotencyKey = `SEASON_TRANSITION_${career.id}_${currentSeason.year}_TO_${nextYear}`

    // 1. Verificação de idempotência no ledger de recibos canônicos
    const existingTransition = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
    if (existingTransition) {
      return {
        newYear: nextYear,
        componentsCreated: 0,
      }
    }

    // 2. Marca a temporada atual como encerrada (COMPLETED) se ainda não estiver
    if (currentSeason.status !== 'COMPLETED') {
      await adapter.updateSeason(currentSeason.id, {
        status: 'COMPLETED',
      })
    }

    // 3. Obter todos os componentes da temporada atual para arquivamento histórico seguro
    const oldComponents = await adapter.listCarComponents(career.id, currentSeason.year)

    // Arquivar componentes anteriores preservando todos os atributos originais.
    // RATE-LIMIT-BATCH-01: as atualizações vão em LOTE (uma única chamada de rede,
    // POST /api/batch transacional) em vez de dezenas de PATCHs individuais em
    // rajada (~1 a cada 0,2s), que derrubavam a transição com 429 e deixavam o
    // arquivamento pela metade. Adaptadores sem lote caem no laço individual.
    const arquivamentos: Array<{ componentId: string; changes: Partial<CarComponentRecord> }> = []
    for (const oldComp of oldComponents) {
      if (oldComp.is_installed || oldComp.status !== 'RETIRED') {
        const hist: ComponentInstallationEvent[] = oldComp.installation_history || []
        arquivamentos.push({
          componentId: oldComp.id,
          changes: {
            is_installed: false,
            status: 'RETIRED',
            installation_history: [
              ...hist,
              {
                car_index: oldComp.car_index,
                action: 'REMOVED_TO_BENCH',
                timestamp: new Date().toISOString(),
                reason: `Arquivamento histórico regulamentar de fim de temporada ${currentSeason.year}`,
              },
            ],
          },
        })
      }
    }
    if (arquivamentos.length > 0) {
      if (adapter.updateCarComponentsBatch) {
        await adapter.updateCarComponentsBatch(arquivamentos)
      } else {
        for (const arq of arquivamentos) {
          await adapter.updateCarComponent(arq.componentId, arq.changes)
        }
      }
    }

    // 4. Calcular evolução técnica herdada de P&D concluídos durante o ano
    const completedRD = await adapter.listCompletedRDProjects(career.id)

    // Mapear níveis técnicos evoluídos por tipo de componente
    const baseLevels: Record<ComponentType, number> = {
      front_wing: 1,
      rear_wing: 1,
      floor: 1,
      diffuser: 1,
      sidepods: 1,
      suspension: 1,
      brakes: 1,
      gearbox: 1,
      engine: 1,
    }

    // Preservar níveis técnicos máximos alcançados nos componentes da temporada anterior
    for (const oldComp of oldComponents) {
      if (oldComp.level > (baseLevels[oldComp.component_type] || 1)) {
        baseLevels[oldComp.component_type] = oldComp.level
      }
    }

    // Aplicar progressão derivada de projetos de P&D concluídos
    for (const rd of completedRD) {
      if (rd.category === 'aero') {
        baseLevels.front_wing = Math.min(5, (baseLevels.front_wing || 1) + 1)
        baseLevels.rear_wing = Math.min(5, (baseLevels.rear_wing || 1) + 1)
        baseLevels.floor = Math.min(5, (baseLevels.floor || 1) + 1)
      } else if (rd.category === 'chassis') {
        baseLevels.sidepods = Math.min(5, (baseLevels.sidepods || 1) + 1)
        baseLevels.suspension = Math.min(5, (baseLevels.suspension || 1) + 1)
        baseLevels.brakes = Math.min(5, (baseLevels.brakes || 1) + 1)
      } else if (rd.category === 'powertrain') {
        baseLevels.gearbox = Math.min(5, (baseLevels.gearbox || 1) + 1)
      }
    }

    // 5. Verificar se já existem componentes gerados para o novo ano (idempotência preventiva)
    const existingNewYearComps = await adapter.listCarComponents(career.id, nextYear)

    // Se já foram gerados na primeira passagem antes de uma interrupção em checkpoint posterior,
    // preservamos a contagem exata sem duplicar nem zerar o total de componentes do ciclo
    let createdCount = existingNewYearComps.length
    if (existingNewYearComps.length === 0) {
      // Localizar pilotos e fornecedor de motor congelados
      const managedConfig = career.teams_config_frozen?.find(
        (tc) => tc.teamId === career.managed_team_id,
      )
      const d1Id = managedConfig?.driver1Id || ''
      const d2Id = managedConfig?.driver2Id || ''
      const engineManufacturerId = managedConfig?.engineId || 'ENG-0005'
      const shortId = career.id.substring(0, 8)

      const baseParts: Array<{ type: ComponentType; name: string }> = [
        { type: 'front_wing', name: 'Asa Dianteira' },
        { type: 'rear_wing', name: 'Asa Traseira' },
        { type: 'floor', name: 'Assoalho Venturi' },
        { type: 'sidepods', name: 'Laterais & Radiadores' },
        { type: 'suspension', name: 'Suspensão Pushrod' },
        { type: 'brakes', name: 'Sistema de Freios Carbono' },
        { type: 'gearbox', name: 'Transmissão & Câmbio 8 Velocidades' },
      ]

      // Criar inventário limpo para ambos os carros (Carro 1 e Carro 2).
      // RATE-LIMIT-BATCH-01: as criações vão em LOTE (uma única chamada de rede,
      // POST /api/batch transacional) em vez de 22 POSTs individuais em rajada,
      // que derrubavam a transição com 429. Adaptadores sem lote caem no laço
      // individual preservando a ordem e a contagem de componentes.
      const criacoes: Array<import('./seasonTransitionAdapter').SeasonTransitionComponentCreate> =
        []
      for (const carIdx of [1, 2] as const) {
        const driverId = carIdx === 1 ? d1Id : d2Id

        // Componentes do carro (0% desgaste, 100% integridade, 0 km, nível evoluído preservado)
        for (const part of baseParts) {
          const compLevel = baseLevels[part.type] || 1
          criacoes.push({
            career_id: career.id,
            user_id: userId,
            team_id: career.managed_team_id,
            car_index: carIdx,
            component_type: part.type,
            component_name: `${part.name} C${carIdx}`,
            level: compLevel,
            condition_pct: 100,
            physical_serial: `PART-${shortId}-${nextYear}-C${carIdx}-${part.type.toUpperCase()}`,
            season_year: nextYear,
            driver_id: driverId,
            manufacturer_id: career.managed_team_id,
            status: 'ACTIVE_INSTALLED',
            mileage_km: 0,
            penalty_incurred: false,
            is_installed: true,
            usage_history: [],
            installation_history: [
              {
                car_index: carIdx,
                action: 'INITIAL_INSTALL',
                timestamp: new Date().toISOString(),
                reason: `Montagem do novo chassi para a Temporada ${nextYear}`,
              },
            ],
          })
          createdCount++
        }

        // Exatamente 4 motores físicos novos por piloto (0% desgaste, 100% integridade, 0 km)
        for (let m = 1; m <= 4; m++) {
          const isInitialInstalled = m === 1
          criacoes.push({
            career_id: career.id,
            user_id: userId,
            team_id: career.managed_team_id,
            car_index: carIdx,
            component_type: 'engine',
            component_name: `Unidade de Potência F1-PU #${m} (Carro ${carIdx})`,
            level: 1,
            condition_pct: 100,
            engine_unit_number: m,
            physical_serial: `PU-${shortId}-${nextYear}-C${carIdx}-U${m}`,
            season_year: nextYear,
            driver_id: driverId,
            manufacturer_id: engineManufacturerId,
            status: isInitialInstalled ? 'ACTIVE_INSTALLED' : 'AVAILABLE_BENCH',
            mileage_km: 0,
            penalty_incurred: false,
            is_installed: isInitialInstalled,
            usage_history: [],
            installation_history: [
              {
                car_index: carIdx,
                action: isInitialInstalled ? 'INITIAL_INSTALL' : 'BENCH_ALLOCATION',
                timestamp: new Date().toISOString(),
                reason: isInitialInstalled
                  ? `Unidade 1 montada no cockpit para a abertura da Temporada ${nextYear}`
                  : `Unidade alocada no banco regulamentar (Quota 4 PUs - Temporada ${nextYear})`,
              },
            ],
          })
          createdCount++
        }
      }

      // RATE-LIMIT-BATCH-01: enviar todas as criações do novo ano em lote único
      // (POST /api/batch transacional). `createdCount` já foi acumulado acima.
      if (criacoes.length > 0) {
        if (adapter.createCarComponentsBatch) {
          await adapter.createCarComponentsBatch(criacoes)
        } else {
          for (const item of criacoes) {
            await adapter.createCarComponent(item)
          }
        }
      }
    }

    // 5b-1. Transição anual de contratos de mercado (FUTURE -> ACTIVE, end_season < nextYear -> EXPIRED)
    try {
      const { driverMarketService } = await import('@/services/driverMarketService')
      await driverMarketService.processMarketSeasonTransition(career.id, nextYear)
    } catch (marketErr) {
      console.warn('Transição de contratos de mercado executada com resiliência:', marketErr)
    }

    // 5b-2. Geração e incorporação anual de novatos (ROOKIE-GEN-01C1)
    // Garante safra determinística e persistida antes do mercado da IA
    try {
      const { generateAndIncorporateAnnualRookies } =
        await import('@/services/annualRookieIntegrationService')
      const currentCareerState = await adapter.getCareerState(career.id)
      const rookieIntegration = generateAndIncorporateAnnualRookies({
        career,
        state: currentCareerState,
        targetSeasonYear: nextYear,
      })

      if (!rookieIntegration.alreadyGenerated && currentCareerState) {
        await adapter.updateCareerState(currentCareerState.id, {
          contracts_ledger: rookieIntegration.updatedLedger,
        })
      }
    } catch (rookieErr) {
      console.warn('Geração anual de novatos na transição executada com resiliência:', rookieErr)
    }

    // 5b-3. Expiração automática de contratos da Academia (ACADEMY-CONTRACT-02)
    // Pilotos cujo vínculo de formação terminou (endSeason < nextYear) passam a EXPIRED
    try {
      const currentCareerState = await adapter.getCareerState(career.id)
      if (currentCareerState) {
        const { academyContractService } = await import('@/services/academyContractService')
        const expireRes = await academyContractService.expireAcademyContracts({
          career,
          careerState: currentCareerState,
          currentSeason: nextYear,
        })
        if (expireRes.expiredCount > 0) {
          await adapter.updateCareerState(currentCareerState.id, {
            contracts_ledger: expireRes.updatedState.contracts_ledger,
          })
        }
      }
    } catch (academyExpErr) {
      console.warn('Expiração de contratos da Academia na transição anual:', academyExpErr)
    }

    // 5b-3b. Categorias de Base (Feeder Series: F3 e F2) — CATEGORIAS-BASE-01
    // Ordem estrita: executado após conclusão da temporada e expiração de contratos,
    // mas ANTES da avaliação de vagas e do pool de candidatos do IA-MARKET-01,
    // permitindo que graduados da F2 entrem no mercado de pilotos.
    try {
      const stateForFeeder = await adapter.getCareerState(career.id)
      if (stateForFeeder) {
        const { feederSeriesService } = await import('@/services/feederSeriesService')
        const feederRes = await feederSeriesService.processFeederSeason({
          career,
          seasonYear: currentSeason.year,
          careerState: stateForFeeder,
          adapter: {
            findReceiptByIdempotencyKey: (key) => adapter.findReceiptByIdempotencyKey(key),
            createReceipt: (rec) => adapter.createReceipt(rec),
            updateCareerState: (id, ch) => adapter.updateCareerState(id, ch),
            getCareerState: (id) => adapter.getCareerState(id),
          },
        })
        if (!feederRes.alreadyProcessed) {
          await adapter.updateCareerState(stateForFeeder.id, {
            contracts_ledger: feederRes.updatedCareerState.contracts_ledger,
          })
        }
      }
    } catch (feederErr) {
      console.warn('Categorias de base (Feeder Series) na transição anual:', feederErr)
    }

    // 5b-3b2. Fórmula Academy Simulada (ACADEMY-SERIES-01)
    // Categoria simulada de base abaixo da F1 (pirâmide F3 -> F2 -> ACADEMY -> F1).
    // Executado no mesmo bloco feeder, determinístico e idempotente por recibo canônico.
    // Sem promoção/rebaixamento automático F1<->Academy nesta fase.
    try {
      const stateForAcademy = await adapter.getCareerState(career.id)
      if (stateForAcademy) {
        const { academySeriesService } = await import('@/services/academySeriesService')
        const academyRes = await academySeriesService.processAcademySeason({
          career,
          seasonYear: currentSeason.year,
          careerState: stateForAcademy,
          adapter: {
            findReceiptByIdempotencyKey: (key) => adapter.findReceiptByIdempotencyKey(key),
            createReceipt: (rec) => adapter.createReceipt(rec),
            updateCareerState: (id, ch) => adapter.updateCareerState(id, ch),
            getCareerState: (id) => adapter.getCareerState(id),
          },
        })
        if (!academyRes.alreadyProcessed && academyRes.created) {
          await adapter.updateCareerState(stateForAcademy.id, {
            contracts_ledger: academyRes.updatedCareerState.contracts_ledger,
          })
        }
      }
    } catch (academyErr) {
      console.warn('Fórmula Academy na transição anual:', academyErr)
    }

    // 5b-3c. Evolução Técnica Anual de Equipes IA (AI-TEAM-ANNUAL-DEV-01)
    // Evolução, estagnação e declínio técnico determinístico e idempotente dos carros da IA.
    // Executado APÓS finanças/classificação final e ANTES da progressão de pilotos e mercado.
    // A equipe do jogador (managed_team_id) permanece 100% intocada.
    try {
      const stateForAiTeamDev = await adapter.getCareerState(career.id)
      if (stateForAiTeamDev) {
        const { aiTeamAnnualDevService } = await import('@/services/aiTeamAnnualDevService')
        const devRes = await aiTeamAnnualDevService.processAnnualAiTeamsDevelopment({
          career,
          seasonYear: currentSeason.year,
          careerState: stateForAiTeamDev,
          constructorsStandings: currentSeason.constructors_standings as any,
          adapter: {
            findReceiptByIdempotencyKey: (key) => adapter.findReceiptByIdempotencyKey(key),
            createReceipt: (rec) => adapter.createReceipt(rec),
            updateCareerState: (id, ch) => adapter.updateCareerState(id, ch),
            getCareerState: (id) => adapter.getCareerState(id),
          },
        })
        if (!devRes.alreadyProcessed && devRes.processedCount > 0) {
          stateForAiTeamDev.contracts_ledger =
            devRes.updatedCareerState?.contracts_ledger || stateForAiTeamDev.contracts_ledger
        }
      }
    } catch (aiTeamDevErr) {
      console.warn(
        'Evolução anual de equipes IA na transição executada com resiliência:',
        aiTeamDevErr,
      )
    }

    // 5b-3d. Progressão Anual de Pilotos (DRIVER-ANNUAL-PROGRESSION-01)
    // Evolução e declínio anual determinístico e idempotente por temporada/piloto.
    // Executado APÓS encerramento da temporada esportiva e ANTES do lifecycle/aposentadorias,
    // garantindo que veteranos elegíveis e jovens ativos sejam processados antes do rollover.
    try {
      const stateForProgression = await adapter.getCareerState(career.id)
      if (stateForProgression) {
        const { driverProgressionService } = await import('@/services/driverProgressionService')
        const progRes = await driverProgressionService.processAnnualDriversProgression({
          career,
          seasonYear: currentSeason.year,
          careerState: stateForProgression,
          adapter: {
            findReceiptByIdempotencyKey: (key) => adapter.findReceiptByIdempotencyKey(key),
            createReceipt: (rec) => adapter.createReceipt(rec),
            updateCareerState: (id, ch) => adapter.updateCareerState(id, ch),
          },
        })
        if (!progRes.alreadyProcessed && progRes.processedCount > 0) {
          // Atualiza o estado da carreira local se necessário para os passos seguintes
          stateForProgression.contracts_ledger =
            progRes.updatedCareerState?.contracts_ledger || stateForProgression.contracts_ledger
        }
      }
    } catch (progErr) {
      console.warn('Progressão anual de pilotos na transição executada com resiliência:', progErr)
    }

    // 5b-4. Ciclo de Vida e Aposentadoria de Pilotos (DRIVER-LIFECYCLE-01)
    // Executado no fechamento de temporada:
    // 1. Avalia decisões de aposentadoria de pilotos elegíveis (>= 5 temporadas completas)
    // 2. Converte pilotos RETIRING em RETIRED na virada para o novo ano
    // 3. Incrementa temporadas completas (+1) para pilotos ativos
    // 4. Registra vaga aberta (driverVacancies)
    try {
      const stateForLifecycle = await adapter.getCareerState(career.id)
      if (stateForLifecycle) {
        const { driverLifecycleService } = await import('@/services/driverLifecycleService')
        // Avaliação de aposentadorias de fim de temporada
        const evalRes = await driverLifecycleService.evaluateSeasonRetirements({
          career,
          season: currentSeason,
          careerState: stateForLifecycle,
          isSeasonClosure: true,
        })
        // Rollover: RETIRING -> RETIRED, +1 temporadas e registro de vagas
        const rolloverRes = await driverLifecycleService.processRolloverRetirements({
          career,
          targetYear: nextYear,
          careerState: evalRes.updatedState,
          season: currentSeason,
        })
        if (evalRes.decisions.length > 0 || rolloverRes.hasChanges) {
          await adapter.updateCareerState(stateForLifecycle.id, {
            contracts_ledger: rolloverRes.updatedState.contracts_ledger,
          })
        }
      }
    } catch (lifecycleErr) {
      console.warn(
        'Ciclo de vida e aposentadorias na transição anual executado com resiliência:',
        lifecycleErr,
      )
    }

    // 5b-5. Mercado de Pilotos Controlado pela IA (IA-MARKET-01)
    // Ordem estrita:
    // 1) Temporada concluída; 2) Lifecycle; 3) RETIRING/RETIRED; 4) Contratos avaliados;
    // 5) Vagas preenchidas; 6) Lineups consolidados com 2 titulares válidos por equipe IA.
    try {
      const stateForAiMarket = await adapter.getCareerState(career.id)
      if (stateForAiMarket) {
        const { aiDriverMarketService } = await import('@/services/aiDriverMarketService')
        await aiDriverMarketService.processAiSeasonMarket({
          career,
          targetSeasonYear: nextYear,
          careerState: stateForAiMarket,
          season: currentSeason,
          adapter: {
            findReceiptByIdempotencyKey: (key) => adapter.findReceiptByIdempotencyKey(key),
            createReceipt: (rec) => adapter.createReceipt(rec),
            updateCareerState: (id, ch) => adapter.updateCareerState(id, ch),
            getCareerState: (id) => adapter.getCareerState(id),
          },
        })
      }
    } catch (aiMarketErr) {
      console.warn(
        'Mercado de pilotos da IA na transição anual executado com resiliência:',
        aiMarketErr,
      )
    }

    // 5b-6. SEASON-TRANSITION-ROSTER-01: Finalização canônica do roster da nova temporada
    // CADEIA DE AUTORIDADE:
    // CONTRATOS ATIVOS -> ROSTER CANÔNICO -> TEAMS_CONFIG_FROZEN -> STANDINGS -> EVENTOS
    // Executa a consolidação final do grid para o próximo ano antes de congelar calendário e
    // avançar o ano da carreira.
    // NÃO ENVOLVER EM TRY/CATCH: Se o roster for inválido, finalizeSeasonRoster lança erro
    // regulamentar ("Bloqueio de Integridade Esportiva") e a transição DEVE abortar antes
    // de gravar o recibo SEASON_TRANSITION e antes de atualizar a carreira ou gerar eventos.
    const { seasonRosterTransitionService } =
      await import('@/services/seasonRosterTransitionService')
    const freshContracts = await pb
      .collection('driver_contracts')
      .getFullList<import('@/services/driverMarketService').DriverContractRecord>({
        filter: `career_id = "${career.id}"`,
      })
    const freshDossiers = await pb.collection('driver_career_records').getFullList<{
      id: string
      driver_id: string
      current_team_id?: string
      active_contract_id?: string
      current_role?: string
      market_status?: string
    }>({
      filter: `career_id = "${career.id}"`,
    })
    const careerStateForRoster = await adapter.getCareerState(career.id)

    // SEASON-TEAM-REPLACEMENT-01: Carregar decisão persistida de substituição de equipe
    // Se o jogador ou o fluxo prévio tiver registrado KEEP_TEAM ou REPLACE_TEAM,
    // injetar o replacementDecision antes do finalizeSeasonRoster.
    const { seasonTeamReplacementService } = await import('@/services/seasonTeamReplacementService')
    const replacementDecision =
      await seasonTeamReplacementService.resolveReplacementDecisionForRoster(
        career.id,
        currentSeason.year,
        {
          findReceiptByIdempotencyKey: (k) => adapter.findReceiptByIdempotencyKey(k),
          createReceipt: (rec) =>
            adapter.createReceipt({
              career_id: rec.career_id,
              // RECEIPT-USER-FK-01: `user_id` é relation obrigatória para `users`.
              // O literal 'SYSTEM' não é id de usuário e fazia o PocketBase devolver
              // 400, abortando a transição de temporada. Usa o autenticado.
              user_id: rec.user_id || adapter.getUserId(),
              action_type: rec.action_type,
              idempotency_key: rec.idempotency_key,
              payload: rec.payload,
              status: rec.status,
            }),
        },
      )

    await seasonRosterTransitionService.finalizeSeasonRoster(
      {
        career,
        targetSeasonYear: nextYear,
        managedTeamId: career.managed_team_id,
        replacementDecision,
        contracts: freshContracts,
        careerState: careerStateForRoster,
        dossiers: freshDossiers,
      },
      {
        findReceiptByIdempotencyKey: (k) => adapter.findReceiptByIdempotencyKey(k),
        createReceipt: (rec) => adapter.createReceipt(rec),
        updateCareer: (careerId, changes) => adapter.updateCareer(careerId, changes),
      },
    )

    // 5c. Buscar o calendário aprovado correspondente à próxima temporada (ADM-CALENDAR-01)
    let nextCalendarFrozen: import('./calendarService').FrozenCalendarSnapshot | undefined
    try {
      if (adapter.resolveNextCalendarFrozen) {
        nextCalendarFrozen = await adapter.resolveNextCalendarFrozen(nextYear, career.universe_type)
      } else {
        const { officialCalendarService } = await import('@/services/calendarService')
        const nextApprovedCal = await officialCalendarService.getPublishedCalendar(
          nextYear,
          career.universe_type,
        )
        if (nextApprovedCal) {
          nextCalendarFrozen = officialCalendarService.createFrozenSnapshot(nextApprovedCal)
        }
      }
    } catch (calErr) {
      console.warn('Erro ao carregar calendário aprovado para o ano seguinte:', calErr)
    }

    // 6. Atualizar a carreira para o novo ano (e congelar o novo calendário aprovado se houver)
    const careerUpdates: Record<string, unknown> = {
      current_year: nextYear,
    }
    if (nextCalendarFrozen) {
      careerUpdates.calendar_frozen = nextCalendarFrozen
    }
    await adapter.updateCareer(career.id, careerUpdates)

    // ENTREGA-04, item 1 — VIRADA DE TEMPORADA DA CHALLENGER
    // ----------------------------------------------------
    // A temporada da F1 acabou de virar para `nextYear`. A Challenger acompanha:
    // arquiva o ano encerrado (classificação final, campeões e TODAS as provas)
    // e abre a temporada nova com a mesma escalação — contratos, motores e
    // pilotos não mudam.
    //
    // Idempotente por ano: reexecutar não arquiva duas vezes.
    // Try/catch: a Challenger é paralela e não pode travar a virada da F1.
    try {
      const { rolloverAfterF1Season } = await import('@/services/challengerSyncService')
      await rolloverAfterF1Season({
        career,
        closedSeasonYear: currentSeason.year,
        totalF1Rounds: nextCalendarFrozen?.rounds?.length || currentSeason.total_rounds || 24,
      })
    } catch (chErr) {
      console.warn('[CHALLENGER-ROLLOVER] falha ao virar a temporada da Challenger:', chErr)
    }

    // 6b. ROOKIE-FP-QUOTA-01B / FIN-01: Liquidação definitiva de multas da cota de novatos da temporada encerrada
    // Garante que o débito da multa ocorra no fechamento definitivo da temporada,
    // utilizando estritamente o valor do snapshot regulamentar da temporada encerrada,
    // com auditoria completa e idempotência garantida via recibo canônico.
    // FIN-01: Se houver saldo insuficiente, a obrigação permanece ativa e a transição é interrompida (INV-05).
    const seasonEvents = await adapter.listSeasonEvents(currentSeason.id)
    const { settleSeasonRookieQuotaFine } = await import('./rookieQuotaService')
    const latestState = await adapter.getCareerState(career.id)
    const fineSettlement = await settleSeasonRookieQuotaFine({
      career,
      season: currentSeason,
      events: seasonEvents,
      careerState: latestState,
      financialService: {
        executeFinancialOperation: (op) => adapter.executeFinancialOperation(op),
        executeOperation: async (op) => {
          const res = await adapter.executeFinancialOperation(op)
          return {
            state: { cash_balance: res.state.cash_balance },
            receipt: res.receipt,
            idempotentReplayed: res.idempotentReplayed,
          }
        },
      },
    })

    if (fineSettlement.status === 'BLOCKED_INSUFFICIENT_FUNDS') {
      throw new Error(
        fineSettlement.blockedReason ||
          'Bloqueio financeiro regulamentar (INV-05): Saldo insuficiente para liquidação da multa FIA por cota de novatos. O fechamento não pode ser concluído com obrigações pendentes.',
      )
    }

    // Persistir obrigação de dívida no adaptador para garantir durabilidade no Checkpoint A
    if (latestState && fineSettlement.debtObligation) {
      await adapter.updateCareerState(latestState.id, {
        contracts_ledger: latestState.contracts_ledger,
      })
    }

    // CHECKPOINT A: após a constituição e persistência da dívida de novatos
    if (adapter.onCheckpoint) {
      await adapter.onCheckpoint('CHECKPOINT_A', {
        careerId: career.id,
        currentYear: currentSeason.year,
        nextYear,
        fineSettlement,
      })
    }

    // 6c. REC-01 / ECON-BALANCE-01-A: Premiação FIA por posição no campeonato de construtores
    // Liquidação financeira oficial no fechamento da temporada encerrada, idempotente por temporada/equipe.
    try {
      const { processFiaPrizeMoney } = await import('./sponsorRevenueService')
      const constructorsStandings = currentSeason.constructors_standings || []
      // Encontrar a posição consolidada da equipe gerenciada
      const teamStandingIndex = constructorsStandings.findIndex(
        (cs) => cs.teamId === career.managed_team_id,
      )
      const teamPosition = teamStandingIndex >= 0 ? teamStandingIndex + 1 : 10 // Padrão P10 se não encontrado

      await processFiaPrizeMoney({
        career,
        teamId: career.managed_team_id,
        seasonYear: currentSeason.year,
        position: teamPosition,
        adapter: {
          executeFinancialOperation: (op) => adapter.executeFinancialOperation(op),
          getCareerState: (id) => adapter.getCareerState(id),
          updateCareerState: (id, changes) => adapter.updateCareerState(id, changes),
        },
      })
    } catch (prizeErr) {
      console.warn('Aviso ao liquidar premiação FIA de construtores na virada:', prizeErr)
    }

    // 7. Atualizar ledger financeiro e renovar teto de gastos regulamentar
    const state = await adapter.getCareerState(career.id)
    if (state) {
      const sponsorKey = `${idempotencyKey}_SPONSOR`
      await adapter.executeFinancialOperation({
        careerId: career.id,
        idempotencyKey: sponsorKey,
        actionType: 'SPONSOR_ANNUAL_INCOME',
        cost: 0,
        income: state.sponsor_income_annual,
        countsAgainstCostCap: false,
        description: `Receita anual de patrocínio para a temporada ${nextYear}`,
        metadata: { year: nextYear, amount: state.sponsor_income_annual },
      })
      // CHECKPOINT B: após a confirmação da receita anual e antes da liquidação da dívida
      if (adapter.onCheckpoint) {
        await adapter.onCheckpoint('CHECKPOINT_B', {
          careerId: career.id,
          sponsorKey,
          sponsorIncome: state.sponsor_income_annual,
        })
      }

      // Reinicia gastos do teto anual para zero no novo ano regulamentar
      await adapter.updateCareerState(state.id, {
        cost_cap_spent: 0,
        reserved_cash: 0,
        reserved_cost_cap: 0,
      })

      // 7b. ROOKIE-FP-QUOTA-FIN-01B2A: Liquidação automática de dívidas de temporadas anteriores com receita recebida
      try {
        const { liquidateRookieDebtsWithRevenue } =
          await import('./rookieQuotaDebtLiquidationService')
        const updatedStateForLiquidation = await adapter.getCareerState(career.id)
        if (updatedStateForLiquidation) {
          const protectionPolicy =
            adapter.getCashProtectionPolicy?.() || adapter.cashProtectionPolicy
          const liqResult = await liquidateRookieDebtsWithRevenue({
            career: { ...career, current_year: nextYear },
            careerState: updatedStateForLiquidation,
            revenueEvent: {
              eventId: sponsorKey,
              actionType: 'SPONSOR_ANNUAL_INCOME',
              amountUsd: state.sponsor_income_annual,
              isProjected: false,
              description: `Receita anual de patrocínio para a temporada ${nextYear}`,
            },
            protectionPolicy,
            financialService: {
              executeOperation: async (op) => {
                const res = await adapter.executeFinancialOperation(op)
                return {
                  state: { cash_balance: res.state.cash_balance },
                  receipt: res.receipt,
                  idempotentReplayed: res.idempotentReplayed,
                }
              },
              executeFinancialOperation: (op) => adapter.executeFinancialOperation(op),
            },
          })
          if (liqResult && liqResult.totalPaidInThisRunUsd > 0) {
            await adapter.updateCareerState(updatedStateForLiquidation.id, {
              cash_balance: updatedStateForLiquidation.cash_balance,
              contracts_ledger: updatedStateForLiquidation.contracts_ledger,
            })
          }
        }
      } catch (liquidationErr) {
        console.warn('Aviso na liquidação automática de dívidas de novatos:', liquidationErr)
      }
    }

    // CHECKPOINT C: após a conclusão de todos os efeitos e antes da confirmação final da transição
    if (adapter.onCheckpoint) {
      await adapter.onCheckpoint('CHECKPOINT_C', {
        careerId: career.id,
        newYear: nextYear,
        componentsCreated: createdCount,
      })
    }

    // 8. Gravar recibo canônico imutável de transição de temporada
    await adapter.createReceipt({
      career_id: career.id,
      user_id: userId,
      action_type: 'SEASON_TRANSITION',
      idempotency_key: idempotencyKey,
      payload: {
        previousYear: currentSeason.year,
        newYear: nextYear,
        componentsCreated: createdCount,
        inheritedEvolution: baseLevels,
        timestamp: new Date().toISOString(),
      },
      status: 'EXECUTED',
    })

    return {
      newYear: nextYear,
      componentsCreated: createdCount,
    }
  },
}

export const processAiTeamsFloorDiffuserManagement =
  teamManagementService.processAiTeamsFloorDiffuserManagement.bind(teamManagementService)

export interface RunAiEngineManagementAfterQ3Result {
  executed: boolean
  reason?: string
  swappedCount: number
  extraAllocatedCount: number
  penaltiesIncurred: number
  insolvencyBlockedCount: number
  error?: string
}

/**
 * Q3-PERF-01: wrapper idempotente da gestão autônoma de PUs das equipes da IA,
 * executado APÓS a consolidação e persistência do Grid Oficial em completeQualifyingStage
 * (NUNCA bloqueando a transição Q3 -> Grid).
 *
 * - Guarda de idempotência canônica: recibo AI_ENGINE_MGMT_{careerId}_{eventId}_R{round}
 *   em career_receipts (status EXECUTED). Chaves canônicas de efeito em
 *   substituteEngineUnit (PENALTY_FIA_...), allocateExtraEngineUnit (EXTRA_PU_...)
 *   e processAiTeamsFloorDiffuserManagement (AI_AERO_MGMT_...) continuam sendo a fonte de
 *   reentrância real dos efeitos — nenhuma chave nova de efeito é criada aqui.
 * - O RESULTADO esportivo é idêntico ao fluxo anterior: mesmas decisões de troca/condição
 *   (processAiTeamsEngineManagement), apenas o momento (pós-grid) e a atomicidade mudam.
 * - Nunca lança: em caso de falha o caller registra engineMgmtSyncStatus
 *   (PENDING/FAILED) no weekendState e o reprocesso ocorre na próxima conclusão de sessão.
 */
export async function runAiEngineManagementAfterQ3(params: {
  career: CareerRecord
  seasonEvent: Pick<SeasonEventRecord, 'id' | 'round'>
}): Promise<RunAiEngineManagementAfterQ3Result> {
  const { career, seasonEvent } = params
  const round = seasonEvent.round ?? 1
  const eventId = seasonEvent.id || 'E1'
  const engineMgmtKey = `AI_ENGINE_MGMT_${career.id}_${eventId}_R${round}`
  const userId = pb.authStore.record?.id || career.user_id || ''

  try {
    // Guarda canônica: se o recibo já existe, a gestão já rodou para este evento/rodada.
    const existing = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
      filter: `career_id = "${career.id}" && idempotency_key = "${engineMgmtKey}"`,
      limit: 1,
    })
    if (existing.length > 0) {
      return {
        executed: false,
        reason: 'ALREADY_EXECUTED',
        swappedCount: 0,
        extraAllocatedCount: 0,
        penaltiesIncurred: 0,
        insolvencyBlockedCount: 0,
      }
    }

    // A gestão de PUs da IA usa exclusivamente as chaves canônicas pré-existentes:
    // EXTRA_PU_/PENALTY_FIA_ em substituteEngineUnit/allocateExtraEngineUnit — reentrantes.
    const res = await teamManagementService.processAiTeamsEngineManagement({
      career,
      seasonEvent: seasonEvent as SeasonEventRecord,
    })

    await criarReciboIdempotente({
      career_id: career.id,
      user_id: userId,
      action_type: 'AI_ENGINE_MGMT_AFTER_Q3',
      idempotency_key: engineMgmtKey,
      status: 'EXECUTED',
      payload: {
        eventId,
        round,
        swappedCount: res.swappedCount,
        extraAllocatedCount: res.extraAllocatedCount,
        penaltiesIncurred: res.penaltiesIncurred,
        insolvencyBlockedCount: res.insolvencyBlockedCount || 0,
        timestamp: new Date().toISOString(),
      },
    })

    return {
      executed: true,
      swappedCount: res.swappedCount,
      extraAllocatedCount: res.extraAllocatedCount,
      penaltiesIncurred: res.penaltiesIncurred.length,
      insolvencyBlockedCount: res.insolvencyBlockedCount || 0,
    }
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    // Recibo de tentativa: permite que o próximo reprocesso distinga a chave
    // (falha registrada não cria o recibo EXECUTED, logo o reprocesso é seguro).
    console.warn(`[Q3-PERF-01] Gestão de motores da IA pós-Q3 falhou (reprocessável): ${errorMsg}`)
    return {
      executed: false,
      reason: 'ERROR',
      swappedCount: 0,
      extraAllocatedCount: 0,
      penaltiesIncurred: 0,
      insolvencyBlockedCount: 0,
      error: errorMsg,
    }
  }
}
