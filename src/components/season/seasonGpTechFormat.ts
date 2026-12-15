/** UX-08 — formatação de tempos da volta para o painel técnico (nada inventado). */
export function formatLapTime(timeS: number | null | undefined): string {
  if (typeof timeS !== 'number' || !Number.isFinite(timeS) || timeS <= 0) return '—'
  const m = Math.floor(timeS / 60)
  const s = timeS - m * 60
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : `${s.toFixed(3)}s`
}
