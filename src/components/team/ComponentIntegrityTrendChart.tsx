import { useMemo } from 'react'
import type { ComponentUsageEvent } from '@/services/teamManagement'

// ============================================================
// APEX201-UX-04-C3 — EVOLUÇÃO DA INTEGRIDADE (Prancha 04.03.M01)
// Gráfico de linha único, derivado EXCLUSIVAMENTE dos registros
// reais de usage_history (conditionAfterPct por evento
// persistido) — nada fabricado ou interpolado.
// Escopo visual: classes apx2car-hist-trend-* (apêndice de
// car-engineering.css).
// ============================================================

export interface IntegrityTrendPoint {
  value: number
  label: string
}

export interface IntegrityTrendSeries {
  /** Pontos reais, em ordem de registro (mais antigo → mais recente). */
  points: IntegrityTrendPoint[]
  min: number
  max: number
  /** Menor integridade registrada (ponto real) — para destaque. */
  lowest: IntegrityTrendPoint | null
  /** Maior integridade registrada (ponto real). */
  highest: IntegrityTrendPoint | null
}

const SESSION_ABBR: Record<string, string> = {
  FP: 'TL',
  QUALIFYING: 'CLASS',
  SPRINT: 'SPRINT',
  RACE: 'CORRIDA',
  TEST: 'TESTE',
}

const eventPointLabel = (evt: ComponentUsageEvent) => {
  const abbr = SESSION_ABBR[evt.sessionType] ?? evt.sessionType
  const stage = evt.round ? `E${evt.round}` : evt.trackName || ''
  return `${abbr}${stage ? ` ${stage}` : ''}`
}

/**
 * Série de evolução da integridade — apenas pontos REAIS.
 * Cada evento persistido em usage_history vira um ponto
 * (conditionAfterPct). Sem eventos, sem série.
 */
export function buildIntegrityTrendSeries(
  history: ComponentUsageEvent[],
): IntegrityTrendSeries | null {
  const ordered = [...history].sort((a, b) => {
    const ta = new Date(a.timestamp).getTime() || 0
    const tb = new Date(b.timestamp).getTime() || 0
    return ta - tb
  })

  if (ordered.length === 0) return null

  const points: IntegrityTrendPoint[] = ordered.map((evt) => ({
    value: evt.conditionAfterPct,
    label: eventPointLabel(evt),
  }))

  let min = Number.POSITIVE_INFINITY
  let max = Number.NEGATIVE_INFINITY
  let lowest: IntegrityTrendPoint | null = null
  let highest: IntegrityTrendPoint | null = null
  for (const p of points) {
    if (p.value < min) {
      min = p.value
      lowest = p
    }
    if (p.value >= max) {
      max = p.value
      highest = p
    }
  }

  return { points, min, max, lowest, highest }
}

const W = 100
const H = 34
const PAD_Y = 4

/** Escala vertical com domínio fixo 0–100 (a curva não distorce). */
const yFor = (value: number) =>
  H - PAD_Y - (Math.max(0, Math.min(100, value)) / 100) * (H - PAD_Y * 2)

const xFor = (i: number, n: number) => (n <= 1 ? W / 2 : 4 + (i / (n - 1)) * (W - 8))

/** Cor da curva pela integridade final da série (regra 70/40). */
const trendTone = (finalValue: number): 'green' | 'amber' | 'red' =>
  finalValue > 70 ? 'green' : finalValue > 40 ? 'amber' : 'red'

export function ComponentIntegrityTrendChart({ series }: { series: IntegrityTrendSeries }) {
  const { points, lowest, highest } = series
  const tone = trendTone(points[points.length - 1]?.value ?? 0)

  const path = useMemo(() => {
    if (points.length < 2) return null
    return points
      .map(
        (p, i) =>
          `${i === 0 ? 'M' : 'L'}${xFor(i, points.length).toFixed(2)},${yFor(p.value).toFixed(2)}`,
      )
      .join(' ')
  }, [points])

  const areaPath = useMemo(() => {
    if (path === null) return null
    const last = points.length - 1
    return `${path} L${xFor(last, points.length).toFixed(2)},${H} L${xFor(0, points.length).toFixed(2)},${H} Z`
  }, [path, points])

  return (
    <div className="apx2car-hist-trend">
      <svg
        className="apx2car-hist-trend-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Evolução da integridade ao longo da temporada: ${points.length} registro${points.length > 1 ? 's' : ''} de utilização, variando de ${series.min}% a ${series.max}%.`}
      >
        {/* Linhas de referência fixas 100/70/40 (grade da prancha) */}
        {[100, 70, 40].map((ref) => (
          <line
            key={ref}
            x1={0}
            x2={W}
            y1={yFor(ref)}
            y2={yFor(ref)}
            className={`apx2car-hist-trend-grid${ref === 70 ? ' warn' : ''}${ref === 40 ? ' danger' : ''}`}
          />
        ))}
        {areaPath && <path d={areaPath} className={`apx2car-hist-trend-area ${tone}`} />}
        {path && <path d={path} className={`apx2car-hist-trend-line ${tone}`} fill="none" />}
        {points.map((p, i) => (
          <circle
            key={`${p.label}-${i}`}
            cx={xFor(i, points.length)}
            cy={yFor(p.value)}
            r={points.length === 1 ? 1.6 : 1.1}
            className={`apx2car-hist-trend-dot ${tone}`}
          >
            <title>{`${p.label} — integridade após o evento: ${p.value}%`}</title>
          </circle>
        ))}
        {/* Destaque do ponto real de menor integridade, quando não é o último */}
        {lowest && points.length > 1 && points[points.length - 1].value !== lowest.value && (
          <circle
            cx={xFor(
              points.findIndex((p) => p.value === lowest.value),
              points.length,
            )}
            cy={yFor(lowest.value)}
            r={1.6}
            className="apx2car-hist-trend-dot red"
          >
            <title>{`Menor integridade registrada: ${lowest.value}% (${lowest.label})`}</title>
          </circle>
        )}
      </svg>
      <dl className="apx2car-hist-trend-meta">
        <div className="apx2car-hist-trend-meta-item">
          <dt>Maior</dt>
          <dd className="apx2car-hist-trend-meta-val">{highest ? `${highest.value}%` : '—'}</dd>
        </div>
        <div className="apx2car-hist-trend-meta-item">
          <dt>Menor</dt>
          <dd className="apx2car-hist-trend-meta-val red">{lowest ? `${lowest.value}%` : '—'}</dd>
        </div>
        <div className="apx2car-hist-trend-meta-item">
          <dt>Eventos</dt>
          <dd className="apx2car-hist-trend-meta-val">{points.length}</dd>
        </div>
      </dl>
    </div>
  )
}
