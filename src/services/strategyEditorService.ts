/**
 * APEX GP Manager 2.0 — STRATEGY-EDITOR-01 — Camada de aplicação do editor visual.
 *
 * Constrói a TELA do editor a partir dos dados canônicos do motor:
 * - timeline (voltas 1..totalLaps) com previsão climática por trechos;
 * - estratégias automáticas A (Agressiva), B (Equilibrada) e C (Conservadora),
 *   derivadas da prévia canônica de RACE-STRATEGY-01 (raceStrategyService);
 * - estratégias personalizadas (D, E, …) criadas/editadas/duplicadas/excluídas pelo jogador;
 * - validação regulamentar (regra dos dois compostos secos, exceto chuva) e
 *   operacional (jogo indisponível, dupla alocação, voltas inválidas).
 *
 * NÃO inventa coeficientes: todo número vem do inventário físico real
 * (weekendProgress.tyreInventory) e da prévia do motor (raceStrategyService).
 * As janelas de parada A/B/C são PROPORÇÕES DE VOLTA (política de corrida) —
 * o cálculo físico de desgaste continua sendo do motor (raceEngine/pipeline).
 *
 * PERSISTÊNCIA (regra do usuário): a fonte de verdade é o season_event
 * (results.strategyEditorLibrary / results.strategyEditorSelection), o MESMO
 * registro canônico que já recebe results.strategyPlan. localStorage é apenas
 * fallback secundário claramente marcado — nunca fonte oficial de decisão esportiva.
 */

import type { CarSetupConfig } from '@/services/raceEngine'
import {
  buildStrategyPreview,
  type DriverStrategyPreview,
  type RaceStrategyPreview,
  type StintPreviewEntry,
} from '@/services/raceStrategyService'
import { loadPersistedStrategyPlan, persistStrategyPlan } from '@/services/raceStrategyService'
import type {
  PhysicalTyreSet,
  RaceStrategyPlan,
  StrategyStintPlan,
  TyreCompoundExtended,
} from '@/services/raceInteractiveModel'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

// ===== Tipos do editor =====

export type StrategyKind = 'AUTO' | 'CUSTOM'

/** Severidade da validação regulamentar (planejado ≠ infração consumada). */
export type RegulationSeverity = 'OK' | 'PLANNED_WARNING' | 'CONSUMED_VIOLATION'

export interface StrategyStintVisual extends StintPreviewEntry {
  /** Voltas efetivas do stint (para largura proporcional da barra). */
  laps: number
}

export interface StrategyEntry {
  id: string
  kind: StrategyKind
  /** Rótulo curto: A / B / C / D / E… */
  letter: string
  name: string
  plannedStops: number
  stints: StrategyStintVisual[]
  /** Estimativa só quando calculável pelo motor; null caso contrário (limitação declarada). */
  estimatedRaceTimeSec: number | null
  regulationOk: boolean
  regulationSeverity: RegulationSeverity
  regulationIssues: string[]
  operationalIssues: string[]
}

/** Bibliotecas e seleção independentes por carro (estoques físicos já são por piloto). */
export interface StrategyLibrary {
  car1: StrategyEntry[]
  car2: StrategyEntry[]
}

export interface StrategySelection {
  car1: string | null
  car2: string | null
}

export interface StrategyEditorViewModel {
  totalLaps: number
  circuitName: string
  weather: RaceStrategyPreview['weather']
  strategies: StrategyEntry[]
  selectedId: string
}

/** Cores canônicas dos compostos (iguais ao resto do jogo). */
export const COMPOUND_BAR_COLOR: Record<TyreCompoundExtended, string> = {
  SOFT: 'bg-red-500',
  MEDIUM: 'bg-yellow-400',
  HARD: 'bg-slate-400',
  INTERMEDIATE: 'bg-emerald-500',
  WET: 'bg-blue-600',
}

export const COMPOUND_SHORT: Record<TyreCompoundExtended, string> = {
  SOFT: 'S',
  MEDIUM: 'M',
  HARD: 'H',
  INTERMEDIATE: 'I',
  WET: 'W',
}

let customCounter = 0
function newCustomId(): string {
  customCounter += 1
  return `custom_${Date.now().toString(36)}_${customCounter}`
}

function emptyLibrary(): StrategyLibrary {
  return { car1: [], car2: [] }
}

function emptySelection(): StrategySelection {
  return { car1: null, car2: null }
}

// ===== Regulamento =====

/**
 * Regra canônica de uso obrigatório de pneus (quando prevista no GP):
 * todos os carros devem usar no mínimo 2 compostos secos distintos. A regra NÃO
 * se aplica se o piloto tiver usado intermediários ou pneus de chuva.
 * Um plano INCOMPATÍVEL ainda permite salvar (é planejamento, alerta
 * PLANNED_WARNING); infração consumada (CONSUMED_VIOLATION) só é sinalizada
 * pela homologação da corrida, nunca aqui.
 */
export function validateStrategyRegulation(
  stints: StintPreviewEntry[],
  opts: { isSprint?: boolean; rainLikely: boolean },
): { ok: boolean; severity: RegulationSeverity; issues: string[] } {
  const issues: string[] = []
  const usesWetTyres = stints.some((s) => s.compound === 'INTERMEDIATE' || s.compound === 'WET')
  if (usesWetTyres || opts.rainLikely) {
    return { ok: true, severity: 'OK', issues: [] }
  }
  const dryCompounds = new Set(
    stints.map((s) => s.compound).filter((c) => c === 'SOFT' || c === 'MEDIUM' || c === 'HARD'),
  )
  if (dryCompounds.size < 2) {
    issues.push(
      'Uso obrigatório de pneus: são exigidos 2 compostos secos distintos (regra não se aplica com I/W).',
    )
  }
  return {
    ok: dryCompounds.size >= 2,
    severity: dryCompounds.size >= 2 ? 'OK' : 'PLANNED_WARNING',
    issues,
  }
}

/** Jogo de pneu fisicamente disponível para o piloto (não alocado ao outro carro). */
export function isSetAvailableForDriver(
  set: PhysicalTyreSet | undefined,
  carIndex: 1 | 2,
  otherCarReservedIds: Set<string>,
): boolean {
  if (!set) return false
  if (set.isAvailable === false) return false
  if ((set.lifePct ?? 100) <= 0) return false
  if ((set.wearPct ?? 0) >= 100) return false
  if (set.allocatedToCarIndex && set.allocatedToCarIndex !== carIndex) return false
  if (otherCarReservedIds.has(set.id)) return false
  return true
}

/** Validação operacional de uma entrada: conjuntos existem, são do piloto e não repetidos. */
export function validateStrategyOperational(
  entry: StrategyEntry,
  drv: DriverStrategyPreview,
): { ok: boolean; issues: string[] } {
  const issues: string[] = []
  const usedIds = new Set<string>()
  for (const s of entry.stints) {
    if (s.stintIndex > 0 && !s.tyreSetId) {
      issues.push(`Stint ${s.stintIndex + 1} sem jogo físico selecionado.`)
      continue
    }
    if (s.tyreSetId) {
      if (usedIds.has(s.tyreSetId)) {
        issues.push(`Mesmo conjunto reservado para mais de um stint (Stint ${s.stintIndex + 1}).`)
      }
      usedIds.add(s.tyreSetId)
      const phys = drv.inventory.find((inv) => inv.id === s.tyreSetId)
      if (!phys) {
        issues.push(`Conjunto do Stint ${s.stintIndex + 1} não existe no estoque deste piloto.`)
      } else if (!isSetAvailableForDriver(phys, drv.carIndex, new Set())) {
        issues.push(`Conjunto do Stint ${s.stintIndex + 1} indisponível no estoque.`)
      }
    }
  }
  for (let i = 1; i < entry.stints.length; i++) {
    const prevLap = entry.stints[i - 1].plannedStartLap
    const curLap = entry.stints[i].plannedStartLap
    if (curLap <= prevLap) {
      issues.push(
        `Volta de parada inválida: Stint ${i + 1} inicia na volta ${curLap} ≤ ${prevLap}.`,
      )
    }
  }
  return { ok: issues.length === 0, issues }
}

// ===== Geração das automáticas A/B/C =====

/**
 * Três estratégias automáticas derivadas da prévia canônica do motor:
 * - A (Agressiva): mais paradas, compostos macios, janelas antecipadas;
 * - B (Equilibrada): plano padrão do motor;
 * - C (Conservadora): menos paradas, compostos duros, janelas tardias.
 * Tudo a partir de DriverStrategyPreview real (inventário físico real).
 */
export function generateAutoStrategies(
  drv: DriverStrategyPreview,
  totalLaps: number,
  opts: { isSprint?: boolean; rainLikely: boolean },
): StrategyEntry[] {
  const pick = (
    compound: TyreCompoundExtended,
    reserved: Set<string>,
  ): PhysicalTyreSet | undefined => {
    return drv.inventory.find(
      (s) =>
        s.compound === compound &&
        !reserved.has(s.id) &&
        isSetAvailableForDriver(s, drv.carIndex, new Set()),
    )
  }

  const buildStints = (
    stopFractions: number[],
    compoundsAfterStart: TyreCompoundExtended[],
  ): StrategyStintVisual[] => {
    const stopLaps = stopFractions.map((f) =>
      Math.max(2, Math.min(totalLaps - 1, Math.round(totalLaps * f))),
    )
    const reserved = new Set<string>()
    const stints: StrategyStintVisual[] = []
    const startSet =
      drv.inventory.find((s) => s.id === drv.startingTyreSetId) ||
      drv.inventory.find(
        (s) =>
          s.compound === drv.startingCompound &&
          isSetAvailableForDriver(s, drv.carIndex, new Set()),
      )
    if (startSet) reserved.add(startSet.id)
    const s0End = stopLaps[0] ?? totalLaps
    stints.push({
      stintIndex: 0,
      plannedStartLap: 1,
      endLap: s0End,
      compound: startSet ? startSet.compound : drv.startingCompound,
      tyreSetId: startSet?.id,
      tyreSetLabel: startSet ? `Conjunto ${startSet.setNumber}` : undefined,
      lifePct: startSet?.lifePct,
      condition: startSet?.condition,
      laps: Math.max(1, s0End - 1 + 1),
    })
    for (let i = 0; i < stopLaps.length; i++) {
      const startLap = stopLaps[i]
      const endLap = i < stopLaps.length - 1 ? stopLaps[i + 1] : totalLaps
      const compound = compoundsAfterStart[i] || 'MEDIUM'
      const set = pick(compound, reserved)
      if (set) reserved.add(set.id)
      stints.push({
        stintIndex: i + 1,
        plannedStartLap: startLap,
        endLap,
        compound: set ? set.compound : compound,
        tyreSetId: set?.id,
        tyreSetLabel: set ? `Conjunto ${set.setNumber}` : undefined,
        lifePct: set?.lifePct,
        condition: set?.condition,
        laps: Math.max(1, endLap - startLap + 1),
      })
    }
    return stints
  }

  const aggressiveStints = buildStints(opts.isSprint ? [0.32] : [0.24, 0.5, 0.74], [
    'SOFT',
    'SOFT',
    'MEDIUM',
    'MEDIUM',
  ])
  const balancedStints = buildStints(opts.isSprint ? [0.5] : [0.35, 0.68], [
    'HARD',
    'HARD',
    'MEDIUM',
  ])
  const conservativeStints = buildStints(opts.isSprint ? [0.62] : [0.5], ['HARD', 'HARD'])

  const mk = (letter: string, name: string, stints: StrategyStintVisual[]): StrategyEntry => {
    const reg = validateStrategyRegulation(stints, opts)
    const ops = validateStrategyOperational({ ...stubsEntry(letter, name, stints) }, drv)
    return {
      id: `auto_${letter}`,
      kind: 'AUTO',
      letter,
      name,
      plannedStops: stints.length - 1,
      stints,
      estimatedRaceTimeSec: null,
      regulationOk: reg.ok,
      regulationSeverity: reg.severity,
      regulationIssues: reg.issues,
      operationalIssues: ops.issues,
    }
  }

  return [
    mk('A', 'Agressiva', aggressiveStints),
    mk('B', 'Equilibrada', balancedStints),
    mk('C', 'Conservadora', conservativeStints),
  ]
}

/** Helper interno: monta um StrategyEntry parcial para reusar a validação operacional. */
function stubsEntry(letter: string, name: string, stints: StrategyStintVisual[]): StrategyEntry {
  return {
    id: `auto_${letter}`,
    kind: 'AUTO',
    letter,
    name,
    plannedStops: stints.length - 1,
    stints,
    estimatedRaceTimeSec: null,
    regulationOk: true,
    regulationSeverity: 'OK',
    regulationIssues: [],
    operationalIssues: [],
  }
}

// ===== Estratégias personalizadas (CRUD) =====

export function createCustomStrategy(
  base: StrategyEntry | undefined,
  totalLaps: number,
  existingLetters: string[],
): StrategyEntry {
  const used = new Set(existingLetters)
  let letter = 'D'
  const alphabet = 'DEFGHIJKLMNOPQRSTUVWXYZ'
  for (const ch of alphabet) {
    if (!used.has(ch)) {
      letter = ch
      break
    }
  }
  const stints: StrategyStintVisual[] = base
    ? base.stints.map((s) => ({ ...s }))
    : [
        {
          stintIndex: 0,
          plannedStartLap: 1,
          endLap: Math.round(totalLaps * 0.5),
          compound: 'MEDIUM',
          laps: Math.max(1, Math.round(totalLaps * 0.5)),
        },
        {
          stintIndex: 1,
          plannedStartLap: Math.round(totalLaps * 0.5),
          endLap: totalLaps,
          compound: 'HARD',
          laps: Math.max(1, totalLaps - Math.round(totalLaps * 0.5)),
        },
      ]
  const reg = validateStrategyRegulation(stints, { rainLikely: false })
  return {
    id: newCustomId(),
    kind: 'CUSTOM',
    letter,
    name: `Personalizada ${letter}`,
    plannedStops: stints.length - 1,
    stints,
    estimatedRaceTimeSec: null,
    regulationOk: reg.ok,
    regulationSeverity: reg.severity,
    regulationIssues: reg.issues,
    operationalIssues: [],
  }
}

export function duplicateStrategy(
  entry: StrategyEntry,
  totalLaps: number,
  existingLetters: string[],
): StrategyEntry {
  const copy = createCustomStrategy(undefined, totalLaps, existingLetters)
  const stints = entry.stints.map((s, i) => ({ ...s, stintIndex: i }))
  const reg = validateStrategyRegulation(stints, { rainLikely: false })
  return {
    ...copy,
    name: `${entry.name} (cópia)`,
    stints,
    plannedStops: stints.length - 1,
    regulationOk: reg.ok,
    regulationSeverity: reg.severity,
    regulationIssues: reg.issues,
  }
}

/** Renomeia e revalida uma entrada após edição de stint (volta/composto/conjunto). */
export function refreshEntryValidation(
  entry: StrategyEntry,
  drv: DriverStrategyPreview,
  rainLikely: boolean,
): StrategyEntry {
  const reg = validateStrategyRegulation(entry.stints, { rainLikely })
  const ops = validateStrategyOperational(entry, drv)
  return {
    ...entry,
    plannedStops: entry.stints.length - 1,
    regulationOk: reg.ok,
    regulationSeverity: reg.severity,
    regulationIssues: reg.issues,
    operationalIssues: ops.issues,
  }
}

/** Recalcula endLap/laps de forma ordenada após mudança de volta de parada. */
export function reflowStintLaps(
  stints: StrategyStintVisual[],
  changedStintIndex: number,
  newStartLap: number,
  totalLaps: number,
): StrategyStintVisual[] {
  const updated = stints.map((s) =>
    s.stintIndex === changedStintIndex ? { ...s, plannedStartLap: newStartLap } : { ...s },
  )
  for (let i = 0; i < updated.length; i++) {
    const start = updated[i].plannedStartLap
    const end = i < updated.length - 1 ? updated[i + 1].plannedStartLap : totalLaps
    updated[i].endLap = end
    updated[i].laps = Math.max(1, end - start + 1)
  }
  return updated
}

// ===== Estimativa de tempo (só quando os dois insumos existirem) =====

/**
 * Limitação declarada: o motor não expõe tempo de volta por composto em API
 * pública. A estimativa só é calculada quando o chamador fornece
 * lapSecondsByCompound E a perda canônica do circuito (circuit.perdaPitStopS,
 * a mesma constante usada por raceEngine/raceInteractiveEngine). Caso contrário
 * retorna null e a UI exibe "—".
 */
export function estimateStrategyTime(
  stints: StrategyStintVisual[],
  lapSecondsByCompound: Partial<Record<TyreCompoundExtended, number>> | undefined,
  pitLossS: number | undefined,
): number | null {
  if (!lapSecondsByCompound || typeof pitLossS !== 'number') return null
  let total = 0
  for (const stint of stints) {
    const perLap = lapSecondsByCompound[stint.compound]
    if (typeof perLap !== 'number') return null
    total += perLap * stint.laps
    if (stint.stintIndex > 0) total += pitLossS
  }
  return total
}

export function formatEstimatedTime(sec: number | null): string {
  if (sec == null) return '—'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.round(sec % 60)
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

// ===== Conversão para o plano canônico =====

export function strategyEntryToStintPlans(
  entry: StrategyEntry,
  totalLaps: number,
): StrategyStintPlan[] {
  return entry.stints.map((s) => ({
    stintIndex: s.stintIndex,
    plannedStartLap: s.plannedStartLap,
    endLap: s.stintIndex === entry.stints.length - 1 ? totalLaps : (s.endLap ?? s.plannedStartLap),
    compound: s.compound,
    tyreSetId: s.tyreSetId,
    tyreSetLabel: s.tyreSetLabel,
    lifePct: s.lifePct,
    condition: s.condition,
  })) as StrategyStintPlan[]
}

/**
 * Aplica uma entrada do editor ao draft de um piloto (DriverStrategyPreview),
 * sincronizando o conjunto de largada (stint 0) como o gate já espera.
 */
export function applyEntryToPreview(
  drv: DriverStrategyPreview,
  entry: StrategyEntry,
  totalLaps: number,
): DriverStrategyPreview {
  const stints: StintPreviewEntry[] = entry.stints.map((s) => ({
    stintIndex: s.stintIndex,
    plannedStartLap: s.plannedStartLap,
    endLap: s.stintIndex === entry.stints.length - 1 ? totalLaps : s.endLap,
    compound: s.compound,
    tyreSetId: s.tyreSetId,
    tyreSetLabel: s.tyreSetLabel,
    lifePct: s.lifePct,
    condition: s.condition,
  }))
  const s0 = entry.stints[0]
  return {
    ...drv,
    plannedStops: entry.stints.length - 1,
    stints,
    startingCompound: s0?.compound || drv.startingCompound,
    startingTyreSetId: s0?.tyreSetId,
    startingTyreSetLifePct: s0?.lifePct,
  }
}

/** Plano canônico a partir do draft (delega ao serviço canônico de RACE-STRATEGY-01). */
export function buildPlanFromEditorDraft(
  career: CareerRecord,
  event: SeasonEventRecord,
  drafts: DriverStrategyPreview[],
): RaceStrategyPlan {
  // importado dinamicamente para evitar ciclo de módulos no bundle do editor
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return buildPlanFromPreviewImpl(career, event, drafts)
}
// eslint-disable-next-line no-duplicate-imports
import { buildPlanFromPreview as buildPlanFromPreviewImpl } from '@/services/raceStrategyService'

// ===== Persistência da biblioteca (fonte de verdade: season_event) =====

interface StrategyEditorPayload {
  library: StrategyLibrary
  selection: StrategySelection
}

/** Referência mínima do evento usada pela camada do editor (id + results). */
export interface StrategyEventRef {
  id: string
  results?: unknown
}

function readResults(event: StrategyEventRef): Record<string, unknown> {
  return (event.results as unknown as Record<string, unknown> | undefined) || {}
}

/** Fallback secundário e CLARAMENTE MARCADO — nunca fonte oficial de decisão. */
const LOCAL_FALLBACK_PREFIX = 'apex_strategy_editor_fallback_'

export function loadLocalFallback(eventId: string): StrategyEditorPayload | null {
  try {
    const raw = localStorage.getItem(LOCAL_FALLBACK_PREFIX + eventId)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StrategyEditorPayload
    if (!parsed || typeof parsed !== 'object') return null
    return {
      library: { ...emptyLibrary(), ...(parsed.library || {}) },
      selection: { ...emptySelection(), ...(parsed.selection || {}) },
    }
  } catch {
    return null
  }
}

export function saveLocalFallback(eventId: string, payload: StrategyEditorPayload): void {
  try {
    localStorage.setItem(LOCAL_FALLBACK_PREFIX + eventId, JSON.stringify(payload))
  } catch {
    /* quota cheia / modo privado: fallback indisponível, canônico segue no evento */
  }
}

/** Carrega biblioteca/seleção persistidas do evento (canônico) com fallback local secundário. */
export function loadStrategyLibrary(event: StrategyEventRef): StrategyEditorPayload {
  const results = readResults(event)
  const stored = results.strategyEditorLibrary as StrategyLibrary | undefined
  const storedSel = results.strategyEditorSelection as StrategySelection | undefined
  const library: StrategyLibrary = {
    car1: Array.isArray(stored?.car1) ? stored!.car1 : [],
    car2: Array.isArray(stored?.car2) ? stored!.car2 : [],
  }
  const selection: StrategySelection = {
    car1: storedSel?.car1 ?? null,
    car2: storedSel?.car2 ?? null,
  }
  if (library.car1.length === 0 && library.car2.length === 0) {
    const fb = loadLocalFallback(event.id)
    if (fb) return { library: fb.library, selection: fb.selection }
  }
  return { library, selection }
}

/**
 * Persiste biblioteca/seleção no season_event (results.strategyEditorLibrary /
 * results.strategyEditorSelection), preservando o restante de results — inclusive
 * results.strategyPlan. Espelha no localStorage apenas como fallback secundário.
 */
export async function persistStrategyLibrary(
  event: StrategyEventRef,
  payload: StrategyEditorPayload,
): Promise<boolean> {
  try {
    const pbMod = await import('@/lib/pocketbase/client')
    const pb = pbMod.default
    const existing = readResults(event)
    const updatePayload = {
      results: {
        ...existing,
        strategyEditorLibrary: payload.library,
        strategyEditorSelection: payload.selection,
      },
    }
    await pb.collection('season_events').update(event.id, updatePayload)
    saveLocalFallback(event.id, payload)
    return true
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[strategyEditor] falha ao persistir biblioteca no evento:', err)
    saveLocalFallback(event.id, payload)
    return false
  }
}

// ===== API de alto nível usada pela página =====

export function buildStrategyEditorModel(
  career: CareerRecord,
  event: SeasonEventRecord,
  setups: { car1: CarSetupConfig; car2: CarSetupConfig },
  isSprint?: boolean,
): RaceStrategyPreview {
  return buildStrategyPreview(career, event, setups, isSprint)
}

export { buildStrategyPreview, loadPersistedStrategyPlan, persistStrategyPlan }
