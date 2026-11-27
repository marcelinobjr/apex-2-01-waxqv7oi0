/**
 * Utilitários de formatação e apresentação de tempos de volta e deltas.
 * RACE-LAPTIME-01 — APEX GP Manager 2.0
 */

/**
 * Formata um tempo de volta em segundos no padrão canônico "m:ss.mmm".
 * Casos inválidos, sentinela (9999), 0 ou negativos retornam "—".
 * NUNCA retorna "NaN", "0:00.000" ou valores fictícios.
 */
export function formatLapTimeDisplay(timeS: number | null | undefined): string {
  if (
    timeS === null ||
    timeS === undefined ||
    typeof timeS !== 'number' ||
    isNaN(timeS) ||
    !isFinite(timeS) ||
    timeS <= 0 ||
    timeS >= 9999
  ) {
    return '—'
  }

  const minutes = Math.floor(timeS / 60)
  const seconds = timeS - minutes * 60

  // Formata os segundos com exatamente 3 casas decimais e zero à esquerda na parte inteira (ex: "04.521")
  const secFixed = seconds.toFixed(3)
  const [secInt, secFrac] = secFixed.split('.')
  const paddedSecInt = (secInt || '0').padStart(2, '0')

  return `${minutes}:${paddedSecInt}.${secFrac || '000'}`
}

/**
 * Formata o delta entre a última volta e a anterior:
 * delta = currentLapTimeS - previousLapTimeS
 * Se a volta anterior não existir, for inválida, sentinela ou <= 0, retorna "—".
 * Formato com sinal explícito: "+0.469" ou "-0.211" (ou "+0.000" / "0.000" neutro).
 */
export function formatLapDeltaDisplay(
  currentLapTimeS: number | null | undefined,
  previousLapTimeS: number | null | undefined,
): string {
  if (
    currentLapTimeS === null ||
    currentLapTimeS === undefined ||
    previousLapTimeS === null ||
    previousLapTimeS === undefined ||
    typeof currentLapTimeS !== 'number' ||
    typeof previousLapTimeS !== 'number' ||
    isNaN(currentLapTimeS) ||
    isNaN(previousLapTimeS) ||
    !isFinite(currentLapTimeS) ||
    !isFinite(previousLapTimeS) ||
    currentLapTimeS <= 0 ||
    previousLapTimeS <= 0 ||
    currentLapTimeS >= 9999 ||
    previousLapTimeS >= 9999
  ) {
    return '—'
  }

  const delta = Math.round((currentLapTimeS - previousLapTimeS) * 1000) / 1000
  const absDeltaStr = Math.abs(delta).toFixed(3)

  if (delta > 0) {
    return `+${absDeltaStr}`
  } else if (delta < 0) {
    return `-${absDeltaStr}`
  } else {
    return `+0.000`
  }
}
