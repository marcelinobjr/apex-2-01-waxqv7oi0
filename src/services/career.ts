import pb from '@/lib/pocketbase/client'
import { teams, drivers, engines, managers } from '@/data/game'
// TEAM-CASH-BY-SIZE-01 (28/12/2026) — caixa inicial por tamanho de equipe.
import { initialCashForTeam } from '@/config/teamFinanceConfig'
import { buildInitialAiWallets } from '@/services/teamWalletSeedService'
import {
  VersionedRuleset,
  FrozenRulesSnapshot,
  getDefaultRuleset,
  createFrozenRulesSnapshot,
  validateFinancialOperation,
  FinancialCheckResult,
} from '@/data/ruleset'

import type { FrozenCalendarSnapshot } from '@/services/calendarService'

export interface CareerRecord {
  id: string
  user_id: string
  name: string
  initial_year: number
  current_year: number
  universe_type: string
  manager_archetype_id: string
  managed_team_id: string
  managed_team_power_factor: number
  master_seed: string
  rules_frozen: FrozenRules
  teams_config_frozen: FrozenTeamConfig[]
  calendar_frozen?: FrozenCalendarSnapshot
  engine_wear_multiplier?: number
  aero_wear_multiplier?: number
  rookie_max_age?: number
  rookie_fp_fine_usd?: number
  created?: string
  updated?: string
}
export interface CareerStateRecord {
  id: string
  career_id: string
  user_id: string
  cash_balance: number
  cost_cap_budget: number
  cost_cap_spent: number
  reserved_cash?: number
  reserved_cost_cap?: number
  team_morale: number
  sponsor_income_annual: number
  contracts_ledger: ContractsLedger
  facilities_state: Record<string, number>
  created: string
  updated: string
}

export interface CareerReceiptRecord {
  id: string
  career_id: string
  user_id: string
  action_type: string
  idempotency_key: string
  payload: Record<string, unknown>
  status: 'EXECUTED' | 'REVERTED' | 'VOIDED'
  created: string
  updated: string
}

export type FrozenRules = FrozenRulesSnapshot

export interface FrozenTeamConfig {
  teamId: string
  teamName: string
  teamCode: string
  powerFactor: number // 50% - 150% passo 5%
  driver1Id: string
  driver2Id: string
  engineId: string
  /**
   * ENTREGA-02: reserva congelada no snapshot da equipe.
   * Opcional — snapshots antigos não têm o campo e continuam válidos.
   */
  reserveDriverId?: string
}

export type FinancialDebtStatus =
  | 'PENDING'
  | 'TRANSFERRED'
  | 'TRANSFERRED_AS_DEBT'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'SETTLED'

export interface FinancialDebtObligation {
  id: string
  careerId: string
  originSeasonYear: number
  targetSeasonYear: number
  teamId: string
  teamName: string
  category: 'ROOKIE_QUOTA_FINE' | string
  originalAmountUsd: number
  paidAmountUsd: number
  remainingDebtUsd: number
  status: FinancialDebtStatus
  countsAgainstCostCap: boolean
  idempotencyKey: string
  createdAt: string
  updatedAt: string
  notes?: string
  lastPaymentAt?: string
  paymentReceiptIds?: string[]
}

export interface ContractsLedger {
  driver1: {
    driverId: string
    salaryAnnual: number
    durationYears: number
  }
  driver2: {
    driverId: string
    salaryAnnual: number
    durationYears: number
  }
  reserveDriver?: {
    driverId: string
    salaryAnnual: number
    durationYears: number
  } | null
  engineSupplier: {
    engineId: string
    costAnnual: number
    durationYears: number
  }
  debts?: FinancialDebtObligation[]
  /**
   * ROOKIE-GEN-01B: Pilotos novatos procedurais persistidos na carreira.
   * Isolados por carreira (não residem no catálogo estático de 188 pilotos).
   */
  generatedRookies?: import('@/types/rookieGeneration').GeneratedDriverCandidate[]
  /**
   * ROOKIE-GEN-01C1: Registro histórico das safras anuais de novatos geradas.
   * A identidade lógica (carreira + ano) impede segunda geração para a mesma temporada.
   */
  annualRookieBatches?: import('@/types/rookieGeneration').AnnualRookieBatchRecord[]
  /**
   * ROOKIE-V0-01: Registro da turma inicial de exatamente 6 jovens pilotos procedurais.
   * Identidade lógica permanente: careerId + ROOKIE_V0_01.
   */
  initialRookieV0Batch?: import('@/types/rookieGeneration').InitialRookieV0BatchRecord | null
  /**
   * ACADEMY-01A: Pilotos com vínculo formal de formação na Academia da equipe
   */
  academyDrivers?: Array<{
    driverId?: string
    id?: string
    accumulatedDevelopment?: number
    trainingHistory?: Array<{
      date: string
      programName: string
      category: string
      status: 'COMPLETED' | 'IN_PROGRESS'
    }>
    superlicencePoints?: number
    driverSnapshot?: import('@/data/game').Driver
  }>
  /**
   * ACADEMY-01B1: Sessões de treinamento da Academia
   */
  academyTrainings?: import('@/services/academyTrainingService').AcademyTrainingSession[]
  /**
   * ACADEMY-TRACK-TRAINING-01: Histórico persistido de Treinos Técnicos de Pista
   */
  academyTrackTrainings?: import('@/services/academyTrainingService').TrackTrainingHistoryEntry[]
  /**
   * ACADEMY-01B2A: Registro de sessões simuladas e homologadas de TPC (Testing of Previous Cars)
   */
  tpcSessions?: import('@/services/tpcService').TpcSessionRecord[]
  /**
   * ACADEMY-01C1 (Bloco A): Registro canônico de quilometragem de pista homologada
   */
  homologatedMileageLedger?: import('@/services/superlicenceService').HomologatedMileageEvent[]
  /**
   * ACADEMY-01C1 (Bloco A): Registro canônico de habilitações e Superlicenças da carreira
   */
  driverLicensingLedger?: Record<
    string,
    import('@/services/superlicenceService').DriverLicensingRecord
  >
  /**
   * FIN-SPONSOR-01: Contratos de patrocínio vigentes e histórico de outras receitas
   */
  sponsorContracts?: import('@/services/sponsorRevenueService').SponsorContract[]
  otherRevenues?: import('@/services/sponsorRevenueService').OtherRevenueEntry[]
  /**
   * NEGOTIATION-SPONSOR-01: Propostas comerciais de patrocínio abertas e histórico de negociações
   */
  sponsorProposals?: import('@/services/sponsorNegotiationService').SponsorProposal[]
  /**
   * ECON-AI-SOLVENCY-01: Carteiras financeiras e solvência canônica de cada equipe de IA
   */
  aiWallets?: Record<string, import('@/services/aiSolvencyService').AiTeamWallet>
  /**
   * DRIVER-LIFECYCLE-01: Registro canônico de ciclo de vida e aposentadorias de pilotos
   */
  driverLifecycles?: Record<
    string,
    import('@/services/driverLifecycleService').DriverLifecycleRecord
  >
  driverVacancies?: import('@/services/driverLifecycleService').DriverVacancyRecord[]
  /**
   * IA-MARKET-01: Histórico canônico de transações de mercado realizadas pela IA
   */
  aiMarketHistory?: import('@/services/aiDriverMarketService').AiMarketTransactionRecord[]
  /**
   * CATEGORIAS-BASE-01: Estado persistido das categorias de base (Feeder Series: F3 e F2).
   */
  feederState?: import('@/services/feederSeriesService').FeederSeriesState
  /**
   * ACADEMY-SERIES-01: Estado persistido da categoria Fórmula Academy simulada.
   */
  academyState?: import('@/services/academySeriesService').AcademySeriesState
  /**
   * ENTREGA-03/04: pilotos lendários desta carreira (IDs do catálogo).
   *
   * Fica no ledger — e não só em `careers.legend_driver_ids` — porque os
   * serviços que precisam da informação (ciclo de vida/aposentadoria) recebem
   * o CAREER_STATE, não a carreira. Carreira antiga não tem o campo: lista
   * vazia, comportamento histórico.
   */
  legendDriverIds?: string[]
  /**
   * ENTREGA-04: estado da APEX Challenger (campeonato independente).
   * Ausente = carreira sem Challenger.
   */
  challengerState?: import('@/services/challengerService').ChallengerState
}

export interface CreateCareerInput {
  name: string
  initialYear: number
  universeType: string
  managerArchetypeId: string
  managedTeamId: string
  managedTeamPowerFactor: number // 50 a 150
  selectedTeamIds: string[]
  lineups: Record<string, { driver1Id: string; driver2Id: string; engineId: string }>
  idempotencyKey?: string

  /* ---------------------------------------------------------------------
   * ENTREGA-02 — CAMPO OPCIONAIS DA CARREIRA PERSONALIZADA.
   *
   * Todos são OPCIONAIS. Ausente = comportamento atual da Carreira Rápida,
   * que é o mesmo da criação original. Nenhuma carreira existente é afetada
   * porque estes campos só são lidos no momento da criação.
   * --------------------------------------------------------------------- */

  /** Reserva por equipe: teamId -> driverId. Reserva é opcional por equipe. */
  reserveDrivers?: Record<string, string>

  /**
   * Calendário escolhido pelo jogador. Quando presente, é usado no lugar do
   * calendário publicado/preset. Permite N etapas diferentes de 24.
   */
  customRounds?: import('@/services/calendarService').CalendarRoundConfig[]

  /**
   * Regulamento de pontuação personalizado. Quando presente, é congelado no
   * snapshot da carreira em vez do padrão.
   */
  scoringPolicy?: import('@/services/scoringPolicyService').ScoringPolicy

  /**
   * Teto financeiro anual. Ausente = US$ 135M do regulamento padrão.
   */
  financialCapAmount?: number

  /**
   * Cota de unidades de potência por piloto. Ausente = 4.
   */
  engineAllocationPerDriver?: number

  /**
   * ENTREGA-03: pilotos lendários desta carreira (IDs do catálogo).
   * Ficam registrados no snapshot como pilotos livres — NÃO ocupam vaga de
   * titular automaticamente.
   */
  legendDriverIds?: string[]

  /**
   * ENTREGA-04: equipes que disputam a APEX Challenger nesta carreira.
   * Na Carreira Rápida é ignorado (entra a escalação aprovada das 22).
   * Na Personalizada, ausente/vazio = universo SEM Challenger.
   */
  challengerTeamIds?: string[]
}

/**
 * Utilitário de seed determinístico (INV-01, INV-03)
 */
export function generateDeterministicSeed(name: string, year: number, teamId: string): string {
  const raw = `${name}_${year}_${teamId}_${Date.now()}`
  let hash = 0
  for (let i = 0; i < raw.length; i++) {
    hash = (hash << 5) - hash + raw.charCodeAt(i)
    hash |= 0
  }
  return `SEED_${Math.abs(hash).toString(16).toUpperCase().padStart(8, '0')}`
}

export interface CareerSummary {
  career: CareerRecord
  state: CareerStateRecord | null
  teamName: string
  teamCode: string
  engineName: string
  driver1Name: string
  driver2Name: string
  seasonYear: number
  currentRound: number
  totalRounds: number
  lastSavedAt: string
  timeAgoText: string
  isActive: boolean
}

const ACTIVE_CAREER_KEY_PREFIX = 'apex_active_career_id_'

function formatTimeAgo(isoDate: string): string {
  try {
    const diffMs = Date.now() - new Date(isoDate).getTime()
    if (diffMs < 0) return 'Agora mesmo'
    const diffSec = Math.floor(diffMs / 1000)
    if (diffSec < 60) return `${diffSec}s atrás`
    const diffMin = Math.floor(diffSec / 60)
    if (diffMin < 60) return `${diffMin}m atrás`
    const diffHours = Math.floor(diffMin / 60)
    if (diffHours < 24) return `${diffHours}h atrás`
    const diffDays = Math.floor(diffHours / 24)
    if (diffDays === 1) return 'Ontem'
    if (diffDays < 30) return `${diffDays} dias atrás`
    const diffMonths = Math.floor(diffDays / 30)
    return `${diffMonths} mês(es) atrás`
  } catch {
    return 'Data desconhecida'
  }
}

export interface GlobalCareerItem {
  career: CareerRecord
  userName: string
  userEmail: string
  teamName: string
  teamCode: string
  engineName: string
  driver1Name: string
  driver2Name: string
  seasonYear: number
  currentRound: number
  totalRounds: number
  lastSavedAt: string
  version: string
}

export const careerService = {
  /**
   * Lista TODAS as carreiras do sistema com dados de seus respectivos usuários (Exclusivo SUPERADMIN / ADMIN).
   */
  async listAllGlobalCareers(): Promise<GlobalCareerItem[]> {
    const rawCareers = await pb.collection('careers').getFullList<CareerRecord>({
      sort: '-updated',
    })

    // Mapear usuários para visualização de dono real
    const usersMap: Record<string, { name: string; email: string }> = {}
    try {
      const allUsers = await pb
        .collection('users')
        .getFullList<{ id: string; name: string; email: string }>({
          fields: 'id,name,email',
        })
      for (const u of allUsers) {
        usersMap[u.id] = { name: u.name || 'Manager', email: u.email }
      }
    } catch {
      // Ignora erro de usuário
    }

    const items: GlobalCareerItem[] = []
    for (const c of rawCareers) {
      const uInfo = usersMap[c.user_id] || { name: 'Desconhecido', email: c.user_id }
      const managedTeam = teams.find((t) => t.id === c.managed_team_id)
      const teamName = managedTeam?.nome || c.managed_team_id
      const teamCode = managedTeam?.codigo || 'GP'

      let engineName = 'Unidade Canônica'
      let driver1Name = 'Piloto 1'
      let driver2Name = 'Piloto 2'

      const cfg = c.teams_config_frozen?.find((tc) => tc.teamId === c.managed_team_id)
      if (cfg) {
        const eng = engines.find((e) => e.id === cfg.engineId)
        if (eng) engineName = eng.nome
        const d1 = drivers.find((d) => d.id === cfg.driver1Id)
        if (d1) driver1Name = d1.nome
        const d2 = drivers.find((d) => d.id === cfg.driver2Id)
        if (d2) driver2Name = d2.nome
      }

      items.push({
        career: c,
        userName: uInfo.name,
        userEmail: uInfo.email,
        teamName,
        teamCode,
        engineName,
        driver1Name,
        driver2Name,
        seasonYear: c.current_year || c.initial_year || 2026,
        currentRound: 1,
        totalRounds: 24,
        lastSavedAt: c.updated || c.created || '',
        version: 'v2.0 (Snapshots)',
      })
    }

    return items
  },

  /**
   * Obtém a chave de localStorage associada ao usuário autenticado para manter a carreira ativa
   */
  getActiveCareerStorageKey(userId?: string): string {
    const uid = userId || pb.authStore.record?.id || 'guest'
    return `${ACTIVE_CAREER_KEY_PREFIX}${uid}`
  },

  /**
   * Define a carreira ativa do usuário no localStorage
   */
  setActiveCareer(careerId: string): void {
    const key = this.getActiveCareerStorageKey()
    try {
      localStorage.setItem(key, careerId)
    } catch (e) {
      console.warn('Erro ao salvar carreira ativa no localStorage:', e)
    }
  },

  /**
   * Obtém a carreira ativa do usuário.
   * Se houver um ID no localStorage e a carreira pertencer ao usuário, carrega ela.
   * Senão, seleciona a primeira da lista ordenada por -updated e a define como ativa.
   */
  async getActiveCareer(): Promise<CareerRecord | null> {
    const list = await this.listUserCareers()
    if (list.length === 0) return null

    const key = this.getActiveCareerStorageKey()
    let savedId: string | null = null
    try {
      savedId = localStorage.getItem(key)
    } catch {
      /* ignore */
    }

    if (savedId) {
      const match = list.find((c) => c.id === savedId)
      if (match) return match
    }

    // Fallback: primeira carreira ordenada por -updated
    const active = list[0]
    this.setActiveCareer(active.id)
    return active
  },

  /**
   * Atualiza o timestamp de salvamento da carreira (updated)
   */
  async touchCareerSave(careerId: string): Promise<CareerRecord> {
    const current = await this.getCareerById(careerId)
    // Atualizar a carreira com o nome atual força o PocketBase a disparar updated autodate
    const updated = await pb.collection('careers').update<CareerRecord>(careerId, {
      name: current.name,
    })
    return updated
  },

  /**
   * Deleta uma carreira e realiza cascata de todos os dados dependentes
   * pertencentes àquela carreira no PocketBase.
   */
  async deleteCareer(careerId: string): Promise<void> {
    const userId = pb.authStore.record?.id
    if (!userId) {
      throw new Error('Usuário não autenticado para excluir carreira.')
    }

    // Validar posse antes de iniciar cascata destrutiva
    const career = await this.getCareerById(careerId)
    const currentUser = pb.authStore.record
    const userRole = currentUser?.role ? String(currentUser.role).toUpperCase() : ''
    const isSuperAdminOrAdmin = userRole === 'SUPERADMIN' || userRole === 'ADMIN'

    if (career.user_id !== userId && !isSuperAdminOrAdmin) {
      throw new Error('Acesso negado: você não tem permissão para excluir esta carreira.')
    }

    // 1. Coleções dependentes que possuem campo `career_id`
    const dependentCollections = [
      'season_events',
      'seasons',
      'car_components',
      'rd_projects',
      'facility_projects',
      'team_technical_state',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'career_receipts',
      'career_state',
    ]

    for (const colName of dependentCollections) {
      try {
        const records = await pb.collection(colName).getFullList({
          filter: `career_id = "${careerId}"`,
          fields: 'id',
        })
        for (const item of records) {
          try {
            await pb.collection(colName).delete(item.id)
          } catch (delErr) {
            console.warn(`Aviso ao excluir item de ${colName} (${item.id}):`, delErr)
          }
        }
      } catch (colErr) {
        // Coleção pode estar vazia ou ter regra de acesso, continua cascata
        console.warn(`Aviso ao listar registros dependentes de ${colName}:`, colErr)
      }
    }

    // 2. Excluir o registro principal de careers
    await pb.collection('careers').delete(careerId)

    // 3. Limpar localStorage se esta era a carreira ativa
    try {
      const key = this.getActiveCareerStorageKey()
      if (localStorage.getItem(key) === careerId) {
        localStorage.removeItem(key)
      }
    } catch {
      /* ignore */
    }
  },

  /**
   * Monta o resumo descritivo de uma carreira (equipe, pilotos, temporada/etapa, última gravação)
   */
  async getCareerSummary(career: CareerRecord): Promise<CareerSummary> {
    const state = await this.getCareerState(career.id)
    const managedTeam = teams.find((t) => t.id === career.managed_team_id)
    const teamName = managedTeam?.nome || career.managed_team_id
    const teamCode = managedTeam?.codigo || 'GP'

    // Resolução de motor
    const engineId =
      state?.contracts_ledger?.engineSupplier?.engineId ||
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)?.engineId
    const eng = engines.find((e) => e.id === engineId)
    const engineName = eng?.nome || 'Unidade Canônica'

    // Resolução de pilotos
    const d1Id =
      state?.contracts_ledger?.driver1?.driverId ||
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)?.driver1Id
    const d2Id =
      state?.contracts_ledger?.driver2?.driverId ||
      career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)?.driver2Id

    const d1 = drivers.find((d) => d.id === d1Id)
    const d2 = drivers.find((d) => d.id === d2Id)
    const driver1Name = d1?.nome || d1Id || 'Piloto 1'
    const driver2Name = d2?.nome || d2Id || 'Piloto 2'

    // Temporada / rodada
    let seasonYear = career.current_year || career.initial_year || 2026
    let currentRound = 1
    let totalRounds = 24

    try {
      const s = await pb
        .collection('seasons')
        .getFirstListItem(`career_id = "${career.id}" && year = ${seasonYear}`)
      if (s) {
        seasonYear = (s.year as number) || seasonYear
        currentRound = (s.current_round as number) || 1
        totalRounds = (s.total_rounds as number) || 24
      }
    } catch {
      // Temporada ainda não inicializada no banco, assume valores padrão
    }

    const lastSavedAt = career.updated || career.created || new Date().toISOString()
    const timeAgoText = formatTimeAgo(lastSavedAt)

    const key = this.getActiveCareerStorageKey()
    let isActive = false
    try {
      isActive = localStorage.getItem(key) === career.id
    } catch {
      /* ignore */
    }

    return {
      career,
      state,
      teamName,
      teamCode,
      engineName,
      driver1Name,
      driver2Name,
      seasonYear,
      currentRound,
      totalRounds,
      lastSavedAt,
      timeAgoText,
      isActive,
    }
  },

  /**
   * Lista carreiras ativas do usuário
   * Escopo obrigatório por user_id = <id do usuário ativo> (CAREER-USER-SCOPING-01)
   */
  async listUserCareers(): Promise<CareerRecord[]> {
    const userId = pb.authStore.record?.id
    if (!userId) return []
    return await pb.collection('careers').getFullList<CareerRecord>({
      filter: `user_id = "${userId}"`,
      sort: '-updated',
    })
  },

  /**
   * Obtém os detalhes completos de uma carreira por ID.
   * Valida estritamente a posse (ownership): usuário só acessa as próprias carreiras,
   * exceto quando possuir privilégio SUPERADMIN ou admin.
   */
  async getCareerById(careerId: string): Promise<CareerRecord> {
    const career = await pb.collection('careers').getOne<CareerRecord>(careerId)
    const currentUser = pb.authStore.record
    const currentUserId = currentUser?.id
    const userRole = currentUser?.role ? String(currentUser.role).toUpperCase() : ''
    const isSuperAdminOrAdmin = userRole === 'SUPERADMIN' || userRole === 'ADMIN'

    if (
      career &&
      career.user_id &&
      currentUserId &&
      career.user_id !== currentUserId &&
      !isSuperAdminOrAdmin
    ) {
      throw new Error('Acesso negado: esta carreira pertence a outro usuário.')
    }

    return career
  },

  /**
   * Obtém o estado corrente de finanças, teto e contratos da carreira.
   * Valida estritamente a posse da carreira antes de carregar o estado esportivo e financeiro.
   */
  async getCareerState(careerId: string): Promise<CareerStateRecord | null> {
    const currentUser = pb.authStore.record
    const currentUserId = currentUser?.id
    const userRole = currentUser?.role ? String(currentUser.role).toUpperCase() : ''
    const isSuperAdminOrAdmin = userRole === 'SUPERADMIN' || userRole === 'ADMIN'

    // Validação preventiva de posse via career_state.
    // PERF-01 (06/11/2026): o fallback para a coleção "career_states" (plural) foi removido.
    // Essa coleção não existe no PocketBase (HTTP 404 verificado) — o bloco nunca funcionou e
    // custava uma requisição inútil, com resposta 404, em toda leitura de estado.
    let stateRecord: CareerStateRecord | null = null
    try {
      stateRecord = await pb
        .collection('career_state')
        .getFirstListItem<CareerStateRecord>(`career_id = "${careerId}"`)
    } catch {
      stateRecord = null
    }

    if (
      stateRecord &&
      stateRecord.user_id &&
      currentUserId &&
      stateRecord.user_id !== currentUserId &&
      !isSuperAdminOrAdmin
    ) {
      throw new Error('Acesso negado: o estado desta carreira pertence a outro usuário.')
    }

    if (stateRecord?.contracts_ledger) {
      const { registerProceduralDrivers, registerProceduralDriver } =
        await import('@/services/rookieRegistry')
      if (Array.isArray(stateRecord.contracts_ledger.generatedRookies)) {
        registerProceduralDrivers(stateRecord.contracts_ledger.generatedRookies)
      }
      // ACADEMY-ROSTER-CLEANUP-01: Também registrar snapshots de pilotas da academia se disponíveis
      const academyDrivers = (stateRecord.contracts_ledger as any)?.academyDrivers
      if (Array.isArray(academyDrivers)) {
        for (const ad of academyDrivers) {
          if (ad && ad.driverSnapshot && ad.driverSnapshot.id) {
            registerProceduralDriver(ad.driverSnapshot)
          }
        }
      }
    }

    // FEEDER-INIT-01: Lazy initialization imediata para carreiras já criadas / saves legados
    if (
      stateRecord &&
      (!stateRecord.contracts_ledger?.feederState?.tiers?.F3?.gridDriverIds?.length ||
        !stateRecord.contracts_ledger?.feederState?.tiers?.F2?.gridDriverIds?.length)
    ) {
      try {
        const career = await this.getCareerById(careerId)
        if (career) {
          const seasonYear = career.current_year || career.initial_year || 2026
          const { feederSeriesService } = await import('@/services/feederSeriesService')
          const initRes = await feederSeriesService.ensureFeederSeasonInitialized({
            career,
            careerState: stateRecord,
            seasonYear,
          })
          stateRecord = initRes.updatedCareerState
        }
      } catch (lazyErr) {
        console.warn('Falha silenciosa ao executar lazy-init do Feeder no getCareerState:', lazyErr)
      }
    }

    return stateRecord
  },

  /**
   * Obtém os recibos de auditoria/idempotência da carreira (career_receipts).
   * Permite filtrar opcionalmente por action_type (ex: DRIVER_LICENCE_KM_RECORDED).
   */
  async getCareerReceipts(careerId: string, actionType?: string): Promise<CareerReceiptRecord[]> {
    try {
      const filter = actionType
        ? `career_id = "${careerId}" && action_type = "${actionType}"`
        : `career_id = "${careerId}"`
      return await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
        filter,
        sort: '-created',
        batch: 100,
      })
    } catch {
      return []
    }
  },

  /**
   * Atualiza o estado da carreira (autosave).
   *
   * PERF-01 (06/11/2026): a gravação duplicada em `career_states` (plural) foi removida.
   * A coleção não existe no PocketBase (HTTP 404 verificado) — o bloco nunca gravou nada e
   * adicionava duas requisições fadadas ao erro em cada salvamento, engolidas por `catch` vazio.
   */
  async updateCareerState(
    careerId: string,
    changes: Partial<CareerStateRecord>,
  ): Promise<CareerStateRecord | null> {
    try {
      const existing = await pb
        .collection('career_state')
        .getFirstListItem<CareerStateRecord>(`career_id = "${careerId}"`)
      return await pb.collection('career_state').update<CareerStateRecord>(existing.id, changes)
    } catch {
      return null
    }
  },

  /**
   * Cria uma nova carreira de forma transacional e idempotente (ENGINE-06)
   */
  async createCareer(
    input: CreateCareerInput,
  ): Promise<{ career: CareerRecord; state: CareerStateRecord }> {
    const userId = pb.authStore.record?.id
    if (!userId) {
      throw new Error('Usuário não autenticado para criar carreira.')
    }

    const idempotencyKey =
      input.idempotencyKey ||
      `KEY_${userId}_${input.name.trim().toLowerCase().replace(/\s+/g, '_')}_${input.initialYear}_${input.managedTeamId}`

    // 1. Verificação de idempotência: recibo já existente?
    try {
      const existingReceipt = await pb
        .collection('career_receipts')
        .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${idempotencyKey}"`)

      if (existingReceipt && existingReceipt.status === 'EXECUTED') {
        const existingCareer = await this.getCareerById(existingReceipt.career_id)
        const existingState = await this.getCareerState(existingReceipt.career_id)
        if (existingCareer && existingState) {
          return { career: existingCareer, state: existingState }
        }
      }
    } catch {
      // Nenhum recibo anterior com essa chave, prossegue para criação limpa
    }

    // 2. Montagem dos dados canônicos congelados via Regulamento Versionado
    const masterSeed = generateDeterministicSeed(input.name, input.initialYear, input.managedTeamId)

    // ENTREGA-02 — regulamento congelado a partir da configuração da carreira.
    //
    // Sem `scoringPolicy` e sem os overrides abaixo, o snapshot é EXATAMENTE o
    // de antes (`createFrozenRulesSnapshot(getDefaultRuleset())`), logo a
    // Carreira Rápida e qualquer criação antiga não mudam de comportamento.
    const activeRuleset: VersionedRuleset = getDefaultRuleset()
    const rulesFrozen: FrozenRules = createFrozenRulesSnapshot(activeRuleset, input.scoringPolicy)
    if (Number.isFinite(input.financialCapAmount)) {
      const cap = Math.max(1_000_000, Math.round(input.financialCapAmount as number))
      rulesFrozen.financialCapAmount = cap
    }
    if (
      Number.isFinite(input.engineAllocationPerDriver) &&
      (input.engineAllocationPerDriver as number) > 0
    ) {
      rulesFrozen.engineAllocationPerDriver = Math.round(input.engineAllocationPerDriver as number)
    }

    // Equipes e forças participantes congeladas (50% - 150%, passo 5%)
    const teamsConfigFrozen: FrozenTeamConfig[] = input.selectedTeamIds.map((teamId) => {
      const t = teams.find((item) => item.id === teamId)
      const lineup = input.lineups[teamId]
      const powerFactor =
        teamId === input.managedTeamId
          ? Math.max(50, Math.min(150, Math.round(input.managedTeamPowerFactor / 5) * 5))
          : 100 // Equipes de IA iniciam em 100% de baseline

      return {
        teamId,
        teamName: t?.nome || teamId,
        teamCode: t?.codigo || 'GP',
        powerFactor,
        driver1Id: lineup?.driver1Id || drivers[0].id,
        driver2Id: lineup?.driver2Id || drivers[1].id,
        engineId: lineup?.engineId || engines[0].id,
        // ENTREGA-02: reserva faz parte do snapshot congelado da equipe.
        // `undefined` quando não informada — igual ao comportamento anterior,
        // em que o campo simplesmente não existia.
        ...(input.reserveDrivers?.[teamId]
          ? { reserveDriverId: input.reserveDrivers[teamId] }
          : {}),
      }
    })

    // 2.1 Congelar calendário oficial para esta carreira (Lote ADM-CALENDAR-01)
    let calendarFrozen: FrozenCalendarSnapshot | undefined
    try {
      const { officialCalendarService, buildCanonicalPresetRounds } =
        await import('@/services/calendarService')

      // ENTREGA-02: calendário PERSONALIZADO tem precedência absoluta. Quando o
      // jogador escolheu circuitos, ordem e quantidade, esse é o calendário —
      // não o publicado, não o preset de 24. Assim a carreira personalizada pode
      // ter N etapas sem tocar no catálogo de calendários oficiais.
      if (Array.isArray(input.customRounds) && input.customRounds.length > 0) {
        calendarFrozen = officialCalendarService.createFrozenSnapshot({
          year: input.initialYear,
          universe_type: input.universeType,
          rounds: input.customRounds,
        })
      } else {
        const published = await officialCalendarService.getPublishedCalendar(
          input.initialYear,
          input.universeType,
        )
        if (published) {
          calendarFrozen = officialCalendarService.createFrozenSnapshot(published)
        } else {
          // Fallback canônico: 24 circuitos ativos, com as Sprints de 2026
          // vinculadas ao CIRCUITO (nunca à posição da rodada).
          calendarFrozen = officialCalendarService.createFrozenSnapshot({
            year: input.initialYear,
            universe_type: input.universeType,
            rounds: buildCanonicalPresetRounds(),
          })
        }
      }
    } catch (err) {
      console.warn('Não foi possível obter calendário publicado para snapshot:', err)
    }

    // 2.2 Capturar snapshot regulamentar do desgaste dos motores e assoalho/difusor vigentes na criação
    let engineWearSnapshot = 1.0
    try {
      const { engineWearConfigService } = await import('@/services/engineWearConfigService')
      const publishedWear = await engineWearConfigService.getPublishedConfig()
      engineWearSnapshot = publishedWear.multiplier ?? 1.0
    } catch (err) {
      console.warn('Não foi possível obter snapshot do desgaste de motor publicado:', err)
    }

    let aeroWearSnapshot = 1.0
    try {
      const { aeroWearConfigService } = await import('@/services/aeroWearConfigService')
      const publishedAero = await aeroWearConfigService.getPublishedConfig()
      aeroWearSnapshot = publishedAero.multiplier ?? 1.0
    } catch (err) {
      console.warn('Não foi possível obter snapshot do desgaste aero publicado:', err)
    }

    // 2.3 Capturar snapshot regulamentar de cota de pilotos novatos (ROOKIE-FP-QUOTA-01A)
    let rookieMaxAgeSnapshot = 22
    let rookieFineSnapshot = 100_000
    try {
      const { rookieQuotaConfigService } = await import('@/services/rookieQuotaConfigService')
      const publishedRookie = await rookieQuotaConfigService.getPublishedConfig()
      rookieMaxAgeSnapshot = publishedRookie.rookie_max_age ?? 22
      rookieFineSnapshot = publishedRookie.rookie_fp_fine_usd ?? 100_000
      rulesFrozen.rookieMaxAge = rookieMaxAgeSnapshot
      rulesFrozen.rookieFpFineUsd = rookieFineSnapshot
    } catch (err) {
      console.warn('Não foi possível obter snapshot da cota de novatos publicada:', err)
    }

    // 3. Criar registro da carreira com snapshot regulamentar congelado
    const createdCareer = await pb.collection('careers').create<CareerRecord>({
      user_id: userId,
      name: input.name.trim(),
      initial_year: input.initialYear,
      current_year: input.initialYear,
      universe_type: input.universeType,
      manager_archetype_id: input.managerArchetypeId,
      managed_team_id: input.managedTeamId,
      managed_team_power_factor: Math.max(
        50,
        Math.min(150, Math.round(input.managedTeamPowerFactor / 5) * 5),
      ),
      master_seed: masterSeed,
      rules_frozen: rulesFrozen,
      teams_config_frozen: teamsConfigFrozen,
      calendar_frozen: calendarFrozen,
      engine_wear_multiplier: engineWearSnapshot,
      aero_wear_multiplier: aeroWearSnapshot,
      rookie_max_age: rookieMaxAgeSnapshot,
      rookie_fp_fine_usd: rookieFineSnapshot,
      // ENTREGA-03: lendas registradas no snapshot da carreira. Campo opcional;
      // ausente/vazio = comportamento anterior (nenhuma lenda).
      ...(Array.isArray(input.legendDriverIds) && input.legendDriverIds.length > 0
        ? { legend_driver_ids: input.legendDriverIds }
        : {}),
    })

    // 4. Montar finanças canônicas e contratos iniciais
    const managedTeamObj = teams.find((t) => t.id === input.managedTeamId)
    const managedLineup = input.lineups[input.managedTeamId]

    // Bônus do arquétipo de manager
    const managerObj = managers.find((m) => m.id === input.managerArchetypeId)
    const isEmpresario = managerObj?.archetypeCode === 'empresario'

    // Caixa inicial protegido sem dinheiro mágico (INV-05)
    //
    // TEAM-CASH-BY-SIZE-01 (28/12/2026) — O CAIXA SEGUE O TAMANHO DA EQUIPE.
    //
    // PEDIDO DO DONO: "acho que o caixa esta desproporcional, as equipes nao terão
    // dinheiro para terminar a temporada... 300M para a maior equipe e 145M para a
    // menor, distribuímos conforme o tamanho."
    //
    // ANTES: `isEmpresario ? 45M : 35M` — o caixa dependia do ARQUÉTIPO DO MANAGER,
    // nunca da equipe. Mercedes e Copersucar começavam com os mesmos 35 milhões,
    // apesar do comentário acima prometer o contrário.
    //
    // AGORA: a força do carro (média de `carBaseline`, escala 0–100) ordena o
    // caixa, interpolado entre 300M e 145M. Ver `teamFinanceConfig.ts` para o
    // modelo e para a conta que justifica os dois números.
    //
    // O bônus do arquétipo NÃO sumiu: ele continua existindo como receita de
    // patrocínio anual (`sponsorIncome`), que é onde ele faz sentido — o empresário
    // traz patrocínio, não um cofre maior no primeiro dia.
    const initialCash = initialCashForTeam(input.managedTeamId, teams)
    const sponsorIncome = isEmpresario ? 85_000_000 : 75_000_000

    const initialFacilitiesState: Record<string, number> = managedTeamObj
      ? {
          design_center: managedTeamObj.facilities.designCenter,
          cfd_cluster: managedTeamObj.facilities.cfdCluster,
          wind_tunnel: managedTeamObj.facilities.windTunnel,
          industrial_structure: managedTeamObj.facilities.industrialStructure,
          factory: managedTeamObj.facilities.factory,
          operations_center: managedTeamObj.facilities.operationsCenter,
          pit_stop_center: managedTeamObj.facilities.pitStopCenter,
          simulator: managedTeamObj.facilities.simulator,
          driver_academy: managedTeamObj.facilities.driverAcademy,
        }
      : {
          design_center: 3,
          cfd_cluster: 3,
          wind_tunnel: 3,
          industrial_structure: 3,
          factory: 3,
          operations_center: 3,
          pit_stop_center: 3,
          simulator: 3,
          driver_academy: 3,
        }

    const contractsLedger: ContractsLedger = {
      driver1: {
        driverId: managedLineup?.driver1Id || drivers[0].id,
        salaryAnnual: 12_000_000,
        durationYears: 2,
      },
      driver2: {
        driverId: managedLineup?.driver2Id || drivers[1].id,
        salaryAnnual: 8_000_000,
        durationYears: 1,
      },
      engineSupplier: {
        engineId: managedLineup?.engineId || engines[0].id,
        costAnnual: 20_000_000,
        durationYears: 3,
      },
    }

    // FIN-SPONSOR-01: Inicializar contratos de patrocínio vigentes da equipe
    const { buildDefaultTeamSponsors } = await import('@/services/sponsorRevenueService')
    const initialSponsors = buildDefaultTeamSponsors({
      careerId: createdCareer.id,
      teamId: input.managedTeamId,
      seasonYear: input.initialYear,
      annualBudgetExpected: sponsorIncome,
    })
    let contractsLedgerWithSponsors: ContractsLedger = {
      ...contractsLedger,
      sponsorContracts: initialSponsors,
      otherRevenues: [],
    }

    // TEAM-CASH-BY-SIZE-01 (28/12/2026) — TODA EQUIPE NASCE COM CARTEIRA.
    //
    // MEDIDO: `aiWallets` estava VAZIO nesta carreira. Sem carteira, a equipe de IA
    // não tem saldo nem crédito — `authorizeAndDebitAiExpense` não tem o que debitar.
    // O caixa por tamanho de nada serviria guardado num campo que ninguém inicializa.
    //
    // Aqui cada equipe do grid nasce com a MESMA regra do jogador: força do carro
    // -> caixa interpolado entre 300M e 145M. O jogador já recebeu o dele em
    // `initialCash` acima; por isso ele fica de fora deste laço.
    contractsLedgerWithSponsors = {
      ...contractsLedgerWithSponsors,
      aiWallets: buildInitialAiWallets({
        careerId: createdCareer.id,
        seasonYear: input.initialYear,
        teamIds: teamsConfigFrozen.map((tc) => tc.teamId),
        catalogo: teams,
        managedTeamId: input.managedTeamId,
      }),
    }

    // ENTREGA-04 — LENDAS NO LEDGER
    // -----------------------------
    // `careers.legend_driver_ids` guarda a lista, mas quem avalia aposentadoria
    // e progressão recebe o CAREER_STATE. Gravar também no ledger evita que
    // esses serviços tenham de buscar a carreira só para saber quem é lenda.
    if (Array.isArray(input.legendDriverIds) && input.legendDriverIds.length > 0) {
      contractsLedgerWithSponsors = {
        ...contractsLedgerWithSponsors,
        legendDriverIds: input.legendDriverIds,
      } as typeof contractsLedgerWithSponsors
    }

    // ENTREGA-04 — APEX CHALLENGER
    // ---------------------------------
    // Campeonato INDEPENDENTE no mesmo universo. O estado vai para
    // `contracts_ledger.challengerState` (mesmo padrão de feederState e
    // academyState) — campo novo e opcional, então nenhuma carreira existente
    // é tocada: quem não tem o campo simplesmente não tem Challenger.
    //
    // `universeType === 'f1_oficial'` (Carreira Rápida) cria a Challenger
    // sempre. Na Personalizada, `input.challengerTeamIds` decide: ausente/vazio
    // NÃO cria, que é como se configura um universo sem Challenger.
    try {
      if (input.universeType === 'f1_oficial') {
        const { buildInitialChallengerState } = await import('@/services/challengerService')
        const totalF1Rounds = calendarFrozen?.rounds?.length || 24
        contractsLedgerWithSponsors = {
          ...contractsLedgerWithSponsors,
          challengerState: buildInitialChallengerState({
            seasonYear: input.initialYear,
            totalF1Rounds,
          }),
        } as typeof contractsLedgerWithSponsors
      } else if (Array.isArray(input.challengerTeamIds) && input.challengerTeamIds.length > 0) {
        const { buildInitialChallengerState } = await import('@/services/challengerService')
        const { CHALLENGER_2026_LINEUP } = await import('@/data/challengerPreset')
        const escolhidas = CHALLENGER_2026_LINEUP.filter((l) =>
          (input.challengerTeamIds as string[]).includes(l.teamId),
        )
        if (escolhidas.length > 0) {
          const totalF1Rounds = calendarFrozen?.rounds?.length || 24
          contractsLedgerWithSponsors = {
            ...contractsLedgerWithSponsors,
            challengerState: buildInitialChallengerState({
              seasonYear: input.initialYear,
              totalF1Rounds,
              lineups: escolhidas as never,
            }),
          } as typeof contractsLedgerWithSponsors
        }
      }
    } catch (chErr) {
      console.warn('[CHALLENGER-INIT] não foi possível inicializar a Challenger:', chErr)
    }

    // FEEDER-INIT-01: Inicializar e persistir grids F3 e F2 com standings zerados desde a criação da carreira
    try {
      const { feederSeriesService } = await import('@/services/feederSeriesService')
      const initRes = await feederSeriesService.ensureFeederSeasonInitialized({
        career: createdCareer,
        careerState: { id: 'temp_bootstrap', contracts_ledger: contractsLedgerWithSponsors } as any,
        seasonYear: input.initialYear,
      })
      contractsLedgerWithSponsors =
        initRes.updatedCareerState.contracts_ledger || contractsLedgerWithSponsors
      contractsLedgerWithSponsors.feederState = initRes.updatedFeederState
    } catch (feederErr) {
      console.warn(
        'Não foi possível inicializar grids de base no bootstrap da carreira:',
        feederErr,
      )
    }

    // 5. Criar CareerState
    const createdState = await pb.collection('career_state').create<CareerStateRecord>({
      career_id: createdCareer.id,
      user_id: userId,
      cash_balance: initialCash,
      cost_cap_budget: rulesFrozen.financialCapAmount,
      cost_cap_spent: 0,
      team_morale: 75,
      sponsor_income_annual: sponsorIncome,
      contracts_ledger: contractsLedgerWithSponsors,
      facilities_state: initialFacilitiesState,
    })

    // 6. Gravar Recibo de Execução Idempotente (ENGINE-06)
    try {
      await pb.collection('career_receipts').create<CareerReceiptRecord>({
        career_id: createdCareer.id,
        user_id: userId,
        action_type: 'CAREER_BOOTSTRAP',
        idempotency_key: idempotencyKey,
        payload: {
          careerName: input.name,
          initialYear: input.initialYear,
          managedTeamId: input.managedTeamId,
          managerArchetypeId: input.managerArchetypeId,
          masterSeed,
        },
        status: 'EXECUTED',
      })
    } catch {
      // Ignora erro secundário de recibo para não quebrar a criação bem sucedida
    }

    // CAREER-BOOTSTRAP-SEASON-01 (13/11/2026)
    // --------------------------------------
    // MEDIDO NO E2E: uma carreira criada do zero saía com `teams_config_frozen` e
    // `calendar_frozen` corretos, mas com **0 temporadas, 0 eventos, 0 peças de carro e
    // 0 contratos**. A tela `/temporada` respondia "Erro ao carregar dados da temporada".
    //
    // CAUSA: `ensureSeasonInitialized` (que cria a temporada, as 24 rodadas e as peças do
    // carro) era chamada APENAS em `teamhub.tsx`, ao abrir a tela "Minha Equipe". O
    // `createCareer` nunca a chamava. Quem criava a carreira e ia direto para Temporada,
    // Treinos ou Corrida encontrava o sistema vazio — e o recibo CAREER_BOOTSTRAP já
    // estava gravado como EXECUTED, então nada reexecutava.
    //
    // CORREÇÃO: inicializar aqui, dentro do bootstrap, antes de devolver a carreira.
    // Import dinâmico de propósito: `teamManagement` já importa `career`, e um import
    // estático criaria ciclo (mesmo padrão usado no cálculo de patrocínio acima).
    // CONTRACTS-INIT-01: os contratos iniciais são criados ANTES do bootstrap da
    // temporada, e não depois.
    //
    // CAUSA MEDIDA nos logs do backend (01/12 01:29): o `ensureSeasonInitialized`
    // grava ~188 `car_components` em sequência e satura o limite por IP do
    // PocketBase. Quando os contratos vinham DEPOIS, cada POST recebia
    // 429 "Too Many Requests" e a carreira nascia com 0 contratos.
    // Criando primeiro, o contrato é gravado com a cota intacta.
    try {
      const { driverMarketService } = await import('@/services/driverMarketService')
      const contratoResumo =
        await driverMarketService.ensureCareerContractsInitialized(createdCareer)
      console.info(
        `[CONTRACTS-INIT-01] contratos iniciais: ${contratoResumo.criados} criados, ` +
          `${contratoResumo.jaExistiam} já existiam, ${contratoResumo.esperados} esperados.`,
      )
    } catch (contractsErr) {
      // Falha aqui NÃO derruba a carreira (ela já existe e é jogável), mas
      // precisa ser visível: sem contrato a escalação não é fonte de verdade.
      console.error('[CONTRACTS-INIT-01] falha ao inicializar contratos iniciais:', contractsErr)
    }

    try {
      const { teamManagementService } = await import('@/services/teamManagement')
      await teamManagementService.ensureSeasonInitialized(createdCareer)
    } catch (seasonErr) {
      // NÃO engolir em silêncio: uma carreira sem temporada é uma carreira quebrada.
      // Registra no console com marcador para aparecer nos logs do backend/app.
      console.error(
        '[CAREER-BOOTSTRAP-SEASON-01] falha ao inicializar temporada/peças no bootstrap:',
        seasonErr,
      )
      throw new Error(
        `A carreira foi criada, mas a temporada não pôde ser inicializada: ${
          seasonErr instanceof Error ? seasonErr.message : String(seasonErr)
        }`,
      )
    }

    return { career: createdCareer, state: createdState }
  },

  /**
   * Injeta valor no caixa da equipe de forma rastreável e idempotente (ADMIN-CASH-INJECT-01).
   * Credita o valor no caixa pela mesma via das rubricas REVENUE_* existentes no ledger financeiro,
   * gravando recibo idempotente em career_receipts com collection/registro ADMIN_CASH_INJECTION,
   * idempotency_key ADMIN_CASH_INJECTION_{careerId}_{teamId}_{uuid} e payload {teamId, amount, reason, adminUserId}.
   */
  async injectCash(params: {
    careerId: string
    teamId: string
    amount: number
    reason: string
    adminUserId: string
    idempotencyKey?: string
  }): Promise<{
    state: CareerStateRecord | null
    receipt: CareerReceiptRecord
    idempotentReplayed: boolean
  }> {
    const { careerId, teamId, amount, reason, adminUserId } = params
    if (amount <= 0) {
      throw new Error('O valor da injeção de caixa deve ser maior que zero (US$).')
    }
    if (!reason || !reason.trim()) {
      throw new Error('A justificativa da injeção de caixa é obrigatória.')
    }

    const uuid =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`

    const idempotencyKey =
      params.idempotencyKey || `ADMIN_CASH_INJECTION_${careerId}_${teamId}_${uuid}`

    // 1. Verificar idempotência prévia
    try {
      const existingReceipt = await pb
        .collection('career_receipts')
        .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${idempotencyKey}"`)
      if (existingReceipt && existingReceipt.status === 'EXECUTED') {
        const state = await this.getCareerState(careerId)
        return {
          state,
          receipt: existingReceipt,
          idempotentReplayed: true,
        }
      }
    } catch {
      // Nenhum recibo existente, prossegue
    }

    // 2. Creditar valor no caixa da equipe pela mesma via das rubricas REVENUE_*
    // Se a equipe for a gerenciada pelo jogador, credita em career_state.cash_balance
    // Se for equipe de IA, credita na aiWallets da equipe no contracts_ledger
    const currentState = await this.getCareerState(careerId)
    const career = await this.getCareerById(careerId)
    let updatedState: CareerStateRecord | null = null

    const actionType = 'ADMIN_CASH_INJECTION'
    const desc = `Injeção de Caixa ADM — ${reason.trim()} (+US$ ${amount.toLocaleString('pt-BR')})`

    if (currentState) {
      const isManagedTeam = career.managed_team_id === teamId

      if (isManagedTeam) {
        // Equipe gerenciada: incrementa cash_balance e registra em otherRevenues (rubrica REVENUE_OWNER_INVESTMENT)
        const newBalance = (currentState.cash_balance || 0) + amount
        const ledger = (currentState.contracts_ledger || {}) as ContractsLedger & {
          otherRevenues?: Array<{
            id?: string
            category: string
            amountUsd: number
            description: string
            source: string
            seasonYear: number
            teamId: string
            date: string
            referenceId: string
            isRecurring: boolean
          }>
        }
        const existingRevenues = ledger.otherRevenues || []
        const revenueEntry = {
          id: idempotencyKey,
          category: 'OWNER_INVESTMENT',
          amountUsd: amount,
          description: `Injeção de Caixa ADM: ${reason.trim()}`,
          source: 'ADMIN_INJECTION',
          seasonYear: career.current_year || career.initial_year || 2026,
          teamId,
          date: new Date().toISOString(),
          referenceId: uuid,
          isRecurring: false,
        }

        updatedState = await this.updateCareerState(careerId, {
          cash_balance: newBalance,
          contracts_ledger: {
            ...ledger,
            otherRevenues: [...existingRevenues, revenueEntry],
          },
        })
      } else {
        // Equipe de IA: credita na carteira canônica da IA
        const ledger = (currentState.contracts_ledger || {}) as ContractsLedger
        const aiWallets = { ...(ledger.aiWallets || {}) }
        const currentWallet = aiWallets[teamId]
        if (currentWallet) {
          aiWallets[teamId] = {
            ...currentWallet,
            cashBalance: (currentWallet.cashBalance || 0) + amount,
            emergencyFundingCount: (currentWallet.emergencyFundingCount || 0) + 1,
          }
        }
        updatedState = await this.updateCareerState(careerId, {
          contracts_ledger: {
            ...ledger,
            aiWallets,
          },
        })
      }
    }

    // 3. Gravar recibo idempotente em career_receipts com action_type 'ADMIN_CASH_INJECTION'
    const receiptData = {
      career_id: careerId,
      user_id: adminUserId || pb.authStore.record?.id || '',
      action_type: actionType,
      idempotency_key: idempotencyKey,
      payload: {
        teamId,
        amount,
        reason: reason.trim(),
        adminUserId: adminUserId || pb.authStore.record?.id || '',
        income: amount,
        description: desc,
      },
      status: 'EXECUTED' as const,
    }

    const receipt = await pb.collection('career_receipts').create<CareerReceiptRecord>(receiptData)

    return {
      state: updatedState,
      receipt,
      idempotentReplayed: false,
    }
  },

  /**
   * Executa operação financeira de forma atômica e com validação no servidor (INV-04 / INV-05)
   * Chamando o endpoint seguro do backend /backend/v1/finances/execute-operation
   */
  async executeFinancialOperation(params: {
    careerId: string
    idempotencyKey: string
    actionType: string
    cost?: number
    income?: number
    countsAgainstCostCap?: boolean
    description?: string
    metadata?: Record<string, unknown>
  }): Promise<{
    state: CareerStateRecord
    receipt: CareerReceiptRecord
    idempotentReplayed: boolean
  }> {
    const res = await pb.send<{
      success: boolean
      idempotent_replayed: boolean
      receipt: CareerReceiptRecord
      state: CareerStateRecord
      message: string
    }>('/backend/v1/finances/execute-operation', {
      method: 'POST',
      body: {
        career_id: params.careerId,
        idempotency_key: params.idempotencyKey,
        action_type: params.actionType,
        cost: params.cost || 0,
        income: params.income || 0,
        counts_against_cost_cap: params.countsAgainstCostCap !== false,
        description: params.description || '',
        metadata: params.metadata || {},
      },
    })

    return {
      state: res.state,
      receipt: res.receipt,
      idempotentReplayed: res.idempotent_replayed,
    }
  },
}

export { validateFinancialOperation }
export type { FinancialCheckResult }
export const injectCash = careerService.injectCash.bind(careerService)
