/**
 * LIV-02 PARTE 2 — AS 102 LIVERIES NA CORRIDA, VISTAS DE CIMA.
 *
 * "As 102 imagens da pasta corrida/ são vistas superiores dos monopostos, com
 *  transparência e bico orientado para a direita." (MBJ, 30/12/2026)
 *
 * ORIENTAÇÃO: a arte tem 543×181, razão 3,0, comprimento no eixo X, bico à
 * direita. O motor entrega `angulo = atan2(ty, tx)` — 0 = +X. Então o desenho é
 * `rotate(angulo)` SEM correção.
 *
 * RESOLUÇÃO: garagem/ = 1086×362, corrida/ = 543×181.
 * Medido nas 102: 102/102 respondem 200 com `image/webp` e `RIFF....WEBP`.
 */

import {
  registrarCarregada,
  registrarFalha,
  registrarPendente,
  TIMEOUT_ARTE_MS,
} from '@/services/diagnosticoCorrida'

export const CAR_LIVERY_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/carros_2d_webp/'

export type CarLiveryContexto = 'garagem' | 'corrida'

export const CAR_LIVERY_TAMANHO: Record<CarLiveryContexto, { largura: number; altura: number }> = {
  garagem: { largura: 1086, altura: 362 },
  corrida: { largura: 543, altura: 181 },
}

export interface CarLiveryEntry {
  id: string
  team_id: string
  driver_id: string
  numero_estampado: string
  regra_gp: 'TODOS_OS_DEMAIS' | 'CIRCUITOS_LISTADOS'
  circuit_ids: string[]
  arquivo_garagem: string
  arquivo_corrida: string
}

export interface CarLiveryPorGpRow {
  circuit_id: string
  team_id: string
  driver_id: string
  numero_estampado: string
  arquivo_garagem: string
  arquivo_corrida: string
  tipo_livery: string
  nome_livery: string
}

// --------------------------------------------------------------------- parsing

function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += ch
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.length > 1 || row[0] !== '') rows.push(row)
  }
  return rows
}

function splitList(value: string): string[] {
  return value
    .split(/[;|]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

// ------------------------------------------------------------- carga dos CSVs

let catalogoPromise: Promise<CarLiveryEntry[]> | null = null
let porGpPromise: Promise<CarLiveryPorGpRow[]> | null = null

async function fetchText(url: string): Promise<string> {
  const resp = await fetch(url)
  if (!resp.ok) throw new Error(`Falha ao carregar ${url} (HTTP ${resp.status})`)
  return resp.text()
}

function carregarCatalogo(): Promise<CarLiveryEntry[]> {
  if (!catalogoPromise) {
    catalogoPromise = fetchText(`${CAR_LIVERY_BASE_URL}CAR_catalogo.csv`)
      .then((csv) => {
        const rows = parseCsv(csv)
        if (rows.length === 0) return []
        const header = rows[0].map((h) => h.trim().toLowerCase())
        const col = (name: string) => header.indexOf(name)
        const iId = col('livery_id')
        const iTeam = col('team_id')
        const iDriver = col('driver_id')
        const iNum = col('numero_estampado')
        const iRegra = col('regra_gp')
        const iCirc = col('circuit_ids')
        const iGar = col('arquivo_garagem')
        const iCor = col('arquivo_corrida')
        const out: CarLiveryEntry[] = []
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r]
          if (!row[iTeam] && !row[iGar]) continue
          out.push({
            id: row[iId] || '',
            team_id: (row[iTeam] || '').trim(),
            driver_id: (row[iDriver] || '').trim(),
            numero_estampado: (row[iNum] || '').trim(),
            regra_gp:
              (row[iRegra] || '').trim().toUpperCase() === 'CIRCUITOS_LISTADOS'
                ? 'CIRCUITOS_LISTADOS'
                : 'TODOS_OS_DEMAIS',
            circuit_ids: splitList(row[iCirc] || ''),
            arquivo_garagem: (row[iGar] || '').trim(),
            arquivo_corrida: (row[iCor] || '').trim(),
          })
        }
        return out
      })
      .catch((err) => {
        catalogoPromise = null
        throw err
      })
  }
  return catalogoPromise
}

function carregarPorGp(): Promise<CarLiveryPorGpRow[]> {
  if (!porGpPromise) {
    porGpPromise = fetchText(`${CAR_LIVERY_BASE_URL}CAR_por_GP.csv`)
      .then((csv) => {
        const rows = parseCsv(csv)
        if (rows.length === 0) return []
        const header = rows[0].map((h) => h.trim().toLowerCase())
        const col = (name: string) => header.indexOf(name)
        const iCirc = col('circuit_id')
        const iTeam = col('team_id')
        const iDrv = col('driver_id')
        const iNum = col('numero_estampado')
        const iGar = col('arquivo_garagem')
        const iCor = col('arquivo_corrida')
        const iTipo = col('tipo_livery')
        const iNome = col('nome_livery')
        const out: CarLiveryPorGpRow[] = []
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r]
          if (!row[iCirc] || !row[iTeam]) continue
          out.push({
            circuit_id: (row[iCirc] || '').trim(),
            team_id: (row[iTeam] || '').trim(),
            driver_id: (row[iDrv] || '').trim(),
            numero_estampado: (row[iNum] || '').trim(),
            arquivo_garagem: (row[iGar] || '').trim(),
            arquivo_corrida: (row[iCor] || '').trim(),
            tipo_livery: (row[iTipo] || '').trim(),
            nome_livery: (row[iNome] || '').trim(),
          })
        }
        return out
      })
      .catch((err) => {
        porGpPromise = null
        throw err
      })
  }
  return porGpPromise
}

// ---------------------------------------------------------------- URLs e cache

export function urlDaArte(arquivo: string, contexto: CarLiveryContexto): string {
  const limpo = (arquivo || '').trim().replace(/^\/+/, '')
  if (!limpo) return ''
  const jaTemPasta = limpo.startsWith('garagem/') || limpo.startsWith('corrida/')
  return jaTemPasta
    ? `${CAR_LIVERY_BASE_URL}${limpo}`
    : `${CAR_LIVERY_BASE_URL}${contexto}/${limpo}`
}

/**
 * CACHE DE IMAGENS, com a INVESTIGAÇÃO do "naturalWidth = 0".
 *
 * O HTTP do raw.githubusercontent, medido com o `Origin` do app:
 *   200 · image/webp · access-control-allow-origin: * · cross-origin-resource-policy: cross-origin
 * Logo NÃO é CORS bloqueando o `<img>`.
 *
 * TRÊS CAMINHOS, em ordem, e cada um registra o resultado no diagnóstico:
 *   1. `<img>` direto do CDN;
 *   2. `<img>` com `crossOrigin='anonymous'` (para o canvas não ficar "tainted");
 *   3. `fetch` do arquivo → Blob → `URL.createObjectURL` → `<img>`.
 *      Este último contorna servidor/CDN que entregue WebP de um jeito que o
 *      decodificador do `<img>` recuse, porque é o mesmo bytes, servido como
 *      blob local — sem CORS, sem negociação de conteúdo.
 */
const cacheImagens = new Map<string, HTMLImageElement>()

export function imagemDaArte(url: string): HTMLImageElement | null {
  const img = cacheImagens.get(url)
  if (img && img.complete && img.naturalWidth > 0) return img
  return null
}

type Tentativa = 'direto' | 'crossorigin' | 'blob'

function aceitar(url: string, img: HTMLImageElement, inicio: number): boolean {
  if (img.complete && img.naturalWidth > 0) {
    registrarCarregada(url, img.naturalWidth, img.naturalHeight, performance.now() - inicio)
    return true
  }
  return false
}

function tentar(
  url: string,
  modo: Tentativa,
  inicio: number,
  aoFalhar: (motivo: string) => void,
): void {
  const img = new Image()
  if (modo === 'crossorigin') img.crossOrigin = 'anonymous'
  img.decoding = 'async'

  let resolvido = false

  const proximo = (motivo: string) => {
    if (resolvido) return
    resolvido = true
    aoFalhar(motivo)
  }

  img.onload = () => {
    if (aceitar(url, img, inicio)) {
      resolvido = true
      cacheImagens.set(url, img)
      return
    }
    proximo(`onload com naturalWidth 0 (${modo})`)
  }

  img.onerror = () => proximo(`erro ao carregar (${modo})`)

  if (modo !== 'blob') {
    img.src = url
    cacheImagens.set(url, img)
  }
}

async function tentarBlob(url: string, inicio: number): Promise<boolean> {
  try {
    const resp = await fetch(url)
    if (!resp.ok) return false
    const blob = await resp.blob()
    const objUrl = URL.createObjectURL(blob)
    const img = new Image()
    img.decoding = 'async'
    const ok = await new Promise<boolean>((resolve) => {
      img.onload = () => resolve(aceitar(url, img, inicio))
      img.onerror = () => resolve(false)
      img.src = objUrl
    })
    if (ok) {
      cacheImagens.set(url, img)
      return true
    }
    URL.revokeObjectURL(objUrl)
    return false
  } catch {
    return false
  }
}

export function preloadCarLivery(url: string): void {
  if (!url || cacheImagens.has(url)) return
  registrarPendente(url)
  const inicio = performance.now()

  // 1) direto; 2) com crossOrigin; 3) por blob. O primeiro que decodificar vence.
  tentar(url, 'direto', inicio, () => {
    tentar(url, 'crossorigin', inicio, () => {
      void tentarBlob(url, inicio).then((ok) => {
        if (!ok) registrarFalha(url, 'as 3 vias falharam (direto, crossorigin, blob)')
      })
    })
  })
}

/** Pré-carrega uma lista e espera todas decodificarem (ou desistirem). */
export async function preloadUrls(urls: string[]): Promise<number> {
  const unicas = Array.from(new Set(urls.filter(Boolean)))
  for (const u of unicas) preloadCarLivery(u)

  const prazo = performance.now() + TIMEOUT_ARTE_MS + 2000
  const prontas = await Promise.all(
    unicas.map(
      (u) =>
        new Promise<boolean>((resolve) => {
          const conferir = () => {
            if (imagemDaArte(u)) return resolve(true)
            if (performance.now() > prazo) return resolve(false)
            window.setTimeout(conferir, 80)
          }
          conferir()
        }),
    ),
  )
  return prontas.filter(Boolean).length
}

// ------------------------------------------------------------------- consulta

function arquivoPara(entry: CarLiveryEntry, contexto: CarLiveryContexto): string {
  return contexto === 'garagem' ? entry.arquivo_garagem : entry.arquivo_corrida
}

export async function resolveCarLivery(params: {
  teamId: string
  driverId?: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<{ url: string; entry: CarLiveryEntry } | null> {
  const catalogo = await carregarCatalogo()
  const candidatos = catalogo.filter((e) => e.team_id === params.teamId)
  if (candidatos.length === 0) return null

  const porDriver = params.driverId ? candidatos.filter((e) => e.driver_id === params.driverId) : []
  const lista = porDriver.length > 0 ? porDriver : candidatos

  const especificas = lista.filter(
    (e) => e.regra_gp === 'CIRCUITOS_LISTADOS' && e.circuit_ids.includes(params.circuitId),
  )
  const escolhida = especificas[0] || lista.find((e) => e.regra_gp === 'TODOS_OS_DEMAIS')
  if (!escolhida) return null

  const entry = escolhida
  const url = urlDaArte(arquivoPara(entry, params.contexto), params.contexto)
  return { url, entry }
}

export interface LiveryDoGpIndex {
  circuito: string
  porEquipe: Map<string, CarLiveryPorGpRow[]>
  genericoPorEquipe: Map<string, CarLiveryPorGpRow[]>
  totalLinhas: number
}

export async function carregarLiveriesDoGp(circuitId: string): Promise<LiveryDoGpIndex> {
  const rows = await carregarPorGp()
  const doGp = rows.filter((r) => r.circuit_id === circuitId)
  const porEquipe = new Map<string, CarLiveryPorGpRow[]>()
  const genericoPorEquipe = new Map<string, CarLiveryPorGpRow[]>()
  for (const r of doGp) {
    const alvo = r.driver_id ? porEquipe : genericoPorEquipe
    const atual = alvo.get(r.team_id) || []
    atual.push(r)
    alvo.set(r.team_id, atual)
  }
  return { circuito: circuitId, porEquipe, genericoPorEquipe, totalLinhas: doGp.length }
}

export async function resolverArteDoGrid(params: {
  indice: LiveryDoGpIndex
  teamId: string
  driverId?: string
  numeroNoJogo?: string
  contexto: CarLiveryContexto
}): Promise<{ url: string; numero: string; tipo: string; nome: string; origem: string } | null> {
  const { indice, teamId, driverId, contexto } = params

  const doTime = indice.porEquipe.get(teamId) || []
  // LIV-02 FIX Nº DO CARRO 2: a linha do GP só vale para o slot quando é DELE.
  // Sem o casamento, o slot 2 herdava a linha (e o nº 27) do carro 1 — o bug do
  // Bortoleto exibindo o número do Hülkenberg.
  const linhaDoPiloto = driverId ? doTime.find((r) => r.driver_id === driverId) : undefined
  let escolhida: CarLiveryPorGpRow | undefined = linhaDoPiloto || doTime[0]

  let origem = escolhida ? 'piloto-no-gp' : ''

  if (!escolhida) {
    const gens = indice.genericoPorEquipe.get(teamId) || []
    escolhida = gens[0]
    origem = escolhida ? 'generico-da-equipe' : ''
  }

  // O nº estampado na arte só é do piloto quando a linha é DELE; linha
  // genérica/herdada NÃO define o número do card — nesse caso o canônico do
  // piloto no jogo (numeroNoJogo) manda, e o estampado vira só o fallback.
  const numeroDaLinha = linhaDoPiloto ? linhaDoPiloto.numero_estampado : params.numeroNoJogo || ''

  if (!escolhida) {
    const doCatalogo = await resolveCarLivery({
      teamId,
      driverId,
      circuitId: indice.circuito,
      contexto,
    })
    if (!doCatalogo) return null
    const numeroDoCatalogo =
      doCatalogo.entry.driver_id && doCatalogo.entry.driver_id === driverId
        ? doCatalogo.entry.numero_estampado
        : params.numeroNoJogo || doCatalogo.entry.numero_estampado
    return {
      url: doCatalogo.url,
      numero: numeroDoCatalogo || '',
      tipo: doCatalogo.entry.regra_gp,
      nome: doCatalogo.entry.id,
      origem: 'catalogo',
    }
  }

  const arquivo = contexto === 'garagem' ? escolhida.arquivo_garagem : escolhida.arquivo_corrida
  return {
    url: urlDaArte(arquivo, contexto),
    numero: numeroDaLinha || escolhida.numero_estampado || '',
    tipo: escolhida.tipo_livery,
    nome: escolhida.nome_livery,
    origem,
  }
}

export async function prepararGridDoGp(params: {
  circuitId: string
  carros: Array<{ driverId: string; teamId: string; numero?: string }>
  contexto?: CarLiveryContexto
}): Promise<
  Array<{
    driverId: string
    url: string
    numero: string
    tipo: string
    nome: string
    origem: string
  }>
> {
  const contexto = params.contexto || 'corrida'
  const indice = await carregarLiveriesDoGp(params.circuitId)
  const resolvidos = await Promise.all(
    params.carros.map(async (c) => {
      const r = await resolverArteDoGrid({
        indice,
        teamId: c.teamId,
        driverId: c.driverId,
        numeroNoJogo: c.numero,
        contexto,
      })
      return r ? { driverId: c.driverId, ...r } : null
    }),
  )
  const lista = resolvidos.filter(Boolean) as Array<{
    driverId: string
    url: string
    numero: string
    tipo: string
    nome: string
    origem: string
  }>
  await preloadUrls(lista.map((l) => l.url))
  return lista
}

export async function listTeamLiveryOptions(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<Array<{ entry: CarLiveryEntry; url: string; numero: string }>> {
  const catalogo = await carregarCatalogo()
  const doTeam = catalogo.filter((e) => e.team_id === params.teamId)
  return doTeam.map((entry) => ({
    entry,
    numero: entry.numero_estampado,
    url: urlDaArte(arquivoPara(entry, params.contexto), params.contexto),
  }))
}

export async function resolveTeamLiveriesPorGp(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<Array<{ url: string; numero: string; driverId: string }>> {
  const indice = await carregarLiveriesDoGp(params.circuitId)
  const doTime = indice.porEquipe.get(params.teamId) || []
  return doTime.map((r) => ({
    driverId: r.driver_id,
    numero: r.numero_estampado,
    url: urlDaArte(
      params.contexto === 'garagem' ? r.arquivo_garagem : r.arquivo_corrida,
      params.contexto,
    ),
  }))
}

export async function preloadTeamLiveries(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<void> {
  const lista = await resolveTeamLiveriesPorGp(params)
  await preloadUrls(lista.map((i) => i.url))
}

export const carLiveryService = {
  CAR_LIVERY_BASE_URL,
  CAR_LIVERY_TAMANHO,
  urlDaArte,
  imagemDaArte,
  preloadCarLivery,
  preloadUrls,
  resolveCarLivery,
  carregarLiveriesDoGp,
  resolverArteDoGrid,
  prepararGridDoGp,
  listTeamLiveryOptions,
  resolveTeamLiveriesPorGp,
  preloadTeamLiveries,
}
