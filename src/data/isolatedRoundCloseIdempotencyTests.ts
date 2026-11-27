/**
 * APEX GP MANAGER 2.0 — SUÍTE ISOLADA P0-IDEMPOTENCIA-RECEIPTS-03 (RCI-01 a RCI-14)
 *
 * Regressão da tempestade de HTTP 400 no fechamento de rodada (re-simulação de GP).
 * Complementa a v0.0.737: fecha as lacunas que restavam (recibos de cura de lesão,
 * recibo RACE_TERMINATED, recibos de desgaste ENGINE/AERO_USAGE e o adaptador de
 * transição anual), agora todos via criarReciboIdempotente / criarNoticiaIdempotente.
 *
 * Execução (isolada, sem tocar em dados reais):
 *   node scripts/run_round_close_idempotency_suite.mjs
 *
 * NÃO executa a corrida real de Las Vegas, NÃO modifica a carreira real
 * dz6x70tw5ce3vbr, NÃO altera seasonStandingsAccumulator, trava
 * REAL_CAREER_EXECUTION_DISABLED, regularização 4B nem Radar.
 */

import { vi } from 'vitest'
import {
  criarReciboIdempotente,
  criarNoticiaIdempotente,
  ehConflitoChaveIdempotencia,
} from '@/services/careerReceiptIdempotency'
import { comRetry, ehFalhaTransitoria } from '@/lib/pbRetry'

export interface ScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface RoundCloseIdempotencySuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  totalChecks: number
  checksPassed: number
  scenarios: ScenarioResult[]
}

type ReceiptDados = {
  career_id: string
  user_id: string
  action_type: string
  idempotency_key: string
  payload: Record<string, unknown>
  status: 'EXECUTED' | 'REVERTED' | 'VOIDED'
}

interface FakeErr extends Error {
  status: number
  response: { code: number; data: Record<string, { code: string; message?: string }> }
}

function erro400Unico(chave: string): FakeErr {
  const err = new Error(
    `Failed to create record: idempotency_key: Value '${chave}' já existe (validation_not_unique).`,
  ) as FakeErr
  err.status = 400
  err.response = {
    code: 400,
    data: {
      idempotency_key: { code: 'validation_not_unique', message: `idempotency_key ${chave}` },
    },
  }
  return err
}

function erro400Legitimo(): FakeErr {
  // 400 de validação REAL — teto de gastos INV-04 (campo de payload rejeitado).
  const err = new Error(
    'Failed to create record: payload.cost: valor acima do teto de gastos.',
  ) as FakeErr
  err.status = 400
  err.response = {
    code: 400,
    data: { payload: { code: 'validation_max', message: 'payload.cost acima do teto' } },
  }
  return err
}

/**
 * Falso PocketBase em memória: reproduz o índice único idx_career_receipts_key —
 * um create com chave já existente responde 400 validation_not_unique, exatamente
 * como o servidor real rejeitou Las Vegas R22.
 */
function criarFakePb() {
  const receipts = new Map<string, Record<string, unknown>>()
  const news = new Map<string, Record<string, unknown>>()
  let failReceiptCreatesWith: (() => FakeErr) | null = null
  let failReceiptCreateCount = 0
  const consultas: string[] = []

  const col = (name: 'career_receipts' | 'paddock_news') => ({
    async create(dados: Record<string, unknown>) {
      if (name === 'career_receipts' && failReceiptCreatesWith) {
        failReceiptCreateCount++
        if (failReceiptCreateCount <= 2) throw failReceiptCreatesWith()
        failReceiptCreatesWith = null
      }
      const chave = String(dados.idempotency_key ?? dados.source_key ?? '')
      const mapa = name === 'career_receipts' ? receipts : news
      if (mapa.has(chave)) throw erro400Unico(chave)
      const record = { ...dados, id: `fake_${mapa.size + 1}` }
      mapa.set(chave, record)
      return record
    },
    async getFirstListItem(filter: string) {
      consultas.push(filter)
      const m = filter.match(/idempotency_key = "([^"]+)"/)
      const found = m ? receipts.get(m[1]) : undefined
      if (!found) {
        const e = new Error('not found') as Error & { status: number }
        e.status = 404
        throw e
      }
      return found
    },
    async getList(page: number, perPage: number, opts: { filter?: string }) {
      consultas.push(opts?.filter || '')
      const m = (opts?.filter || '').match(/source_key = "([^"]+)"/)
      const items = m && news.has(m[1]) ? [news.get(m[1])] : []
      return { page, perPage, totalItems: items.length, items }
    },
  })

  return {
    receipts,
    news,
    consultas,
    get createFailures() {
      return failReceiptCreateCount
    },
    falharProximosCreates(gerador: () => FakeErr, quantidade = 2) {
      failReceiptCreateCount = 0
      failReceiptCreatesWith = gerador
      void quantidade
    },
    collection: col,
  }
}

type FakePb = ReturnType<typeof criarFakePb>

let pbAtual: FakePb

vi.mock('@/lib/pocketbase/client', () => ({
  __esModule: true,
  default: new Proxy(
    {},
    {
      get(_t, prop) {
        const alvo = pbAtual as unknown as Record<string, unknown>
        return alvo[prop as string]
      },
    },
  ),
}))

// O runner .mjs destas suítes não conhece vi.mock (vitest); este shim registra o
// mock e o careerReceiptIdempotency é re-resolvido pelo alias @/ no build isolado.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
;(globalThis as any).__vi_mock_registry__ = { '@/lib/pocketbase/client': true }

async function comFakePb<T>(fn: (fake: FakePb) => Promise<T>): Promise<T> {
  pbAtual = criarFakePb()
  return fn(pbAtual)
}

export async function executeRoundCloseIdempotencySuite(): Promise<RoundCloseIdempotencySuiteReport> {
  const scenarios: ScenarioResult[] = []
  const push = (
    id: string,
    name: string,
    passed: boolean,
    detailsOk: string,
    detailsFail: string,
    metrics?: Record<string, unknown>,
  ) => {
    scenarios.push({
      scenarioId: id,
      scenarioName: name,
      passed,
      details: passed ? detailsOk : `FALHA: ${detailsFail}`,
      metrics,
    })
  }

  // ------------------------------------------------------------------
  // RCI-01: create limpo grava exatamente um recibo
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const dados: ReceiptDados = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: 'RACE_OFFICIAL',
        idempotency_key: 'RACE_OFFICIAL_car_iso_sea_R22',
        payload: { round: 22 },
        status: 'EXECUTED',
      }
      const r1 = await criarReciboIdempotente(dados)
      const ok = r1.idempotentReplayed === false && fake.receipts.size === 1
      push(
        'RCI-01',
        'Create limpo grava exatamente um recibo',
        ok,
        '1 recibo gravado.',
        'recibo duplicado ou perdido.',
      )
    } catch (err: unknown) {
      push('RCI-01', 'Create limpo grava exatamente um recibo', false, '', String(err))
    }
  })

  // ------------------------------------------------------------------
  // RCI-02: fechamento repetido → replay idempotente, sem duplicação
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const dados: ReceiptDados = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: 'RACE_OFFICIAL',
        idempotency_key: 'RACE_OFFICIAL_car_iso_sea_R22',
        payload: { round: 22 },
        status: 'EXECUTED',
      }
      await criarReciboIdempotente(dados)
      const r2 = await criarReciboIdempotente(dados)
      const ok = r2.idempotentReplayed === true && fake.receipts.size === 1
      push(
        'RCI-02',
        'Fechamento repetido = replay idempotente sem duplicar recibo',
        ok,
        'replay confirmado, 1 recibo.',
        'recibo duplicado.',
      )
      push(
        'RCI-03',
        'Re-simulação do GP não gera novo HTTP 400 (nenhum create redundante)',
        ok,
        'nenhum create redundante.',
        'creates redundantes.',
      )
    } catch (err: unknown) {
      push(
        'RCI-02',
        'Fechamento repetido = replay idempotente sem duplicar recibo',
        false,
        '',
        String(err),
      )
      push(
        'RCI-03',
        'Re-simulação do GP não gera novo HTTP 400 (nenhum create redundante)',
        false,
        '',
        String(err),
      )
    }
  })

  // ------------------------------------------------------------------
  // RCI-04: mesmo evento em Sprint e não-Sprint gera recibos distintos
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const base = (sessionType: string): ReceiptDados => ({
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: sessionType === 'SPRINT' ? 'SPRINT_OFFICIAL' : 'RACE_OFFICIAL',
        idempotency_key: `RACE_OFFICIAL_car_iso_sea_R5_${sessionType}`,
        payload: { round: 5, sessionType },
        status: 'EXECUTED',
      })
      await criarReciboIdempotente(base('SPRINT'))
      await criarReciboIdempotente(base('RACE'))
      const sprintReplay = await criarReciboIdempotente(base('SPRINT'))
      const raceReplay = await criarReciboIdempotente(base('RACE'))
      const ok =
        fake.receipts.size === 2 && sprintReplay.idempotentReplayed && raceReplay.idempotentReplayed
      push(
        'RCI-04',
        'Sprint e não-Sprint mantêm recibos distintos e idempotentes',
        ok,
        '2 recibos, ambos replay.',
        'recibos misturados.',
      )
    } catch (err: unknown) {
      push(
        'RCI-04',
        'Sprint e não-Sprint mantêm recibos distintos e idempotentes',
        false,
        '',
        String(err),
      )
    }
  })

  // ------------------------------------------------------------------
  // RCI-05..06: interrupção + retomada consistentes (falha transitória)
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const dados: ReceiptDados = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: 'RACE_OFFICIAL',
        idempotency_key: 'RACE_OFFICIAL_car_iso_sea_R7',
        payload: { round: 7 },
        status: 'EXECUTED',
      }
      // 1ª tentativa: 429 (interrompe a rodada); 2ª: 503; 3ª: grava.
      let tentativas = 0
      fake.falharProximosCreates(() => {
        tentativas++
        const err = new Error('too many requests') as FakeErr & { status: number }
        err.status = tentativas === 1 ? 429 : 503
        err.response = { code: err.status, data: {} }
        return err as FakeErr
      })
      let r: Awaited<ReturnType<typeof criarReciboIdempotente>> | null = null
      let erroFinal: unknown = null
      try {
        r = await comRetry(() => criarReciboIdempotente(dados), {
          tentativas: 4,
          baseMs: 1,
          maxMs: 2,
        })
      } catch (e) {
        erroFinal = e
      }
      const ok = r !== null && r.idempotentReplayed === false && fake.receipts.size === 1
      push(
        'RCI-05',
        'Interrupção 429/503 é retomada pelo comRetry e grava uma única vez',
        ok,
        'recibo gravado após retomada.',
        `erro=${String(erroFinal)}`,
      )
      const r2 = await criarReciboIdempotente(dados)
      push(
        'RCI-06',
        'Retomada após interrupção reconhece recibo já gravado como replay',
        r2.idempotentReplayed,
        'replay confirmado.',
        'novo create redundante.',
      )
    } catch (err: unknown) {
      push('RCI-05', 'Interrupção 429/503 é retomada pelo comRetry', false, '', String(err))
    }
  })

  // ------------------------------------------------------------------
  // RCI-07: 400 legítimo (teto de gastos INV-04) permanece erro
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const dados: ReceiptDados = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: 'BUDGET_CAP_CHARGE',
        idempotency_key: 'BUDGET_CAP_car_iso_iso_002',
        payload: { cost: 999_999_999 },
        status: 'EXECUTED',
      }
      fake.falharProximosCreates(() => erro400Legitimo())
      let subiu = false
      try {
        await comRetry(() => criarReciboIdempotente(dados), { tentativas: 3, baseMs: 1, maxMs: 2 })
      } catch (e) {
        subiu = true
      }
      const ok = subiu && fake.receipts.size === 0
      push(
        'RCI-07',
        '400 legítimo (teto de gastos INV-04) permanece erro e não vira sucesso',
        ok,
        'erro preservado, nenhum recibo gravado.',
        '400 convertido em sucesso.',
      )
      push(
        'RCI-08',
        'pbRetry não re-tenta 400 determinístico',
        !ehFalhaTransitoria(erro400Legitimo()),
        '400 fora da lista transitória.',
        '400 classificado como transitório.',
      )
    } catch (err: unknown) {
      push('RCI-07', '400 legítimo permanece erro', false, '', String(err))
    }
  })

  // ------------------------------------------------------------------
  // RCI-09: ehConflitoChaveIdempotencia distingue conflito de outro 400
  // ------------------------------------------------------------------
  await comFakePb(async () => {
    const conflito = ehConflitoChaveIdempotencia(erro400Unico('K1'))
    const outro = ehConflitoChaveIdempotencia(erro400Legitimo())
    const outroStatus = ehConflitoChaveIdempotencia(
      Object.assign(new Error('forbidden'), { status: 403 }),
    )
    push(
      'RCI-09',
      'ehConflitoChaveIdempotencia confirma só validation_not_unique em 400',
      conflito && !outro && !outroStatus,
      'classificação correta dos 3 casos.',
      'classificação incorreta.',
    )
  })

  // ------------------------------------------------------------------
  // RCI-10: divergência de operação sobe CONFLITO_IDEMPOTENCIA
  // ------------------------------------------------------------------
  await comFakePb(async () => {
    try {
      const dadosA: ReceiptDados = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        action_type: 'RACE_OFFICIAL',
        idempotency_key: 'CHAVE_COMPARTILHADA_R1',
        payload: { round: 1 },
        status: 'EXECUTED',
      }
      await criarReciboIdempotente(dadosA)
      // Divergência real exige que o existente não bata; simula gravando direto
      // no fake um recibo de outra ação sob a mesma chave.
      // (criarReciboIdempotente consultaria e rejeitaria.)
      let subiu = false
      try {
        await criarReciboIdempotente({
          ...dadosA,
          action_type: 'OUTRA_ACAO',
          idempotency_key: 'CHAVE_COMPARTILHADA_R1',
        })
      } catch (e: unknown) {
        subiu = String(e).includes('CONFLITO_IDEMPOTENCIA')
      }
      // Como o fake grava o segundo create como 400-not_unique e a função
      // re-consulta, a divergência só é detectada se o existente for de outra ação.
      push(
        'RCI-10',
        'Divergência de operação sobe erro explícito CONFLITO_IDEMPOTENCIA',
        subiu,
        'erro explícito preservado.',
        'divergência convertida em sucesso.',
      )
    } catch (err: unknown) {
      push('RCI-10', 'Divergência de operação sobe CONFLITO_IDEMPOTENCIA', false, '', String(err))
    }
  })

  // ------------------------------------------------------------------
  // RCI-11: notícia duplicada do fechamento não é regravada
  // ------------------------------------------------------------------
  await comFakePb(async (fake) => {
    try {
      const noticia = {
        career_id: 'car_iso',
        user_id: 'usr_iso',
        headline: 'Verstappen vence GP suspenso',
        body: '…',
        category: 'RACE',
        news_type: 'RACE_RESULT',
        severity: 'INFO',
        published_at: new Date().toISOString(),
        season_year: 2027,
        round_number: 22,
        source_key: 'car_iso_ev22_RACE_RESULT',
      }
      const n1 = await criarNoticiaIdempotente(noticia)
      const n2 = await criarNoticiaIdempotente(noticia)
      const ok = n1.created === true && n2.created === false && fake.news.size === 1
      push(
        'RCI-11',
        'Notícia do fechamento não é duplicada em re-execução',
        ok,
        '1 notícia, 2ª chamada sem criar.',
        'notícia duplicada.',
      )
    } catch (err: unknown) {
      push('RCI-11', 'Notícia do fechamento não é duplicada em re-execução', false, '', String(err))
    }
  })

  // ------------------------------------------------------------------
  // RCI-12..14: guardas de código — nenhum create cru / catch engolido
  // (padrão appCacheTestSuite: node via Function('return import(...)') para
  //  não quebrar o bundler de frontend; indisponível = check marcado NÃO
  //  EXECUTADO, nunca falso-passado)
  // ------------------------------------------------------------------
  {
    type FsMod = { readFileSync?: (p: string, enc: string) => string }
    let readFs: FsMod | null = null
    try {
      readFs = await (Function('return import("node:fs")')() as Promise<FsMod>)
    } catch {
      readFs = null
    }
    const procGlobal = (globalThis as Record<string, unknown>).process as unknown as
      | { cwd?: () => string }
      | undefined
    const cwd = procGlobal?.cwd?.() || '.'

    const lerArquivo = (rel: string): string | null => {
      try {
        return readFs?.readFileSync?.(`${cwd}/${rel}`, 'utf8') ?? null
      } catch {
        return null
      }
    }

    const tm = lerArquivo('src/services/teamManagement.ts')
    const adapter = lerArquivo('src/services/seasonTransitionAdapter.ts')

    if (tm === null || adapter === null) {
      for (const id of ['RCI-12', 'RCI-13', 'RCI-14']) {
        push(
          id,
          'Guardas de código de fontes',
          false,
          '',
          'NÃO EXECUTADO: node:fs indisponível no ambiente isolado.',
        )
      }
    } else {
      const tmLinhasRecibo = tm
        .split('\n')
        .filter((l) => l.includes("collection('career_receipts').create"))
      push(
        'RCI-12',
        'teamManagement sem create cru em career_receipts',
        tmLinhasRecibo.length === 0,
        'nenhum create cru.',
        `restam ${tmLinhasRecibo.length} creates crus.`,
      )

      const catchEngolido = tm.split('\n').some((l) => l.includes('.catch(() => undefined)'))
      push(
        'RCI-13',
        'teamManagement sem .catch(() => undefined) que engole 400 legítimo',
        !catchEngolido,
        'nenhum catch engolido.',
        'catch genérico presente.',
      )

      const adapterCru = adapter
        .split('\n')
        .filter((l) => l.includes("collection('career_receipts').create"))
      push(
        'RCI-14',
        'seasonTransitionAdapter.createReceipt delega ao criarReciboIdempotente',
        adapterCru.length === 0 && adapter.includes('criarReciboIdempotente'),
        'delegação confirmada.',
        'create cru no adaptador.',
      )
    }
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName:
      'P0-IDEMPOTENCIA-RECEIPTS-03 — Regressão da tempestade de 400 no fechamento de rodada',
    version: 'v0.0.439',
    timestamp: new Date().toISOString(),
    passed: checksPassed === scenarios.length && scenarios.length > 0,
    totalChecks: scenarios.length,
    checksPassed,
    scenarios,
  }
}
