/**
 * PIT LANE — trajetória PRÓPRIA, fora da pista (29/12/2026)
 *
 * O QUE O DONO COBROU:
 *   "o pit-stop tem seu trajeto próprio fora da pista, com entrada e saída.
 *    verifique se ha essa trajetória."
 *
 * VERIFIQUEI. NÃO HAVIA. O que existia era isto, no `cenaCorrida.ts`:
 *
 *     est = { ...est, off: passo.offM, v: passo.velMS }
 *
 * O carro continuava avançando no `s` do traçado DA PISTA e a única coisa que
 * mudava era o deslocamento lateral `off` (0 → 7 m). Ou seja: a "via de boxes"
 * era a pista inteira deslocada 7 m. Medido num traçado de raio 200 m: a linha
 * deslocada 7 m tem 44,0 m a mais de perímetro que a pista, mas o código
 * avançava o mesmo `s` — a velocidade real na via saía errada, e não havia
 * entrada, baia nem saída.
 *
 * O QUE ESTE MÓDULO CRIA: uma POLILINHA PRÓPRIA, independente do traçado:
 *
 *     ENTRADA (spline) → VIA RETA (14 m fora) → SAÍDA (spline)
 *
 *   - A entrada sai da pista e converge para a via ao longo de 90 m, suave.
 *   - A via corre a 14 m do eixo, ao longo do comprimento pedido.
 *   - A saída reconverge para a pista em 90 m.
 *   - Ao longo da via ficam as BAIAS: uma por equipe, "de 11 a 33" (23 baias).
 *
 *   O carro percorre esta polilinha por COMPRIMENTO DE ARCO PRÓPRIO — a
 *   distância e a velocidade na via são medidas na via, não na pista.
 */

export interface PontoDaVia {
  x: number
  y: number
  angulo: number
  /** Distância percorrida na via até este ponto (m). */
  arcoM: number
}

export interface Baia {
  equipe: number
  arcoM: number
  x: number
  y: number
  angulo: number
}

export interface PitLane {
  pontos: PontoDaVia[]
  comprimentoM: number
  baias: Baia[]
  arcoInicioReta: number
  arcoFimReta: number
  sEntrada: number
  sSaida: number
}

const ENTRADA_M = 90
const SAIDA_M = 90
/** Afastamento lateral da via em relação ao eixo da pista (m). */
export const DISTANCIA_VIA_M = 14
/** Equipes com vaga fixa: 11 a 33 (23 baias). */
export const EQUIPES_COM_BAIA = Array.from({ length: 23 }, (_, i) => i + 11)

function suave(t: number): number {
  const x = Math.max(0, Math.min(1, t))
  return x * x * (3 - 2 * x)
}

export function montarPitLane(params: {
  sEntrada: number
  comprimentoViaM: number
  comprimentoPistaM: number
  passoM?: number
  lado?: 1 | -1
  amostra: (metros: number) => { x: number; y: number; nx: number; ny: number }
}): PitLane {
  const passo = params.passoM ?? 2
  const lado = params.lado ?? 1
  const L = params.comprimentoPistaM
  const viaM = Math.max(ENTRADA_M + SAIDA_M + 60, params.comprimentoViaM)
  const total = ENTRADA_M + viaM + SAIDA_M

  const pontos: PontoDaVia[] = []
  let arco = 0
  let anterior: { x: number; y: number } | null = null

  for (let m = 0; m <= total; m += passo) {
    let off: number
    if (m < ENTRADA_M) {
      off = DISTANCIA_VIA_M * suave(m / ENTRADA_M)
    } else if (m < ENTRADA_M + viaM) {
      off = DISTANCIA_VIA_M
    } else {
      off = DISTANCIA_VIA_M * (1 - suave((m - ENTRADA_M - viaM) / SAIDA_M))
    }
    const sPista = params.sEntrada + m
    const a = params.amostra(((sPista % L) + L) % L)
    const x = a.x + a.nx * off * lado
    const y = a.y + a.ny * off * lado

    if (anterior) arco += Math.hypot(x - anterior.x, y - anterior.y)
    const angulo = anterior ? Math.atan2(y - anterior.y, x - anterior.x) : 0
    pontos.push({ x, y, angulo, arcoM: arco })
    anterior = { x, y }
  }

  // BAIAS: as 23 equipes distribuídas na parte reta, com margem nas pontas.
  const arcoInicioReta = ENTRADA_M + 20
  const arcoFimReta = ENTRADA_M + viaM - 20
  const quantas = EQUIPES_COM_BAIA.length
  const baias: Baia[] = EQUIPES_COM_BAIA.map((equipe, i) => {
    const t = quantas <= 1 ? 0.5 : i / (quantas - 1)
    const alvo = arcoInicioReta + (arcoFimReta - arcoInicioReta) * t
    let p = pontos[0]
    for (const c of pontos) {
      if (c.arcoM >= alvo) {
        p = c
        break
      }
      p = c
    }
    return { equipe, arcoM: alvo, x: p.x, y: p.y, angulo: p.angulo }
  })

  return {
    pontos,
    comprimentoM: total,
    baias,
    arcoInicioReta: ENTRADA_M,
    arcoFimReta: ENTRADA_M + viaM,
    sEntrada: params.sEntrada,
    sSaida: (params.sEntrada + total) % L,
  }
}

/** Ponto da via no arco pedido (interpolado). */
export function pontoNoArco(via: PitLane, arcoM: number): { x: number; y: number; angulo: number } {
  const a = Math.max(0, Math.min(via.comprimentoM, arcoM))
  let ant = via.pontos[0]
  for (const p of via.pontos) {
    if (p.arcoM >= a) {
      const seg = p.arcoM - ant.arcoM || 1
      const t = (a - ant.arcoM) / seg
      return {
        x: ant.x + (p.x - ant.x) * t,
        y: ant.y + (p.y - ant.y) * t,
        angulo: p.angulo,
      }
    }
    ant = p
  }
  return { x: ant.x, y: ant.y, angulo: ant.angulo }
}

/** A baia de uma equipe, se ela tiver uma (equipes 11 a 33). */
export function baiaDaEquipe(via: PitLane, equipe: number): Baia | null {
  return via.baias.find((b) => b.equipe === equipe) ?? null
}
