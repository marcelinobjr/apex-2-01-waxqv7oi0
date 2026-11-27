/**
 * paddockNewsView — APEX GP Manager 2.0
 * TICKET: NEWS-DETAILS-02 (14/11/2026)
 *
 * Helpers PUROS de exibição da página /noticias. A página só lê a coleção
 * `paddock_news`; nada aqui calcula notícia nem toca no banco.
 *
 *  1. substituirIdsPorNomes — fallback de EXIBIÇÃO: notícias antigas gravaram o
 *     id interno ("pil_0027") no corpo. Na renderização o id conhecido é
 *     trocado pelo nome canônico, sem regravar a coleção.
 *  2. ordenarEAgrupar — agrupa por etapa (round) dentro do ano, da mais
 *     recente para a mais antiga, com opção de ordenação por ano.
 */

/** Subconjunto dos campos de `paddock_news` que a exibição usa. */
export interface NewsRecordLike {
  season_year: number
  round_number?: number
  track_name?: string
  headline: string
  body?: string
  driver_id?: string
  driver_name?: string
  team_id?: string
  team_name?: string
  published_at?: string
}

/**
 * NEWS-UNREAD-01 (15/11/2026): 'novas' é a ordem padrão agora — as não vistas
 * vêm primeiro, do mais recente para o mais antigo, independentemente da etapa.
 * 'etapa' e 'ano' continuam para quem quer navegar por rodada/temporada.
 */
export type OrdemNoticias = 'novas' | 'etapa' | 'ano'

/**
 * v0.0.791 — decodificador de bytes compartilhado do cliente: TextDecoder
 * NATIVO, sem laço de concatenação de strings (`+=` em laço copia a string
 * acumulada e estoura a pilha no navegador com buffers de ~10^5 bytes).
 * Fonte única também usada pelo core da inversão (commissionerSwapService).
 */
const BYTES_DECODER: TextDecoder | null =
  typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null

export function decodificarBytesParaTexto(arr: ArrayLike<number>): string {
  if (BYTES_DECODER) {
    return BYTES_DECODER.decode(
      arr instanceof Uint8Array ? arr : new Uint8Array(arr as ArrayLike<number>),
    )
  }
  // Fallback degenerado (ambiente sem TextDecoder): laço simples, sem spread.
  let txt = ''
  for (let i = 0; i < arr.length; i++) txt += String.fromCharCode(arr[i] & 0xff)
  return txt
}

/**
 * NEWS-BYTES-01: PocketBase devolve campo JSON como BYTES (array de números)
 * em algumas respostas (o hook do servidor já sabia disso — ver comentário em
 * news_sync.js). No cliente o mesmo defeito aparece: `contracts_ledger` pode
 * chegar como Uint8Array/number[] em vez de objeto. Normaliza as três formas.
 */
export function parseJsonPossivelmenteBytes<T = unknown>(bruto: unknown): T | null {
  try {
    if (!bruto) return null
    if (typeof bruto === 'object' && !Array.isArray(bruto)) return bruto as T
    let txt = ''
    if (typeof bruto === 'string') {
      txt = bruto
    } else if (bruto instanceof Uint8Array || ArrayBuffer.isView(bruto) || Array.isArray(bruto)) {
      const arr = Array.from(bruto as ArrayLike<number>)
      if (arr.length === 0) return null
      // v0.0.791: TextDecoder NATIVO, sem laço de concatenação de strings —
      // a concatenação por blocos (`+=`) copiava a string acumulada a cada
      // passo e estourava a pilha no navegador com ~10^5 bytes (RangeError,
      // tela preta). TextDecoder decodifica tudo de uma vez, em código nativo.
      txt = decodificarBytesParaTexto(arr)
    } else {
      return null
    }
    const v = JSON.parse(txt)
    return v && typeof v === 'object' ? (v as T) : null
  } catch {
    return null
  }
}

export function normalizarTexto(s: string): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Mapa id→nome construído a partir do PRÓPRIO feed: qualquer notícia que traz
 * driver_id/driver_name (ou team_id/team_name) ensina o par para as demais —
 * inclusive para aquelas antigas que só têm o id no corpo.
 */
export function construirMapaNomes(noticias: NewsRecordLike[]): Map<string, string> {
  const mapa = new Map<string, string>()
  for (const n of noticias) {
    if (n.driver_id && n.driver_name && !mapa.has(n.driver_id)) {
      mapa.set(n.driver_id, n.driver_name)
    }
    if (n.team_id && n.team_name && !mapa.has(n.team_id)) {
      mapa.set(n.team_id, n.team_name)
    }
  }
  return mapa
}

const PADRAO_ID = /\b(?:pil|driver|drv|team|gen)_[A-Za-z0-9]+\b/g

/**
 * DRIVER-NAME-03 (19/11/2026): o mapa do feed não resolve ids que nenhuma
 * notícia publicada nomeou — era o caso dos novatos gerados (`gen_*`), cujo
 * registro vive fora da coleção `drivers`. O ledger da carreira (gravado em
 * `career_state.contracts_ledger`) é a fonte: nomes de novatos gerados, de
 * ciclos de vida (aposentadoria) e de lesões passam a alimentar o mapa de
 * EXIBIÇÃO. Nada aqui regrava notícia — é resolução só na renderização.
 */
export interface CareerLedgerLike {
  generatedRookies?: Array<{
    id?: string
    name?: string
    driverName?: string
    displayName?: string
  }>
  driverLifecycles?: Record<string, { driverName?: string; name?: string }>
  injuryLedger?: {
    active?: Record<string, { driverName?: string }>
    history?: Array<{ driverId?: string; driverName?: string }>
    injurySubstitutes?: Record<string, string>
  }
}

export function construirMapaNomesDoLedger(
  ledger: CareerLedgerLike | null | undefined,
  mapa: Map<string, string>,
): void {
  if (!ledger || typeof ledger !== 'object') return
  const l = ledger
  const incluir = (id?: string, nome?: string) => {
    const i = String(id || '').trim()
    const n = String(nome || '').trim()
    if (i && n && !mapa.has(i)) mapa.set(i, n)
  }
  for (const r of Array.isArray(l.generatedRookies) ? l.generatedRookies : []) {
    incluir(r?.id, r?.name || r?.driverName || r?.displayName)
  }
  for (const [id, lc] of Object.entries(l.driverLifecycles || {})) {
    incluir(
      id,
      (lc as { driverName?: string; name?: string })?.driverName || (lc as { name?: string })?.name,
    )
  }
  const inj = l.injuryLedger || {}
  for (const [id, v] of Object.entries(inj.active || {})) {
    incluir(id, (v as { driverName?: string })?.driverName)
  }
  for (const h of Array.isArray(inj.history) ? inj.history : []) {
    incluir(h?.driverId, h?.driverName)
  }
}

/**
 * Troca ids internos conhecidos pelos nomes do mapa, no título e no corpo.
 * Ids fora do mapa passam intactos (nada é inventado na exibição).
 */
export function substituirIdsPorNomes(texto: string, mapa: Map<string, string>): string {
  const bruto = String(texto || '')
  if (!bruto || mapa.size === 0) return bruto
  return bruto.replace(PADRAO_ID, (id) => mapa.get(id) || id)
}

export interface GrupoNoticias<T extends NewsRecordLike> {
  /** Chave estável do grupo: "<ano>|<rodada|0>". */
  chave: string
  ano: number
  /** Rodada do grupo; null para notícias fora de etapa (round 0/vazio). */
  rodada: number | null
  /** Nome do circuito do grupo (primeiro não vazio entre as notícias). */
  pista: string
  itens: T[]
}

function comparatorPublishedDesc(a: NewsRecordLike, b: NewsRecordLike): number {
  return String(b.published_at || '').localeCompare(String(a.published_at || ''))
}

/**
 * Agrupa as notícias por etapa dentro do ano.
 *  - ordem 'etapa' (padrão): ano desc → rodada desc (mais recente primeiro),
 *    itens da etapa do mais novo para o mais antigo.
 *  - ordem 'ano': ano desc → rodada asc (leitura cronológica da temporada),
 *    itens na mesma ordem cronológica.
 */
export function ordenarEAgrupar<T extends NewsRecordLike>(
  noticias: T[],
  ordem: OrdemNoticias,
  ehNova?: (n: T) => boolean,
): Array<GrupoNoticias<T>> {
  // NEWS-UNREAD-01: no modo 'novas' a lista deixa de ser por etapa e vira um
  // feed único, do mais recente ao mais antigo, com as NÃO VISTAS na frente.
  // Era o pedido do dono: "está muito ruim de buscar as últimas notícias".
  // Agrupar por etapa espalhava a notícia de hoje entre grupos antigos.
  if (ordem === 'novas') {
    const novas = ehNova ? noticias.filter((n) => ehNova(n)) : []
    const antigas = ehNova ? noticias.filter((n) => !ehNova(n)) : noticias
    const porData = (a: T, b: T) =>
      String(b.published_at || '').localeCompare(String(a.published_at || ''))
    return [
      {
        chave: 'novas|0',
        ano: 0,
        rodada: null,
        pista: '',
        itens: [...novas].sort(porData),
      },
      {
        chave: 'anteriores|0',
        ano: 0,
        rodada: null,
        pista: '',
        itens: [...antigas].sort(porData),
      },
    ].filter((g) => g.itens.length > 0)
  }

  const mapaGrupos = new Map<string, GrupoNoticias<T>>()
  for (const n of noticias) {
    const ano = Number(n.season_year) || 0
    const rodada = n.round_number && n.round_number > 0 ? Number(n.round_number) : null
    const chave = ano + '|' + (rodada || 0)
    let grupo = mapaGrupos.get(chave)
    if (!grupo) {
      grupo = { chave, ano, rodada, pista: '', itens: [] }
      mapaGrupos.set(chave, grupo)
    }
    if (!grupo.pista && n.track_name) grupo.pista = n.track_name
    grupo.itens.push(n)
  }

  const grupos = [...mapaGrupos.values()]
  for (const g of grupos) {
    g.itens.sort(comparatorPublishedDesc)
    if (ordem === 'ano') g.itens.reverse()
  }

  grupos.sort((a, b) => {
    if (b.ano !== a.ano) return b.ano - a.ano
    const ra = a.rodada || 0
    const rb = b.rodada || 0
    return ordem === 'ano' ? ra - rb : rb - ra
  })
  return grupos
}
