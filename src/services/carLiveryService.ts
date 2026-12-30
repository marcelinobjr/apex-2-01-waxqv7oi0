/**
 * LIV-02 — Serviço centralizado de liveries dos carros (Parte 1).
 *
 * Fonte única de verdade: os CSVs oficiais do repositório de assets
 * (CAR_catalogo.csv — 102 liveries; CAR_por_GP.csv — 1.892 associações
 * circuito × equipe × piloto → arquivo). Nenhuma exceção por equipe é
 * codificada à mão: tudo vem dos CSVs, e ficam em cache (1 download por CSV
 * por sessão).
 */

export const CAR_LIVERY_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/carros_2d_webp/'

export type CarLiveryContexto = 'garagem' | 'corrida'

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
}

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

const preloadedUrls = new Set<string>()

export function preloadCarLivery(url: string): void {
  if (!url || preloadedUrls.has(url)) return
  preloadedUrls.add(url)
  const img = new Image()
  img.decoding = 'async'
  img.src = url
}

function arquivoPara(entry: CarLiveryEntry, contexto: CarLiveryContexto): string {
  return contexto === 'garagem' ? entry.arquivo_garagem : entry.arquivo_corrida
}

/**
 * ===== CORREÇÃO DE URL (29/12/2026) =========================================
 *
 * DEFEITO ENCONTRADO: as colunas `arquivo_garagem` e `arquivo_corrida` do CSV
 * JÁ TRAZEM a pasta no valor:
 *
 *     arquivo_garagem = "garagem/CAR_001_00_0.webp"
 *     arquivo_corrida = "corrida/CAR_001_00_0.webp"
 *
 * E o código concatenava a pasta outra vez:
 *
 *     `${BASE}${contexto}/${arquivo}`
 *     → ".../carros_2d_webp/garagem/garagem/CAR_001_00_0.webp"
 *
 * VERIFICADO POR HTTP: a URL dobrada devolve **404**; a correta devolve **200
 * com 79.900 bytes**. Ou seja: TODAS as liveries da Parte 1 estavam quebradas —
 * a garagem não tinha imagem nenhuma, e o mesmo aconteceria na corrida.
 *
 * A correção aceita as duas formas: se o caminho já começa pela pasta, usa como
 * está; se não, prefixa. Assim o serviço sobrevive se o CSV mudar de formato.
 */
function urlDaArte(arquivo: string, contexto: CarLiveryContexto): string {
  const limpo = (arquivo || '').trim().replace(/^\/+/, '')
  if (!limpo) return ''
  const jaTemPasta = limpo.startsWith('garagem/') || limpo.startsWith('corrida/')
  return jaTemPasta
    ? `${CAR_LIVERY_BASE_URL}${limpo}`
    : `${CAR_LIVERY_BASE_URL}${contexto}/${limpo}`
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
      url: urlDaArte(
        params.contexto === 'garagem' ? r.arquivo_garagem : r.arquivo_corrida,
        params.contexto,
      ),
    }))
    .filter((x) => Boolean(x.url))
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

export async function preloadTeamLiveries(params: {
  teamId: string
  circuitId: string
  contexto: CarLiveryContexto
}): Promise<void> {
  const lista = await resolveTeamLiveriesPorGp(params)
  for (const item of lista) preloadCarLivery(item.url)
}
