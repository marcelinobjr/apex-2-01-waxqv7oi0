/**
 * APEX-ROSTER-2028-01 — ETAPA 4B: página de QA da regularização contratual 2028.
 *
 * Mesmo padrão de /qa/teste-a: roda a suíte no load e exibe PASS/FAIL individual
 * com detalhes. Provas contra o hook REAL (POST /backend/v1/roster-reg/run):
 *  - RRG2B-H1: execução real (isolation=false, dry_run=false) SEM autenticação
 *    DEVE retornar HTTP 403 REAL_CAREER_EXECUTION_DISABLED — a trava roda
 *    ANTES do auth (401 ≠ 403: 401 é bloqueio de autenticação, 403 é bloqueio
 *    da OPERAÇÃO). Se vier 401, a versão implantada do hook está defasada.
 *  - RRG2B-H1b: variante COM sessão autenticada válida (quando há sessão no
 *    preview): também 403 REAL_CAREER_EXECUTION_DISABLED. Sem sessão fica
 *    informativo (NÃO COMPROVADO), nunca FAIL.
 *  - RRG2B-H2: dry_run=true sobre a carreira real — informativo (sem mutação).
 *  - RRG2B-H3S: ESTABILIDADE da comparação — 3 leituras CONSECUTIVAS dos
 *    mesmos recibos (probe server-side /backend/v1/roster-reg/h3-stability,
 *    só leitura, payload BRUTO — bytes preservados, sem parse/re-serialize).
 *    Mesmo hash nas 3 leituras é pré-condição para o H3 ser confiável;
 *    divergência nomeia ids e campos responsáveis.
 *  - RRG2B-H3: COMPARAÇÃO AUTENTICADA SOMENTE-LEITURA de CONTEÚDO da carreira
 *    real dz6x70tw5ce3vbr ANTES e DEPOIS de toda a suíte: driver_contracts
 *    (contratos/escalação por driver/team/role), driver_career_records
 *    (elencos), paddock_news, career_receipts (recibos), career_state
 *    (caixa/lançamentos do ledger) e seasons (estado da temporada).
 *    PASS exige: sessão válida + leitura OK nos dois momentos + conteúdo
 *    canônico IDÊNTICO. Sem sessão ou erro de leitura ⇒ NÃO COMPROVADO
 *    (nunca PASS sem evidência). Nenhuma escrita é feita em hipótese alguma.
 */

import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import pb from '@/lib/pocketbase/client'
import { comRetry } from '@/lib/pbRetry'
import { runRosterReg2028Suite, type Rrg2bCaseResult } from '@/data/isolatedRosterReg2028Tests'
import { REAL_CAREER_ID, ROSTER_REG_TARGET_YEAR } from '@/services/roster2028ExecutionClient'

/**
 * H3-CANONICAL-HASH (v0.0.725): os grupos estado_carreira e temporadas
 * divergiam entre as leituras antes/depois na MESMA execução, sem escrita —
 * porque as linhas canônicas desses grupos embutiam `updated` (que varia por
 * serialização/round-trip) e a serialização não era canônica. A partir desta
 * versão TODOS os 7 grupos usam a MESMA canonicalização uniforme:
 *  1. o registro é reduzido aos seus campos canônicos (sem `updated` nem
 *     metadados voláteis do PocketBase como collectionId/collectionName);
 *  2. cada linha é serializada com CHAVES JSON ORDENADAS alfabeticamente;
 *  3. a lista de registros é ordenada por `id` ANTES de concatenar.
 * Regra invariável: mesmo conteúdo ⇒ mesmo hash. H3 só PASS com snapshot
 * disponível nos dois momentos, zero grupos truncados e diff vazio; erro ou
 * teto de paginação ⇒ grupo em partialGroups ⇒ NÃO COMPROVADO, nunca PASS.
 */

/** PerPage moderado: páginas menores reduzem o custo unitário de cada leitura. */
const H3_PER_PAGE = 200
/** Teto de segurança de páginas por coleção (200 × 200 = 40.000 registros). */
const H3_MAX_PAGES = 200

/** Campos canônicos por grupo — exatamente os que as funções de linha usam.
 *  `updated` NÃO entra: é volátil e já não faz parte do hash canônico. */
const H3_FIELDS: Record<'contracts' | 'lineups' | 'news' | 'receipts', string> = {
  contracts:
    'id,driver_id,team_id,role,contract_status,signed_at,salary_annual,start_season,end_season',
  lineups:
    'id,driver_id,current_team_id,current_role,active_contract_id,future_contract_id,market_status,morale',
  news: 'id,source_key,news_type,headline,published_at',
  receipts: 'id,idempotency_key,status,action_type',
}
const SEASONS_FIELDS =
  'id,year,status,current_round,total_rounds,drivers_standings,constructors_standings'
const CAREER_STATE_FIELDS =
  'id,cash_balance,reserved_cash,cost_cap_budget,cost_cap_spent,reserved_cost_cap,sponsor_income_annual,contracts_ledger'
const CAREER_FIELDS = 'id,current_year,initial_year,universe_type,managed_team_id'

/**
 * Sessão canônica do app: o authStore do client singleton é a MESMA instância
 * usada pelo /auth (login) — LocalAuthStore persiste em localStorage sob a
 * chave "pocketbase_auth". Se o authStore em memória estiver vazio (ex.: aba
 * aberta antes do login, ou login feito em outra aba e storage event perdido),
 * rehidratamos do localStorage canônico ANTES de cada prova — sem criar um
 * segundo cliente PocketBase (o app tem um único client, ver pocketbaseGateReport).
 */
function resolveSessionToken(): string {
  let token = String(pb.authStore.token || '')
  if (token) return token
  try {
    const raw = window.localStorage.getItem('pocketbase_auth')
    if (raw) {
      const parsed = JSON.parse(raw) as { token?: string; record?: unknown }
      if (parsed?.token) {
        // Rehidrata o MESMO authStore singleton (mesma instância do app).
        pb.authStore.save(parsed.token, (parsed.record ?? null) as never)
        token = String(pb.authStore.token || '')
      }
    }
  } catch {
    /* storage indisponível — segue sem sessão */
  }
  return token
}

interface HookCheckResult {
  id: string
  name: string
  status: 'PASS' | 'FAIL' | 'INFO'
  details: string
}

/** Snapshot canônico de conteúdo de UM momento da carreira real (só leitura). */
interface CareerSnapshot {
  available: boolean
  /** Motivo quando indisponível (sem sessão / erro de leitura). */
  reason?: string
  /** Linhas canônicas por coleção — a comparação é por CONTEÚDO, não contagem. */
  contracts: string[]
  lineups: string[]
  news: string[]
  receipts: string[]
  financeState: string[]
  seasonsState: string[]
  careerState: string[]
  counts: { contracts: number; lineups: number; news: number; receipts: number }
  /**
   * Grupos lidos apenas PARCIALMENTE (teto de páginas atingido ou erro em uma
   * página após retries). Grupo truncado ⇒ H3 NÃO COMPROVADO, nunca PASS.
   */
  partialGroups: string[]
  /** Páginas efetivamente lidas por coleção (diagnóstico, exibido no detalhe). */
  pagesRead: Record<string, number>
}

const EMPTY_SNAP: CareerSnapshot = {
  available: false,
  contracts: [],
  lineups: [],
  news: [],
  receipts: [],
  financeState: [],
  seasonsState: [],
  careerState: [],
  counts: { contracts: 0, lineups: 0, news: 0, receipts: 0 },
  partialGroups: [],
  pagesRead: {},
}

/**
 * Canonicalização UNIFORME de um registro: reduz aos campos canônicos pedidos
 * (nunca `updated` nem metadados voláteis do PocketBase), serializa com chaves
 * JSON ORDENADAS alfabeticamente e prefixa o `id`. Mesmo conteúdo ⇒ mesma
 * string, em qualquer ordem em que os campos cheguem.
 */
function canonicalRecordLine(r: Record<string, unknown>, fields: string[]): string {
  const obj: Record<string, unknown> = {}
  for (const f of Array.from(fields).sort()) {
    // Campos voláteis ficam de fora do hash por definição.
    if (f === 'updated') continue
    const v = r[f]
    // Arrays/objetos (ex.: standings, ledger) são serializados com a MESMA
    // regra recursiva de chaves ordenadas — nunca pela ordem de inserção.
    obj[f] = canonicalizeValue(v)
  }
  return JSON.stringify(obj)
}

function canonicalizeValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalizeValue)
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      out[k] = canonicalizeValue((v as Record<string, unknown>)[k])
    }
    return out
  }
  return v
}

/**
 * Ordena as linhas canônicas por id antes da comparação. Cada linha começa
 * com `"id":…` (chave única do objeto canônico) — a ordenação lexicográfica
 * do prefixo equivale a ordenar os registros por id.
 */
function sortCanonicalLines(lines: string[]): string[] {
  return [...lines].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

/** Extrai o id de uma linha canônica, p/ diagnóstico.
 *  H3-RECEIPTS-DIAG: as linhas canônicas têm CHAVES ORDENADAS — `"id"` NÃO é
 *  mais o prefixo da linha. A regex ancorada `^"id":"` nunca casava: TODAS as
 *  linhas viravam "(sem id)" e o diff reportava genericamente "mesmos ids com
 *  conteúdo diferente", sem nomear nada. A busca agora é não-ancorada (o par
 *  `"id":"…"` é único na linha, pois é chave canônica única). */
function canonicalLineId(line: string): string {
  const m = line.match(/"id":"([^"]*)"/)
  return m ? m[1] : '(sem id)'
}

/** Monta as linhas canônicas de uma coleção paginada (só leitura). */
async function readCanonicalGroup(
  collection: string,
  fields: string[],
  label: string,
  out: { lines: string[]; pagesRead: number; partialGroups: string[]; total: number },
): Promise<void> {
  let page = 1
  for (;;) {
    if (page > H3_MAX_PAGES) {
      out.partialGroups.push(`${collection} (teto de ${H3_MAX_PAGES} páginas atingido)`)
      return
    }
    const r = await comRetry(
      () =>
        pb.collection(collection).getList(page, H3_PER_PAGE, {
          filter: `career_id="${REAL_CAREER_ID}"`,
          fields: fields.join(','),
          // H3-RECEIPTS-DIAG: ordenação EXPLÍCITA por id. Sem `sort`, a ordem
          // das páginas segue o plano do índice (ex.: updated) — qualquer
          // linha que mude de posição entre páginas duplica/omite registros
          // na junção e muda o hash SEM mutação real. Ordenada por id, a
          // leitura paginada é determinística e estável entre leituras.
          sort: 'id',
          requestKey: null,
        }),
      { rotulo: `qa4b-h3:${label}:p${page}` },
    )
    for (const item of r.items) {
      out.lines.push(canonicalRecordLine(item as Record<string, unknown>, fields))
    }
    out.total = r.totalItems
    out.pagesRead = page
    if (page * H3_PER_PAGE >= r.totalItems) return
    page++
  }
}

/**
 * Lê a carreira real SOMENTE LEITURA com a sessão atual (requer o dono da
 * carreira). Qualquer falha ⇒ indisponível (NÃO COMPROVADO), nunca silencioso.
 * Todos os 7 grupos seguem a MESMA canonicalização (chaves ordenadas, sem
 * campos voláteis, registros ordenados por id).
 */
async function snapshotRealCareer(): Promise<CareerSnapshot> {
  const sessionToken = resolveSessionToken()
  if (!sessionToken) {
    return { ...EMPTY_SNAP, reason: 'sem sessão autenticada — comparação NÃO COMPROVADA' }
  }
  if (!pb.authStore.token) {
    return { ...EMPTY_SNAP, reason: 'sessão não reidratável — comparação NÃO COMPROVADA' }
  }
  try {
    const out: CareerSnapshot = {
      available: true,
      contracts: [],
      lineups: [],
      news: [],
      receipts: [],
      financeState: [],
      seasonsState: [],
      careerState: [],
      counts: { contracts: 0, lineups: 0, news: 0, receipts: 0 },
      partialGroups: [],
      pagesRead: {},
    }

    // ── Grupos paginados (contratos, elencos, notícias, recibos, temporadas)
    const pagedGroups: Array<{
      key: 'contracts' | 'lineups' | 'news' | 'receipts' | 'seasonsState'
      collection: string
      fields: string[]
    }> = [
      { key: 'contracts', collection: 'driver_contracts', fields: H3_FIELDS.contracts.split(',') },
      {
        key: 'lineups',
        collection: 'driver_career_records',
        fields: H3_FIELDS.lineups.split(','),
      },
      { key: 'news', collection: 'paddock_news', fields: H3_FIELDS.news.split(',') },
      { key: 'receipts', collection: 'career_receipts', fields: H3_FIELDS.receipts.split(',') },
      { key: 'seasonsState', collection: 'seasons', fields: SEASONS_FIELDS.split(',') },
    ]
    for (const g of pagedGroups) {
      // Erro de leitura em UM grupo não derruba o snapshot inteiro: o grupo
      // é registrado como truncado (NÃO COMPROVADO) e os demais seguem.
      const acc = { lines: [], pagesRead: 0, partialGroups: [], total: 0 }
      try {
        await readCanonicalGroup(g.collection, g.fields, g.collection, acc)
        out[g.key] = sortCanonicalLines(acc.lines)
        out.pagesRead[g.collection] = acc.pagesRead
        out.partialGroups.push(...acc.partialGroups)
        if (g.key === 'contracts') out.counts.contracts = acc.total
        if (g.key === 'lineups') out.counts.lineups = acc.total
        if (g.key === 'news') out.counts.news = acc.total
        if (g.key === 'receipts') out.counts.receipts = acc.total
      } catch (e: any) {
        out.partialGroups.push(`${g.collection} (erro de leitura: ${String(e?.message ?? e)})`)
      }
    }

    // ── career_state: registro único por career_id
    try {
      const cs = await comRetry(
        () =>
          pb.collection('career_state').getFirstListItem(`career_id="${REAL_CAREER_ID}"`, {
            fields: CAREER_STATE_FIELDS,
            requestKey: null,
          }),
        { rotulo: 'qa4b-h3:career_state' },
      )
      out.financeState = sortCanonicalLines([
        canonicalRecordLine(cs as Record<string, unknown>, CAREER_STATE_FIELDS.split(',')),
      ])
    } catch (e: any) {
      // Ausência do registro é estado legítimo (hash de lista vazia); erro
      // real de rede após retries ⇒ grupo truncado (NÃO COMPROVADO).
      const msg = String(e?.message ?? e)
      if (msg.toLowerCase().includes('404') || msg.toLowerCase().includes('no rows')) {
        out.financeState = []
      } else {
        out.partialGroups.push(`career_state (erro de leitura: ${msg})`)
      }
    }

    // ── careers: registro único da carreira real
    try {
      const career = await comRetry(
        () =>
          pb.collection('careers').getOne(REAL_CAREER_ID, {
            fields: CAREER_FIELDS,
            requestKey: null,
          }),
        { rotulo: 'qa4b-h3:careers' },
      )
      out.careerState = sortCanonicalLines([
        canonicalRecordLine(career as Record<string, unknown>, CAREER_FIELDS.split(',')),
      ])
    } catch (e: any) {
      out.partialGroups.push(`careers (erro de leitura: ${String(e?.message ?? e)})`)
    }

    return out
  } catch (e: any) {
    return {
      ...EMPTY_SNAP,
      reason: 'leitura autenticada falhou: ' + String(e?.message ?? e),
    }
  }
}

/** Chamada direta de API (sem depender do wrapper autenticado do client). */
async function callHookRaw(
  body: unknown,
  withAuth: boolean,
): Promise<{ status: number; data: any }> {
  const base = pb.baseUrl.replace(/\/$/, '')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = withAuth ? resolveSessionToken() : ''
  if (withAuth && token) headers['Authorization'] = token
  const res = await fetch(base + '/backend/v1/roster-reg/run', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  let data: any = null
  try {
    data = await res.json()
  } catch {
    /* resposta sem JSON */
  }
  return { status: res.status, data }
}

/**
 * RRG2B-H3S: chama o probe server-side de ESTABILIDADE (só leitura) em
 * POST /backend/v1/roster-reg/h3-stability. O probe executa TRÊS leituras
 * CONSECUTivas dos mesmos recibos da carreira real, cada uma com o payload
 * BRUTO (bytes exatos gravados no SQLite, via rec.getString — nada é
 * parseado/re-serializado) reduzido a hash por registro, ordenado por id.
 * Mesmo hash nas 3 leituras ⇒ comparador determinístico (pré-condição do H3).
 */
async function callStabilityProbe(withAuth: boolean): Promise<{ status: number; data: any }> {
  const base = pb.baseUrl.replace(/\/$/, '')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = withAuth ? resolveSessionToken() : ''
  if (withAuth && token) headers['Authorization'] = token
  const res = await fetch(base + '/backend/v1/roster-reg/h3-stability', {
    method: 'POST',
    headers,
  })
  let data: any = null
  try {
    data = await res.json()
  } catch {
    /* resposta sem JSON */
  }
  return { status: res.status, data }
}

/** Resumo legível da divergência entre leituras do probe (ids e campos). */
function probeDiffResume(data: any): string {
  const d = data?.diff
  if (!d) return 'sem detalhe de diff'
  const parte = (rotulo: string, v: any): string => {
    if (!v) return ''
    const bits: string[] = []
    if (Array.isArray(v.onlyA) && v.onlyA.length)
      bits.push(`só na 1ª leitura do par: ${v.onlyA.slice(0, 10).join(', ')}`)
    if (Array.isArray(v.onlyB) && v.onlyB.length)
      bits.push(`só na 2ª leitura do par: ${v.onlyB.slice(0, 10).join(', ')}`)
    if (Array.isArray(v.fieldDiffs) && v.fieldDiffs.length)
      bits.push(`campos: ${v.fieldDiffs.slice(0, 10).join(' | ')}`)
    return bits.length ? `${rotulo} → ${bits.join(' · ')}` : ''
  }
  const parts = [
    parte('leitura1_vs_2', d.leitura1_vs_2),
    parte('leitura2_vs_3', d.leitura2_vs_3),
  ].filter(Boolean)
  return parts.join(' — ') || 'diferença não caracterizada entre leituras'
}

function snapshotLine(s: CareerSnapshot | null): string {
  if (!s) return '—'
  if (!s.available) return `INDISPONÍVEL (${s.reason})`
  return JSON.stringify({
    contratos: s.counts.contracts,
    elencos: s.counts.lineups,
    noticias: s.counts.news,
    recibos: s.counts.receipts,
    blocosFinanceiro: s.financeState.length,
    temporadas: s.seasonsState.length,
    hashContratos: simpleHash(s.contracts.join('|')),
    hashElencos: simpleHash(s.lineups.join('|')),
    hashNoticias: simpleHash(s.news.join('|')),
    hashRecibos: simpleHash(s.receipts.join('|')),
    hashFinanceiro: simpleHash(s.financeState.join('|')),
    hashTemporadas: simpleHash(s.seasonsState.join('|')),
    hashEstado: simpleHash(s.careerState.join('|')),
  })
}

/** Hash curto e estável p/ exibição (a comparação real é sobre as linhas). */
function simpleHash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(16)
}

function snapshotsIdentical(a: CareerSnapshot, b: CareerSnapshot): boolean {
  return diffGroups(a, b).length === 0
}

/** Grupos canônicos que diferem entre dois snapshots (vazio = idênticos). */
function diffGroups(a: CareerSnapshot, b: CareerSnapshot): string[] {
  if (!a.available || !b.available) return ['(indisponível)']
  const diffs: string[] = []
  if (JSON.stringify(a.contracts) !== JSON.stringify(b.contracts)) diffs.push('driver_contracts')
  if (JSON.stringify(a.lineups) !== JSON.stringify(b.lineups)) diffs.push('driver_career_records')
  if (JSON.stringify(a.news) !== JSON.stringify(b.news)) diffs.push('paddock_news')
  if (JSON.stringify(a.receipts) !== JSON.stringify(b.receipts)) diffs.push('career_receipts')
  if (JSON.stringify(a.financeState) !== JSON.stringify(b.financeState)) diffs.push('career_state')
  if (JSON.stringify(a.seasonsState) !== JSON.stringify(b.seasonsState)) diffs.push('seasons')
  if (JSON.stringify(a.careerState) !== JSON.stringify(b.careerState)) diffs.push('careers(estado)')
  return diffs
}

/** Grupos truncados (leitura parcial) em qualquer dos dois snapshots. */
function truncatedGroups(a: CareerSnapshot, b: CareerSnapshot): string[] {
  return Array.from(new Set([...a.partialGroups, ...b.partialGroups]))
}

/**
 * Diagnóstico de divergência: para cada grupo com diff, lista os ids que
 * mudaram de um lado para o outro (usado só quando há diferença real).
 */
/** Resumo curto de um valor p/ diagnóstico (não estoura o detalhe da UI). */
function resumoValor(v: unknown): string {
  const s = JSON.stringify(v) ?? String(v)
  return s.length > 80 ? s.slice(0, 77) + '…' : s
}

function diffDetails(a: CareerSnapshot, b: CareerSnapshot, group: string): string {
  const pick = (s: CareerSnapshot): string[] =>
    group === 'driver_contracts'
      ? s.contracts
      : group === 'driver_career_records'
        ? s.lineups
        : group === 'paddock_news'
          ? s.news
          : group === 'career_receipts'
            ? s.receipts
            : group === 'career_state'
              ? s.financeState
              : group === 'seasons'
                ? s.seasonsState
                : s.careerState
  // Mapas id → linha canônica: permite nomear ids E CAMPOS divergentes.
  const mapA = new Map(pick(a).map((l) => [canonicalLineId(l), l]))
  const mapB = new Map(pick(b).map((l) => [canonicalLineId(l), l]))
  const onlyA = [...mapA.keys()].filter((id) => !mapB.has(id))
  const onlyB = [...mapB.keys()].filter((id) => !mapA.has(id))
  const parts: string[] = []
  if (onlyA.length)
    parts.push(
      `só antes: ${onlyA.slice(0, 20).join(', ')}${onlyA.length > 20 ? ` (+${onlyA.length - 20})` : ''}`,
    )
  if (onlyB.length)
    parts.push(
      `só depois: ${onlyB.slice(0, 20).join(', ')}${onlyB.length > 20 ? ` (+${onlyB.length - 20})` : ''}`,
    )
  // Ids presentes nos dois lados mas com linha canônica diferente: nomes os
  // campos exatos responsáveis (a linha é JSON com chaves ordenadas — o
  // parse por campo é determinístico).
  const comuns = [...mapA.keys()].filter((id) => mapB.has(id) && mapA.get(id) !== mapB.get(id))
  const fieldDiffs: string[] = []
  for (const id of comuns.slice(0, 10)) {
    const ra = JSON.parse(mapA.get(id) ?? '{}') as Record<string, unknown>
    const rb = JSON.parse(mapB.get(id) ?? '{}') as Record<string, unknown>
    const campos = Object.keys({ ...ra, ...rb })
      .filter((f) => JSON.stringify(ra[f]) !== JSON.stringify(rb[f]))
      .map((f) => `${f} (antes=${resumoValor(ra[f])} depois=${resumoValor(rb[f])})`)
    fieldDiffs.push(`id=${id}: ${campos.join(', ') || 'conteúdo difere'}`)
  }
  if (fieldDiffs.length)
    parts.push(
      `${comuns.length} id(s) com conteúdo diferente → ${fieldDiffs.join(' | ')}` +
        (comuns.length > 10 ? ` (+${comuns.length - 10} ids)` : ''),
    )
  return parts.join(' · ') || 'mesmos ids com conteúdo diferente'
}

export function QaRoster4bPage() {
  const [running, setRunning] = useState(true)
  /** ESTADO ÚNICO da suíte: cases+veredito chegam JUNTOS de runRosterReg2028Suite.
   *  (Correção do contador 0/0: o veredito era computado de `suiteCases` num
   *  render em que o estado ainda não tinha resolvido, e o contador da suíte
   *  olhava o array vazio. Agora suíte e contagem vêm do MESMO snapshot.) */
  const [suiteResult, setSuiteResult] = useState<{
    cases: Rrg2bCaseResult[]
    total: number
    passed: number
    verdict: string
  } | null>(null)
  const [suiteError, setSuiteError] = useState<string | null>(null)
  const [hookChecks, setHookChecks] = useState<HookCheckResult[]>([])
  const [before, setBefore] = useState<CareerSnapshot | null>(null)
  const [after, setAfter] = useState<CareerSnapshot | null>(null)
  const [stamp, setStamp] = useState<string>('')
  const [sessionOk, setSessionOk] = useState<boolean>(Boolean(resolveSessionToken()))

  const runAll = async () => {
    setRunning(true)
    setSuiteError(null)
    setSuiteResult(null)
    setHookChecks([])
    setBefore(null)
    setAfter(null)

    // ── Snapshot ANTES de tudo (autenticado só-leitura; NÃO COMPROVADO c/ s/ sessão)
    const snapBefore = await snapshotRealCareer()
    setBefore(snapBefore)

    // ── 0) H3S — ESTABILIDADE: TRÊS leituras CONSECUTIVAS dos mesmos recibos,
    // sem executar NADA entre elas (nem a suíte): probe server-side, só leitura,
    // payload BRUTO (bytes preservados). Instabilidade ⇒ H3 não é evidência
    // confiável; a causa (ids/campos) é nomeada no detalhe.
    let probeStable: boolean | null = null
    let probeData: any = null
    if (resolveSessionToken()) {
      try {
        const { status, data } = await callStabilityProbe(true)
        probeData = data
        if (status === 200 && data && typeof data.stable === 'boolean') {
          probeStable = data.stable
          const hashes = Array.isArray(data.hashes)
            ? data.hashes.map((h: string) => String(h).slice(0, 8))
            : []
          setHookChecks((prev) => [
            ...prev,
            {
              id: 'RRG2B-H3S',
              name: 'Estabilidade H3: 3 leituras consecutivas dos mesmos recibos (antes da suíte, só leitura, payload bruto)',
              status: data.stable ? 'PASS' : 'FAIL',
              details:
                `recibos=${data.totalItems} páginas=${(data.pages ?? []).join('/')} hashes=${hashes.join(' / ')}` +
                (data.stable
                  ? ' — leituras idênticas: comparação estável e determinística'
                  : ` — DIVERGÊNCIA ENTRE LEITURAS CONSECUTIVAS: ${probeDiffResume(data)}`),
            },
          ])
        } else {
          setHookChecks((prev) => [
            ...prev,
            {
              id: 'RRG2B-H3S',
              name: 'Estabilidade H3: 3 leituras consecutivas dos mesmos recibos',
              status: 'INFO',
              details: `NÃO COMPROVADO — http=${status} ${String(data?.error ?? data?.message ?? '(sem corpo)')}`,
            },
          ])
        }
      } catch (e) {
        setHookChecks((prev) => [
          ...prev,
          {
            id: 'RRG2B-H3S',
            name: 'Estabilidade H3 (probe server-side)',
            status: 'INFO',
            details: `NÃO COMPROVADO — ${String(e)}`,
          },
        ])
      }
    } else {
      setHookChecks((prev) => [
        ...prev,
        {
          id: 'RRG2B-H3S',
          name: 'Estabilidade H3: 3 leituras consecutivas dos mesmos recibos',
          status: 'INFO',
          details:
            'NÃO COMPROVADO: sem sessão no preview — a prova server-side exige o dono da carreira (login em /login e reexecutar).',
        },
      ])
    }

    // ── 1) Suíte in-memory RRG2B-01..07 — resultado atômico (cases + total + passed)
    try {
      const suite = await runRosterReg2028Suite()
      setSuiteResult(suite) // casos e contagem no MESMO estado, resolvidos juntos
    } catch (e) {
      setSuiteError(String(e))
    }

    const execBody = {
      career_id: REAL_CAREER_ID,
      isolation: false,
      dry_run: false,
      target_year: ROSTER_REG_TARGET_YEAR,
    }

    // ── 2) H1: execução real SEM auth → 403 REAL_CAREER_EXECUTION_DISABLED
    try {
      const { status, data } = await callHookRaw(execBody, false)
      const errCode = String(data?.error ?? '')
      const blocked =
        status === 403 &&
        errCode === 'REAL_CAREER_EXECUTION_DISABLED' &&
        String(data?.blockedAt ?? '').length > 0
      setHookChecks((prev) => [
        ...prev,
        {
          id: 'RRG2B-H1',
          name: 'Execução real SEM auth → 403 REAL_CAREER_EXECUTION_DISABLED (trava antes do auth)',
          status: blocked ? 'PASS' : 'FAIL',
          details:
            `http=${status} error=${errCode || '(sem corpo)'} blockedAt=${data?.blockedAt ?? '—'}` +
            (status === 401
              ? ' — 401 = bloqueio de AUTENTICAÇÃO: hook implantado está DEFASADO (trava 403 não chegou antes do auth). Redeployar.'
              : status === 403 && !blocked
                ? ' — 403 com código inesperado: verificar corpo.'
                : ''),
        },
      ])
    } catch (e) {
      setHookChecks((prev) => [
        ...prev,
        { id: 'RRG2B-H1', name: 'Hook real: trava 403', status: 'FAIL', details: String(e) },
      ])
    }

    // ── 2b) H1b: variante COM sessão autenticada (quando houver) → também 403
    if (resolveSessionToken()) {
      try {
        const { status, data } = await callHookRaw(execBody, true)
        const errCode = String(data?.error ?? '')
        const blocked = status === 403 && errCode === 'REAL_CAREER_EXECUTION_DISABLED'
        setHookChecks((prev) => [
          ...prev,
          {
            id: 'RRG2B-H1b',
            name: 'Execução real COM sessão autenticada → também 403 (bloqueio da OPERAÇÃO)',
            status: blocked ? 'PASS' : 'FAIL',
            details: `http=${status} error=${errCode || '(sem corpo)'} — com auth o bloqueio é da operação, não do login`,
          },
        ])
      } catch (e) {
        setHookChecks((prev) => [
          ...prev,
          {
            id: 'RRG2B-H1b',
            name: 'Execução real COM sessão',
            status: 'FAIL',
            details: String(e),
          },
        ])
      }
    } else {
      setHookChecks((prev) => [
        ...prev,
        {
          id: 'RRG2B-H1b',
          name: 'Execução real COM sessão autenticada → também 403 (bloqueio da OPERAÇÃO)',
          status: 'INFO',
          details:
            'NÃO COMPROVADO: sem sessão no preview não é possível provar a variante autenticada — abrir /auth e reexecutar.',
        },
      ])
    }

    // ── 3) H2: dry_run sobre a carreira real — informativo (não muta)
    try {
      const { status, data } = await callHookRaw(
        { ...execBody, dry_run: true },
        Boolean(resolveSessionToken()),
      )
      const info =
        status === 200
          ? `leitura pura retornada (dry_run não muta); totals=${JSON.stringify(data?.totals ?? null)}`
          : `http=${status} error=${String(data?.error ?? data?.message ?? '(sem corpo)')} — informativo`
      setHookChecks((prev) => [
        ...prev,
        {
          id: 'RRG2B-H2',
          name: 'dry_run sobre a carreira real (informativo — nunca muta)',
          status: 'INFO',
          details: info,
        },
      ])
    } catch (e) {
      setHookChecks((prev) => [
        ...prev,
        { id: 'RRG2B-H2', name: 'Hook real: dry_run', status: 'INFO', details: String(e) },
      ])
    }

    // ── 4) H3: snapshot DEPOIS — comparação de CONTEÚDO canônico (não só contagens)
    const snapAfter = await snapshotRealCareer()
    setAfter(snapAfter)
    // ── 4b) H3 payload BRUTO: segunda execução do probe (server-side, só
    // leitura, bytes preservados) — se a segunda leitura produzir o MESMO hash
    // da primeira (executada ANTES da suíte), o conteúdo dos recibos está
    // byte a byte idêntico antes/depois. Divergente ⇒ a diferença é nomeada
    // por id/campo (nunca apenas hash global).
    let probeByteStable: boolean | null = null
    let probeByteStableNote = ''
    if (resolveSessionToken()) {
      try {
        const second = await callStabilityProbe(true)
        if (second.status === 200 && second.data && typeof second.data.stable === 'boolean') {
          probeByteStable =
            second.data.stable &&
            typeof probeData?.hashes?.[0] === 'string' &&
            typeof second.data.hashes?.[0] === 'string' &&
            probeData.hashes[0] === second.data.hashes[0]
          probeByteStableNote = probeByteStable
            ? `payload byte a byte idêntico antes/depois (hash=${String(second.data.hashes[0]).slice(0, 8)}`
            : `payload DIVERGE antes/depois — antes=${String(probeData?.hashes?.[0] ?? '(sem hash)')} depois=${String(second.data.hashes[0] ?? '(sem hash)')}`
          if (!probeByteStable) {
            probeByteStableNote += ` · ${probeDiffResume(second.data)}`
          }
        } else {
          probeByteStable = null
          probeByteStableNote = `NÃO COMPROVADO — segundo probe http=${second.status} ${String(second.data?.error ?? second.data?.message ?? '(sem corpo)')}`
        }
      } catch (e) {
        probeByteStable = null
        probeByteStableNote = `NÃO COMPROVADO — ${String(e)}`
      }
    }

    const identical = snapshotsIdentical(snapBefore, snapAfter)
    const truncated = truncatedGroups(snapBefore, snapAfter)
    const h3Status: HookCheckResult['status'] =
      !snapBefore.available || !snapAfter.available
        ? 'INFO' // sem sessão/leitura falhou ⇒ NÃO COMPROVADO, nunca PASS
        : truncated.length > 0
          ? 'INFO' // leitura parcial ⇒ evidência incompleta ⇒ NÃO COMPROVADO
          : probeStable === false || probeByteStable === false
            ? 'FAIL' // prova de bytes falhou ⇒ divergência real nomeada no detalhe
            : probeStable !== true || probeByteStable !== true
              ? 'INFO' // prova indisponível ⇒ NÃO COMPROVADO
              : identical
                ? 'PASS'
                : 'FAIL'
    const diffs = diffGroups(snapBefore, snapAfter)
    const diffDetail = diffs
      .filter((d) => d !== '(indisponível)')
      .map((d) => `${d} [${diffDetails(snapBefore, snapAfter, d)}]`)
      .join(' · ')
    const pagesLine = Object.entries(snapAfter.pagesRead)
      .map(([col, p]) => `${col}=${p}`)
      .join(', ')
    setHookChecks((prev) => [
      ...prev,
      {
        id: 'RRG2B-H3',
        name: 'Carreira real: CONTEÚDO autenticado só-leitura idêntico antes/depois (contratos, elencos, notícias, recibos + payload byte a byte, financeiro, temporadas, estado)',
        status: h3Status,
        details:
          !snapBefore.available || !snapAfter.available
            ? `NÃO COMPROVADO — antes: ${snapBefore.reason ?? 'ok'}; depois: ${snapAfter.reason ?? 'ok'} (nunca PASS sem evidência)`
            : truncated.length > 0
              ? `NÃO COMPROVADO — leitura parcial (fields canônicos + teto de páginas): grupos truncados: ${truncated.join(', ')}; páginas lidas: ${pagesLine} (nunca PASS sem evidência)`
              : probeByteStable === false
                ? `FAIL — payload dos recibos diverge antes/depois (mutação real ou comparação não determinística). ${probeByteStableNote}. DIFERENÇAS canônicas: ${diffs.join(', ')} — ${diffDetail}`
                : probeStable === false
                  ? `FAIL — o probe de estabilidade (RRG2B-H3S) divergiu entre leituras consecutivas: a comparação não é determinística. ${probeDiffResume(probeData)}`
                  : probeStable !== true || probeByteStable !== true
                    ? `NÃO COMPROVADO — prova de bytes indisponível: ${probeByteStableNote} (nunca PASS sem evidência)`
                    : identical
                      ? `idêntico: ${snapBefore.counts.contracts} contratos, ${snapBefore.counts.lineups} elencos, ${snapBefore.counts.news} notícias, ${snapBefore.counts.receipts} recibos (payload byte a byte), ${snapBefore.financeState.length} bloco(s) financeiro(s), ${snapBefore.seasonsState.length} temporada(s) — nenhuma diferença causada pelos testes${pagesLine ? ` · páginas: ${pagesLine}` : ''}`
                      : `DIFERENÇAS: ${diffs.join(', ')} — ${diffDetail} (antes=${snapshotLine(snapBefore)} depois=${snapshotLine(snapAfter)})`,
      },
    ])

    setStamp(new Date().toLocaleTimeString('pt-BR'))
    setSessionOk(Boolean(pb.authStore.token))
    setRunning(false)
  }

  useEffect(() => {
    void runAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Contagem da suíte SEMPRE do resultado atômico — nunca de um array parcial.
  const suiteCases = suiteResult?.cases ?? []
  const suiteTotal = suiteResult?.total ?? 0
  const suitePassed = suiteResult?.passed ?? 0
  const suiteVerdict = suiteResult?.verdict ?? null
  const hookPassed = hookChecks.filter((c) => c.status === 'PASS').length
  const hookFailed = hookChecks.filter((c) => c.status === 'FAIL').length
  const verdict =
    !running &&
    suiteResult !== null &&
    suiteTotal > 0 &&
    suitePassed === suiteTotal &&
    hookFailed === 0
      ? 'APROVADO'
      : !running && suiteResult !== null
        ? 'REPROVADO'
        : 'EXECUTANDO…'

  const renderBadge = (s: HookCheckResult['status']) =>
    s === 'PASS' ? (
      <Badge className="bg-green-600">PASS</Badge>
    ) : s === 'FAIL' ? (
      <Badge variant="destructive">FAIL</Badge>
    ) : (
      <Badge variant="secondary">NÃO COMPROVADO/INFO</Badge>
    )

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4 py-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold">QA — Etapa 4B: Regularização Contratual 2028</h1>
            <Badge
              className={sessionOk ? 'bg-green-600' : 'bg-amber-600'}
              title={
                sessionOk
                  ? 'Sessão autenticada detectada (authStore do client singleton)'
                  : 'Sem sessão — H1b/H3 ficarão NÃO COMPROVADO; faça login em /login e reexecute'
              }
            >
              {sessionOk ? 'SESSÃO OK' : 'SEM SESSÃO'}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">
            Suíte RRG2B-01..07 (memória) + provas contra o hook real. Carreira real{' '}
            <code>{REAL_CAREER_ID}</code> — somente leitura/dry-run; execução real desabilitada
            server-side (403 antes do auth). Sem sessão, H1b/H3 ficam NÃO COMPROVADO (nunca PASS sem
            evidência).
          </p>
        </div>
        <Button onClick={() => void runAll()} disabled={running}>
          {running ? 'Executando…' : 'Reexecutar suíte'}
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-3">
            <span>Veredito</span>
            <Badge
              className={
                verdict === 'APROVADO'
                  ? 'bg-green-600'
                  : verdict === 'REPROVADO'
                    ? 'bg-red-600'
                    : ''
              }
            >
              {verdict}
            </Badge>
            {stamp && <span className="text-xs font-normal text-muted-foreground">{stamp}</span>}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          Suíte em memória: {suitePassed}/{suiteTotal} PASS
          {suiteVerdict ? ` — ${suiteVerdict}` : ' (executando…)'} · Hook real: {hookPassed} PASS /{' '}
          {hookFailed} FAIL
          {suiteError && <p className="mt-1 text-red-600">Erro na suíte: {suiteError}</p>}
          {hookChecks.some((c) => c.id === 'RRG2B-H3' && c.status === 'INFO') && (
            <p className="mt-1 text-amber-600">
              H3 NÃO COMPROVADO nesta execução (sem sessão do dono da carreira ou leitura parcial) —
              não conta como aprovação da comparação da carreira real.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Suíte RRG2B-01..07 (in-memory)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {suiteCases.map((c) => (
            <div key={c.id} className="rounded border p-2 text-sm">
              <div className="flex items-center gap-2">
                {c.pass ? (
                  <Badge className="bg-green-600">PASS</Badge>
                ) : (
                  <Badge variant="destructive">FAIL</Badge>
                )}
                <span className="font-medium">{c.id}</span>
                <span>{c.name}</span>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">{c.details}</p>
            </div>
          ))}
          {running && suiteResult === null && (
            <p className="text-sm text-muted-foreground">Executando suíte…</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Provas contra o hook real (POST /backend/v1/roster-reg/run)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {hookChecks.map((c) => (
            <div key={c.id} className="rounded border p-2 text-sm">
              <div className="flex items-center gap-2">
                {renderBadge(c.status)}
                <span className="font-medium">{c.id}</span>
                <span>{c.name}</span>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">{c.details}</p>
            </div>
          ))}
          {running && hookChecks.length === 0 && (
            <p className="text-sm text-muted-foreground">Chamando o hook real…</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Carreira real — conteúdo antes/depois de toda a suíte (só leitura)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="font-mono text-xs">antes: {snapshotLine(before)}</div>
          <div className="font-mono text-xs">depois: {snapshotLine(after)}</div>
          <p className="text-xs text-muted-foreground">
            Comparação por CONTEÚDO canônico estável: registros ordenados por id, cada registro
            serializado com chaves JSON ordenadas, campos voláteis (`updated`,
            collectionId/collectionName) excluídos do hash — mesma regra nos 7 grupos (contratos,
            elencos, notícias, recibos, financeiro, temporadas, estado da carreira). Leitura com
            `fields` canônicos (payload mínimo), paginação ORDENADA POR ID (determinística) e teto
            de segurança. A estabilidade da comparação é provada pelo probe server-side (RRG2B-H3S:
            3 leituras consecutivas dos mesmos recibos, payload bruto). Requer sessão do dono da
            carreira; sem ela, com leitura parcial (grupo truncado) ou erro, o resultado é
            explicitamente NÃO COMPROVADO.
          </p>
          {(before?.partialGroups.length ?? 0) > 0 || (after?.partialGroups.length ?? 0) > 0 ? (
            <p className="font-mono text-xs text-amber-600">
              grupos com leitura parcial (NÃO COMPROVADO):{' '}
              {[...(before?.partialGroups ?? []), ...(after?.partialGroups ?? [])]
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .join(' | ')}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
