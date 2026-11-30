// src/services/generatedDriverView.ts
// GEN-MARKET-01 — Tolerância a pilotos gerados (gen_*) sem ficha canônica.
//
// Pilotos procedurais gerados por ROOKIE-GEN/feeder podem existir apenas como
// `driver_id` em `driver_contracts` (e, às vezes, como candidato persistido em
// `career_state.contracts_ledger.generatedRookies` ou no registro em memória
// `rookieRegistry`). Eles NÃO existem no catálogo estático nem em
// driver_career_records, então `findCanonicalDriver` retorna undefined e as
// telas que assumem uma ficha canônica quebram (tela preta ao negociar).
//
// Este módulo constrói uma ficha sintética e defensiva a partir das fontes
// disponíveis (registro em memória → candidato do ledger → contrato), com
// fallback "—" para campos ausentes.
//
// GRUPO A (29/11/2026): incorporado do APEX 2.0. Dependências verificadas no
// 2.01: `Driver`/`DriverAttributes`/`teams` em @/data/game,
// DRIVER_PORTRAIT_PLACEHOLDER em @/lib/assets, rookieRegistry e
// DriverContractRecord/DriverMarketViewItem em driverMarketService.

import type { Driver, DriverAttributes } from '@/data/game'
import { teams } from '@/data/game'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { getRegisteredProceduralDriver, registerProceduralDrivers } from '@/services/rookieRegistry'
import type { DriverContractRecord, DriverMarketViewItem } from '@/services/driverMarketService'

export interface GeneratedDriverCandidateLike {
  id?: string
  driverId?: string
  nome?: string
  name?: string
  pais?: string
  nationality?: string
  nat?: string
  overall?: number
  ritmo?: number
  consistencia?: number
  ultrapassagem?: number
  imagem?: unknown
  atributos?: unknown
}

export function isGeneratedDriverId(id?: string | null): boolean {
  return typeof id === 'string' && id.startsWith('gen_')
}

/**
 * MOJIBAKE-01 (28/11/2026) — conserta país duplamente codificado.
 *
 * MEDIDO no banco: os novatos de `generatedRookies` foram gravados com o texto
 * já corrompido ('BÃ\x83Â©lgica' = "Bélgica" passando por duas conversões).
 *
 * A CORREÇÃO É NA LEITURA, de propósito: o dado gravado continua como está
 * (não reescrevo fichas de uma carreira viva por causa de acento), mas todo
 * ponto que exibe o país passa por aqui e mostra o nome correto. Se o valor não
 * estiver corrompido, volta igual — a função é segura em qualquer entrada.
 */
export function decodeMojibake(value?: string | null): string {
  if (typeof value !== 'string' || !value) return value || ''
  // Só mexe quando há o sinal clássico de dupla codificação.
  if (!/[ÃÂ]/.test(value)) return value
  try {
    // Duas passadas: 'BÃ\x83Â©lgica' → 'BÃ©lgica' → 'Bélgica'.
    let out = value
    for (let i = 0; i < 2; i++) {
      const bytes = Uint8Array.from(out, (ch) => ch.charCodeAt(0) & 0xff)
      const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      if (decoded === out) break
      out = decoded
    }
    return out
  } catch {
    return value
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/** Extrai a lista de candidatos gerados persistidos no ledger da carreira. */
export function readGeneratedDriverCandidates(ledger: unknown): GeneratedDriverCandidateLike[] {
  if (!isRecord(ledger)) return []
  const raw = ledger.generatedRookies
  if (!Array.isArray(raw)) return []
  return raw.filter(isRecord) as unknown as GeneratedDriverCandidateLike[]
}

function neutralAttributes(overall = 0): DriverAttributes {
  return {
    qualifyingPace: overall,
    racePace: overall,
    consistency: overall,
    starts: overall,
    overtaking: overall,
    defending: overall,
    wetWeather: overall,
    tyreManagement: overall,
    adaptability: overall,
    technicalFeedback: overall,
    pressureControl: overall,
    teamwork: overall,
    // Regra canônica: potencial_max oculto na camada de gestão direta
    potentialMax: overall,
    developmentRate: overall,
    personality: 'equilibrado',
  }
}

function toAttributes(raw: unknown): DriverAttributes | undefined {
  if (!isRecord(raw)) return undefined
  const personalities = [
    'equilibrado',
    'analitico',
    'competitivo',
    'agressivo',
    'disciplinado',
  ] as const
  const personality = personalities.includes(raw.personality as never)
    ? (raw.personality as DriverAttributes['personality'])
    : 'equilibrado'
  return {
    qualifyingPace: num(raw.qualifyingPace),
    racePace: num(raw.racePace),
    consistency: num(raw.consistency),
    starts: num(raw.starts),
    overtaking: num(raw.overtaking),
    defending: num(raw.defending),
    wetWeather: num(raw.wetWeather),
    tyreManagement: num(raw.tyreManagement),
    adaptability: num(raw.adaptability),
    technicalFeedback: num(raw.technicalFeedback),
    pressureControl: num(raw.pressureControl),
    teamwork: num(raw.teamwork),
    potentialMax: num(raw.potentialMax),
    developmentRate: num(raw.developmentRate),
    personality,
  }
}

function makeGeneratedDriver(
  id: string,
  opts: {
    nome?: string
    pais?: string
    overall?: number
    ritmo?: number
    consistencia?: number
    ultrapassagem?: number
    imagem?: string
    atributos?: DriverAttributes
  },
): Driver {
  const nome = decodeMojibake((opts.nome || '').trim()) || '—'
  const parts = nome.split(/\s+/)
  const primeiroNome = parts[0] || '—'
  const sobrenome = parts.length > 1 ? parts.slice(1).join(' ') : '—'
  const siglaBase = (parts.length > 1 ? parts[parts.length - 1] : nome).replace(/[^A-Za-zÀ-ÿ]/g, '')
  const sigla = (siglaBase.slice(0, 3) || 'GEN').toUpperCase()
  const overall = opts.overall ?? 0
  // MOJIBAKE-01: o país gravado nos novatos vem duplamente codificado; toda
  // ficha sintética sai daqui já corrigida.
  const pais = decodeMojibake(opts.pais) || '—'
  return {
    id,
    displayIndex: -1,
    nome,
    primeiroNome,
    sobrenome,
    sigla,
    pais,
    codigoPais: pais.slice(0, 3).toUpperCase(),
    equipe: '—',
    overall,
    ritmo: opts.ritmo || overall,
    consistencia: opts.consistencia || overall,
    ultrapassagem: opts.ultrapassagem || overall,
    imagem: opts.imagem || DRIVER_PORTRAIT_PLACEHOLDER,
    atributos: opts.atributos || neutralAttributes(overall),
  }
}

/**
 * Resolve uma ficha de piloto para um id gerado (gen_*), usando a fonte mais
 * completa disponível. NUNCA retorna undefined: sem nenhuma fonte, devolve uma
 * ficha sintética com fallbacks seguros (nome "—", atributos neutros).
 */
export function resolveGeneratedDriver(
  driverId: string,
  candidates: GeneratedDriverCandidateLike[] = [],
): Driver {
  const registered = getRegisteredProceduralDriver(driverId)
  if (registered) {
    return {
      ...registered,
      nome: registered.nome || '—',
      imagem: registered.imagem || DRIVER_PORTRAIT_PLACEHOLDER,
      atributos: registered.atributos || neutralAttributes(registered.overall || 0),
    }
  }

  const cand = candidates.find((c) => (c.id || c.driverId) === driverId)
  if (cand) {
    return makeGeneratedDriver(driverId, {
      nome: cand.nome || cand.name,
      pais: cand.pais || cand.nationality || cand.nat,
      overall: num(cand.overall),
      ritmo: num(cand.ritmo),
      consistencia: num(cand.consistencia),
      ultrapassagem: num(cand.ultrapassagem),
      imagem: text(cand.imagem),
      atributos: toAttributes(cand.atributos),
    })
  }

  // Ficha totalmente ausente — só o contrato existe: fallback seguro.
  return makeGeneratedDriver(driverId, {})
}

function groupGeneratedContracts(
  contracts: DriverContractRecord[],
): Map<string, DriverContractRecord[]> {
  const map = new Map<string, DriverContractRecord[]>()
  for (const c of Array.isArray(contracts) ? contracts : []) {
    if (c && isGeneratedDriverId(c.driver_id)) {
      const list = map.get(c.driver_id) || []
      list.push(c)
      map.set(c.driver_id, list)
    }
  }
  return map
}

function pickVigentContract(
  list: DriverContractRecord[],
  year: number,
): DriverContractRecord | undefined {
  const vigente = list.find(
    (c) => c.contract_status === 'ACTIVE' && c.start_season <= year && c.end_season >= year,
  )
  if (vigente) return vigente
  const active = list
    .filter((c) => c.contract_status === 'ACTIVE')
    .sort((a, b) => b.start_season - a.start_season)
  if (active.length > 0) return active[0]
  return [...list].sort((a, b) => b.start_season - a.start_season)[0]
}

function teamOf(contract?: DriverContractRecord) {
  if (!contract) return undefined
  const t = teams.find((x) => x.id === contract.team_id)
  if (!t) return undefined
  return { id: t.id, name: t.nome, code: t.codigo, color: t.corPrimaria }
}

/**
 * Enriquece a visão do mercado (TeamDriversPage) com pilotos gerados:
 * - corrige itens cuja ficha `driver` veio ausente/corrompida (gen_*);
 * - acrescenta, ao final, todo gen_* com contrato que ainda não apareça.
 */
export function enrichMarketViewWithGeneratedItems(
  items: DriverMarketViewItem[],
  contracts: DriverContractRecord[],
  candidates: GeneratedDriverCandidateLike[],
  currentYear: number,
): DriverMarketViewItem[] {
  const genContracts = groupGeneratedContracts(contracts)
  const known = new Set<string>()

  const fixed = (Array.isArray(items) ? items : []).map((item) => {
    if (!item) return item
    const driverId =
      item.driver?.id ||
      (isRecord(item.activeContract) ? text(item.activeContract.driver_id) : undefined) ||
      (isRecord(item.futureContract) ? text(item.futureContract.driver_id) : undefined)
    if (driverId && isGeneratedDriverId(driverId)) {
      known.add(driverId)
      if (!item.driver || item.driver.id !== driverId) {
        return { ...item, driver: resolveGeneratedDriver(driverId, candidates) }
      }
      return item
    }
    if (item.driver?.id) known.add(item.driver.id)
    return item
  })

  const extras: DriverMarketViewItem[] = []
  for (const [driverId, list] of genContracts) {
    if (known.has(driverId)) continue
    const vig = pickVigentContract(list, currentYear)
    const isVigente =
      !!vig &&
      vig.contract_status === 'ACTIVE' &&
      vig.start_season <= currentYear &&
      vig.end_season >= currentYear
    extras.push({
      driver: resolveGeneratedDriver(driverId, candidates),
      currentTeam: teamOf(vig),
      activeContract: isVigente ? vig : undefined,
      futureContract: !isVigente && vig ? vig : undefined,
      marketStatus: isVigente ? 'CONTRACTED' : 'FREE_AGENT',
      expectedSalary: vig?.salary_annual ?? 0,
      buyoutClause: vig?.buyout_clause ?? 0,
      contractRemainingYears: vig ? Math.max(0, Number(vig.end_season) - currentYear) : 0,
      morale: 50,
    })
  }

  return [...fixed, ...extras]
}

/**
 * Entradas de catálogo (usadas por /pilotos — DriversPage) para os pilotos
 * gerados com contrato/registro. Também registra a ficha sintética no
 * rookieRegistry para que o modal de ficha técnica abra sem crash.
 */
export function buildGeneratedDriverCatalogEntries(
  contracts: DriverContractRecord[],
  candidates: GeneratedDriverCandidateLike[],
  currentYear: number,
): Array<{
  id: string
  title: string
  subtitle: string
  image: string
  badge: string
  stats: { label: string; value: string | number }[]
}> {
  const genContracts = groupGeneratedContracts(contracts)
  const out: Array<{
    id: string
    title: string
    subtitle: string
    image: string
    badge: string
    stats: { label: string; value: string | number }[]
  }> = []

  for (const [driverId, list] of genContracts) {
    const drv = resolveGeneratedDriver(driverId, candidates)
    registerProceduralDrivers([drv])
    const vig = pickVigentContract(list, currentYear)
    out.push({
      id: driverId,
      title: drv.nome,
      subtitle: teamOf(vig)?.name || 'SEM EQUIPE',
      image: drv.imagem,
      badge: drv.overall > 0 ? String(drv.overall) : '—',
      stats: [
        { label: 'Overall', value: drv.overall > 0 ? drv.overall : '—' },
        { label: 'Ritmo', value: drv.ritmo > 0 ? drv.ritmo : '—' },
        { label: 'Consistência', value: drv.consistencia > 0 ? drv.consistencia : '—' },
        { label: 'País', value: drv.pais },
        { label: 'Contrato', value: vig ? `${vig.start_season}–${vig.end_season}` : '—' },
      ],
    })
  }

  return out.sort((a, b) => Number(b.badge) - Number(a.badge) || a.title.localeCompare(b.title))
}
