import type { Track } from './track'

/**
 * Converte o estado da corrida AO VIVO do APEX em posições na pista.
 *
 * O motor entrega, por piloto: `position`, `gapToLeaderS`, `lapTimeS`, `status`.
 * NÃO entrega posição em metros. Então a posição na pista é DERIVADA, e é aqui
 * que a conta acontece — com uma diferença importante em relação ao mapa 2D:
 *
 * O mapa 2D posiciona o carro pela fração do gap:
 *     fracao = (gap % tempoDeVolta) / tempoDeVolta
 * O que é matematicamente igual a `tempoAcumulado / tempoDeVolta` (verificado:
 * diferença 0,00000000 m). Aqui usamos o tempo acumulado explicitamente porque
 * o 3D precisa de mais coisas: a posição do carro no MOMENTO (não por volta) e
 * a velocidade aparente, para a câmera e o giro da roda.
 *
 * Regra de ouro: a posição é FÍSICA. Um carro uma volta atrás fica a uma volta
 * atrás no espaço — não "colapsa" nem salta. Em 3D duas malhas podem se
 * sobrepor (é o correto); quem resolve isso é o desenho (dessaturado, selo),
 * nunca a conta.
 */

/** O que o APEX sabe de cada carro na corrida ao vivo. */
export interface CarroAoVivo {
  driverId: string
  driverShort: string
  driverName: string
  position: number
  /** Segundos atrás do líder. */
  gapToLeaderS: number
  /** Tempo da última volta (s). */
  lapTimeS: number
  status: string
  teamColor: string
  isPlayerTeam: boolean
  /** Código da equipe, para achar a cor real. */
  teamId?: string
}

export interface PosicaoNaPista {
  driverId: string
  /** Distância percorrida desde a largada (m). Pode passar do comprimento. */
  progresso: number
  /** Posição no espaço. */
  posicao: { x: number; z: number }
  /** Direção de andamento (radianos, no plano). */
  rumo: number
  /** Velocidade aparente (m/s), para a câmera e a roda. */
  velocidade: number
  /** 0..1 dentro da volta atual. */
  fracaoDaVolta: number
  /** Quantas voltas completas atrás do líder. */
  voltasAtras: number
  /** Morto nesta corrida (DNF/DNS) — não desenhar na pista. */
  fora: boolean
  /** No box nesta volta. */
  noBox: boolean
}

/**
 * Distância percorrida pelo LÍDER no instante atual.
 * O líder completa `lapsCompletas` voltas mais a fração `fracaoLider` da atual.
 */
export function progressoDoLider(
  track: Track,
  voltasCompletas: number,
  fracaoDaVolta: number,
): number {
  return voltasCompletas * track.length + fracaoDaVolta * track.length
}

/**
 * Calcula a posição de cada carro.
 *
 * `progressoLider` vem de `progressoDoLider`. Para cada carro:
 *   progresso = progressoLider − gap × (comprimento / tempoDeVolta)
 * ou seja: o gap em segundos vira distância pela velocidade média da volta.
 * Assim o carro uma volta atrás fica exatamente uma volta atrás.
 */
export function calcularPosicoes(
  track: Track,
  carros: CarroAoVivo[],
  progressoLider: number,
  tempoDeVolta: number,
  opcoes?: { carrosNoBox?: Set<string> },
): PosicaoNaPista[] {
  const tempoVolta = tempoDeVolta > 5 ? tempoDeVolta : 80
  // metros por segundo da volta de referência: converte gap (s) em distância (m)
  const metrosPorSegundo = track.length / tempoVolta

  return carros.map((carro) => {
    const fora = carro.status === 'DNF' || carro.status === 'DNS'
    const gap = Math.max(0, carro.gapToLeaderS || 0)

    const progresso = progressoLider - gap * metrosPorSegundo
    const volta = Math.floor(progresso / track.length)
    const fracao = (((progresso % track.length) + track.length) % track.length) / track.length

    const ta = track.samples.length
    const indice = Math.min(ta - 1, Math.max(0, Math.round(fracao * ta) % ta))
    const amostra = track.samples[indice]

    // velocidade aparente: a partir do tempo da última volta
    const velocidade = carro.lapTimeS > 5 ? track.length / carro.lapTimeS : metrosPorSegundo

    return {
      driverId: carro.driverId,
      progresso,
      posicao: { x: amostra.position.x, z: amostra.position.z },
      rumo: Math.atan2(amostra.tangent.x, amostra.tangent.z),
      velocidade,
      fracaoDaVolta: fracao,
      voltasAtras: Math.max(0, Math.floor(gap / tempoVolta)),
      fora,
      noBox: Boolean(opcoes?.carrosNoBox?.has(carro.driverId)),
    }
  })
}

/**
 * Posição do carro no box, se a pista tiver o caminho dos boxes.
 * Fica separado porque o box não é a pista: é um traçado próprio.
 */
export function posicaoNoBox(
  track: Track,
  fracaoDoBox: number,
): { x: number; z: number; rumo: number } | null {
  if (!track.samples.length) return null
  const fracao = ((fracaoDoBox % 1) + 1) % 1
  const indice = Math.round(fracao * (track.samples.length - 1))
  const amostra = track.samples[indice]
  // afasta o carro da pista, do lado de dentro (onde fica o pit lane)
  const lateral = -(track.halfWidth + 6)
  return {
    x: amostra.position.x + amostra.normal.x * lateral,
    z: amostra.position.z + amostra.normal.z * lateral,
    rumo: Math.atan2(amostra.tangent.x, amostra.tangent.z),
  }
}
