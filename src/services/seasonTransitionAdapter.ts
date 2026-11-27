/**
 * APEX GP MANAGER 2.0 — FIN-02A
 * Adaptador de Persistência e Transição Anual de Temporada
 *
 * Contrato de persistência para isolar e permitir testes do orquestrador canônico
 * `teamManagementService.closeAndTransitionSeason` em ambiente isolado,
 * sem autenticação de jogador real e sem modificar dados de produção.
 */

import pb from '@/lib/pocketbase/client'
// RATE-LIMIT-BATCH-01: retentativa transitória (429/5xx) com recuo para os lotes
// de car_components da transição anual — o 429 nunca mais propaga cru.
// BATCH-REJECT-FALLBACK-01: o backend PocketBase desta instalação recusa POST
// /api/batch com 400 "Batch requests are not allowed". Quando isso acontece, o
// lote cai AUTOMATICAMENTE no caminho individual sequencial (concorrência 1,
// cada operação sob comRetry) sem propagar o erro para a UI.
import { comRetry, statusDoErro } from '@/lib/pbRetry'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
// P0-IDEMPOTENCIA-RECEIPTS-01: criação de recibo com resolução de conflito de
// chave única (replay idempotente) — 400 legítimo nunca é convertido em sucesso.
import { criarReciboIdempotente } from '@/services/careerReceiptIdempotency'
import type {
  SeasonRecord,
  SeasonEventRecord,
  CarComponentRecord,
  RDProjectRecord,
} from '@/services/teamManagement'
import type { FrozenCalendarSnapshot } from '@/services/calendarService'

/**
 * Entidades e coleções persistidas no fluxo canônico de transição anual
 */
export type SeasonTransitionCollectionName =
  | 'career_receipts'
  | 'seasons'
  | 'car_components'
  | 'careers'
  | 'career_state'
  | 'rd_projects'
  | 'season_events'

/**
 * Parâmetros de operação financeira para o adaptador de transição
 */
export interface TransitionFinancialOperationParams {
  careerId: string
  idempotencyKey: string
  actionType: string
  cost?: number
  income?: number
  countsAgainstCostCap?: boolean
  description?: string
  metadata?: Record<string, unknown>
}

/**
 * Resultado de operação financeira executada pelo adaptador
 */
export interface TransitionFinancialOperationResult {
  state: CareerStateRecord
  receipt: CareerReceiptRecord
  idempotentReplayed: boolean
}

/**
 * Payload de criação de componente usado pelos lotes (RATE-LIMIT-BATCH-01).
 * Estruturalmente idêntico ao parâmetro de `createCarComponent`.
 */
export type SeasonTransitionComponentCreate = Partial<CarComponentRecord> & {
  career_id: string
  user_id: string
  team_id: string
  component_type: CarComponentRecord['component_type']
  component_name: string
  level: number
  condition_pct: number
  physical_serial: string
  season_year: number
}

/**
 * Interface tipada para as operações de persistência efetivamente utilizadas
 * pelo orquestrador `closeAndTransitionSeason`.
 *
 * Preserva chaves canônicas, idempotência e assinaturas existentes.
 */
export interface SeasonTransitionPersistenceAdapter {
  /**
   * Obtém o ID do usuário atuando na operação (ou identificador simulado em testes)
   */
  getUserId(): string

  /**
   * Consulta recibos canônicos pelo filtro idempotente
   */
  findReceiptByIdempotencyKey(idempotencyKey: string): Promise<CareerReceiptRecord | null>

  /**
   * Cria um novo recibo canônico imutável
   */
  createReceipt(receipt: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<CareerReceiptRecord>

  /**
   * Atualiza a temporada (ex: marcar status = 'COMPLETED')
   */
  updateSeason(seasonId: string, changes: Partial<SeasonRecord>): Promise<SeasonRecord>

  /**
   * Lista componentes do carro por carreira e ano da temporada
   */
  listCarComponents(careerId: string, seasonYear: number): Promise<CarComponentRecord[]>

  /**
   * Atualiza um componente de carro existente (ex: arquivar como RETIRED)
   */
  updateCarComponent(
    componentId: string,
    changes: Partial<CarComponentRecord>,
  ): Promise<CarComponentRecord>

  /**
   * Cria um novo componente físico de carro para o novo ano
   */
  createCarComponent(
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
  ): Promise<CarComponentRecord>

  /**
   * RATE-LIMIT-BATCH-01: atualiza vários componentes em UMA única chamada de rede
   * (POST /api/batch transacional) em vez de dezenas de PATCHs individuais em rajada,
   * que derrubavam a transição anual com 429 Too Many Requests.
   * Opcional: adaptadores sem lote fazem o orquestrador cair no laço individual.
   */
  updateCarComponentsBatch?(
    updates: Array<{ componentId: string; changes: Partial<CarComponentRecord> }>,
  ): Promise<CarComponentRecord[]>

  /**
   * RATE-LIMIT-BATCH-01: cria vários componentes em UMA única chamada de rede
   * (POST /api/batch transacional). Opcional: adaptadores sem lote fazem o
   * orquestrador cair no laço individual.
   */
  createCarComponentsBatch?(
    items: Array<SeasonTransitionComponentCreate>,
  ): Promise<CarComponentRecord[]>

  /**
   * Lista projetos de P&D concluídos da carreira
   */
  listCompletedRDProjects(careerId: string): Promise<RDProjectRecord[]>

  /**
   * Atualiza o registro principal da carreira (current_year, calendar_frozen, etc.)
   */
  updateCareer(careerId: string, changes: Partial<CareerRecord>): Promise<CareerRecord>

  /**
   * Obtém os eventos da temporada encerrada ordenados por etapa
   */
  listSeasonEvents(seasonId: string): Promise<SeasonEventRecord[]>

  /**
   * Obtém o estado financeiro e de contratos da carreira
   */
  getCareerState(careerId: string): Promise<CareerStateRecord | null>

  /**
   * Atualiza campos específicos do career_state (ex: cost_cap_spent, reserved_cash, contracts_ledger)
   */
  updateCareerState(
    careerStateId: string,
    changes: Partial<CareerStateRecord>,
  ): Promise<CareerStateRecord>

  /**
   * Executa operação financeira canônica com garantia de idempotência
   */
  executeFinancialOperation(
    params: TransitionFinancialOperationParams,
  ): Promise<TransitionFinancialOperationResult>

  /**
   * Hook de mercado de pilotos (padrão chama driverMarketService; teste pode isolar ou no-op)
   */
  processMarketTransition?(
    careerId: string,
    nextYear: number,
    career: CareerRecord,
  ): Promise<{ activated: number; expired: number }>

  /**
   * Hook de calendário (padrão busca do officialCalendarService; teste pode isolar)
   */
  resolveNextCalendarFrozen?(
    nextYear: number,
    universeType: string,
  ): Promise<FrozenCalendarSnapshot | undefined>

  /**
   * Política de proteção de caixa para cálculo canônico de disponibilidade financeira (opcional)
   */
  cashProtectionPolicy?: import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
  getCashProtectionPolicy?():
    | import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
    | undefined

  /**
   * Notificação de checkpoints de fluxo para observabilidade ou injeção de falhas controlada
   */
  onCheckpoint?(
    checkpointName: 'CHECKPOINT_A' | 'CHECKPOINT_B' | 'CHECKPOINT_C',
    context: Record<string, unknown>,
  ): Promise<void> | void
}

/**
 * Adaptador de Produção: utiliza as coleções e serviços reais do PocketBase
 * Mantém 100% de paridade com o comportamento de produção existente.
 */
export class PocketBaseSeasonTransitionAdapter implements SeasonTransitionPersistenceAdapter {
  getUserId(): string {
    const userId = pb.authStore.record?.id
    if (!userId) {
      throw new Error('Não autenticado')
    }
    return userId
  }

  async findReceiptByIdempotencyKey(idempotencyKey: string): Promise<CareerReceiptRecord | null> {
    const receipts = await pb.collection('career_receipts').getFullList<CareerReceiptRecord>({
      filter: `idempotency_key = "${idempotencyKey}"`,
    })
    return receipts[0] || null
  }

  async createReceipt(receipt: {
    career_id: string
    user_id: string
    action_type: string
    idempotency_key: string
    payload: Record<string, unknown>
    status: 'EXECUTED' | 'REVERTED'
  }): Promise<CareerReceiptRecord> {
    // P0-IDEMPOTENCIA-RECEIPTS-01: mesmo contrato de createReceipt, agora com
    // resolução canônica de conflito de idempotency_key (replay) em vez de
    // create cru, que estourava 400 determinístico em re-execução.
    const { receipt: gravado } = await criarReciboIdempotente(receipt)
    return gravado
  }

  async updateSeason(seasonId: string, changes: Partial<SeasonRecord>): Promise<SeasonRecord> {
    return await pb.collection('seasons').update<SeasonRecord>(seasonId, changes)
  }

  async listCarComponents(careerId: string, seasonYear: number): Promise<CarComponentRecord[]> {
    return await pb.collection('car_components').getFullList<CarComponentRecord>({
      filter: `career_id = "${careerId}" && season_year = ${seasonYear}`,
    })
  }

  async updateCarComponent(
    componentId: string,
    changes: Partial<CarComponentRecord>,
  ): Promise<CarComponentRecord> {
    return await pb.collection('car_components').update<CarComponentRecord>(componentId, changes)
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
    return await pb.collection('car_components').create<CarComponentRecord>(component)
  }

  /**
   * RATE-LIMIT-BATCH-01: cria vários componentes em UMA única chamada de rede
   * (POST /api/batch transacional) em vez de dezenas de POSTs individuais em rajada.
   */
  async createCarComponentsBatch(
    items: Array<SeasonTransitionComponentCreate>,
  ): Promise<CarComponentRecord[]> {
    return await enviarLoteCarComponents('create', items, (item) => item)
  }

  /**
   * RATE-LIMIT-BATCH-01: atualiza vários componentes em UMA única chamada de rede
   * (POST /api/batch transacional) em vez de dezenas de PATCHs individuais em rajada,
   * que derrubavam a transição anual com 429 Too Many Requests.
   */
  async updateCarComponentsBatch(
    updates: Array<{ componentId: string; changes: Partial<CarComponentRecord> }>,
  ): Promise<CarComponentRecord[]> {
    return await enviarLoteCarComponents(
      'update',
      updates,
      (u) => u.changes,
      (u) => u.componentId,
    )
  }

  async listCompletedRDProjects(careerId: string): Promise<RDProjectRecord[]> {
    return await pb.collection('rd_projects').getFullList<RDProjectRecord>({
      filter: `career_id = "${careerId}" && status = "COMPLETED"`,
    })
  }

  async updateCareer(careerId: string, changes: Partial<CareerRecord>): Promise<CareerRecord> {
    return await pb.collection('careers').update<CareerRecord>(careerId, changes)
  }

  async listSeasonEvents(seasonId: string): Promise<SeasonEventRecord[]> {
    return await pb.collection('season_events').getFullList<SeasonEventRecord>({
      filter: `season_id = "${seasonId}"`,
      sort: 'round',
    })
  }

  async getCareerState(careerId: string): Promise<CareerStateRecord | null> {
    const { careerService } = await import('@/services/career')
    return await careerService.getCareerState(careerId)
  }

  async updateCareerState(
    careerStateId: string,
    changes: Partial<CareerStateRecord>,
  ): Promise<CareerStateRecord> {
    return await pb.collection('career_state').update<CareerStateRecord>(careerStateId, changes)
  }

  async executeFinancialOperation(
    params: TransitionFinancialOperationParams,
  ): Promise<TransitionFinancialOperationResult> {
    const { careerService } = await import('@/services/career')
    const res = await careerService.executeFinancialOperation({
      careerId: params.careerId,
      idempotencyKey: params.idempotencyKey,
      actionType: params.actionType,
      cost: params.cost,
      income: params.income,
      countsAgainstCostCap: params.countsAgainstCostCap,
      description: params.description,
      metadata: params.metadata,
    })
    return {
      state: res.state,
      receipt: res.receipt,
      idempotentReplayed: res.idempotentReplayed,
    }
  }

  async processMarketTransition(
    careerId: string,
    nextYear: number,
    career: CareerRecord,
  ): Promise<{ activated: number; expired: number }> {
    const { driverMarketService } = await import('@/services/driverMarketService')
    const result = await driverMarketService.processMarketSeasonTransition(careerId, nextYear)
    await driverMarketService.simulateAiMarketMoves(career)
    return result
  }

  async resolveNextCalendarFrozen(
    nextYear: number,
    universeType: string,
  ): Promise<FrozenCalendarSnapshot | undefined> {
    const { officialCalendarService } = await import('@/services/calendarService')
    const nextApprovedCal = await officialCalendarService.getPublishedCalendar(
      nextYear,
      universeType,
    )
    if (nextApprovedCal) {
      return officialCalendarService.createFrozenSnapshot(nextApprovedCal)
    }
    return undefined
  }

  onCheckpoint(
    _checkpointName: 'CHECKPOINT_A' | 'CHECKPOINT_B' | 'CHECKPOINT_C',
    _context: Record<string, unknown>,
  ): void {
    // No-op em produção
  }

  cashProtectionPolicy?: import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
  getCashProtectionPolicy?():
    | import('./rookieQuotaDebtLiquidationService').CashProtectionPolicy
    | undefined {
    return this.cashProtectionPolicy
  }
}

// ---------------------------------------------------------------------------
// RATE-LIMIT-BATCH-01: lote transacional de car_components
// ---------------------------------------------------------------------------

const TAMANHO_MAXIMO_LOTE = 50

/**
 * Envia criações/atualizações de car_components em lotes via POST /api/batch
 * (transacional no PocketBase), com retentativa transitória (429/5xx) via
 * comRetry. Um lote de ~24 componentes vira 1 requisição em vez de ~24 PATCHs
 * individuais a cada ~0,2s — a rajada que derrubava a transição com 429.
 */
async function enviarLoteCarComponents<T>(
  acao: 'create' | 'update',
  itens: T[],
  corpo: (item: T) => Record<string, unknown>,
  idDe?: (item: T) => string,
): Promise<CarComponentRecord[]> {
  if (itens.length === 0) return []

  const resultados: CarComponentRecord[] = []
  for (let inicio = 0; inicio < itens.length; inicio += TAMANHO_MAXIMO_LOTE) {
    const fatia = itens.slice(inicio, inicio + TAMANHO_MAXIMO_LOTE)
    // O batch devolve Array<BatchRequestResult> ({ status, body }): o registro
    // criado/atualizado está em `body`. Mapear o resultado para a forma esperada
    // em vez de converter o array inteiro (TS2352: a conversão direta de
    // BatchRequestResult[] para CarComponentRecord[] não é válida).
    let respostas: Array<{ status: number; body?: unknown }>
    try {
      respostas = await comRetry(async () => {
        const batch = pb.createBatch()
        for (const item of fatia) {
          if (acao === 'update') {
            const id = idDe!(item)
            batch.collection('car_components').update(id, corpo(item))
          } else {
            batch.collection('car_components').create(corpo(item))
          }
        }
        return await batch.send()
      })
    } catch (err) {
      // BATCH-REJECT-FALLBACK-01: recusa de batch pelo backend (400/403
      // "Batch requests are not allowed") NÃO sobe para a UI — cai no
      // caminho individual sequencial com retomada idempotente. Outros
      // 400/403 continuam subindo como erro real.
      if (ehRecusaDeBatch(err)) {
        console.warn(
          `[RATE-LIMIT-BATCH-01] Lote de car_components recusado pelo backend ` +
            `(status ${statusDoErro(err)}: ${mensagemDoErro(err)}). ` +
            `Executando fallback individual sequencial (${fatia.length} operações).`,
        )
        return await enviarIndividualCarComponents(acao, itens, corpo, idDe)
      }
      throw err
    }
    for (const resposta of respostas) {
      if (resposta?.body) {
        resultados.push(resposta.body as CarComponentRecord)
      }
    }
  }
  return resultados
}

/**
 * Mensagem legível de um erro do PocketBase (ClientResponseError traz
 * `response.message`; Error traz `message`).
 */
function mensagemDoErro(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { message?: unknown; response?: { message?: unknown } }
    if (typeof e.response?.message === 'string') return e.response.message
    if (typeof e.message === 'string') return e.message
  }
  return String(err)
}

/**
 * BATCH-REJECT-FALLBACK-01: identifica a recusa específica de batch do backend
 * — status 400 ou 403 com a mensagem "Batch requests are not allowed".
 * Outros 400/403 (validação, permissão) são erros reais e continuam subindo.
 */
function ehRecusaDeBatch(err: unknown): boolean {
  const status = statusDoErro(err)
  if (status !== 400 && status !== 403) return false
  return /batch requests are not allowed/i.test(mensagemDoErro(err))
}

/**
 * BATCH-REJECT-FALLBACK-01: caminho individual de car_components, um a um, em
 * sequência (concorrência 1). Cada operação já está envolvida no comRetry
 * (429/5xx com backoff; 400 de validação sobe). Antes de (re)enviar uma
 * operação cujo resultado é incerto, lê o registro e pula se o efeito já foi
 * persistido — retomada da transição sem duplicações.
 */
async function enviarIndividualCarComponents<T>(
  acao: 'create' | 'update',
  itens: T[],
  corpo: (item: T) => Record<string, unknown>,
  idDe?: (item: T) => string,
): Promise<CarComponentRecord[]> {
  const colecao = pb.collection('car_components')
  const resultados: CarComponentRecord[] = []

  for (const item of itens) {
    if (acao === 'update') {
      const id = idDe!(item)
      const mudancas = corpo(item) as Partial<CarComponentRecord>
      // Retomada: se o componente já está no estado desejado (ex.: já RETIRED
      // e desinstalado de uma execução interrompida), pular sem reenviar.
      try {
        const atual = await comRetry(() => colecao.getOne<CarComponentRecord>(id))
        if (efeitoJaAplicado(atual, mudancas)) continue
      } catch (leituraErr) {
        // Leitura falhou (ex.: 404): deixa o PATCH tentar e subir o erro real.
        console.warn(
          `[BATCH-REJECT-FALLBACK-01] Leitura prévia do componente ${id} falhou:`,
          leituraErr,
        )
      }
      resultados.push(await comRetry(() => colecao.update<CarComponentRecord>(id, mudancas)))
    } else {
      const dados = corpo(item) as SeasonTransitionComponentCreate
      // Retomada: se o registro do novo ano já foi criado (mesmo physical_serial
      // na mesma carreira/ano), pular sem duplicar.
      const existente = await buscarComponentePorSerial(
        dados.career_id,
        dados.season_year,
        dados.physical_serial,
      )
      if (existente) {
        resultados.push(existente)
        continue
      }
      resultados.push(await comRetry(() => colecao.create<CarComponentRecord>(dados)))
    }
  }

  return resultados
}

/**
 * BATCH-REJECT-FALLBACK-01: verifica se o registro já reflete as mudanças
 * desejadas. Para o arquivamento da transição (status/is_installed) basta
 * comparar esses campos — o installation_history recebe um timestamp novo a
 * cada execução e nunca coincide, mas reenviá-lo é inofensivo (PATCH sobrescreve
 * o array inteiro, não acrescenta). Sem status/is_installed na mudança, compara
 * os campos escalares genericamente.
 */
function efeitoJaAplicado(
  atual: CarComponentRecord,
  mudancas: Partial<CarComponentRecord>,
): boolean {
  if (mudancas.status !== undefined || mudancas.is_installed !== undefined) {
    if (mudancas.status !== undefined && atual.status !== mudancas.status) return false
    if (mudancas.is_installed !== undefined && atual.is_installed !== mudancas.is_installed)
      return false
    return true
  }
  const registro = atual as unknown as Record<string, unknown>
  for (const [chave, desejado] of Object.entries(mudancas)) {
    if (desejado !== null && typeof desejado === 'object') continue
    if (registro[chave] !== desejado) return false
  }
  return true
}

/**
 * BATCH-REJECT-FALLBACK-01: localiza um componente já criado pelo physical_serial
 * dentro da mesma carreira/ano. Devolve null quando não existe (404); outros
 * erros sobem — melhor abortar do que arriscar criar duplicado.
 */
async function buscarComponentePorSerial(
  careerId: string,
  seasonYear: number,
  physicalSerial: string,
): Promise<CarComponentRecord | null> {
  const serialEscapado = physicalSerial.replace(/"/g, '\\"')
  const filtro =
    `career_id = "${careerId}" && season_year = ${seasonYear} && ` +
    `physical_serial = "${serialEscapado}"`
  try {
    return await comRetry(() =>
      pb.collection('car_components').getFirstListItem<CarComponentRecord>(filtro),
    )
  } catch (err) {
    const status = statusDoErro(err)
    if (status === 404) return null
    throw err
  }
}

/**
 * Instância singleton do adaptador de produção
 */
export const defaultSeasonTransitionAdapter = new PocketBaseSeasonTransitionAdapter()
