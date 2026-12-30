/**
 * LIV-02 — Serviço centralizado de liveries dos carros (Parte 1).
 *
 * Fonte única de verdade: os CSVs oficiais do repositório de assets
 * (CAR_catalogo.csv — 102 liveries; CAR_por_GP.csv — 1.892 associações
 * circuito × equipe × piloto → arquivo). Nenhuma exceção por equipe é
 * codificada à mão: tudo vem dos CSVs.
 *
 * Os CSVs são buscados UMA VEZ da URL-base oficial e ficam em cache em
 * memória (promise memoizada) — a corrida/grid (Parte 2) reutiliza este
 * módulo e nunca baixa de novo.
 *
 * URL-base dos arquivos WebP (ordem LIV-02):
 *   https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/carros_2d_webp/
 * garagem/ → 1086×362 (garagem) · corrida/ → 543×181 (corrida/grid).
 */

export const CAR_LIVERY_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/carros_2d_webp/'

export type CarLiveryContexto = 'garagem' | 'corrida'

export interface CarLiveryEntry {
  /** id da livery no catálogo (ex.: "LVR-0001") */
  id: string
  team_id: string
  driver_id: string
  numero_estampado: string
  /** TODOS_OS_DEMAIS | CIRCUITOS_LISTADOS (apenas no catálogo) */
  regra_gp: 'TODOS_OS_DEMAIS' | 'CIRCUITOS_LISTADOS'
  /** circuitos onde a regra se aplica (CIR-XXXX); vazio em TODOS_OS_DEMAIS */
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
        const iDriver = col('driver_id')
        const iNum = col('numero_estampado')
        const iGar = col('arquivo_garagem')
        const iCor = col('arquivo_corrida')
        const out: CarLiveryPorGpRow[] = []
        for (let r = 1; r < rows.length; r++) {
          const row = rows[r]
          if (!row[iCirc] || !row[iTeam]) continue
          out.push({
            circuit_id: (row[iCirc] || '').trim(),
            team_id: (row[iTeam] || '').trim(),
            driver_id: (row[iDriver] || '').trim(),
            numero_estampado: (row[iNum] || '').trim(),
            arquivo_garagem: (row[iGar] || '').trim(),
            arquivo_corrida: (row[iCor] || '').trim(),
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

// -------------------------------------------------------------- cache de URLs

/** Cache de pré-carregamento: a URL só "existe" para quem já baixou a imagem. */
const preloadedUrls = new Set<string>()

/** Pré-carrega (decode) uma imagem WebP — usado antes da largada (seção 9). */
export function preloadCarLivery(url: string): void {
  if (!url || preloadedUrls.has(url)) return
  preloadedUrls.add(url)
  const img = new Image()
  img.decoding = 'async'
  img.src = url
}

// ------------------------------------------------------------------- consulta

function arquivoPara(entry: CarLiveryEntry, contexto: CarLiveryContexto): string {
  return contexto === 'garagem' ? entry.arquivo_garagem : entry.arquivo_corrida
}

/**
 * Resolve a livery de UM carro, por GP (circuit_id CIR-XXXX), a partir do
 * catálogo (regra_gp + circuit_ids). Determinístico e sem exceções à mão.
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

  // 1) driver_id explícito (carro específico do piloto)
  const porDriver = params.driverId ? candidatos.filter((e) => e.driver_id === params.driverId) : []
  const lista = porDriver.length > 0 ? porDriver : candidatos

  // 2) regra de GP: CIRCUITOS_LISTADOS tem prioridade sobre TODOS_OS_DEMAIS
  const especificas = lista.filter(
    (e) => e.regra_gp === 'CIRCUITOS_LISTADOS' && e.circuit_ids.includes(params.circuitId),
  )
  const escolhida = especificas[0] || lista.find((e) => e.regra_gp === 'TODOS_OS_DEMAIS')
  if (!escolhida) return null

  const entry = escolhida
  const arquivo = arquivoPara(entry, params.contexto)
  const url = `${CAR_LIVERY_BASE_URL}${params.contexto}/${arquivo}`
  return { url, entry }
}

/**
 * Resolve as duas liveries da equipe para um GP, via CAR_por_GP.csv
 * (associação canônica circuito × equipe × piloto → arquivo).
 */
export async function resolveTeamLiveriesPorGp(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<Array<{ url: string; numero: string; driverId: string }>> {
  const rows = await carregarPorGp()
  const doGp = rows.filter((r) => r.circuit_id === params.circuitId && r.team_id === params.teamId)
  return doGp
    .map((r) => ({
      driverId: r.driver_id,
      numero: r.numero_estampado,
      url: `${CAR_LIVERY_BASE_URL}${params.contexto}/${params.contexto === 'garagem' ? r.arquivo_garagem : r.arquivo_corrida}`,
    }))
    .filter((x) => Boolean(x.url))
}

/**
 * Todas as liveries de uma equipe (visualização na garagem), num GP —
 * usa a própria regra do catálogo, sem codificar exceções.
 */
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
    url: `${CAR_LIVERY_BASE_URL}${params.contexto}/${arquivoPara(entry, params.contexto)}`,
  }))
}

/** Pré-carrega as duas liveries da equipe para o GP (chamar antes da largada). */
export async function preloadTeamLiveries(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<void> {
  const lista = await resolveTeamLiveriesPorGp(params)
  for (const item of lista) preloadCarLivery(item.url)
}
