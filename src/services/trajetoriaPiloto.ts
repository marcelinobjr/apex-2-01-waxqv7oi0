/**
 * TRAJETÓRIA DO PILOTO — a linha de cada um (31/12/2026).
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "pode fechar a trajetória dos carros"
 *
 * O QUE EXISTIA E NÃO BASTAVA
 * ---------------------------
 * `tracado.ts` tem as TRÊS LINHAS (INTERNA, PADRAO, EXTERNA) e está correto:
 * a separação no ápice entre INTERNA e EXTERNA é 2,12 m, contra 1,87 m de largura
 * do carro — cabe ultrapassagem.
 *
 * O defeito era a ESCOLHA, não a linha:
 *
 *     const linha = alcancando && perfilP.agressividade > 0.42 ? 'INTERNA' : p.linha
 *
 * Duas consequências:
 *   1. `p.linha` vinha da TELA, que mandava `idx === 0 ? 'PADRAO' : 'EXTERNA'`.
 *      Ou seja: o carro 1 da equipe corria sempre na PADRAO e o carro 2 sempre na
 *      EXTERNA, dependendo só da ORDEM NA LISTA. Ser ultrapassado reordenava a
 *      lista e trocava a linha do carro no meio da corrida.
 *   2. O único critério de disputa era `agressividade > 0.42`, e `agressividade`
 *      é uma conta de `racePace` — dois pilotos com ritmo parecido escolhiam
 *      igual, e o pelotão inteiro convergia para a mesma faixa (é o mesmo defeito
 *      que causou as sobreposições da largada).
 *
 * O QUE ESTE MÓDULO FAZ
 * --------------------
 * Deriva a linha de coisas que o APEX já tem, uma delas sendo uma decisão
 * técnica real e não um enfeite:
 *
 *   - `aeroDownforce` do CARRO: com mais downforce pode usar linha mais interna
 *     (ápice apertado) sem perder velocidade na saída. Sem downforce, é obrigado
 *     a abrir.
 *   - `mechanicalGrip` do CARRO: decide o quanto aguenta no ápice.
 *   - `aeroEfficiency`: eficiência convida a abrir para sair rápido.
 *   - `overtaking` do PILOTO: quanto ataca, quando tem carro na frente.
 *   - `defending` do PILOTO: a que distância fecha a porta.
 *   - `consistency` do PILOTO: piloto constante faz a MESMA linha; inconstante
 *     erra a linha — e é esse erro que o faz perder tempo de verdade.
 *
 * E o temperamento pessoal sai de um traço ESTÁVEL por piloto (derivado do id,
 * não sorteado a cada quadro): dois pilotos com os mesmos números ainda fazem
 * linhas diferentes, porque cada um tem o seu jeito.
 */

import type { LinhaDeCorrida } from './tracado'

export interface DadosDoCarro {
  /** Downforce aerodinâmico da equipe/cockpit, 0-100. */
  aeroDownforce?: number
  /** Grip mecânico, 0-100. */
  mechanicalGrip?: number
  /** Eficiência aerodinâmica (arrasto), 0-100. */
  aeroEfficiency?: number
}

export interface DadosDoPiloto {
  /** Capacidade de ultrapassagem, 0-100. */
  overtaking?: number
  /** Consistência, 0-100. */
  consistency?: number
  /** Defesa de posição, 0-100. */
  defending?: number
}

export interface ContextoDeDisputa {
  /** Há carro imediatamente à frente? */
  temCarroNaFrente: boolean
  /** Distância até ele, em metros (null quando não há). */
  metrosAteOFrente?: number | null
  /** O piloto de trás está atacando? */
  sendoAtacado?: boolean
}

/**
 * ONDE O PILOTO FICA NA ESCALA DE LINHAS, de 0 (tudo por dentro) a 1 (tudo por
 * fora). É o "temperamento" dele, e é estável: o mesmo piloto tem sempre o mesmo
 * número, porque vem do próprio id.
 *
 * POR QUE CONTÍNUO E NÃO TRÊS CATEGORIAS
 * --------------------------------------
 * A primeira versão classificava em três estilos fixos e convertia para UMA das
 * três linhas. O teste mostrou o defeito: como a decisão tinha a forma
 *     downforce >= 78 ? INTERNA : PADRAO      e      eficiencia >= 70 ? EXTERNA : PADRAO
 * com atributos típicos (75-85) TODO MUNDO caía na mesma condição e a corrida
 * inteira virava PADRAO — 22 de 22. Exatamente o que eu estava consertando.
 *
 * Com posição contínua, a escala inteira é usada e só as duas pontas viram
 * INTERNA/EXTERNA: distribuição real, não dois blocos.
 */
export function temperamentoDoPiloto(driverId: string): number {
  let h = 2166136261
  for (let i = 0; i < driverId.length; i++) {
    h ^= driverId.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  // Avanço extra para o hash não cair em degraus com ids sequenciais
  // (pil_0001, pil_0002... diferem em 1 caractere e dariam valores próximos).
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >>> 15
  return (Math.abs(h) % 10000) / 10000
}

/**
 * QUAL LINHA O PILOTO VAI USAR AGORA.
 *
 * A ordem é a ordem real de um piloto na pista:
 *
 *  1. DEFENDENDO quando está sendo atacado: pega o interior para fechar a porta.
 *     `defending` alto faz isso mais cedo (a 40 m); baixo, só em cima (12 m).
 *  2. ATACANDO quando tem carro ao alcance: por DENTRO se a ultrapassagem é o
 *     forte dele e o carro aguenta o ápice; por FORA se o carro tem eficiência
 *     para sair rápido da curva. É a diferença entre ultrapassar na freada e
 *     ultrapassar na saída.
 *  3. LIVRE: linha do temperamento, temperada pelo carro.
 */
export function linhaDoPiloto(params: {
  driverId: string
  carro: DadosDoCarro
  piloto: DadosDoPiloto
  contexto: ContextoDeDisputa
}): { linha: LinhaDeCorrida; motivo: 'DEFENDENDO' | 'ATACANDO' | 'LIVRE'; posicao: number } {
  const { driverId, carro, piloto, contexto } = params
  const n = (v: number | undefined, padrao: number) =>
    Math.max(0, Math.min(1, (typeof v === 'number' && Number.isFinite(v) ? v : padrao) / 100))

  const downforce = n(carro.aeroDownforce, 80)
  const grip = n(carro.mechanicalGrip, 80)
  const eficiencia = n(carro.aeroEfficiency, 80)
  const ultra = n(piloto.overtaking, 75)
  const defesa = n(piloto.defending, 75)

  // 1. DEFENDENDO — a distância em que ele fecha a porta depende de `defending`.
  if (contexto.sendoAtacado) {
    const alcance = 12 + defesa * 28 // 12 a 40 m
    if ((contexto.metrosAteOFrente ?? alcance) <= alcance) {
      return { linha: 'INTERNA', motivo: 'DEFENDENDO', posicao: 0 }
    }
  }

  // 2. ATACANDO — só com carro na frente e ao alcance (60 m, como no vácuo).
  const aoAlcance = contexto.temCarroNaFrente && (contexto.metrosAteOFrente ?? 999) <= 60
  if (aoAlcance) {
    // Ultrapassar por dentro pede carro que aguente o ápice apertado:
    // downforce e grip alto. Com carro "de reta", o caminho é a saída de curva.
    const aguentaInterior = downforce * 0.55 + grip * 0.45
    const vaiPorDentro = ultra * 0.65 + aguentaInterior * 0.35 > 0.72
    return {
      linha: vaiPorDentro ? 'INTERNA' : 'EXTERNA',
      motivo: 'ATACANDO',
      posicao: vaiPorDentro ? 0 : 1,
    }
  }

  // 3. LIVRE — temperamento, corrigido pelo carro.
  //
  // O carro EMPURRA o temperamento: downforce baixo obriga a abrir (não há carga
  // aerodinâmica para segurar o ápice), eficiência alta convida a abrir para sair
  // rápido. Os deltas são pequenos de propósito — o temperamento é do piloto.
  const ajusteCarro = (0.8 - downforce) * 0.35 + (eficiencia - 0.8) * 0.15
  const posicao = Math.max(0, Math.min(1, temperamentoDoPiloto(driverId) + ajusteCarro))
  const linha: LinhaDeCorrida = posicao < 0.4 ? 'INTERNA' : posicao > 0.6 ? 'EXTERNA' : 'PADRAO'
  return { linha, motivo: 'LIVRE', posicao }
}

/**
 * ERRO DE LINHA — o desvio que o piloto comete na curva.
 *
 * Piloto constante faz a linha que planejou. Piloto inconstante erra o ápice de
 * alguns metros, e esse erro é o que o faz perder tempo e abrir espaço para ser
 * ultrapassado — não um número de tempo inventado. Escala com `consistency`.
 *
 * `fase` é a posição dentro da curva (0 entrada, 0,5 ápice, 1 saída): o erro é
 * máximo no ÁPICE, que é onde a decisão de linha se paga ou se perde.
 */
export function erroDeLinha(params: {
  consistency?: number
  /** Fase dentro da curva, 0..1. */
  fase: number
  /** Semente estável (id do piloto + índice da amostra). */
  semente: number
  /** Meia-largura útil, limite do erro em metros. */
  meiaLarguraM: number
}): number {
  const c =
    typeof params.consistency === 'number' && Number.isFinite(params.consistency)
      ? Math.max(0, Math.min(100, params.consistency))
      : 70
  // 100 de consistência => 0 m de erro; 50 => 0,9 m; 30 => 1,26 m.
  const amplitude = Math.max(0, (100 - c) / 55)
  const noApice = Math.sin(Math.max(0, Math.min(1, params.fase)) * Math.PI)
  const oscilacao = Math.sin(params.semente * 2.399963) // ângulo áureo: não repete
  const limite = Math.max(0, params.meiaLarguraM * 0.35)
  return Math.max(-limite, Math.min(limite, oscilacao * amplitude * noApice))
}
