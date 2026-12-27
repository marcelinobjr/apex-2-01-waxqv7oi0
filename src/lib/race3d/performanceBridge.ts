/**
 * PONTE ENTRE O MOTOR DE CORRIDA E A FÍSICA DA PISTA — 3D-PERF-02 (26/12/2026)
 *
 * O PROBLEMA
 * ----------
 * `raceEngine.simulateRace` calculava o tempo de volta somando penalidades sobre
 * `circuit.tempoVoltaRefS` — um número fixo do calendário. Não havia pista:
 * gasolina, pneu e motor somavam o mesmo em Mônaco e em Monza.
 *
 * O 3D calculava pela GEOMETRIA REAL da pista (curvatura, downforce, arrasto).
 * Os dois números não batiam: no Silverstone o motor dava 1:17.870 e a pista
 * permitia 1:41. O 3D perseguia um tempo que ele não podia produzir.
 *
 * DECISÃO DO DONO: "quero o A" — o 3D passa a mandar no tempo.
 *
 * COMO A PONTE FUNCIONA
 * ---------------------
 * A física (`performance.ts`) calcula o tempo a partir da pista e do carro. Esse
 * tempo NÃO é usado cru: ele é comparado com a referência do calendário para
 * produzir um FATOR de calibração por circuito.
 *
 *   fator = tempoDoCalendario / tempoDaFisicaComCarroDeReferencia
 *
 * Assim:
 *   - o carro de REFERÊNCIA (85 em tudo) reproduz exatamente o tempo do
 *     calendário — nenhuma carreira existente muda de ritmo;
 *   - um carro MELHOR que o de referência fica mais rápido, e um pior fica mais
 *     lento, na proporção que a física da pista determina;
 *   - pneu gasto, tanque cheio, asa errada, altitude: tudo entra pelo mesmo
 *     caminho, com o peso que a física dá.
 *
 * É o que permite o 3D animar o MESMO número que o resultado homologa, sem
 * reescrever o motor inteiro de uma vez.
 */

import type { Track } from './track'
import { calcularTempoDeVolta, type EntradasDesempenho } from './performance'

/** Carro de referência: é o que reproduz o tempo do calendário. */
export const REFERENCIA_CARRO = {
  enginePower: 85,
  carPerformance: 85,
  racePace: 85,
  consistency: 85,
  tyreManagement: 85,
  aeroConditionPct: 85,
  tyreWearPct: 0,
  compound: 'MEDIUM' as const,
  fuelKg: 85,
  asa: 0.55,
  factoryLevel: 60,
  ambiente: { altitudeM: 0, temperaturaC: 22 },
}

/** Cache do fator por circuito — a física é cara, o fator é fixo. */
const cacheFator = new Map<string, number>()

/**
 * Fator de calibração do circuito.
 *
 * `tempoCalendarioS` é `circuit.tempoVoltaRefS` — o tempo que o jogo já usa como
 * referência. O fator faz a física concordar com ele NO CARRO DE REFERÊNCIA, e a
 * partir daí as variações de carro/pneu/piloto agem em cima.
 */
export function fatorDoCircuito(
  track: Track,
  tempoCalendarioS: number,
  ambiente = { altitudeM: 0, temperaturaC: 22 },
): number {
  const chave = `${track.pista.id}|${tempoCalendarioS.toFixed(2)}|${ambiente.altitudeM}|${ambiente.temperaturaC}`
  const emCache = cacheFator.get(chave)
  if (emCache) return emCache

  const referencia: EntradasDesempenho = {
    ...REFERENCIA_CARRO,
    ambiente,
  }
  const tempoFisico = calcularTempoDeVolta(track, referencia).tempoS
  const fator = tempoFisico > 20 ? tempoCalendarioS / tempoFisico : 1

  if (cacheFator.size > 200) cacheFator.clear()
  cacheFator.set(chave, fator)
  return fator
}

/**
 * Tempo de volta de UM carro nesta pista, com seus pneus, piloto e peças.
 *
 * É a função que o motor de corrida passa a chamar em vez de somar deltas.
 * Devolve `null` quando não há pista carregada — quem chama deve cair no
 * comportamento antigo, nunca quebrar.
 */
export function tempoDeVoltaDoCarro(
  track: Track | null | undefined,
  tempoCalendarioS: number,
  entradas: EntradasDesempenho,
): number | null {
  if (!track || !track.samples || track.samples.length < 16) return null
  const fator = fatorDoCircuito(track, tempoCalendarioS, entradas.ambiente)
  const fisico = calcularTempoDeVolta(track, entradas).tempoS
  return fisico * fator
}

/**
 * Compara dois carros na mesma pista — para a tela explicar a diferença.
 * Devolve a diferença em segundos (positivo = o segundo é mais lento).
 */
export function diferencaEntreCarros(
  track: Track | null | undefined,
  tempoCalendarioS: number,
  a: EntradasDesempenho,
  b: EntradasDesempenho,
): number | null {
  const ta = tempoDeVoltaDoCarro(track, tempoCalendarioS, a)
  const tb = tempoDeVoltaDoCarro(track, tempoCalendarioS, b)
  if (ta == null || tb == null) return null
  return tb - ta
}
