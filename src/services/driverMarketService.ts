// src/services/driverMarketService.ts
// APEX GP Manager 2.0 - QA-GESTAO-05C4: Contratos e Mercado de Pilotos
// Gestão de contratos, negociações persistentes, propostas, IA de mercado,
// integridade de vínculos e suporte a contratos futuros.

import pb from '@/lib/pocketbase/client'
import { drivers, teams, Driver, findCanonicalDriver } from '@/data/game'
import {
  careerService,
  CareerRecord,
  CareerStateRecord,
  CareerReceiptRecord,
  type FrozenTeamConfig,
} from './career'
import { validateFinancialOperation, FinancialCheckResult } from '@/data/ruleset'
import { authorizeFinancialExpense } from '@/services/financialSpendingService'
// GRUPO D (30/11/2026) — IMPORT FALTANTE: o Grupo D passou a USAR estas três
// funções (moral calculada no mercado, gen_* no mercado) mas não trouxe os
// imports. O bundle compilava porque o Vite resolve o nome em runtime? Não:
// quebrava em runtime com ReferenceError ao abrir o mercado de pilotos
// ("Erro ao carregar dados do mercado de pilotos", Mercado 0). Defeito meu.
import { computeDriverMorale } from '@/services/driverMoraleService'
import {
  enrichMarketViewWithGeneratedItems,
  readGeneratedDriverCandidates,
} from './generatedDriverView'
import {
  evaluateNegotiationRound,
  NegotiationLifecycleStatus,
  NegotiationRoundHistory,
  calculateDriverMarketExpectation,
} from './driverNegotiationEngine'
import {
  resolveTeamSalaryTier,
  calculateTeamModulatedSalary,
  calculateDriverMarketSalaryFloor,
  getTeamSalaryTierConfig,
  type TeamSalaryTierId,
} from '@/config/teamSalaryMarketConfig'

export type ContractRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE' | 'ACADEMY'

export type ContractStatus =
  | 'PROPOSED'
  | 'NEGOTIATING'
  | 'ACCEPTED'
  | 'ACTIVE'
  | 'FUTURE'
  | 'EXPIRED'
  | 'TERMINATED'
  | 'REJECTED'
  | 'CANCELLED'

export interface DriverContractRecord {
  id: string
  career_id: string
  user_id: string
  driver_id: string
  team_id: string
  role: ContractRole
  start_season: number
  end_season: number
  salary_annual: number
  signing_bonus?: number
  buyout_clause?: number
  contract_status: ContractStatus
  source: 'INITIAL_SETUP' | 'PLAYER_SIGNING' | 'AI_TRANSFER' | 'RENEWAL'
  signed_at?: string
  terminated_at?: string
  termination_reason?: string
  performance_clauses?: Record<string, unknown>
  created: string
  updated: string
}

export type NegotiationStatus =
  | 'IN_PROGRESS'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'COUNTER_OFFER'
  | 'EXPIRED'
  | 'CANCELLED'

export interface DriverNegotiationRecord {
  id: string
  career_id: string
  user_id: string
  driver_id: string
  team_id: string
  season_year: number
  target_role: ContractRole
  target_start_season: number
  target_duration_years: number
  offered_salary: number
  offered_bonus: number
  status: NegotiationStatus
  round_number: number
  driver_response_message: string
  counter_salary?: number
  counter_bonus?: number
  reserve_receipt_key?: string
  is_ai_team?: boolean
  history?: Array<{
    round: number
    offeredSalary: number
    offeredBonus: number
    status: NegotiationStatus
    message: string
    timestamp: string
  }>
  created: string
  updated: string
}

export interface DriverCareerStateRecord {
  id: string
  career_id: string
  user_id: string
  driver_id: string
  current_team_id?: string
  current_role?: ContractRole
  active_contract_id?: string
  future_contract_id?: string
  morale: number
  reputation: number
  market_status: 'CONTRACTED' | 'EXPIRING' | 'FREE_AGENT' | 'FUTURE_COMMITTED'
  career_history?: Array<{
    action: string
    teamId: string
    role: string
    startSeason: number
    endSeason: number
    salaryAnnual: number
    timestamp: string
  }>
  created: string
  updated: string
}

export interface DriverMarketViewItem {
  driver: Driver
  currentTeam?: { id: string; name: string; code: string; color: string }
  activeContract?: DriverContractRecord
  futureContract?: DriverContractRecord
  marketStatus: 'CONTRACTED' | 'EXPIRING' | 'FREE_AGENT' | 'FUTURE_COMMITTED'
  expectedSalary: number
  buyoutClause: number
  contractRemainingYears: number
  morale: number
  /**
   * ENTREGA-04: marca de piloto lendário desta carreira.
   * `true` só para quem está em `careers.legend_driver_ids` E está livre.
   * Lenda contratada continua CONTRACTED — a marca não a libera.
   */
  isLegend?: boolean
}

export type { NegotiationLifecycleStatus, NegotiationRoundHistory }

export const driverMarketService = {
  /**
   * Garante a inicialização canônica de contratos da carreira
   * Cria contratos para todas as equipes participantes se ainda não existirem.
   */
  /**
   * Garante a inicialização canônica de contratos da carreira.
   *
   * CONTRACTS-INIT-01 (ENTREGA-02, 30/11/2026) — três correções pontuais na
   * versão herdada do APEX 2.0 (driverMarketService.ts L143-230 da v0.0.53):
   *
   *   (1) SÓ CRIava PRIMARY_1 e PRIMARY_2. As reservas ficavam sem contrato, e
   *       a escalação congelada dizia uma coisa e `driver_contracts` dizia
   *       outra. Agora cria também RESERVE, a partir de
   *       `teams_config_frozen[].reserveDriverId`.
   *
   *   (2) RETORNAVA CEDO se existisse QUALQUER contrato. Uma inicialização que
   *       morresse na 3ª equipe nunca mais era retomada: a carreira ficava
   *       eternamente com 6 contratos. Agora a função é IDEMPOTENTE POR VAGA:
   *       olha o que já existe (team_id + role) e cria só o que falta, sem
   *       duplicar.
   *
   *   (3) CAÍA EM `mock_cnt_...` quando a persistência falhava. Isso produzia
   *       contrato fantasma em memória, contagem falsa e — pior — uma carreira
   *       que "parecia" ter contratos e não tinha. Agora a falha de persistência
   *       é LANÇADA: quem chamou sabe que falhou e pode decidir. Nada de mock.
   *
   * Retorna um resumo do que fez, para o chamador poder registrar/provar.
   */
  async ensureCareerContractsInitialized(career: CareerRecord): Promise<{
    criados: number
    jaExistiam: number
    esperados: number
  }> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Sem usuário autenticado para inicializar contratos.')

    const seasonYear = career.current_year || career.initial_year || 2026

    // DEFESA OBRIGATÓRIA (lição do próprio projeto): campo JSON vindo do
    // PocketBase pode chegar como STRING. Se chegar string e eu iterar, o laço
    // percorre CARACTERES, nenhuma equipe é encontrada e a função devolve
    // "0 criados, 0 esperados" SEM ERRO — falha silenciosa perfeita.
    const rawConfigs = career.teams_config_frozen as unknown
    let frozenConfigs: FrozenTeamConfig[] = []
    if (Array.isArray(rawConfigs)) {
      frozenConfigs = rawConfigs as FrozenTeamConfig[]
    } else if (typeof rawConfigs === 'string') {
      try {
        const parsed = JSON.parse(rawConfigs)
        if (Array.isArray(parsed)) frozenConfigs = parsed as FrozenTeamConfig[]
      } catch {
        frozenConfigs = []
      }
    }

    // (2) Leitura do que JÁ existe — por equipe e por vaga, não um "existe algo?".
    const existentes = await pb.collection('driver_contracts').getFullList<DriverContractRecord>({
      filter: `career_id = "${career.id}" && contract_status = "ACTIVE"`,
    })

    /** Chave canônica de uma vaga: equipe + papel. */
    const chaveVaga = (teamId: string, role: string) => `${teamId}|${role}`
    const ocupadas = new Map<string, DriverContractRecord>()
    for (const c of existentes) {
      ocupadas.set(chaveVaga(c.team_id, c.role), c)
    }

    /**
     * Salário provisório derivado dos ATRIBUTOS do catálogo.
     *
     * PROVISÓRIO — o proprietário autorizou valores provisórios nas carreiras
     * de teste, sem que isso seja aprovação comercial. Fórmula: overall do
     * piloto x faixa por papel. Titular 1 ganha mais que titular 2; reserva
     * ganha menos que ambos.
     */
    const salarioDe = (driverId: string, papel: ContractRole): number => {
      const d = drivers.find((x) => x.id === driverId)
      const overall = d?.overall ?? 75
      const base = papel === 'PRIMARY_1' ? 160_000 : papel === 'PRIMARY_2' ? 140_000 : 70_000
      return Math.round(overall * base)
    }

    /** Duração provisória: titular 1 = 2 anos, titular 2 = 1 ano, reserva = 1 ano. */
    const duracaoDe = (papel: ContractRole): number => (papel === 'PRIMARY_1' ? 1 : 0)

    let criados = 0
    let jaExistiam = 0
    const vagas: Array<{ teamId: string; driverId: string; role: ContractRole }> = []

    for (const tc of frozenConfigs) {
      if (tc.driver1Id) vagas.push({ teamId: tc.teamId, driverId: tc.driver1Id, role: 'PRIMARY_1' })
      if (tc.driver2Id) vagas.push({ teamId: tc.teamId, driverId: tc.driver2Id, role: 'PRIMARY_2' })
      // (1) A RESERVA agora entra na inicialização.
      if (tc.reserveDriverId) {
        vagas.push({ teamId: tc.teamId, driverId: tc.reserveDriverId, role: 'RESERVE' })
      }
    }

    // ENTREGA-04 — CHALLENGER: as 22 equipes do campeonato paralelo também
    // recebem contrato inicial. São 66 pilotos, e somados aos 33 da F1 fecham
    // exatamente os 99 contratos aprovados.
    //
    // Lido do ESTADO, não do snapshot da carreira: a Challenger vive em
    // `contracts_ledger.challengerState` (mesmo padrão de feederState).
    // Carreira sem Challenger devolve null aqui e nada acontece.
    try {
      const st = await careerService.getCareerState(career.id)
      const raw = (st?.contracts_ledger as unknown as { challengerState?: unknown })
        ?.challengerState
      let ch: {
        teams?: Array<{
          teamId: string
          driver1Id: string
          driver2Id: string
          reserveDriverId?: string
        }>
      } | null = null
      if (raw && typeof raw === 'object') ch = raw as typeof ch
      else if (typeof raw === 'string') {
        try {
          ch = JSON.parse(raw)
        } catch {
          ch = null
        }
      }
      for (const tc of ch?.teams || []) {
        if (tc.driver1Id)
          vagas.push({ teamId: tc.teamId, driverId: tc.driver1Id, role: 'PRIMARY_1' })
        if (tc.driver2Id)
          vagas.push({ teamId: tc.teamId, driverId: tc.driver2Id, role: 'PRIMARY_2' })
        if (tc.reserveDriverId) {
          vagas.push({ teamId: tc.teamId, driverId: tc.reserveDriverId, role: 'RESERVE' })
        }
      }
    } catch (chErr) {
      console.warn('[CHALLENGER-CONTRACTS] estado da Challenger indisponível:', chErr)
    }

    for (const vaga of vagas) {
      const chave = chaveVaga(vaga.teamId, vaga.role)
      if (ocupadas.has(chave)) {
        jaExistiam += 1
        continue
      }

      const salario = salarioDe(vaga.driverId, vaga.role)
      // (3) Sem try/catch engolindo: se a gravação falhar, a função falha.
      //
      // CONTRACTS-RATE-LIMIT-01 — CAUSA MEDIDA nos logs do backend (01/12 01:29):
      // o bootstrap da carreira grava ~188 `car_components` em sequência e
      // satura o limite por IP; as criações de contrato que vêm logo depois
      // recebiam 429 "Too Many Requests" e a inicialização morria com 0 criados.
      // Por isso o retry com espera crescente: o mesmo padrão `comRetry` que o
      // projeto já usa no salvamento do fim de semana.
      const payload: Partial<DriverContractRecord> = {
        career_id: career.id,
        user_id: userId,
        driver_id: vaga.driverId,
        team_id: vaga.teamId,
        role: vaga.role,
        start_season: seasonYear,
        end_season: seasonYear + duracaoDe(vaga.role),
        salary_annual: salario,
        buyout_clause: Math.round(salario * 0.5),
        contract_status: 'ACTIVE',
        source: 'INITIAL_SETUP',
        signed_at: new Date().toISOString(),
      }

      let criado: DriverContractRecord | null = null
      let ultimoErro: unknown = null
      for (let tentativa = 0; tentativa < 6 && !criado; tentativa++) {
        try {
          criado = await pb.collection('driver_contracts').create<DriverContractRecord>(payload)
        } catch (err) {
          ultimoErro = err
          const status = (err as { status?: number })?.status
          // Só vale insistir em limite/instabilidade. 400/403 não melhora repetindo.
          const retentavel =
            status === 429 || status === 408 || status === 500 || status === 502 || status === 503
          if (!retentavel && status !== undefined) break
          await new Promise((r) => setTimeout(r, 600 * (tentativa + 1)))
        }
      }
      if (!criado) {
        throw new Error(
          `Falha ao gravar contrato ${vaga.role} de ${vaga.driverId} em ${vaga.teamId}: ${
            ultimoErro instanceof Error ? ultimoErro.message : String(ultimoErro)
          }`,
        )
      }
      ocupadas.set(chave, criado)
      criados += 1
    }

    return { criados, jaExistiam, esperados: vagas.length }
  },

  /**
   * Helper seguro de persistência direta
   */
  async createContractRecordDirectly(
    data: Partial<DriverContractRecord>,
  ): Promise<DriverContractRecord> {
    try {
      return await pb.collection('driver_contracts').create<DriverContractRecord>(data)
    } catch (e) {
      console.warn(
        'Erro ao salvar driver_contracts no PocketBase, usando fallback em memória/local',
        e,
      )
      return {
        id: `mock_cnt_${Date.now()}_${Math.random().toString(36).substring(7)}`,
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
        ...data,
      } as DriverContractRecord
    }
  },

  /**
   * Lista todos os contratos vigentes e futuros de uma carreira
   */
  async listContracts(careerId: string): Promise<DriverContractRecord[]> {
    try {
      return await pb.collection('driver_contracts').getFullList<DriverContractRecord>({
        filter: `career_id = "${careerId}"`,
        sort: '-start_season,driver_id',
      })
    } catch {
      return []
    }
  },

  /**
   * Obtém o histórico contratual completo de um piloto específico
   */
  async getDriverContractHistory(
    careerId: string,
    driverId: string,
  ): Promise<DriverContractRecord[]> {
    try {
      const altDriverId = driverId.startsWith('pil_')
        ? driverId.replace('pil_', 'driver_')
        : driverId.startsWith('driver_')
          ? driverId.replace('driver_', 'pil_')
          : driverId
      return await pb.collection('driver_contracts').getFullList<DriverContractRecord>({
        filter: `career_id = "${careerId}" && (driver_id = "${driverId}" || driver_id = "${altDriverId}")`,
        sort: '-start_season',
      })
    } catch {
      return []
    }
  },

  /**
   * Constrói a visão agregada do Mercado de Pilotos para a temporada atual
   */
  async getMarketOverview(careerId: string, currentYear: number): Promise<DriverMarketViewItem[]> {
    const contracts = await this.listContracts(careerId)
    const activeByDriver = new Map<string, DriverContractRecord>()
    const futureByDriver = new Map<string, DriverContractRecord>()

    contracts.forEach((c) => {
      if (
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear
      ) {
        activeByDriver.set(c.driver_id, c)
      } else if (c.contract_status === 'FUTURE' && c.start_season > currentYear) {
        futureByDriver.set(c.driver_id, c)
      }
    })

    // Obter novatos procedurais persistidos no estado desta carreira
    const careerState = await careerService.getCareerState(careerId)
    const careerRookies = careerState?.contracts_ledger?.generatedRookies || []

    // Registrar no registro síncrono para findCanonicalDriver / assetsResolver
    if (careerRookies.length > 0) {
      const { registerProceduralDrivers } = await import('@/services/rookieRegistry')
      registerProceduralDrivers(careerRookies)
    }

    // Combina os 188 originais com os novatos persistidos da carreira ativa
    const fullDriverPool: Driver[] = [...drivers, ...careerRookies]

    const items = fullDriverPool.map((drv) => {
      const altDrvId = drv.id.startsWith('pil_')
        ? drv.id.replace('pil_', 'driver_')
        : drv.id.replace('driver_', 'pil_')

      const active = activeByDriver.get(drv.id) || activeByDriver.get(altDrvId)
      const future = futureByDriver.get(drv.id) || futureByDriver.get(altDrvId)

      let currentTeamObj = undefined
      if (active) {
        const t = teams.find((item) => item.id === active.team_id)
        if (t) {
          currentTeamObj = {
            id: t.id,
            name: t.nome,
            code: t.codigo,
            color: t.corPrimaria,
          }
        }
      }

      let marketStatus: 'CONTRACTED' | 'EXPIRING' | 'FREE_AGENT' | 'FUTURE_COMMITTED' = 'FREE_AGENT'
      let remainingYears = 0
      let buyout = 0

      if (future) {
        marketStatus = 'FUTURE_COMMITTED'
      } else if (active) {
        remainingYears = Math.max(0, active.end_season - currentYear + 1)
        buyout = active.buyout_clause || Math.round(active.salary_annual * 0.5)
        if (remainingYears <= 1) {
          marketStatus = 'EXPIRING'
        } else {
          marketStatus = 'CONTRACTED'
        }
      } else {
        marketStatus = 'FREE_AGENT'
      }

      // Expectativa salarial do piloto baseada no Overall (Catálogo Mestre)
      const expectedSalary = Math.round(drv.overall * 160_000)

      return {
        driver: drv,
        currentTeam: currentTeamObj,
        activeContract: active,
        futureContract: future,
        marketStatus,
        expectedSalary,
        buyoutClause: buyout,
        contractRemainingYears: remainingYears,
        // MORALE-HARDCODE-01 (GRUPO D): a moral era `80` FIXO aqui, enquanto a
        // tela de pilotos já usava `computeDriverMorale`. O dono via dois números
        // diferentes para o mesmo piloto. Agora o mercado usa o MESMO cálculo.
        morale: computeDriverMorale({
          driver: {
            driverId: drv.id,
            driverName: drv.nome,
            teamId: active?.team_id || '',
            role: active?.role || (future ? future.role : ''),
            salaryAnnual: active ? Number(active.salary_annual) || 0 : 0,
            endSeason: active ? Number(active.end_season) || 0 : 0,
            startSeason: active ? Number(active.start_season) || 0 : 0,
            carStrength: Number(drv.overall) || 75,
          },
          seasonYear: currentYear,
          teamMorale: Number(careerState?.team_morale) || undefined,
        }).morale,
      }
    })

    // MARKET-NO-CAP-01 + GEN-MARKET-01 (GRUPO D): devolve o pool INTEIRO — o corte
    // artificial era na renderização da tela (slice(0,36)), não aqui. E enriquece
    // com os pilotos gerados (gen_*) que existem só em driver_contracts/ledger.
    const visao = enrichMarketViewWithGeneratedItems(
      items,
      contracts,
      readGeneratedDriverCandidates(careerState?.contracts_ledger),
      currentYear,
    )

    // ENTREGA-04 — LENDAS NO MERCADO
    // ------------------------------
    // A classificação aprovada é a do CATÁLOGO: a lenda é o piloto marcado em
    // `careers.legend_driver_ids` na criação da carreira. Duas travas, que o
    // proprietário pediu explicitamente:
    //   1. Lenda CONTRATADA não vira agente livre — o status continua o dela.
    //      A marca `isLegend` é só rótulo; quem decide vaga é o contrato.
    //   2. Nenhuma identidade é duplicada: o piloto já existe no pool, e aqui
    //      só marcamos o item dele. Não há segundo registro.
    let legendIds: string[] = []
    try {
      const carreira = await careerService.getCareerById(careerId)
      const raw = (carreira as unknown as { legend_driver_ids?: unknown })?.legend_driver_ids
      if (Array.isArray(raw)) legendIds = raw as string[]
      else if (typeof raw === 'string') {
        try {
          const p = JSON.parse(raw)
          if (Array.isArray(p)) legendIds = p
        } catch {
          legendIds = []
        }
      }
    } catch {
      legendIds = []
    }

    if (legendIds.length > 0) {
      const setLendas = new Set(legendIds)
      return visao.map((v) => (setLendas.has(v.driver.id) ? { ...v, isLegend: true } : v))
    }
    return visao
  },

  /**
   * Submete uma proposta oficial de contrato a um piloto
   * Valida capacidade financeira (caixa e teto) e executa transação no backend
   */
  async submitProposal(params: {
    careerId: string
    driverId: string
    teamId: string
    targetRole: ContractRole
    targetStartSeason: number
    targetDurationYears: number
    offeredSalary: number
    offeredBonus: number
    roundNumber?: number
    previousRounds?: NegotiationRoundHistory[]
    idempotencyKey?: string
    isAiTeam?: boolean
    teamSalaryTierId?: TeamSalaryTierId
    teamFinancialStatus?: string
    teamUnderAdministration?: boolean
    annualBudget?: number
    championshipPosition?: number
  }): Promise<{
    status: NegotiationStatus
    responseMessage: string
    counterSalary?: number
    counterBonus?: number
    counterDurationYears?: number
    counterRole?: ContractRole
    roundNumber: number
    historyItem?: NegotiationRoundHistory
  }> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Usuário não autenticado.')

    // DRIVER-LIFECYCLE-01: Bloqueio estrito de propostas para pilotos aposentados (RETIRED)
    try {
      const state = await careerService.getCareerState(params.careerId)
      const lifecycle =
        state?.contracts_ledger?.driverLifecycles?.[params.driverId] ||
        state?.contracts_ledger?.driverLifecycles?.[
          params.driverId.startsWith('driver_')
            ? params.driverId.replace('driver_', 'pil_')
            : params.driverId.replace('pil_', 'driver_')
        ]
      if (lifecycle?.status === 'RETIRED') {
        throw new Error(
          `Bloqueio de Ciclo de Vida: O piloto está formalmente aposentado (RETIRED) e não pode receber novas propostas de contrato.`,
        )
      }
    } catch (lcErr) {
      if (lcErr instanceof Error && lcErr.message.includes('Bloqueio de Ciclo de Vida')) {
        throw lcErr
      }
    }

    const candidate =
      findCanonicalDriver(params.driverId) || drivers.find((d) => d.id === params.driverId)

    // Obter informações do time e solvência se disponíveis
    let teamTier = params.teamSalaryTierId
    let teamFinStatus = params.teamFinancialStatus
    let underAdmin = params.teamUnderAdministration

    if (!teamTier) {
      try {
        const state = await careerService.getCareerState(params.careerId)
        const wallet = state?.contracts_ledger?.aiWallets?.[params.teamId]
        if (wallet) {
          teamFinStatus = wallet.financialStatus
          underAdmin = wallet.underAdministration
        }
        teamTier = resolveTeamSalaryTier({
          teamId: params.teamId,
          annualBudget: params.annualBudget,
          position: params.championshipPosition,
          financialStatus: teamFinStatus,
          underAdministration: underAdmin,
        })
      } catch {
        teamTier = resolveTeamSalaryTier({
          teamId: params.teamId,
          annualBudget: params.annualBudget,
          position: params.championshipPosition,
        })
      }
    }

    const marketExpectations = candidate
      ? calculateDriverMarketExpectation(candidate, params.targetRole, {
          teamTierId: teamTier,
          teamFinancialStatus: teamFinStatus,
          teamUnderAdministration: underAdmin,
          annualBudget: params.annualBudget,
          championshipPosition: params.championshipPosition,
        })
      : undefined

    const expectedSalary = marketExpectations
      ? marketExpectations.expectedSalary
      : params.offeredSalary

    const idempotencyKey =
      params.idempotencyKey ||
      `PROP_${params.careerId}_${params.teamId}_${params.driverId}_${params.targetStartSeason}_${Date.now()}`

    // 1. Tentar chamar endpoint do servidor se disponível
    try {
      const res = await pb.send<{
        success: boolean
        status: NegotiationStatus
        driver_response: string
        counter_salary?: number
        counter_bonus?: number
      }>('/backend/v1/market/propose', {
        method: 'POST',
        body: {
          career_id: params.careerId,
          driver_id: params.driverId,
          team_id: params.teamId,
          target_role: params.targetRole,
          target_start_season: params.targetStartSeason,
          target_duration_years: params.targetDurationYears,
          offered_salary: params.offeredSalary,
          offered_bonus: params.offeredBonus,
          expected_salary: expectedSalary,
          round_number: params.roundNumber || 1,
          previous_rounds: params.previousRounds || [],
          idempotency_key: idempotencyKey,
          is_ai_team: params.isAiTeam === true,
        },
      })
      return {
        status: res.status,
        responseMessage: res.driver_response,
        counterSalary: res.counter_salary,
        counterBonus: res.counter_bonus,
        roundNumber: params.roundNumber || 1,
      }
    } catch (e: unknown) {
      // Fallback cliente estruturado com o motor canônico determinístico
      return this.evaluateProposalLocally({
        ...params,
        teamSalaryTierId: teamTier,
        teamFinancialStatus: teamFinStatus,
        teamUnderAdministration: underAdmin,
        expectedSalary,
        idempotencyKey,
      })
    }
  },

  /**
   * Avaliação local idêntica às regras server-side (garante continuidade se Skip Cloud offline)
   */
  async evaluateProposalLocally(params: {
    careerId: string
    driverId: string
    teamId: string
    targetRole: ContractRole
    targetStartSeason: number
    targetDurationYears: number
    offeredSalary: number
    offeredBonus: number
    expectedSalary?: number
    roundNumber?: number
    previousRounds?: NegotiationRoundHistory[]
    idempotencyKey: string
    teamSalaryTierId?: TeamSalaryTierId
    teamFinancialStatus?: string
    teamUnderAdministration?: boolean
    annualBudget?: number
    championshipPosition?: number
  }): Promise<{
    status: NegotiationStatus
    responseMessage: string
    counterSalary?: number
    counterBonus?: number
    counterDurationYears?: number
    counterRole?: ContractRole
    roundNumber: number
    historyItem: NegotiationRoundHistory
  }> {
    const { offeredSalary, offeredBonus } = params

    // Validação financeira rigorosa contra o estado da carreira e política de dívidas (FIN-01B2B)
    const state = await careerService.getCareerState(params.careerId)
    if (state && offeredBonus > 0) {
      const career = await careerService.getCareerById(params.careerId)
      const authCheck = authorizeFinancialExpense({
        career,
        careerState: state,
        cost: offeredBonus,
        actionType: 'SIGNING_BONUS_PAID',
        teamId: params.teamId,
      })
      if (!authCheck.allowed) {
        throw new Error(
          authCheck.reason || 'Saldo insuficiente para a proposta com bônus de assinatura.',
        )
      }
    }

    const currentYear = params.targetStartSeason || 2026
    const evalResult = evaluateNegotiationRound({
      careerId: params.careerId,
      driverId: params.driverId,
      teamId: params.teamId,
      targetRole: params.targetRole,
      targetStartSeason: params.targetStartSeason,
      targetDurationYears: params.targetDurationYears,
      offeredSalary: params.offeredSalary,
      offeredBonus: params.offeredBonus,
      currentRound: params.roundNumber || 1,
      previousRounds: params.previousRounds || [],
      currentSeasonYear: currentYear,
      teamSalaryTierId: params.teamSalaryTierId,
      teamFinancialStatus: params.teamFinancialStatus,
      teamUnderAdministration: params.teamUnderAdministration,
      annualBudget: params.annualBudget,
      championshipPosition: params.championshipPosition,
    })

    // Mapear status do ciclo para NegotiationStatus legado do PocketBase
    let legacyStatus: NegotiationStatus = 'IN_PROGRESS'
    if (evalResult.status === 'ACCEPTED') legacyStatus = 'ACCEPTED'
    else if (evalResult.status === 'REJECTED') legacyStatus = 'REJECTED'
    else if (evalResult.status === 'COUNTERED') legacyStatus = 'COUNTER_OFFER'
    else if (evalResult.status === 'WITHDRAWN') legacyStatus = 'CANCELLED'

    return {
      status: legacyStatus,
      responseMessage: evalResult.responseMessage,
      counterSalary: evalResult.counterSalary,
      counterBonus: evalResult.counterBonus,
      counterDurationYears: evalResult.counterDurationYears,
      counterRole: evalResult.counterRole,
      roundNumber: evalResult.roundNumber,
      historyItem: evalResult.historyItem,
    }
  },

  /**
   * Assina e formaliza definitivamente o contrato (produz registro auditável e recibo canônico)
   */
  async signContract(params: {
    careerId: string
    driverId: string
    teamId: string
    role: ContractRole
    startSeason: number
    durationYears: number
    salaryAnnual: number
    signingBonus?: number
    buyoutClause?: number
    idempotencyKey?: string
    source?: 'INITIAL_SETUP' | 'PLAYER_SIGNING' | 'AI_TRANSFER' | 'RENEWAL'
  }): Promise<DriverContractRecord> {
    const userId = pb.authStore.record?.id
    if (!userId) throw new Error('Não autenticado.')

    const idempotencyKey =
      params.idempotencyKey ||
      `SIGN_${params.careerId}_${params.teamId}_${params.driverId}_${params.startSeason}_${Date.now()}`

    // 1. Tentar via endpoint backend
    try {
      const res = await pb.send<{
        success: boolean
        contract: DriverContractRecord
        message: string
      }>('/backend/v1/market/sign', {
        method: 'POST',
        body: {
          career_id: params.careerId,
          driver_id: params.driverId,
          team_id: params.teamId,
          role: params.role,
          start_season: params.startSeason,
          duration_years: params.durationYears,
          salary_annual: params.salaryAnnual,
          signing_bonus: params.signingBonus || 0,
          buyout_clause: params.buyoutClause || Math.round(params.salaryAnnual * 0.5),
          idempotency_key: idempotencyKey,
          source: params.source || 'PLAYER_SIGNING',
        },
      })
      const signed = res.contract
      // CONTRACT-SLOT-EXCLUSIVE-01 (mig 0116): garante "uma vaga, um dono" também
      // quando a assinatura passou pelo endpoint server-side.
      try {
        await this.enforceSlotExclusivity({ careerId: params.careerId, trigger: 'SIGNING' })
      } catch (err) {
        console.warn(
          '[CONTRACT-SLOT-EXCLUSIVE-01] falha ao aplicar exclusividade de vaga após assinatura:',
          err,
        )
      }
      return signed
    } catch (e: unknown) {
      console.warn('Endpoint /backend/v1/market/sign indisponível, usando persistência direta:', e)
      return this.signContractLocally({
        ...params,
        idempotencyKey,
      })
    }
  },

  /**
   * Assinatura local com gravação direta em coleções
   */
  async signContractLocally(params: {
    careerId: string
    driverId: string
    teamId: string
    role: ContractRole
    startSeason: number
    durationYears: number
    salaryAnnual: number
    signingBonus?: number
    buyoutClause?: number
    idempotencyKey: string
    source?: 'INITIAL_SETUP' | 'PLAYER_SIGNING' | 'AI_TRANSFER' | 'RENEWAL'
  }): Promise<DriverContractRecord> {
    const userId = pb.authStore.record?.id || 'anon_user'
    const career = await careerService.getCareerById(params.careerId)
    const currentYear = career.current_year || 2026
    const endSeason = params.startSeason + params.durationYears - 1
    const contractStatus: ContractStatus = params.startSeason > currentYear ? 'FUTURE' : 'ACTIVE'

    // DRIVER-LIFECYCLE-01: Bloqueio estrito de assinatura para pilotos aposentados (RETIRED)
    const careerState = await careerService.getCareerState(params.careerId)
    const lifecycle =
      careerState?.contracts_ledger?.driverLifecycles?.[params.driverId] ||
      careerState?.contracts_ledger?.driverLifecycles?.[
        params.driverId.startsWith('driver_')
          ? params.driverId.replace('driver_', 'pil_')
          : params.driverId.replace('pil_', 'driver_')
      ]
    if (lifecycle?.status === 'RETIRED') {
      throw new Error(
        `Bloqueio de Ciclo de Vida: O piloto está formalmente aposentado (RETIRED) e não pode receber novas propostas contratuais.`,
      )
    }

    // Validação local de compatibilidade e unicidade:
    // Regra 1: Cada equipe possui dois titulares e até UM piloto reserva.
    // Regra 3: Um piloto não pode ocupar simultaneamente dois vínculos ativos incompatíveis.
    const allContracts = await this.listContracts(params.careerId)
    const normalizedTargetDriverId = params.driverId.replace('driver_', '').replace('pil_', '')

    const conflictingDriverContract = allContracts.find((c) => {
      if (c.contract_status !== 'ACTIVE' && c.contract_status !== 'FUTURE') return false
      const cNormId = c.driver_id.replace('driver_', '').replace('pil_', '')
      if (cNormId !== normalizedTargetDriverId) return false
      const overlap =
        Math.max(params.startSeason, c.start_season) <= Math.min(endSeason, c.end_season)
      return overlap
    })

    if (conflictingDriverContract) {
      throw new Error(
        `Bloqueio Contratual: O piloto já possui um vínculo ativo (${conflictingDriverContract.role} em ${conflictingDriverContract.team_id}). Rescinda o contrato anterior antes de nova contratação.`,
      )
    }

    if (params.role === 'RESERVE') {
      const existingTeamReserve = allContracts.find((c) => {
        if (c.team_id !== params.teamId || c.role !== 'RESERVE') return false
        if (c.contract_status !== 'ACTIVE' && c.contract_status !== 'FUTURE') return false
        const overlap =
          Math.max(params.startSeason, c.start_season) <= Math.min(endSeason, c.end_season)
        return overlap
      })

      if (existingTeamReserve) {
        throw new Error(
          `Limite de Vagas: A equipe já possui um piloto reserva ativo (${existingTeamReserve.driver_id}). Substitua ou desvincule o reserva atual primeiro.`,
        )
      }
    }

    // Criar contrato em driver_contracts
    const contract = await this.createContractRecordDirectly({
      career_id: params.careerId,
      user_id: userId,
      driver_id: params.driverId,
      team_id: params.teamId,
      role: params.role,
      start_season: params.startSeason,
      end_season: endSeason,
      salary_annual: params.salaryAnnual,
      signing_bonus: params.signingBonus || 0,
      buyout_clause: params.buyoutClause || Math.round(params.salaryAnnual * 0.5),
      contract_status: contractStatus,
      source: params.source || 'PLAYER_SIGNING',
      signed_at: new Date().toISOString(),
    })

    // Se o contrato for ACTIVE e a equipe gerenciada for a contratante, atualizar contracts_ledger
    if (contractStatus === 'ACTIVE' && params.teamId === career.managed_team_id) {
      const state = await careerService.getCareerState(params.careerId)
      if (state) {
        const slot =
          params.role === 'PRIMARY_2'
            ? 'driver2'
            : params.role === 'RESERVE'
              ? 'reserveDriver'
              : 'driver1'
        const updatedLedger = {
          ...state.contracts_ledger,
          [slot]: {
            driverId: params.driverId,
            salaryAnnual: params.salaryAnnual,
            durationYears: params.durationYears,
          },
        }

        // Se houver bônus de assinatura, debita via operação financeira
        if (params.signingBonus && params.signingBonus > 0) {
          try {
            await careerService.executeFinancialOperation({
              careerId: params.careerId,
              idempotencyKey: `${params.idempotencyKey}_BONUS`,
              actionType: 'SIGNING_BONUS_PAID',
              cost: params.signingBonus,
              countsAgainstCostCap: true,
              description: `Bônus de assinatura para ${params.driverId}`,
            })
          } catch (err) {
            console.warn('Erro ao processar bônus no ledger financeiro', err)
          }
        }

        try {
          // Atualiza career_state e career_states com o novo ledger de contratos
          await careerService.updateCareerState(params.careerId, {
            contracts_ledger: updatedLedger,
          })
        } catch (err) {
          console.warn('Erro ao sincronizar contracts_ledger:', err)
        }
      }
    }

    // Gravar recibo em career_receipts
    try {
      await pb.collection('career_receipts').create<CareerReceiptRecord>({
        career_id: params.careerId,
        user_id: userId,
        action_type: 'DRIVER_CONTRACT_SIGNED',
        idempotency_key: params.idempotencyKey,
        payload: {
          contractId: contract.id,
          driverId: params.driverId,
          teamId: params.teamId,
          role: params.role,
          contractStatus,
          startSeason: params.startSeason,
          endSeason,
          salaryAnnual: params.salaryAnnual,
          timestamp: new Date().toISOString(),
        },
        status: 'EXECUTED',
      })
    } catch {
      /* intentionally ignored */
    }

    // CONTRACT-SLOT-EXCLUSIVE-01 (mig 0116): contratou para vaga de titular ocupada?
    // O titular anterior é demitido automaticamente com multa, recibo e grade nova.
    try {
      await this.enforceSlotExclusivity({ careerId: params.careerId, trigger: 'SIGNING' })
    } catch (err) {
      console.warn('[CONTRACT-SLOT-EXCLUSIVE-01] falha ao aplicar exclusividade de vaga:', err)
    }

    return contract
  },

  /**
   * CONTRACT-SLOT-EXCLUSIVE-01 — uma vaga, um dono (apóia-se na migração
   * 0116_contract_slot_exclusive, que consolida a noção no banco; AQUI fica a
   * regra de negócio da contratação).
   *
   * REGRA: uma vaga de titular (PRIMARY_1/PRIMARY_2) pertence a UM piloto por
   * temporada. Ao contratar para vaga já ocupada (ano corrente ou futuro), o
   * titular anterior é demitido automaticamente: contrato encerrado com motivo,
   * multa rescisória paga (buyout ou 50% do salário anual) via operação
   * financeira idempotente, recibo canônico em career_receipts e grade
   * (teams_config_frozen + contracts_ledger) sincronizada com o novo dono.
   *
   * Idempotência: recibo com chave determinística
   * `CSE_DISP_{careerId}_{contratoAntigo}_{ano}` e multa com chave
   * `CSE_TERM_{contratoAntigo}` — reexecutar não demite de novo nem recobra.
   *
   * Também regulariza contratos já encerrados pela migração 0116 que ficaram
   * sem multa/recibo/grade (caso concreto: Rafael Câmara × Kimi Antonelli,
   * Audi team_0006, cockpit 2, 2028 — carreira dz6x70tw5ce3vbr).
   */
  async enforceSlotExclusivity(params: {
    careerId: string
    trigger?: 'SIGNING' | 'REPAIR'
  }): Promise<{ displaced: number; penaltiesPaid: number; gridSynced: boolean }> {
    const career = await careerService.getCareerById(params.careerId)
    const currentYear = career.current_year || career.initial_year || 2026
    const userId = pb.authStore.record?.id || 'anon_user'
    const contracts = await this.listContracts(params.careerId)

    const isLive = (c: DriverContractRecord) =>
      c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE'
    const live = contracts.filter(isLive)
    const isPrimary = (r: ContractRole) => r === 'PRIMARY_1' || r === 'PRIMARY_2'

    // 1. Deslocamentos: contrato antigo -> { dono da vaga, anos em conflito }
    interface SlotDisplacement {
      old: DriverContractRecord
      owner: DriverContractRecord
      years: Set<number>
    }
    const byOldContract = new Map<string, SlotDisplacement>()

    const registerDisplacement = (old: DriverContractRecord, owner: DriverContractRecord) => {
      const overlapStart = Math.max(Number(old.start_season) || 0, Number(owner.start_season) || 0)
      const overlapEnd = Math.min(
        Number(old.end_season) || overlapStart,
        Number(owner.end_season) || overlapStart,
      )
      if (overlapEnd < overlapStart) return
      let entry = byOldContract.get(old.id)
      if (!entry) {
        entry = { old, owner, years: new Set<number>() }
        byOldContract.set(old.id, entry)
      }
      for (let y = overlapStart; y <= overlapEnd; y++) entry.years.add(y)
    }

    // 1a. Contratos vivos disputando a mesma vaga (ano × equipe × cargo)
    const groups = new Map<string, DriverContractRecord[]>()
    for (const c of live) {
      if (!isPrimary(c.role)) continue
      const start = Number(c.start_season) || 0
      const end = Number(c.end_season) || start
      if (start <= 0 || end < start) continue
      for (let ano = start; ano <= end; ano++) {
        const key = `${ano}|${c.team_id}|${c.role}`
        const arr = groups.get(key) || []
        if (!arr.some((x) => x.id === c.id)) arr.push(c)
        groups.set(key, arr)
      }
    }
    for (const arr of groups.values()) {
      if (arr.length < 2) continue
      // Dono da vaga = start_season mais recente (empate: created mais recente) —
      // mesma convenção da migração 0116: quem chega por último assume a vaga.
      const sorted = [...arr].sort((a, b) => {
        if (a.start_season !== b.start_season) return b.start_season - a.start_season
        return String(b.created || '').localeCompare(String(a.created || ''))
      })
      const owner = sorted[0]
      for (let i = 1; i < sorted.length; i++) registerDisplacement(sorted[i], owner)
    }

    // 1b. Contratos já encerrados pela migração 0116 sem recibo/multa/grade
    for (const old of contracts) {
      if (byOldContract.has(old.id)) continue
      if (old.contract_status !== 'TERMINATED') continue
      if (!String(old.termination_reason || '').includes('CONTRACT-SLOT-EXCLUSIVE-01')) continue
      if (!isPrimary(old.role)) continue
      const owner = live.find(
        (c) =>
          c.team_id === old.team_id &&
          c.role === old.role &&
          c.driver_id !== old.driver_id &&
          Math.max(Number(old.start_season) || 0, Number(c.start_season) || 0) <=
            Math.min(
              Number(old.end_season) || Number(old.start_season) || 0,
              Number(c.end_season) || Number(c.start_season) || 0,
            ),
      )
      if (owner) registerDisplacement(old, owner)
    }

    let penaltiesPaid = 0
    const gridSync = new Map<
      string,
      { slot: 'driver1' | 'driver2'; ownerDriverId: string; ownerContract: DriverContractRecord }
    >()

    for (const { old, owner, years } of byOldContract.values()) {
      const anosOrdenados = [...years].sort((a, b) => a - b)

      // 2. Idempotência: anos que já têm recibo gravado não são reprocessados.
      const anosPendentes: number[] = []
      for (const ano of anosOrdenados) {
        const receiptKey = `CSE_DISP_${params.careerId}_${old.id}_${ano}`
        try {
          const existing = await pb
            .collection('career_receipts')
            .getFirstListItem<CareerReceiptRecord>(`idempotency_key = "${receiptKey}"`)
          if (existing) continue
        } catch {
          anosPendentes.push(ano)
        }
      }
      if (anosPendentes.length === 0) continue

      // 3. Encerra o contrato antigo, se ainda estiver vivo.
      if (isLive(old)) {
        try {
          await pb.collection('driver_contracts').update<DriverContractRecord>(old.id, {
            contract_status: 'TERMINATED',
            terminated_at: new Date().toISOString(),
            termination_reason:
              `CONTRACT-SLOT-EXCLUSIVE-01: vaga ${old.role} da equipe ${old.team_id} em ` +
              `${anosPendentes[0]} assumida por ${owner.driver_id} (contratado depois).`,
          })
        } catch (err) {
          console.warn('[CONTRACT-SLOT-EXCLUSIVE-01] falha ao encerrar contrato antigo:', err)
          continue
        }
      }

      // 4. Multa rescisória — só debita do caixa da equipe gerenciada.
      const buyout =
        old.buyout_clause && old.buyout_clause > 0
          ? old.buyout_clause
          : Math.round((old.salary_annual || 0) * 0.5)
      let penaltyPaid = false
      if (old.team_id === career.managed_team_id && buyout > 0) {
        try {
          await careerService.executeFinancialOperation({
            careerId: params.careerId,
            idempotencyKey: `CSE_TERM_${old.id}`,
            actionType: 'DRIVER_TERMINATION_PENALTY_PAID',
            cost: buyout,
            countsAgainstCostCap: true,
            description: `Multa rescisória — demissão por vaga ocupada (${old.driver_id} → ${owner.driver_id})`,
            metadata: {
              contractId: old.id,
              ownerDriverId: owner.driver_id,
              trigger: params.trigger || 'REPAIR',
            },
          })
          penaltyPaid = true
          penaltiesPaid++
        } catch (err) {
          console.warn('[CONTRACT-SLOT-EXCLUSIVE-01] falha ao pagar multa rescisória:', err)
        }
      }

      // 5. Recibo canônico por ano em conflito.
      for (const ano of anosPendentes) {
        try {
          await pb.collection('career_receipts').create<CareerReceiptRecord>({
            career_id: params.careerId,
            user_id: userId,
            action_type: 'CONTRACT_SLOT_EXCLUSIVE_DISPLACEMENT',
            idempotency_key: `CSE_DISP_${params.careerId}_${old.id}_${ano}`,
            payload: {
              trigger: params.trigger || 'REPAIR',
              oldContractId: old.id,
              oldDriverId: old.driver_id,
              ownerContractId: owner.id,
              ownerDriverId: owner.driver_id,
              teamId: old.team_id,
              role: old.role,
              seasonYear: ano,
              penaltyUsd: penaltyPaid ? buyout : 0,
              penaltyIdempotencyKey: `CSE_TERM_${old.id}`,
            },
            status: 'EXECUTED',
          })
        } catch (err) {
          console.warn('[CONTRACT-SLOT-EXCLUSIVE-01] falha ao gravar recibo:', err)
        }
      }

      // 6. Grade do time gerenciado: o novo dono assume o cockpit.
      if (old.team_id === career.managed_team_id) {
        gridSync.set(`${old.team_id}|${old.role}`, {
          slot: old.role === 'PRIMARY_2' ? 'driver2' : 'driver1',
          ownerDriverId: owner.driver_id,
          ownerContract: owner,
        })
      }
    }

    // 7. Sincroniza teams_config_frozen (grade de todos os fins de semana) e o
    //    contracts_ledger da equipe gerenciada.
    let gridSynced = false
    if (gridSync.size > 0) {
      try {
        const hasLivePrimary = (
          teamId: string,
          role: 'PRIMARY_1' | 'PRIMARY_2',
          driverId: string,
        ) =>
          live.some(
            (c) =>
              c.team_id === teamId &&
              c.role === role &&
              c.driver_id === driverId &&
              (Number(c.start_season) || 0) <= currentYear &&
              (Number(c.end_season) || Number(c.start_season) || 0) >= currentYear,
          )

        const frozen = (career.teams_config_frozen || []).map((cfg) => {
          if (cfg.teamId !== career.managed_team_id) return cfg
          const next = { ...cfg }
          const s1 = gridSync.get(`${cfg.teamId}|PRIMARY_1`)
          const s2 = gridSync.get(`${cfg.teamId}|PRIMARY_2`)
          if (
            s1 &&
            next.driver1Id !== s1.ownerDriverId &&
            !hasLivePrimary(cfg.teamId, 'PRIMARY_1', next.driver1Id)
          ) {
            next.driver1Id = s1.ownerDriverId
          }
          if (
            s2 &&
            next.driver2Id !== s2.ownerDriverId &&
            !hasLivePrimary(cfg.teamId, 'PRIMARY_2', next.driver2Id)
          ) {
            next.driver2Id = s2.ownerDriverId
          }
          return next
        })
        await pb.collection('careers').update<CareerRecord>(career.id, {
          teams_config_frozen: frozen,
        })

        const state = await careerService.getCareerState(params.careerId)
        if (state) {
          const ledger = { ...state.contracts_ledger }
          let mudou = false
          for (const sync of gridSync.values()) {
            const oc = sync.ownerContract
            const vigenta =
              oc.contract_status === 'ACTIVE' &&
              (Number(oc.start_season) || 0) <= currentYear &&
              (Number(oc.end_season) || Number(oc.start_season) || 0) >= currentYear
            if (!vigenta) continue
            const atual = sync.slot === 'driver2' ? ledger.driver2 : ledger.driver1
            if (!atual || atual.driverId !== sync.ownerDriverId) {
              ledger[sync.slot] = {
                driverId: oc.driver_id,
                salaryAnnual: oc.salary_annual,
                durationYears:
                  (Number(oc.end_season) || Number(oc.start_season)) - Number(oc.start_season) + 1,
              }
              mudou = true
            }
          }
          if (mudou) {
            await careerService.updateCareerState(params.careerId, { contracts_ledger: ledger })
          }
        }
        gridSynced = true
      } catch (err) {
        console.warn('[CONTRACT-SLOT-EXCLUSIVE-01] falha ao sincronizar grade:', err)
      }
    }

    return { displaced: byOldContract.size, penaltiesPaid, gridSynced }
  },

  /**
   * Remove ou desvincula o piloto reserva da equipe gerenciada
   */
  async releaseReserveDriver(careerId: string, reason: string = 'RELEASE_RESERVE'): Promise<void> {
    const career = await careerService.getCareerById(careerId)
    const state = await careerService.getCareerState(careerId)
    const managedTeamId = career.managed_team_id

    // 1. Procurar contrato ativo de reserva na equipe
    const contracts = await this.listContracts(careerId)
    const currentYear = career.current_year || 2026
    const reserveContract = contracts.find(
      (c) =>
        c.team_id === managedTeamId &&
        c.role === 'RESERVE' &&
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear,
    )

    if (reserveContract) {
      await this.terminateContract(reserveContract.id, reason)
    }

    // 2. Limpar campo reserveDriver no contracts_ledger de career_state
    if (state && state.contracts_ledger) {
      const updatedLedger = {
        ...state.contracts_ledger,
        reserveDriver: null,
      }
      try {
        await careerService.updateCareerState(careerId, {
          contracts_ledger: updatedLedger,
        })
      } catch (err) {
        console.warn('Erro ao atualizar contracts_ledger após desvincular reserva:', err)
      }
    }

    // 3. Registrar recibo canônico de desvinculação de piloto reserva
    try {
      const userId = pb.authStore.record?.id || 'anon_user'
      await pb.collection('career_receipts').create<CareerReceiptRecord>({
        career_id: careerId,
        user_id: userId,
        action_type: 'RESERVE_DRIVER_RELEASED',
        idempotency_key: `RELEASE_RES_${careerId}_${Date.now()}`,
        payload: {
          teamId: managedTeamId,
          reason,
          timestamp: new Date().toISOString(),
        },
        status: 'EXECUTED',
      })
    } catch {
      /* intentionally ignored */
    }
  },

  /**
   * Rescisão de contrato com pagamento de multa rescisória (buyout)
   */
  async terminateContract(contractId: string, reason: string = 'MUTUAL_AGREEMENT'): Promise<void> {
    const idempotencyKey = `TERM_${contractId}_${Date.now()}`
    try {
      await pb.send('/backend/v1/market/terminate', {
        method: 'POST',
        body: {
          contract_id: contractId,
          reason,
          idempotency_key: idempotencyKey,
        },
      })
    } catch {
      // Fallback update
      try {
        await pb.collection('driver_contracts').update(contractId, {
          contract_status: 'TERMINATED',
          terminated_at: new Date().toISOString(),
          termination_reason: reason,
        })
      } catch {
        /* intentionally ignored */
      }
    }
  },

  /**
   * Transição anual de mercado: ativa contratos futuros e expira vínculos encerrados
   */
  async processMarketSeasonTransition(
    careerId: string,
    newYear: number,
  ): Promise<{ activated: number; expired: number }> {
    const idempotencyKey = `MARKET_TRANSITION_${careerId}_Y${newYear}`
    try {
      const res = await pb.send<{
        success: boolean
        activated_contracts: number
        expired_contracts: number
      }>('/backend/v1/market/apply-season-transition', {
        method: 'POST',
        body: {
          career_id: careerId,
          target_year: newYear,
          idempotency_key: idempotencyKey,
        },
      })
      return {
        activated: res.activated_contracts,
        expired: res.expired_contracts,
      }
    } catch {
      // Fallback direto
      const contracts = await this.listContracts(careerId)
      let act = 0
      let exp = 0

      for (const c of contracts) {
        if (c.contract_status === 'ACTIVE' && c.end_season < newYear) {
          try {
            await pb.collection('driver_contracts').update(c.id, { contract_status: 'EXPIRED' })
            exp++
          } catch {
            /* intentionally ignored */
          }
        } else if (c.contract_status === 'FUTURE' && c.start_season <= newYear) {
          try {
            await pb.collection('driver_contracts').update(c.id, { contract_status: 'ACTIVE' })
            act++
          } catch {
            /* intentionally ignored */
          }
        }
      }

      return { activated: act, expired: exp }
    }
  },

  /**
   * Simulação de Movimentação do Mercado pela Inteligência Artificial (Equipes IA)
   * Avalia equipes sem contratos vigentes ou com contratos expirando e faz contratações
   * respeitando estritamente o orçamento, solvência (ECON-BALANCE-01-E / ECON-AI-SOLVENCY-01)
   * e teto regulamentar.
   */
  async simulateAiMarketMoves(career: CareerRecord): Promise<
    Array<{
      teamId: string
      driverId: string
      salary: number
      tierId: TeamSalaryTierId
    }>
  > {
    const currentYear = career.current_year || 2026
    const market = await this.getMarketOverview(career.id, currentYear)
    const contracts = await this.listContracts(career.id)
    const moves: Array<{
      teamId: string
      driverId: string
      salary: number
      tierId: TeamSalaryTierId
    }> = []

    const frozenConfigs = career.teams_config_frozen || []
    const aiTeams = frozenConfigs.filter((tc) => tc.teamId !== career.managed_team_id)

    // Obter carteiras e estado de solvência da IA
    const careerState = await careerService.getCareerState(career.id)
    const aiWallets = careerState?.contracts_ledger?.aiWallets || {}

    // Identificar vagas em aberto nas equipes de IA
    for (const ai of aiTeams) {
      const teamContracts = contracts.filter(
        (c) =>
          c.team_id === ai.teamId &&
          (c.contract_status === 'ACTIVE' || c.contract_status === 'FUTURE'),
      )
      const primarySlotsCount = teamContracts.filter(
        (c) => c.role === 'PRIMARY_1' || c.role === 'PRIMARY_2',
      ).length

      // Se a equipe de IA tem vaga titular em aberto
      if (primarySlotsCount < 2) {
        const targetSlot: ContractRole = primarySlotsCount === 0 ? 'PRIMARY_1' : 'PRIMARY_2'
        const wallet = aiWallets[ai.teamId]

        const teamTier = resolveTeamSalaryTier({
          teamId: ai.teamId,
          financialStatus: wallet?.financialStatus,
          underAdministration: wallet?.underAdministration,
        })
        const tierCfg = getTeamSalaryTierConfig(teamTier)

        // Localizar pilotos livres no mercado
        const freeAgents = market.filter((m) => m.marketStatus === 'FREE_AGENT')
        if (freeAgents.length > 0) {
          // Filtrar e classificar pilotos adequados ao status financeiro da IA
          // Equipes em crise ou recuperação evitam salários acima do teto recomendado
          const compatibleCandidates = freeAgents.map((fa) => {
            const expectations = calculateDriverMarketExpectation(fa.driver, targetSlot, {
              teamTierId: teamTier,
              teamFinancialStatus: wallet?.financialStatus,
              teamUnderAdministration: wallet?.underAdministration,
            })
            return {
              fa,
              expectedSalary: expectations.expectedSalary,
              overall: fa.driver.overall,
              isAffordable: expectations.expectedSalary <= tierCfg.maxRecommendedSeatSalary,
            }
          })

          // Se a equipe está em DISTRESSED/RECOVERY/CRISIS, prioriza estritamente os compatíveis
          let viable = compatibleCandidates.filter((c) => c.isAffordable)
          if (viable.length === 0) {
            // Se nenhum atende ao teto estrito, escolhe o mais barato do mercado
            viable = [...compatibleCandidates].sort((a, b) => a.expectedSalary - b.expectedSalary)
          } else {
            // Entre os acessíveis, ordena por overall decrescente
            viable.sort((a, b) => b.overall - a.overall)
          }

          const chosen = viable[0]
          if (chosen) {
            const salary = chosen.expectedSalary
            const duration = teamTier === 'RECOVERY' || teamTier === 'CRISIS' ? 1 : 2

            try {
              await this.signContract({
                careerId: career.id,
                driverId: chosen.fa.driver.id,
                teamId: ai.teamId,
                role: targetSlot,
                startSeason: currentYear,
                durationYears: duration,
                salaryAnnual: salary,
                source: 'AI_TRANSFER',
                idempotencyKey: `AI_SIGN_${career.id}_${ai.teamId}_${chosen.fa.driver.id}_${currentYear}_${Date.now()}`,
              })
              moves.push({
                teamId: ai.teamId,
                driverId: chosen.fa.driver.id,
                salary,
                tierId: teamTier,
              })
            } catch (err) {
              console.warn('Falha na contratação IA', err)
            }
          }
        }
      }
    }

    return moves
  },

  /**
   * LINEUP-REPAIR-01: Reparo estrutural de escalação inconsistente.
   * Restaura o titular original do Carro 1 (Bortoleto), reatribui reserva (Emma)
   * e libera o piloto substituído (Pietro).
   * Idempotente via career_receipts.
   */
  async repairDriverLineup(
    careerId: string,
    teamId: string = 'team_0006',
  ): Promise<{
    success: boolean
    code: string
    message: string
    lineup?: {
      car1: { driverId: string; role: string; name: string }
      car2: { driverId: string; role: string; name: string }
      reserve: { driverId: string; role: string; name: string }
    }
  }> {
    const idempotencyKey = `LINEUP_REPAIR_${careerId}_${teamId}_2026_R7`
    try {
      const res = await pb.send<{
        success: boolean
        code: string
        message: string
        lineup?: {
          car1: { driverId: string; role: string; name: string }
          car2: { driverId: string; role: string; name: string }
          reserve: { driverId: string; role: string; name: string }
        }
      }>('/backend/v1/career/repair-driver-lineup', {
        method: 'POST',
        body: {
          career_id: careerId,
          team_id: teamId,
          idempotency_key: idempotencyKey,
        },
      })
      return res
    } catch (err: unknown) {
      console.error('Falha ao acionar reparo de escalação:', err)
      throw err
    }
  },
}
