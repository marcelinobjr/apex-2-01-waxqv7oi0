/**
 * APEX GP MANAGER 2.0 — FIN-02A
 * Adaptador Isolado de Persistência para Testes de Transição Anual
 *
 * Permite testar o orquestrador canônico `teamManagementService.closeAndTransitionSeason`
 * em ambiente controlado, sem chamadas de rede, sem PocketBase real e sem autenticação.
 * Suporta:
 * - Persistência controlada em memória com integridade referencial e chaves determinísticas
 * - Idempotência estrita por chave canônica
 * - Exportação de snapshot persistido (exportState / toJSON)
 * - Reconstrução de uma NOVA instância a partir do snapshot exportado (fromState / fromJSON)
 * - Injeção simulada de falhas antes ou depois de operações e checkpoints
 * - Contabilização de operações e auditoria de chamadas
 */

import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import type {
  SeasonRecord,
  SeasonEventRecord,
  CarComponentRecord,
  RDProjectRecord,
} from '@/services/teamManagement'
import type { FrozenCalendarSnapshot } from '@/services/calendarService'
import type {
  SeasonTransitionPersistenceAdapter,
  TransitionFinancialOperationParams,
  TransitionFinancialOperationResult,
} from '@/services/seasonTransitionAdapter'

/**
 * Snapshot serializável do estado persistido
 */
export interface IsolatedPersistenceSnapshot {
  version: 1
  exportedAt: string
  userId: string
  careers: Record<string, CareerRecord>
  careerStates: Record<string, CareerStateRecord>
  seasons: Record<string, SeasonRecord>
  seasonEvents: Record<string, SeasonEventRecord>
  carComponents: Record<string, CarComponentRecord>
  rdProjects: Record<string, RDProjectRecord>
  receipts: Record<string, CareerReceiptRecord>
  /**
   * Política de proteção de caixa (opcional)
   */
  cashProtectionPolicy?: import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
  /**
   * Índice de chaves idempotentes para verificação rápida
   */
  idempotencyIndex: Record<string, string> // idempotencyKey -> receiptId
}

/**
 * Configuração de injeção de falhas controlada para testes
 */
export interface IsolatedFailureInjectionConfig {
  /**
   * Falhar imediatamente ao atingir determinado checkpoint
   */
  failAtCheckpoint?: 'CHECKPOINT_A' | 'CHECKPOINT_B' | 'CHECKPOINT_C'
  /**
   * Mensagem do erro disparado no checkpoint
   */
  checkpointErrorMessage?: string
  /**
   * Falhar antes de criar recibo
   */
  failBeforeReceiptCreate?: boolean
  /**
   * Falhar antes de atualizar career_state
   */
  failBeforeCareerStateUpdate?: boolean
  /**
   * Falhar antes de atualizar season
   */
  failBeforeSeasonUpdate?: boolean
  /**
   * Falhar durante operação financeira
   */
  failOnFinancialOperation?: boolean
  /**
   * Falhar em checkpoint de liquidação de dívida
   */
  failAtDebtLiquidationCheckpoint?:
    | 'BEFORE_PAYMENT_OPERATION'
    | 'AFTER_PAYMENT_OPERATION_BEFORE_OBLIGATION_UPDATE'
    | 'AFTER_OBLIGATION_UPDATE_BEFORE_PERSIST'
    | 'AFTER_PERSIST'
}

/**
 * Estatísticas e métricas de execução do adaptador isolado
 */
export interface IsolatedAdapterMetrics {
  receiptsCreated: number
  receiptLookups: number
  seasonsUpdated: number
  carComponentsCreated: number
  carComponentsUpdated: number
  careerStatesUpdated: number
  careersUpdated: number
  financialOperationsExecuted: number
  idempotentReplays: number
  checkpointsHit: Array<'CHECKPOINT_A' | 'CHECKPOINT_B' | 'CHECKPOINT_C'>
}

export class IsolatedSeasonTransitionAdapter implements SeasonTransitionPersistenceAdapter {
  private userId: string
  private careers: Map<string, CareerRecord> = new Map()
  private careerStates: Map<string, CareerStateRecord> = new Map()
  private seasons: Map<string, SeasonRecord> = new Map()
  private seasonEvents: Map<string, SeasonEventRecord> = new Map()
  private carComponents: Map<string, CarComponentRecord> = new Map()
  private rdProjects: Map<string, RDProjectRecord> = new Map()
  private receipts: Map<string, CareerReceiptRecord> = new Map()
  private idempotencyMap: Map<string, string> = new Map() // key -> receipt.id

  public failureConfig: IsolatedFailureInjectionConfig = {}
  public metrics: IsolatedAdapterMetrics = {
    receiptsCreated: 0,
    receiptLookups: 0,
    seasonsUpdated: 0,
    carComponentsCreated: 0,
    carComponentsUpdated: 0,
    careerStatesUpdated: 0,
    careersUpdated: 0,
    financialOperationsExecuted: 0,
    idempotentReplays: 0,
    checkpointsHit: [],
  }

  // Permite mockar resolução de calendário se desejado
  public mockNextCalendar?: FrozenCalendarSnapshot

  // Permite mockar transição de mercado se desejado
  public mockMarketTransitionResult: { activated: number; expired: number } = {
    activated: 0,
    expired: 0,
  }

  /**
   * Política de proteção de caixa canônica para liquidação e cálculos financeiros
   */
  public cashProtectionPolicy?: import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy

  getCashProtectionPolicy():
    | import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
    | undefined {
    return this.cashProtectionPolicy ? structuredClone(this.cashProtectionPolicy) : undefined
  }

  setCashProtectionPolicy(
    policy?: import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy,
  ): void {
    this.cashProtectionPolicy = policy ? structuredClone(policy) : undefined
  }

  constructor(userId = 'usr_isolated_test_runner') {
    this.userId = userId
  }

  getUserId(): string {
    return this.userId
  }

  setUserId(id: string): void {
    this.userId = id
  }

  // -------------------------------------------------------------
  // População inicial e Fixtures para testes
  // -------------------------------------------------------------

  seedCareer(career: CareerRecord): void {
    this.careers.set(career.id, structuredClone(career))
  }

  seedCareerState(state: CareerStateRecord): void {
    this.careerStates.set(state.id, structuredClone(state))
    // Também indexa por career_id se id != career_id
    if (state.career_id) {
      this.careerStates.set(`career_${state.career_id}`, structuredClone(state))
    }
  }

  seedSeason(season: SeasonRecord): void {
    this.seasons.set(season.id, structuredClone(season))
  }

  seedSeasonEvent(event: SeasonEventRecord): void {
    this.seasonEvents.set(event.id, structuredClone(event))
  }

  seedCarComponent(component: CarComponentRecord): void {
    this.carComponents.set(component.id, structuredClone(component))
  }

  seedRDProject(project: RDProjectRecord): void {
    this.rdProjects.set(project.id, structuredClone(project))
  }

  seedReceipt(receipt: CareerReceiptRecord): void {
    const clone = structuredClone(receipt)
    this.receipts.set(clone.id, clone)
    if (clone.idempotency_key) {
      this.idempotencyMap.set(clone.idempotency_key, clone.id)
    }
  }

  // -------------------------------------------------------------
  // Exportação e Reconstrução de Nova Instância (Snapshot)
  // -------------------------------------------------------------

  /**
   * Exporta o estado persistido completo como objeto serializável
   */
  exportState(): IsolatedPersistenceSnapshot {
    const objToMap = <T>(map: Map<string, T>): Record<string, T> => {
      const res: Record<string, T> = {}
      for (const [k, v] of map.entries()) {
        res[k] = structuredClone(v)
      }
      return res
    }

    const idempotencyRecord: Record<string, string> = {}
    for (const [k, v] of this.idempotencyMap.entries()) {
      idempotencyRecord[k] = v
    }

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      userId: this.userId,
      careers: objToMap(this.careers),
      careerStates: objToMap(this.careerStates),
      seasons: objToMap(this.seasons),
      seasonEvents: objToMap(this.seasonEvents),
      carComponents: objToMap(this.carComponents),
      rdProjects: objToMap(this.rdProjects),
      receipts: objToMap(this.receipts),
      cashProtectionPolicy: this.cashProtectionPolicy
        ? structuredClone(this.cashProtectionPolicy)
        : undefined,
      idempotencyIndex: idempotencyRecord,
    }
  }

  /**
   * Serializa o estado persistido como string JSON
   */
  toJSON(): string {
    return JSON.stringify(this.exportState())
  }

  /**
   * Reconstitui uma NOVA instância do adaptador a partir de um snapshot exportado
   */
  static fromState(snapshot: IsolatedPersistenceSnapshot): IsolatedSeasonTransitionAdapter {
    const adapter = new IsolatedSeasonTransitionAdapter(snapshot.userId)

    for (const [k, v] of Object.entries(snapshot.careers)) {
      adapter.careers.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.careerStates)) {
      adapter.careerStates.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.seasons)) {
      adapter.seasons.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.seasonEvents)) {
      adapter.seasonEvents.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.carComponents)) {
      adapter.carComponents.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.rdProjects)) {
      adapter.rdProjects.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.receipts)) {
      adapter.receipts.set(k, structuredClone(v))
    }
    for (const [k, v] of Object.entries(snapshot.idempotencyIndex)) {
      adapter.idempotencyMap.set(k, v)
    }

    if (snapshot.cashProtectionPolicy) {
      adapter.cashProtectionPolicy = structuredClone(snapshot.cashProtectionPolicy)
    }

    return adapter
  }

  /**
   * Reconstitui uma NOVA instância a partir de string JSON
   */
  static fromJSON(rawJson: string): IsolatedSeasonTransitionAdapter {
    const parsed = JSON.parse(rawJson) as IsolatedPersistenceSnapshot
    return IsolatedSeasonTransitionAdapter.fromState(parsed)
  }

  // -------------------------------------------------------------
  // Implementação de SeasonTransitionPersistenceAdapter
  // -------------------------------------------------------------

  async findReceiptByIdempotencyKey(idempotencyKey: string): Promise<CareerReceiptRecord | null> {
    this.metrics.receiptLookups++
    const receiptId = this.idempotencyMap.get(idempotencyKey)
    if (!receiptId) return null
    const receipt = this.receipts.get(receiptId)
    return receipt ? structuredClone(receipt) : null
  }

  async createReceipt(receipt: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<CareerReceiptRecord> {
    if (this.failureConfig.failBeforeReceiptCreate) {
      throw new Error('SimulatedFailure: Falha simulada antes da gravação do recibo')
    }

    // Se já existe um recibo com a mesma idempotency_key, retorna o existente sem duplicar
    const existingId = this.idempotencyMap.get(receipt.idempotency_key)
    if (existingId) {
      const existing = this.receipts.get(existingId)
      if (existing) {
        this.metrics.idempotentReplays++
        return structuredClone(existing)
      }
    }

    const id = `rcpt_${receipt.idempotency_key.replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 48)}`
    const nowIso = new Date().toISOString()
    const record: CareerReceiptRecord = {
      id,
      career_id: receipt.career_id,
      user_id: receipt.user_id,
      action_type: receipt.action_type,
      idempotency_key: receipt.idempotency_key,
      payload: structuredClone(receipt.payload),
      status: receipt.status,
      created: nowIso,
      updated: nowIso,
    }

    this.receipts.set(id, record)
    this.idempotencyMap.set(receipt.idempotency_key, id)
    this.metrics.receiptsCreated++

    return structuredClone(record)
  }

  async updateSeason(seasonId: string, changes: Partial<SeasonRecord>): Promise<SeasonRecord> {
    if (this.failureConfig.failBeforeSeasonUpdate) {
      throw new Error('SimulatedFailure: Falha simulada antes da atualização da temporada')
    }

    const current = this.seasons.get(seasonId)
    if (!current) {
      // Se não existir, cria a base com os dados mínimos
      const created: SeasonRecord = {
        id: seasonId,
        career_id: '',
        user_id: this.userId,
        year: 2026,
        status: 'IN_PROGRESS',
        current_round: 1,
        total_rounds: 24,
        drivers_standings: [],
        constructors_standings: [],
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
        ...changes,
      }
      this.seasons.set(seasonId, created)
      this.metrics.seasonsUpdated++
      return structuredClone(created)
    }

    const updated: SeasonRecord = {
      ...current,
      ...changes,
      updated: new Date().toISOString(),
    }
    this.seasons.set(seasonId, updated)
    this.metrics.seasonsUpdated++
    return structuredClone(updated)
  }

  async listCarComponents(careerId: string, seasonYear: number): Promise<CarComponentRecord[]> {
    const list: CarComponentRecord[] = []
    for (const comp of this.carComponents.values()) {
      if (comp.career_id === careerId && comp.season_year === seasonYear) {
        list.push(structuredClone(comp))
      }
    }
    return list
  }

  async updateCarComponent(
    componentId: string,
    changes: Partial<CarComponentRecord>,
  ): Promise<CarComponentRecord> {
    const current = this.carComponents.get(componentId)
    if (!current) {
      throw new Error(`Componente ${componentId} não encontrado no adaptador isolado`)
    }

    const updated: CarComponentRecord = {
      ...current,
      ...changes,
      updated: new Date().toISOString(),
    }
    this.carComponents.set(componentId, updated)
    this.metrics.carComponentsUpdated++
    return structuredClone(updated)
  }

  async createCarComponent(
    component: Partial<CarComponentRecord> & {
      career_id: string
      user_id: string
      team_id: string
      component_type: CarComponentRecord['component_type']
      component_name: string
      level: number
      condition_pct: number
      physical_serial: string
      season_year: number
    },
  ): Promise<CarComponentRecord> {
    const id = component.id || `comp_${component.physical_serial.replace(/[^a-zA-Z0-9_]/g, '_')}`
    const nowIso = new Date().toISOString()

    const fullRecord: CarComponentRecord = {
      id,
      career_id: component.career_id,
      user_id: component.user_id,
      team_id: component.team_id,
      car_index: component.car_index ?? 1,
      component_type: component.component_type,
      component_name: component.component_name,
      level: component.level,
      condition_pct: component.condition_pct,
      physical_serial: component.physical_serial,
      season_year: component.season_year,
      driver_id: component.driver_id ?? '',
      manufacturer_id: component.manufacturer_id ?? component.team_id,
      status: component.status ?? 'ACTIVE_INSTALLED',
      mileage_km: component.mileage_km ?? 0,
      penalty_incurred: component.penalty_incurred ?? false,
      is_installed: component.is_installed ?? true,
      usage_history: structuredClone(component.usage_history ?? []),
      installation_history: structuredClone(component.installation_history ?? []),
      engine_unit_number: component.engine_unit_number,
      created: component.created ?? nowIso,
      updated: component.updated ?? nowIso,
    }

    this.carComponents.set(id, fullRecord)
    this.metrics.carComponentsCreated++
    return structuredClone(fullRecord)
  }

  async listCompletedRDProjects(careerId: string): Promise<RDProjectRecord[]> {
    const list: RDProjectRecord[] = []
    for (const p of this.rdProjects.values()) {
      if (p.career_id === careerId && p.status === 'COMPLETED') {
        list.push(structuredClone(p))
      }
    }
    return list
  }

  async updateCareer(careerId: string, changes: Partial<CareerRecord>): Promise<CareerRecord> {
    const current = this.careers.get(careerId)
    if (!current) {
      throw new Error(`Carreira ${careerId} não encontrada no adaptador isolado`)
    }

    const updated: CareerRecord = {
      ...current,
      ...changes,
      updated: new Date().toISOString(),
    }
    this.careers.set(careerId, updated)
    this.metrics.careersUpdated++
    return structuredClone(updated)
  }

  async listSeasonEvents(seasonId: string): Promise<SeasonEventRecord[]> {
    const list: SeasonEventRecord[] = []
    for (const ev of this.seasonEvents.values()) {
      if (ev.season_id === seasonId) {
        list.push(structuredClone(ev))
      }
    }
    return list.sort((a, b) => (a.round || 0) - (b.round || 0))
  }

  async getCareerState(careerId: string): Promise<CareerStateRecord | null> {
    // Busca por career_id ou id direto
    for (const state of this.careerStates.values()) {
      if (state.career_id === careerId || state.id === careerId) {
        if (state.contracts_ledger?.generatedRookies) {
          const { registerProceduralDrivers } = await import('@/services/rookieRegistry')
          registerProceduralDrivers(state.contracts_ledger.generatedRookies)
        }
        return structuredClone(state)
      }
    }
    return null
  }

  async updateCareerState(
    careerStateId: string,
    changes: Partial<CareerStateRecord>,
  ): Promise<CareerStateRecord> {
    if (this.failureConfig.failBeforeCareerStateUpdate) {
      throw new Error('SimulatedFailure: Falha simulada antes da atualização do career_state')
    }

    let current = this.careerStates.get(careerStateId)
    if (!current) {
      // Procura por career_id
      for (const st of this.careerStates.values()) {
        if (st.career_id === careerStateId) {
          current = st
          break
        }
      }
    }

    if (!current) {
      // Cria estado padrão em memória se não existir
      const nowIso = new Date().toISOString()
      const created: CareerStateRecord = {
        id: careerStateId,
        career_id: careerStateId.replace('state_', ''),
        user_id: this.userId,
        cash_balance: 100_000_000,
        cost_cap_budget: 135_000_000,
        cost_cap_spent: 0,
        reserved_cash: 0,
        reserved_cost_cap: 0,
        team_morale: 75,
        sponsor_income_annual: 60_000_000,
        contracts_ledger: {
          driver1: { driverId: 'd1', salaryAnnual: 10_000_000, durationYears: 1 },
          driver2: { driverId: 'd2', salaryAnnual: 5_000_000, durationYears: 1 },
          engineSupplier: { engineId: 'e1', costAnnual: 15_000_000, durationYears: 1 },
          debts: [],
        },
        facilities_state: {},
        created: nowIso,
        updated: nowIso,
        ...changes,
      }
      this.careerStates.set(careerStateId, created)
      this.metrics.careerStatesUpdated++
      return structuredClone(created)
    }

    const updated: CareerStateRecord = {
      ...current,
      ...changes,
      updated: new Date().toISOString(),
    }
    this.careerStates.set(current.id, updated)
    if (current.career_id) {
      this.careerStates.set(`career_${current.career_id}`, updated)
    }
    this.metrics.careerStatesUpdated++
    return structuredClone(updated)
  }

  /**
   * Fila de serialização atômica em memória para operações financeiras no adaptador isolado
   * Garante atomicidade e isolamento de transação similar ao runInTransaction do PocketBase
   */
  private financialTxMutex: Promise<void> = Promise.resolve()

  async executeFinancialOperation(
    params: TransitionFinancialOperationParams,
  ): Promise<TransitionFinancialOperationResult> {
    if (this.failureConfig.failOnFinancialOperation) {
      throw new Error('SimulatedFailure: Falha simulada durante operação financeira')
    }

    // Encapsula em mutex atômico garantindo isolamento ACID de transação
    let releaseMutex: () => void = () => {}
    const waitPromise = new Promise<void>((resolve) => {
      releaseMutex = resolve
    })
    const prevTx = this.financialTxMutex
    this.financialTxMutex = (async () => {
      await prevTx
      await waitPromise
    })()

    await prevTx

    try {
      this.metrics.financialOperationsExecuted++

      // 1. Idempotência
      const existingReceiptId = this.idempotencyMap.get(params.idempotencyKey)
      if (existingReceiptId) {
        const existingReceipt = this.receipts.get(existingReceiptId)
        const existingState =
          (await this.getCareerState(params.careerId)) ||
          (await this.updateCareerState(params.careerId, {}))
        if (existingReceipt) {
          this.metrics.idempotentReplays++
          return {
            state: existingState,
            receipt: structuredClone(existingReceipt),
            idempotentReplayed: true,
          }
        }
      }

      // 2. Consulta estado
      let state = await this.getCareerState(params.careerId)
      if (!state) {
        state = await this.updateCareerState(params.careerId, {})
      }

      const cost = params.cost || 0
      const income = params.income || 0

      // Verificação de caixa insuficiente (INV-05)
      if (cost > state.cash_balance) {
        throw new Error(`INV-05: Saldo de caixa insuficiente (${state.cash_balance} < ${cost})`)
      }

      const newCash = state.cash_balance - cost + income
      const newCapSpent =
        params.countsAgainstCostCap !== false ? state.cost_cap_spent + cost : state.cost_cap_spent

      state = await this.updateCareerState(state.id, {
        cash_balance: newCash,
        cost_cap_spent: newCapSpent,
      })

      const receipt = await this.createReceipt({
        career_id: params.careerId,
        user_id: this.userId,
        action_type: params.actionType,
        idempotency_key: params.idempotencyKey,
        payload: {
          cost,
          income,
          newCash,
          countsAgainstCostCap: params.countsAgainstCostCap,
          description: params.description,
          metadata: params.metadata,
        },
        status: 'EXECUTED',
      })

      return {
        state,
        receipt,
        idempotentReplayed: false,
      }
    } finally {
      releaseMutex()
    }
  }

  async processMarketTransition(
    _careerId: string,
    _nextYear: number,
    _career: CareerRecord,
  ): Promise<{ activated: number; expired: number }> {
    return structuredClone(this.mockMarketTransitionResult)
  }

  async resolveNextCalendarFrozen(
    _nextYear: number,
    _universeType: string,
  ): Promise<FrozenCalendarSnapshot | undefined> {
    return this.mockNextCalendar ? structuredClone(this.mockNextCalendar) : undefined
  }

  async onCheckpoint(
    checkpointName: 'CHECKPOINT_A' | 'CHECKPOINT_B' | 'CHECKPOINT_C',
    _context: Record<string, unknown>,
  ): Promise<void> {
    this.metrics.checkpointsHit.push(checkpointName)
    if (this.failureConfig.failAtCheckpoint === checkpointName) {
      const msg =
        this.failureConfig.checkpointErrorMessage ||
        `SimulatedCrash: Interrupção controlada no ponto ${checkpointName}`
      throw new Error(msg)
    }
  }

  async onDebtPaymentCheckpoint(
    point:
      | 'BEFORE_PAYMENT_OPERATION'
      | 'AFTER_PAYMENT_OPERATION_BEFORE_OBLIGATION_UPDATE'
      | 'AFTER_OBLIGATION_UPDATE_BEFORE_PERSIST'
      | 'AFTER_PERSIST',
    _context: Record<string, unknown>,
  ): Promise<void> {
    if (this.failureConfig.failAtDebtLiquidationCheckpoint === point) {
      const msg =
        this.failureConfig.checkpointErrorMessage ||
        `SimulatedCrash: Interrupção controlada na fronteira de liquidação ${point}`
      throw new Error(msg)
    }
  }

  /**
   * Barreira de concorrência controlada para forçar interleavings reais entre chamadas assíncronas concorrentes
   */
  public concurrencyBarrierHook?: (
    point:
      | 'BEFORE_PAYMENT_OPERATION'
      | 'AFTER_PAYMENT_OPERATION_BEFORE_OBLIGATION_UPDATE'
      | 'AFTER_OBLIGATION_UPDATE_BEFORE_PERSIST'
      | 'AFTER_PERSIST',
    context: Record<string, unknown>,
  ) => Promise<void> | void

  async onConcurrencyBarrier(
    point:
      | 'BEFORE_PAYMENT_OPERATION'
      | 'AFTER_PAYMENT_OPERATION_BEFORE_OBLIGATION_UPDATE'
      | 'AFTER_OBLIGATION_UPDATE_BEFORE_PERSIST'
      | 'AFTER_PERSIST',
    context: Record<string, unknown>,
  ): Promise<void> {
    if (this.concurrencyBarrierHook) {
      await this.concurrencyBarrierHook(point, context)
    }
  }

  // -------------------------------------------------------------
  // Helpers de consulta para asserções de teste
  // -------------------------------------------------------------

  getAllReceipts(): CareerReceiptRecord[] {
    return Array.from(this.receipts.values()).map((r) => structuredClone(r))
  }

  getAllCarComponents(): CarComponentRecord[] {
    return Array.from(this.carComponents.values()).map((c) => structuredClone(c))
  }

  getCareer(careerId: string): CareerRecord | null {
    const c = this.careers.get(careerId)
    return c ? structuredClone(c) : null
  }

  getSeason(seasonId: string): SeasonRecord | null {
    const s = this.seasons.get(seasonId)
    return s ? structuredClone(s) : null
  }
}
