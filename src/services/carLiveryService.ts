/**
 * LIV-02 PARTE 2 — AS 102 LIVERIES NA CORRIDA, VISTAS DE CIMA.
 *
 * O QUE O DONO CORRIGIU (30/12/2026):
 *
 *   "As 102 imagens da pasta corrida/ são vistas superiores dos monopostos, com
 *    transparência e bico orientado para a direita."
 *
 * Eu tinha dito a ele que 543×181 "de lado, não vista superior" e pedido artes
 * novas. ESTAVA ERRADO: são vistas superiores mesmo, com o bico à direita. Ele
 * conferiu no GitHub. Esta é a correção — nenhum carro é desenhado por código,
 * nenhum modelo branco genérico é usado.
 *
 * A ORIENTAÇÃO, medida e não suposta:
 *
 *   a arte tem 543×181, razão 3,0 (o comprimento no eixo X, o bico à direita).
 *   O motor da cena entrega `angulo = atan2(ty, tx)` — a direção da trajetória
 *   em radianos, com 0 = +X (direita) e crescendo no sentido horário da tela.
 *   Como o sprite já aponta para +X, o desenho é `rotate(angulo)` SEM correção:
 *   nenhum ±90°, nenhum +π/2. Era exatamente esse offset que deixava os carros
 *   de través na versão antiga do sprite lateral.
 *
 * A RESOLUÇÃO: garagem/ = 1086×362 (paisagem, para a garagem e o grid),
 * corrida/ = 543×181 (a mesma arte pela metade, para o canvas). Medido nas 102:
 * 102/102 respondem 200 com `image/webp` e `RIFF....WEBP` nas duas pastas.
 */

export const CAR_LIVERY_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/carros_2d_webp/'

export type CarLiveryContexto = 'garagem' | 'corrida'

/** Medidas REAIS dos arquivos (todas as 102 foram conferidas). */
export const CAR_LIVERY_TAMANHO: Record<CarLiveryContexto, { largura: number; altura: number }> = {
  garagem: { largura: 1086, altura: 362 },
  corrida: { largura: 543, altura: 181 },
}

/** O sprite aponta para +X (direita) = a orientação do `angulo` da cena. */
export const SPRITE_APONTA_PARA = 'direita' as const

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

/** Uma linha do CAR_por_GP.csv — a associação por GP pedida no item 6. */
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

/**
 * CORREÇÃO DE URL (29/12/2026):
 * as colunas `arquivo_garagem` / `arquivo_corrida` JÁ TRAZEM a pasta dentro do
 * valor ("garagem/CAR_001_00_0.webp"). O código concatenava a pasta outra vez e
 * montava "garagem/garagem/...", que devolve 404 nas 102. Agora as duas formas
 * funcionam.
 */
export function urlDaArte(arquivo: string, contexto: CarLiveryContexto): string {
  const limpo = (arquivo || '').trim().replace(/^\/+/, '')
  if (!limpo) return ''
  const jaTemPasta = limpo.startsWith('garagem/') || limpo.startsWith('corrida/')
  return jaTemPasta
    ? `${CAR_LIVERY_BASE_URL}${limpo}`
    : `${CAR_LIVERY_BASE_URL}${contexto}/${limpo}`
}

/**
 * CACHE DE IMAGENS — item 7 do pedido: "pré-carregue as imagens necessárias
 * antes da largada e reutilize o cache".
 *
 * Guarda o HTMLImageElement já DECODIFICADO (via `decode()`), não só o `src`:
 * um `<img>` com `src` definido ainda pode entregar `naturalWidth = 0` no
 * primeiro quadro, e o carro sairia invisível na largada.
 */
const cacheImagens = new Map<string, HTMLImageElement>()

export function imagemDaArte(url: string): HTMLImageElement | null {
  const img = cacheImagens.get(url)
  if (img && img.complete && img.naturalWidth > 0) return img
  return null
}

export function preloadCarLivery(url: string): void {
  if (!url || cacheImagens.has(url)) return
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.src = url
  cacheImagens.set(url, img)
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {
      /* se falhar, o desenho simplesmente não usa — não derruba a corrida */
    })
  }
}

/** Pré-carrega uma lista e espera todas decodificarem (ou desistirem). */
export async function preloadUrls(urls: string[]): Promise<number> {
  const unicas = Array.from(new Set(urls.filter(Boolean)))
  for (const u of unicas) preloadCarLivery(u)
  const prontas = await Promise.all(
    unicas.map(async (u) => {
      const img = cacheImagens.get(u)
      if (!img) return false
      try {
        await img.decode()
      } catch {
        /* ignora */
      }
      return img.complete && img.naturalWidth > 0
    }),
  )
  return prontas.filter(Boolean).length
}

export function imagemDaArte(url: string): HTMLImageElement | null {
  const img = cacheImagens.get(url)
  if (img && img.complete && img.naturalWidth > 0) return img
  return null
}
  if (img && img.complete && img.naturalWidth > 0) return img
  return null
}

export function preloadCarLivery(url: string): void {
  if (!url || cacheImagens.has(url)) return
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.decoding = 'async'
  img.src = url
  cacheImagens.set(url, img)
  if (typeof img.decode === 'function') {
    img.decode().catch(() => {
      /* se falhar, o desenho simplesmente não usa — não derruba a corrida */
    })
  }
}

/** Pré-carrega uma lista e espera todas decodificarem (ou desistirem). */
export async function preloadUrls(urls: string[]): Promise<number> {
  const unicas = Array.from(new Set(urls.filter(Boolean)))
  for (const u of unicas) preloadCarLivery(u)
  const prontas = await Promise.all(
    unicas.map(async (u) => {
      const img = cacheImagens.get(u)
      if (!img) return false
      try {
        await img.decode()
      } catch {
        /* ignora */
      }
      return img.complete && img.naturalWidth > 0
    }),
  )
  return prontas.filter(Boolean).length
}

// ------------------------------------------------------------------- consulta

function arquivoPara(entry: CarLiveryEntry, contexto: CarLiveryContexto): string {
  return contexto === 'garagem' ? entry.arquivo_garagem : entry.arquivo_corrida
}

/**
 * Resolve a livery de UM carro no GP, pelo catálogo (regra_gp + circuit_ids).
 * Determinístico: mesmo timeId/driverId/circuito devolve sempre o mesmo arquivo.
 */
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

/**
 * AS LIVERIES DO GP — item 6: "utilize o CSV por GP para selecionar
 * automaticamente as liveries especiais".
 *
 * `CAR_por_GP.csv` tem 1.892 linhas: 43 circuitos × 44 carros (22 pilotos com
 * id + 22 versões genéricas por equipe). Um circuito pode trazer livery
 * ESPECIAL (Mônaco, Singapura, Miami, Silverstone…); quando traz, é essa que
 * vale naquele GP. As linhas com `driver_id` preenchido são as dos pilotos; as
 * vazias são o carro genérico da equipe (número "00"), usadas só quando o
 * piloto daquele carro não tem linha própria.
 *
 * Devolve um índice por `teamId` para consulta O(1) no grid de 22 carros.
 */
export interface LiveryDoGpIndex {
  circuito: string
  /** teamId → linhas com piloto (podem ser 1 ou 2 por equipe) */
  porEquipe: Map<string, CarLiveryPorGpRow[]>
  /** teamId → o carro genérico da equipe (número 00) */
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

/**
 * Escolhe a arte de UM carro do grid a partir do índice do GP.
 *
 * Ordem de preferência, e por quê:
 *   1. a linha daquele PILOTO naquele GP (é o carro exato que ele usa);
 *   2. a outra linha da mesma equipe no GP (o companheiro — mesma pintura);
 *   3. o carro genérico da equipe (número 00), para equipe cujo piloto o CSV
 *      não lista naquele circuito;
 *   4. o catálogo, pela regra de GP.
 *
 * `numeroNoJogo` é o número que o jogo usa para o piloto: quando o CSV traz um
 * número diferente, ELE PREVALECE — o dono pediu "preservando números", e o
 * número no arquivo é parte da pintura.
 */
export async function resolverArteDoGrid(params: {
  indice: LiveryDoGpIndex
  teamId: string
  driverId?: string
  numeroNoJogo?: string
  contexto: CarLiveryContexto
}): Promise<{ url: string; numero: string; tipo: string; nome: string; origem: string } | null> {
  const { indice, teamId, driverId, contexto } = params

  const doTime = indice.porEquipe.get(teamId) || []
  let escolhida: CarLiveryPorGpRow | undefined =
    (driverId ? doTime.find((r) => r.driver_id === driverId) : undefined) || doTime[0]

  let origem = escolhida ? 'piloto-no-gp' : ''

  if (!escolhida) {
    const gens = indice.genericoPorEquipe.get(teamId) || []
    escolhida = gens[0]
    origem = escolhida ? 'generico-da-equipe' : ''
  }

  if (!escolhida) {
    const doCatalogo = await resolveCarLivery({
      teamId,
      driverId,
      circuitId: indice.circuito,
      contexto,
    })
    if (!doCatalogo) return null
    return {
      url: doCatalogo.url,
      numero: doCatalogo.entry.numero_estampado || params.numeroNoJogo || '',
      tipo: doCatalogo.entry.regra_gp,
      nome: doCatalogo.entry.id,
      origem: 'catalogo',
    }
  }

  const arquivo = contexto === 'garagem' ? escolhida.arquivo_garagem : escolhida.arquivo_corrida
  return {
    url: urlDaArte(arquivo, contexto),
    numero: escolhida.numero_estampado || params.numeroNoJogo || '',
    tipo: escolhida.tipo_livery,
    nome: escolhida.nome_livery,
    origem,
  }
}

/**
 * Resolve o grid inteiro de uma vez e já deixa tudo no cache de imagens.
 * É o que a corrida chama antes da largada (item 7).
 */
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

/** Todas as liveries de uma equipe (para a faixa da garagem). */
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

/** As duas liveries da equipe para o GP (compatibilidade com a garagem). */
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
