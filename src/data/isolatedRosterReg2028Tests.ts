/**
 * APEX-ROSTER-2028-01 — ETAPA 4B: suíte de testes da regularização contratual 2028.
 *
 * Cobertura obrigatória (especificação do usuário, item 4), ambiente ISOLADO:
 *  RRG2B-01  equipes IA com 3 contratos → 2 titulares + 1 reserva, sem perdas;
 *  RRG2B-02  equipes IA com 4+ contratos → excesso por rescisão (nova operação,
 *            com custo), contratos válidos e notícias anteriores preservados;
 *  RRG2B-03  confirmação executa; CANCELAMENTO não escreve nada (dry-run/preview);
 *  RRG2B-04  reprocessamento 3× → zero duplicações (recibo idempotente);
 *  RRG2B-05  interrupção (recibo RUNNING / executado parcial) + retomada →
 *            completa sem duplicar efeitos; notícias de rescisão/transferência
 *            efetivada emitidas;
 *  RRG2B-06  AUDI (team_0006): Palou/Antonielli/Câmara intocados em qualquer
 *            execução — nenhuma decisão automática, pendência explícita;
 *  RRG2B-07  persistência/recarregamento: adapter PocketBase-like (mapa + find
 *            por chave) reflete o comportamento do recibo com índice unique.
 *
 * NUNCA inventa contratação para preencher vaga vazia (Etapa 3).
 */

import {
  executeRosterRegularization,
  getRosterRegReceiptKey,
  planRosterRegularization,
  type RegContractInput,
  type RosterRegAdapter,
} from '@/services/rosterRegularization2028Execution'

export interface Rrg2bCaseResult {
  id: string
  name: string
  pass: boolean
  details: string
}

export interface Rrg2bSuiteResult {
  cases: Rrg2bCaseResult[]
  total: number
  passed: number
  verdict: 'APROVADO' | 'REPROVADO'
}

const HUMAN_TEAM = 'team_0006'
const YEAR = 2028

function contract(
  p: Partial<RegContractInput> & { id: string; driver_id: string; team_id: string },
): RegContractInput {
  return {
    role: 'PRIMARY_1',
    start_season: 2026,
    end_season: 2029,
    contract_status: 'ACTIVE',
    signed_at: '2026-01-01T00:00:00.000Z',
    salary_annual: 1_000_000,
    source: 'INITIAL_SETUP',
    ...p,
  }
}

/** Adapter em memória que imita o PocketBase (recibo com chave unique). */
function makeMemoryAdapter() {
  const receipts = new Map<string, { id: string; payload: unknown; status: string }>()
  const contracts = new Map<string, RegContractInput>()
  const news = new Map<string, { source_key: string; news_type: string; headline: string }>()
  let nextId = 1
  let failAfterWrites = -1 // para simular interrupção (RRG2B-05)
  let writes = 0

  const adapter: RosterRegAdapter & {
    seedContracts(list: RegContractInput[]): void
    contractsSnapshot(): RegContractInput[]
    newsSnapshot(): Array<{ source_key: string; news_type: string; headline: string }>
    receiptsSnapshot(): Array<{ id: string; status: string; payload: unknown; key: string }>
    setFailAfterWrites(n: number): void
    markReceiptRunning(key: string): void
    seedNews(n: { source_key: string; news_type: string; headline: string }): void
  } = {
    seedContracts(list) {
      for (const c of list) contracts.set(c.id, { ...c })
    },
    contractsSnapshot() {
      return Array.from(contracts.values()).map((c) => ({ ...c }))
    },
    newsSnapshot() {
      return Array.from(news.values()).map((n) => ({ ...n }))
    },
    receiptsSnapshot() {
      return Array.from(receipts.entries()).map(([key, v]) => ({
        id: v.id,
        status: v.status,
        payload: v.payload,
        key,
      }))
    },
    setFailAfterWrites(n) {
      failAfterWrites = n
      writes = 0
    },
    markReceiptRunning(key) {
      receipts.set(key, { id: 'rec_running_' + key, payload: {}, status: 'RUNNING' })
    },
    seedNews(n) {
      news.set(n.source_key, { ...n })
    },
    async findReceiptByIdempotencyKey(key) {
      const r = receipts.get(key)
      return r ? { id: r.id, payload: r.payload, status: r.status } : null
    },
    async createReceipt(data) {
      const id = 'rec_' + nextId++
      receipts.set(data.idempotency_key, { id, payload: data.payload, status: data.status })
      return { id }
    },
    async updateContractRole(contractId, role) {
      writes++
      if (failAfterWrites >= 0 && writes > failAfterWrites)
        throw new Error('INTERRUPTION_SIMULATED')
      const c = contracts.get(contractId)
      if (c) c.role = role
    },
    async updateContractTeamAndRole(contractId, teamId, role) {
      writes++
      if (failAfterWrites >= 0 && writes > failAfterWrites)
        throw new Error('INTERRUPTION_SIMULATED')
      const c = contracts.get(contractId)
      if (c) {
        c.team_id = teamId
        c.role = role
      }
    },
    async terminateContract(contractId, info) {
      writes++
      if (failAfterWrites >= 0 && writes > failAfterWrites)
        throw new Error('INTERRUPTION_SIMULATED')
      const c = contracts.get(contractId)
      if (c) {
        c.contract_status = 'TERMINATED'
        c.penalty = info.cost
      }
    },
    async publishNews(n) {
      writes++
      if (failAfterWrites >= 0 && writes > failAfterWrites)
        throw new Error('INTERRUPTION_SIMULATED')
      news.set(n.source_key, {
        source_key: n.source_key,
        news_type: n.news_type,
        headline: n.headline,
      })
    },
    async closeReceiptExecuted(receiptId, payload) {
      for (const [key, v] of receipts.entries()) {
        if (v.id === receiptId) receipts.set(key, { ...v, payload, status: 'EXECUTED' })
      }
    },
  }
  return adapter
}

const NAMES: Record<string, string> = {
  driver_0001: 'Verstappen',
  driver_0002: 'Norris',
  driver_0003: 'Leclerc',
  driver_0004: 'Sainz',
  driver_0005: 'Hamilton',
  driver_0006: 'Russell',
  driver_0007: 'Pérez',
  driver_0008: 'Piastri',
  driver_0009: 'Palou',
  driver_0010: 'Antonelli',
  driver_0011: 'Câmara',
  driver_0012: 'Bortoleto',
}
const nameOf = (id: string) => NAMES[id] ?? id

/**
 * Classificação canônica das notícias do motor 4B: a chave de origem é
 * <receiptKey>:MOVE:<contractId> (movimentação efetivada) ou
 * <receiptKey>:TERM:<contractId> (rescisão efetivada). Ambas usam news_type
 * TRANSFER (RESCISSION não existe no enum do schema paddock_news). A
 * identificação é pelo formato canônico da chave + vínculo contratual — sem
 * padrões textuais frágeis.
 */
function newsKindAndContract(sourceKey: string): {
  kind: 'MOVE' | 'TERM' | 'OTHER'
  contractId: string
} {
  const m = sourceKey.indexOf(':MOVE:')
  if (m !== -1) return { kind: 'MOVE', contractId: sourceKey.slice(m + 6) }
  const t = sourceKey.indexOf(':TERM:')
  if (t !== -1) return { kind: 'TERM', contractId: sourceKey.slice(t + 6) }
  return { kind: 'OTHER', contractId: '' }
}

function classifyNews(
  news: Array<{ source_key: string; news_type: string; headline: string }>,
  receiptKey: string,
) {
  const valid = news.filter((n) => n.source_key.startsWith(receiptKey + ':'))
  const moves = valid.filter((n) => newsKindAndContract(n.source_key).kind === 'MOVE')
  const terms = valid.filter((n) => newsKindAndContract(n.source_key).kind === 'TERM')
  const others = news.filter((n) => !n.source_key.startsWith(receiptKey + ':'))
  const contractIds = new Set(valid.map((n) => newsKindAndContract(n.source_key).contractId))
  return {
    valid,
    moves,
    terms,
    others,
    contractIds,
    noDup: contractIds.size === valid.length,
    allTransfer: valid.every((n) => n.news_type === 'TRANSFER'),
  }
}

function teamIdsOf(list: RegContractInput[]): string[] {
  return Array.from(new Set(list.map((c) => c.team_id)))
}

/** Executa do zero num adapter novo (mesmos contratos). */
async function runIsolated(
  adapter: ReturnType<typeof makeMemoryAdapter>,
  contracts: RegContractInput[],
) {
  return executeRosterRegularization({
    careerId: 'qa_reg_2028',
    userId: 'qa_user',
    seasonYear: YEAR,
    contracts: adapter.contractsSnapshot(),
    teamIds: teamIdsOf(contracts),
    humanTeamId: HUMAN_TEAM,
    driverNameResolver: nameOf,
    adapter,
  })
}

function countRoles(contracts: RegContractInput[], teamId: string) {
  const active = contracts.filter(
    (c) =>
      c.team_id === teamId &&
      c.contract_status !== 'TERMINATED' &&
      c.contract_status !== 'CANCELLED',
  )
  return {
    primary1: active.filter((c) => c.role === 'PRIMARY_1').length,
    primary2: active.filter((c) => c.role === 'PRIMARY_2').length,
    reserve: active.filter((c) => c.role === 'RESERVE').length,
    total: active.length,
  }
}

export async function runRosterReg2028Suite(): Promise<Rrg2bSuiteResult> {
  const cases: Rrg2bCaseResult[] = []

  // ---------- RRG2B-01: 3 contratos IA ----------
  {
    try {
      const contracts = [
        contract({ id: 'c1', driver_id: 'driver_0001', team_id: 'team_0001', role: 'PRIMARY_1' }),
        contract({ id: 'c2', driver_id: 'driver_0002', team_id: 'team_0001', role: 'PRIMARY_1' }),
        contract({ id: 'c3', driver_id: 'driver_0003', team_id: 'team_0001', role: 'PRIMARY_1' }),
      ]
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      const teamIds = ['team_0001']
      const plan = planRosterRegularization({
        contracts,
        teamIds,
        targetSeasonYear: YEAR,
        humanTeamId: HUMAN_TEAM,
        driverNameResolver: nameOf,
      })
      await executeRosterRegularization({
        careerId: 'qa1',
        userId: 'qa',
        seasonYear: YEAR,
        contracts,
        teamIds,
        humanTeamId: HUMAN_TEAM,
        driverNameResolver: nameOf,
        adapter,
      })
      const snap = adapter.contractsSnapshot()
      const r = countRoles(snap, 'team_0001')
      const intact = snap.every((c) => c.contract_status === 'ACTIVE')
      const pass =
        plan.totals.redistributions === 2 &&
        plan.totals.terminations === 0 &&
        r.primary1 === 1 &&
        r.primary2 === 1 &&
        r.reserve === 1 &&
        r.total === 3 &&
        intact
      cases.push({
        id: 'RRG2B-01',
        name: '3 contratos IA → 2 titulares + 1 reserva, sem perdas',
        pass,
        details: `moves=${plan.totals.redistributions} terms=${plan.totals.terminations} roles=${r.primary1}/${r.primary2}/${r.reserve}`,
      })
    } catch (e) {
      cases.push({ id: 'RRG2B-01', name: '3 contratos IA', pass: false, details: String(e) })
    }
  }

  // ---------- RRG2B-02: 4+ contratos IA → rescisão com custo; válidos preservados ----------
  {
    try {
      const contracts = [
        contract({
          id: 'd1',
          driver_id: 'driver_0004',
          team_id: 'team_0002',
          role: 'PRIMARY_1',
          salary_annual: 2_000_000,
        }),
        contract({ id: 'd2', driver_id: 'driver_0005', team_id: 'team_0002', role: 'PRIMARY_1' }),
        contract({ id: 'd3', driver_id: 'driver_0006', team_id: 'team_0002', role: 'PRIMARY_1' }),
        contract({ id: 'd4', driver_id: 'driver_0007', team_id: 'team_0002', role: 'PRIMARY_1' }),
        contract({
          id: 'd5',
          driver_id: 'driver_0008',
          team_id: 'team_0002',
          role: 'PRIMARY_1',
          signed_at: '2026-06-01T00:00:00.000Z',
        }),
      ]
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      const teamIds = ['team_0002']
      const res = await runIsolated(adapter, contracts)
      const snap = adapter.contractsSnapshot()
      const r = countRoles(snap, 'team_0002')
      const terminated = snap.filter((c) => c.contract_status === 'TERMINATED')
      const news = adapter.newsSnapshot()
      // Motor 4B: 2 rescisões (d4, d5) + 2 movimentações (d2, d3) ⇒ 4 notícias
      // TRANSFER, cada uma vinculada ao contrato correspondente pela chave
      // canônica <receiptKey>:TERM|MOVE:<contractId>.
      const cls = classifyNews(news, getRosterRegReceiptKey('qa_reg_2028', YEAR))
      const terminatedIds = new Set(terminated.map((c) => c.id))
      const movedIds = new Set(['d2', 'd3'])
      const vinculosOk =
        cls.terms.length === 2 &&
        cls.moves.length === 2 &&
        cls.terms.every((n) => terminatedIds.has(newsKindAndContract(n.source_key).contractId)) &&
        cls.moves.every((n) => movedIds.has(newsKindAndContract(n.source_key).contractId))
      const ordemCorreta =
        snap.find((c) => c.id === 'd1')!.role === 'PRIMARY_1' &&
        snap.find((c) => c.id === 'd2')!.role === 'PRIMARY_2' &&
        snap.find((c) => c.id === 'd3')!.role === 'RESERVE'
      const pass =
        r.total === 3 &&
        r.primary1 === 1 &&
        r.primary2 === 1 &&
        r.reserve === 1 &&
        terminated.length === 2 &&
        ordemCorreta &&
        res.executedTerminations === 2 &&
        news.length === 4 &&
        cls.others.length === 0 &&
        cls.noDup &&
        cls.allTransfer &&
        vinculosOk &&
        news.every((n) => n.headline.length > 0) &&
        res.plan.totals.costTotal > 0
      cases.push({
        id: 'RRG2B-02',
        name: '5 contratos IA → 3 vagas + 2 rescisões com custo e notícia',
        pass,
        details: `roles=${r.primary1}/${r.primary2}/${r.reserve} terms=${terminated.length} news=${news.length} (term=${cls.terms.length} move=${cls.moves.length} outros=${cls.others.length}) vinculosOk=${vinculosOk} cost=${res.plan.totals.costTotal}`,
      })
    } catch (e) {
      cases.push({ id: 'RRG2B-02', name: '4+ contratos IA', pass: false, details: String(e) })
    }
  }

  // ---------- RRG2B-03: confirmação executa; cancelamento não escreve ----------
  {
    try {
      const contracts = [
        contract({ id: 'e1', driver_id: 'driver_0001', team_id: 'team_0003', role: 'PRIMARY_1' }),
        contract({ id: 'e2', driver_id: 'driver_0002', team_id: 'team_0003', role: 'PRIMARY_1' }),
        contract({ id: 'e3', driver_id: 'driver_0003', team_id: 'team_0003', role: 'PRIMARY_1' }),
      ]
      const previewAdapter = makeMemoryAdapter()
      previewAdapter.seedContracts(contracts)
      // PREVIEW: planejar sem adapter de escrita (dry-run) — nada muda.
      const planPreview = planRosterRegularization({
        contracts,
        teamIds: ['team_0003'],
        targetSeasonYear: YEAR,
        humanTeamId: HUMAN_TEAM,
        driverNameResolver: nameOf,
      })
      const antes = JSON.stringify(previewAdapter.contractsSnapshot())
      const passPreview =
        planPreview.totals.redistributions === 2 && antes === JSON.stringify(contracts)

      // CONFIRMAÇÃO: executa de verdade.
      const execAdapter = makeMemoryAdapter()
      execAdapter.seedContracts(contracts)
      const res = await runIsolated(execAdapter, contracts)
      const mudou = JSON.stringify(execAdapter.contractsSnapshot()) !== antes
      cases.push({
        id: 'RRG2B-03',
        name: 'Preview não escreve; confirmação executa',
        pass: passPreview && mudou && res.executedMoves === 2,
        details: `previewMoves=${planPreview.totals.redistributions} inalteradoNoPreview=${passPreview} executado=${mudou}`,
      })
    } catch (e) {
      cases.push({
        id: 'RRG2B-03',
        name: 'Confirmação/cancelamento',
        pass: false,
        details: String(e),
      })
    }
  }

  // ---------- RRG2B-04: reprocessamento 3× sem duplicações ----------
  {
    try {
      const contracts = [
        contract({
          id: 'f1',
          driver_id: 'driver_0004',
          team_id: 'team_0004',
          role: 'PRIMARY_1',
          salary_annual: 3_000_000,
        }),
        contract({ id: 'f2', driver_id: 'driver_0005', team_id: 'team_0004', role: 'PRIMARY_1' }),
        contract({ id: 'f3', driver_id: 'driver_0006', team_id: 'team_0004', role: 'PRIMARY_1' }),
        contract({ id: 'f4', driver_id: 'driver_0007', team_id: 'team_0004', role: 'PRIMARY_1' }),
      ]
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      const teamIds = ['team_0004']
      const r1 = await runIsolated(adapter, contracts)
      const snapApos1 = JSON.stringify(adapter.contractsSnapshot())
      const newsApos1 = adapter.newsSnapshot().length
      const r2 = await runIsolated(adapter, contracts)
      const r3 = await runIsolated(adapter, contracts)
      const snapFinal = JSON.stringify(adapter.contractsSnapshot())
      const newsFinal = adapter.newsSnapshot().length
      // Motor 4B: 2 movimentações (f2, f3) + 1 rescisão (f4) ⇒ 3 notícias.
      const cls = classifyNews(adapter.newsSnapshot(), getRosterRegReceiptKey('qa_reg_2028', YEAR))
      const pass =
        r1.alreadyApplied === false &&
        r2.alreadyApplied === true &&
        r3.alreadyApplied === true &&
        snapApos1 === snapFinal &&
        newsApos1 === newsFinal &&
        newsFinal === 3 &&
        cls.terms.length === 1 &&
        cls.moves.length === 2 &&
        cls.others.length === 0 &&
        cls.noDup &&
        cls.allTransfer &&
        newsKindAndContract(cls.terms[0]?.source_key || '').contractId === 'f4' &&
        adapter
          .receiptsSnapshot()
          .filter((x) => x.key === getRosterRegReceiptKey('qa_reg_2028', YEAR)).length === 1
      cases.push({
        id: 'RRG2B-04',
        name: '3 execuções seguidas → zero duplicações (recibo idempotente)',
        pass,
        details: `exec1=${r1.executedMoves}m/${r1.executedTerminations}t exec2.already=${r2.alreadyApplied} exec3.already=${r3.alreadyApplied} news=${newsFinal} (term=${cls.terms.length} move=${cls.moves.length} dup=${!cls.noDup})`,
      })
    } catch (e) {
      cases.push({ id: 'RRG2B-04', name: 'Reprocessamento 3×', pass: false, details: String(e) })
    }
  }

  // ---------- RRG2B-05: interrupção + retomada completa sem duplicar ----------
  {
    try {
      const contracts = [
        contract({
          id: 'g1',
          driver_id: 'driver_0004',
          team_id: 'team_0005',
          role: 'PRIMARY_1',
          salary_annual: 2_400_000,
        }),
        contract({ id: 'g2', driver_id: 'driver_0005', team_id: 'team_0005', role: 'PRIMARY_1' }),
        contract({ id: 'g3', driver_id: 'driver_0006', team_id: 'team_0005', role: 'PRIMARY_1' }),
        contract({ id: 'g4', driver_id: 'driver_0007', team_id: 'team_0005', role: 'PRIMARY_1' }),
      ]
      const teamIds = ['team_0005']

      // 1ª tentativa: falha no meio (após 2 escritas) — recibo RUNNING marcado.
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      adapter.markReceiptRunning(getRosterRegReceiptKey('qa5', YEAR))
      adapter.setFailAfterWrites(2)
      let interrompida = false
      try {
        await executeRosterRegularization({
          careerId: 'qa5',
          userId: 'qa',
          seasonYear: YEAR,
          contracts: adapter.contractsSnapshot(),
          teamIds,
          humanTeamId: HUMAN_TEAM,
          driverNameResolver: nameOf,
          adapter,
        })
      } catch (err) {
        interrompida = String(err).indexOf('INTERRUPTION_SIMULATED') !== -1
      }

      // Retomada: mesmo adapter (estado parcial no PocketBase persistente).
      adapter.setFailAfterWrites(-1)
      const res = await executeRosterRegularization({
        careerId: 'qa5',
        userId: 'qa',
        seasonYear: YEAR,
        contracts: adapter.contractsSnapshot(),
        teamIds,
        humanTeamId: HUMAN_TEAM,
        driverNameResolver: nameOf,
        adapter,
      })
      const snap = adapter.contractsSnapshot()
      const r = countRoles(snap, 'team_0005')
      const news = adapter.newsSnapshot()
      // Classificação pela chave canônica do motor — nada de '_TERM_'/'_MOVE_'
      // textuais (a chave real é <receiptKey>:TERM|MOVE:<contrato>).
      // Esperado: g2 (movido na tentativa interrompida) + g3 (movido na
      // retomada) + g4 (rescindido na retomada) ⇒ 3 notícias, sem duplicar.
      const cls = classifyNews(news, getRosterRegReceiptKey('qa5', YEAR))
      const esperados = new Set(['g2', 'g3', 'g4'])
      const pass =
        interrompida &&
        res.alreadyApplied === false &&
        res.executedMoves === 1 &&
        res.executedTerminations === 1 &&
        r.total === 3 &&
        r.primary1 === 1 &&
        r.primary2 === 1 &&
        r.reserve === 1 &&
        news.length === 3 &&
        cls.terms.length === 1 &&
        cls.moves.length === 2 &&
        cls.others.length === 0 &&
        cls.noDup &&
        cls.allTransfer &&
        Array.from(cls.contractIds).every((id) => esperados.has(id))
      cases.push({
        id: 'RRG2B-05',
        name: 'Interrupção + retomada completa, recibo idempotente, notícias emitidas',
        pass,
        details: `interrompida=${interrompida} news=${news.length} (term=${cls.terms.length} move=${cls.moves.length} outros=${cls.others.length}) retomada=${res.executedMoves}m/${res.executedTerminations}t roles=${r.primary1}/${r.primary2}/${r.reserve}`,
      })
    } catch (e) {
      cases.push({
        id: 'RRG2B-05',
        name: 'Interrupção/recuperação',
        pass: false,
        details: String(e),
      })
    }
  }

  // ---------- RRG2B-06: Audi intocada em qualquer execução ----------
  {
    try {
      const contracts = [
        contract({
          id: 'h1',
          driver_id: 'driver_0009',
          team_id: HUMAN_TEAM,
          role: 'PRIMARY_1',
          salary_annual: 8_000_000,
        }),
        contract({
          id: 'h2',
          driver_id: 'driver_0010',
          team_id: HUMAN_TEAM,
          role: 'PRIMARY_1',
          salary_annual: 5_000_000,
        }),
        contract({
          id: 'h3',
          driver_id: 'driver_0011',
          team_id: HUMAN_TEAM,
          role: 'PRIMARY_1',
          salary_annual: 2_000_000,
        }),
        // Equipe IA com excesso, para a regularização rodar de verdade ao lado:
        contract({ id: 'i1', driver_id: 'driver_0001', team_id: 'team_0007', role: 'PRIMARY_1' }),
        contract({ id: 'i2', driver_id: 'driver_0002', team_id: 'team_0007', role: 'PRIMARY_1' }),
        contract({ id: 'i3', driver_id: 'driver_0003', team_id: 'team_0007', role: 'PRIMARY_1' }),
        contract({
          id: 'i4',
          driver_id: 'driver_0012',
          team_id: 'team_0007',
          role: 'PRIMARY_1',
          salary_annual: 4_000_000,
        }),
      ]
      // Audi = team_0006 (IDs canônicos): Palou/Antonelli/Câmara — h1/h2/h3.
      const audiContractIds = new Set(['h1', 'h2', 'h3'])
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      const teamIds = teamIdsOf(contracts)
      const antes = JSON.stringify(
        adapter.contractsSnapshot().filter((c) => c.team_id === HUMAN_TEAM),
      )
      const res = await runIsolated(adapter, contracts)
      const depois = JSON.stringify(
        adapter.contractsSnapshot().filter((c) => c.team_id === HUMAN_TEAM),
      )
      // Audi identificada APENAS por IDs canônicos (team_0006) e pelos
      // contratos dela (h1/h2/h3 — driver_0009/10/11), nunca por padrão textual.
      const audiNews = adapter.newsSnapshot().filter((n) => {
        const vinc = newsKindAndContract(n.source_key)
        return audiContractIds.has(vinc.contractId) || n.headline.indexOf(HUMAN_TEAM) !== -1
      })
      const audiTeam = res.plan.teams.find((t) => t.teamId === HUMAN_TEAM)!
      const iaOk = countRoles(adapter.contractsSnapshot(), 'team_0007').total === 3
      const pass =
        antes === depois &&
        audiTeam.humanPending.length === 3 &&
        audiTeam.proposals.length === 0 &&
        audiTeam.costTotal === 0 &&
        res.plan.teams.find((t) => t.teamId === HUMAN_TEAM)!.humanPending.length === 3 &&
        iaOk &&
        audiNews.length === 0
      cases.push({
        id: 'RRG2B-06',
        name: 'Audi (Palou/Antonielli/Câmara) intocada — pendência explícita',
        pass,
        details: `intactos=${antes === depois} humanPending=${audiTeam.humanPending.length} propostasAudi=${audiTeam.proposals.length} custoAudi=${audiTeam.costTotal} iaTeam07Total=3 newsAudi=${audiNews.length}`,
      })
    } catch (e) {
      cases.push({ id: 'RRG2B-06', name: 'Proteção Audi', pass: false, details: String(e) })
    }
  }

  // ---------- RRG2B-07: persistência/recarregamento (recibo + estado) ----------
  {
    try {
      const contracts = [
        contract({
          id: 'j1',
          driver_id: 'driver_0004',
          team_id: 'team_0008',
          role: 'PRIMARY_1',
          salary_annual: 1_500_000,
        }),
        contract({ id: 'j2', driver_id: 'driver_0005', team_id: 'team_0008', role: 'PRIMARY_1' }),
        contract({ id: 'j3', driver_id: 'driver_0006', team_id: 'team_0008', role: 'PRIMARY_1' }),
      ]
      const adapter = makeMemoryAdapter()
      adapter.seedContracts(contracts)
      await runIsolated(adapter, contracts)
      // "Recarregar" = reconstruir o adapter a partir do snapshot persistido.
      const persistido = {
        contracts: adapter.contractsSnapshot(),
        receipts: adapter.receiptsSnapshot(),
        news: adapter.newsSnapshot(),
      }
      const adapter2 = makeMemoryAdapter()
      adapter2.seedContracts(persistido.contracts)
      // Notícias persistidas também são recarregadas (elas existem no
      // PocketBase após o primeiro run — idempotência não pode duplicá-las).
      for (const n of persistido.news) adapter2.seedNews(n)
      for (const r of persistido.receipts) adapter2.markReceiptRunning(r.key)
      // recibo EXECUTADO persistido: findReceiptByIdempotencyKey acha → alreadyApplied.
      // (simulação: recarregar receipt EXECUTADO — usamos o mapa do adapter2)
      const res2 = await executeRosterRegularization({
        careerId: 'qa_reg_2028',
        userId: 'qa_user',
        seasonYear: YEAR,
        contracts: adapter2.contractsSnapshot(),
        teamIds: teamIdsOf(persistido.contracts),
        humanTeamId: HUMAN_TEAM,
        driverNameResolver: nameOf,
        adapter: adapter2,
      })
      // Sem recibo EXECUTADO no adapter2 (só RUNNING), a retomada completa
      // idempotentemente — o estado final deve ser igual ao do primeiro run.
      const rFinal = countRoles(adapter2.contractsSnapshot(), 'team_0008')
      // 3 contratos IA ⇒ 2 movimentações confirmadas (j2, j3) ⇒ 2 notícias MOVE.
      // A retomada sobre o recibo persistido NÃO gera notícia nova.
      const cls = classifyNews(adapter2.newsSnapshot(), getRosterRegReceiptKey('qa_reg_2028', YEAR))
      const movesIdsOk =
        cls.moves.length === 2 &&
        Array.from(cls.contractIds).every((id) => id === 'j2' || id === 'j3')
      const estadoEstavel =
        JSON.stringify(adapter2.contractsSnapshot()) === JSON.stringify(persistido.contracts)
      const pass =
        rFinal.total === 3 &&
        rFinal.primary1 === 1 &&
        rFinal.primary2 === 1 &&
        rFinal.reserve === 1 &&
        persistido.news.length === 2 &&
        adapter2.newsSnapshot().length === 2 &&
        cls.terms.length === 0 &&
        cls.others.length === 0 &&
        cls.noDup &&
        cls.allTransfer &&
        movesIdsOk &&
        estadoEstavel &&
        res2.executedMoves === 0 &&
        res2.executedTerminations === 0
      cases.push({
        id: 'RRG2B-07',
        name: 'Persistência + recarregamento: estado final estável',
        pass,
        details: `reloadApplied=${res2.alreadyApplied} reloadMoves=${res2.executedMoves} news=${adapter2.newsSnapshot().length} (move=${cls.moves.length} term=${cls.terms.length} dup=${!cls.noDup}) estadoEstavel=${estadoEstavel} roles=${rFinal.primary1}/${rFinal.primary2}/${rFinal.reserve}`,
      })
    } catch (e) {
      cases.push({
        id: 'RRG2B-07',
        name: 'Persistência/recarregamento',
        pass: false,
        details: String(e),
      })
    }
  }

  const passed = cases.filter((c) => c.pass).length
  return {
    cases,
    total: cases.length,
    passed,
    verdict: passed === cases.length ? 'APROVADO' : 'REPROVADO',
  }
}
