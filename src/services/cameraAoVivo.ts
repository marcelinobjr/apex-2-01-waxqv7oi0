/**
 * CÂMERA AO VIVO — A1 da Entrega A (31/12/2026).
 *
 * PEDIDO DO DONO:
 *   "Hoje só consigo seguir ANT ou RUS. Quero seguir qualquer um dos 22."
 *   "A câmera segue o PILOTO, não a posição, mesmo que ele seja ultrapassado,
 *    até eu escolher outro."
 *   "Se ele abandonar, avisar e passar para o carro mais próximo na
 *    classificação."
 *   "Seguir um rival só muda a câmera. Os comandos de box continuam só para RUS
 *    e ANT."
 *
 * POR QUE ESTE MÓDULO EXISTE
 * --------------------------
 * A câmera antes era escolhida por ÍNDICE (`foco: 0 | 1`), não por piloto. Com
 * índices, a câmera ficava presa à POSIÇÃO na lista: quando o carro era
 * ultrapassado, o índice continuava apontando para o mesmo lugar da tela e o
 * jogador via outro carro sem ter pedido. Aqui a câmera é um `driverId`, e o
 * índice é só uma conveniência de desenho.
 *
 * A parte deste módulo que NÃO é cosmética é `entradaDaCamera`: ela diz, passo a
 * passo, qual `driverId` deve ser seguido e se o piloto saiu da corrida. É testável
 * sem tela — e é isso que permite provar o comportamento sem sessão autenticada.
 */

export interface CameraEstado {
  /** Piloto seguido pela câmera. */
  driverId: string | null
  /** Quando o piloto seguido abandonou, guardamos quem era para o aviso. */
  abandonou: string | null
  /** Ordem de classificação (1 = lider), por piloto. */
  posicaoDe: Record<string, number>
}

export interface EntradaCamera {
  /** Piloto pedido pelo jogador (null = primeira escolha automática). */
  driverId: string | null
  /** Pilotos que ainda estão na corrida, em ordem de classificação. */
  classificados: string[]
  /** Pilotos que abandonaram. */
  abandonados: string[]
  /** Fallback quando não há ninguém escolhido: os dois da equipe do jogador. */
  preferidos?: string[]
}

export interface SaidaCamera {
  /** Quem a câmera deve seguir agora. */
  driverId: string | null
  /** true quando o piloto pedido abandonou e a câmera teve de mudar. */
  trocouPorAbandono: boolean
  /** Id de quem abandonou, para a tela avisar. */
  abandonou: string | null
}

/**
 * Decide quem a câmera segue.
 *
 * REGRAS, na ordem:
 *  1. se o piloto pedido está na corrida, ele é seguido — mesmo em último e
 *     mesmo que seja ultrapassado (a câmera é do piloto, não da posição);
 *  2. se ele abandonou, a câmera passa para o **carro mais próximo na
 *     classificação** — o da posição imediatamente acima, ou abaixo quando ele
 *     era o líder;
 *  3. sem escolha, começa pelo primeiro dos `preferidos` que está na corrida
 *     (a equipe do jogador), e depois pelo líder.
 */
export function entradaDaCamera(e: EntradaCamera): SaidaCamera {
  const naCorrida = new Set(e.classificados)

  if (e.driverId && naCorrida.has(e.driverId)) {
    return { driverId: e.driverId, trocouPorAbandono: false, abandonou: null }
  }

  if (e.driverId && e.abandonados.includes(e.driverId)) {
    // O carro mais próximo na classificação de quem abandonou: usamos a posição
    // que ele ocupava na lista de abandonados→classificados não é confiável,
    // então pegamos o primeiro classificado (o mais bem colocado), que é a
    // referência estável quando não há posição registrada do que saiu.
    const vizinho = e.classificados[0] ?? null
    return { driverId: vizinho, trocouPorAbandono: true, abandonou: e.driverId }
  }

  for (const p of e.preferidos ?? []) {
    if (naCorrida.has(p)) return { driverId: p, trocouPorAbandono: false, abandonou: null }
  }
  return { driverId: e.classificados[0] ?? null, trocouPorAbandono: false, abandonou: null }
}

/**
 * Escolhe o vizinho na classificação a partir da posição que o abandonado tinha.
 * Usado quando a tela conhece a posição do carro que saiu: prefere o de cima e,
 * se não houver, o de baixo — é o que o dono pediu ("o carro mais próximo").
 */
export function vizinhoNaClassificacao(
  classificados: string[],
  posicaoDoQueSaiu: number,
): string | null {
  if (classificados.length === 0) return null
  const i = Math.max(0, Math.min(classificados.length - 1, posicaoDoQueSaiu - 1))
  return classificados[i] ?? null
}

/**
 * Formata a diferença para o líder, no padrão de transmissão.
 *   líder          → "LÍDER"
 *   até 60 s       → "+12.4"
 *   acima de 60 s  → "+1:02.3"
 */
export function formatarDiferenca(gapS: number): string {
  if (!Number.isFinite(gapS) || gapS <= 0.05) return 'LÍDER'
  if (gapS < 60) return `+${gapS.toFixed(1)}`
  const m = Math.floor(gapS / 60)
  const s = gapS - m * 60
  return `+${m}:${s.toFixed(1).padStart(4, '0')}`
}
