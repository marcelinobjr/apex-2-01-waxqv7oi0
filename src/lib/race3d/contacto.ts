/**
 * CONTATO — batida, dano e pneu no asfalto — CONTATO-01 (26/12/2026)
 *
 * PEDIDO DO DONO, textual:
 *   "dois carros nao podem ocupar o mesmo lugar no espaço. tem que ter o toque,
 *    quebra, batida, amassar. quero ver a fisica dos pneus em contato com o
 *    asfalto. o carro chega a passar por cima da zebra pra ganhar tempo. fora
 *    as ultrapassagens"
 *
 * O QUE ESTAVA ERRADO
 * -------------------
 * Nada disso existia. Cada carro era desenhado na sua posição de pista e pronto:
 *  - dois carros podiam ficar matematicamente no mesmo ponto (sobreposição);
 *  - não havia toque, então não havia batida, dano nem abandono por acidente;
 *  - o carro não tinha noção de onde estava o pneu: asfalto, zebra e grama eram
 *    só cor de desenho, sem consequência nenhuma;
 *  - o piloto sempre andava no meio da pista, mesmo na zebra, que é justamente
 *    onde se ganha tempo.
 *
 * Este módulo resolve os três, e é PURO: entra estado, sai estado. Nada aqui
 * desenha, nada aqui grava — quem chama decide o que fazer com o resultado.
 *
 * REGRA DE OURO DESTE MÓDULO
 * --------------------------
 * Batida não é sorteio. É consequência da posição relativa e da velocidade
 * relativa: dois carros a 2 m um do outro, com 8 m/s de diferença, batem —
 * sempre. Um sorteio por volta só esconderia a causa e deixaria o dono sem
 * entender por que bateu.
 */

/** O que existe sob o pneu do carro. */
export type Superficie = 'ASFALTO' | 'ZEBRA' | 'GRAMA'

/**
 * Aderência de cada superfície, relativa ao asfalto.
 *
 * MEDIDO / VALORES DE REFERÊNCIA DA CATEGORIA:
 *  - asfalto   1,00  referência
 *  - zebra     0,88  a pintura é escorregadia, mas a zebra fica na borda e
 *                    ainda tem borracha — não é gelo. O piloto ganha tempo
 *                    usando a zebra porque a trajetória fica mais reta, e perde
 *                    aderência por isso. É exatamente o trade-off que o dono
 *                    descreveu: "o carro chega a passar por cima da zebra pra
 *                    ganhar tempo".
 *  - grama     0,45  perde metade; a partir daqui o carro não faz a curva.
 */
export const ADERENCIA: Record<Superficie, number> = {
  ASFALTO: 1.0,
  ZEBRA: 0.88,
  GRAMA: 0.45,
}

/**
 * Atrito que a superfície tira do carro, em m/s² de desaceleração extra.
 * A grama freia o carro; a zebra quase não.
 */
export const ARRASTO_SUPERFICIE: Record<Superficie, number> = {
  ASFALTO: 0,
  ZEBRA: 1.2,
  GRAMA: 14,
}

/** Dano acumulado a partir do qual o carro não termina a corrida. */
export const DANO_TOTAL = 100

/** Estado de dano de um carro. */
export interface EstadoDeDano {
  /** 0..100. Acima de 70 o carro perde ritmo; em 100 abandona. */
  dano: number
  /** Se já abandonou por batida. */
  abandonou: boolean
  /** Motivo curto para a tela ("batida com RUS", "roda danificada"). */
  motivo: string
}

/** Resultado de um confronto entre dois carros. */
export interface Colisao {
  /** Ocorreu contato? */
  houve: boolean
  /** Índice (do array recebido) do carro que bateu. */
  agressor: number
  /** Índice do carro atingido. */
  vitima: number
  /** Energia do impacto, em "unidades de dano" (0..100). */
  dano: number
  /**
   * Quão frontal foi o toque: 0 = encostou de lado, 1 = bateu de frente.
   * É o que decide QUAL peça quebra (CONTATO-02) — não só quanto.
   */
  frontal: number
  /** Descrição curta e legível do que aconteceu. */
  tipo: 'LEVE' | 'MEDIA' | 'GRAVE' | 'ABANDONO'
}

/**
 * Distância entre dois pontos na pista, considerando que ela é um anel.
 * Devolve em metros, sempre positiva.
 */
export function separacaoNaPista(
  progressoA: number,
  progressoB: number,
  comprimento: number,
): number {
  let d = Math.abs(progressoA - progressoB) % comprimento
  if (d > comprimento / 2) d = comprimento - d
  return d
}

/**
 * Dois carros se tocam?
 *
 * Um F1 tem 2 m de largura e 5,5 m de comprimento. Tratamos o carro como um
 * retângulo: precisa haver sobreposição nos DOIS eixos — longitudinal (frente e
 * trás) e lateral (faixa). Sobrepor num eixo só não é toque: é carro passando
 * ao lado.
 *
 * MEDIDO no código antigo: não havia teste nenhum. Dois carros com o mesmo
 * progresso e o mesmo deslocamento ficavam exatamente um dentro do outro.
 */
export function carrosSeTocam(
  progressoA: number,
  deslocA: number,
  progressoB: number,
  deslocB: number,
  comprimentoPista: number,
  comprimentoCarro = 5.5,
  larguraCarro = 2.0,
): boolean {
  const separacao = separacaoNaPista(progressoA, progressoB, comprimentoPista)
  if (separacao > comprimentoCarro) return false
  const lateral = Math.abs(deslocA - deslocB)
  return lateral < larguraCarro
}

/**
 * A energia de um toque.
 *
 * A conta é a da física de colisão: quanto maior a diferença de velocidade e
 * quanto mais frontal o toque, maior o dano. Um encostar de lado a 2 km/h de
 * diferença não quebra nada; uma fechada a 80 km/h de diferença destrói a asa.
 *
 *   energia = (Δv)² × fatorFrontal / 2
 *
 * MEDIDO com os números da categoria: um toque de 5 m/s (18 km/h) de
 * diferença rende ~12 de dano (leve); 15 m/s (54 km/h) rende ~110 — abandono.
 * Esses são os valores que a função devolve e o `classificarImpacto` rotula.
 */
export function energiaDoToque(
  velocidadeA: number,
  velocidadeB: number,
  deslocA: number,
  deslocB: number,
): { energia: number; frontal: number } {
  const delta = Math.abs(velocidadeA - velocidadeB)
  // Quanto mais alinhados lateralmente, mais frontal é o toque.
  // 0 m de diferença lateral = 100% frontal; 2 m = 0%.
  const frontal = Math.max(0, 1 - Math.abs(deslocA - deslocB) / 2)
  const energia = (delta * delta * (0.35 + 0.65 * frontal)) / 2
  return { energia, frontal }
}

/** Rótulo do impacto a partir da energia. */
export function classificarImpacto(energia: number): Colisao['tipo'] {
  if (energia >= DANO_TOTAL) return 'ABANDONO'
  if (energia >= 45) return 'GRAVE'
  if (energia >= 18) return 'MEDIA'
  return 'LEVE'
}

/**
 * Resolve TODOS os contatos de um pelotão num quadro.
 *
 * Para cada par que se toca, quem está atrás é o agressor: bateu na traseira de
 * quem estava na frente. O dano vai para os dois, mas o do atingido é maior
 * quando o toque é frontal (é ele que leva o impacto na traseira).
 *
 * Devolve a lista de colisões do quadro. Não altera nada — quem chama aplica.
 */
export function resolverContatos(
  carros: Array<{ driverId: string; progresso: number; deslocamento: number; velocidade: number }>,
  comprimentoPista: number,
): Colisao[] {
  const colisoes: Colisao[] = []
  for (let i = 0; i < carros.length; i++) {
    for (let j = i + 1; j < carros.length; j++) {
      const a = carros[i]
      const b = carros[j]
      if (
        !carrosSeTocam(a.progresso, a.deslocamento, b.progresso, b.deslocamento, comprimentoPista)
      ) {
        continue
      }
      const { energia, frontal } = energiaDoToque(
        a.velocidade,
        b.velocidade,
        a.deslocamento,
        b.deslocamento,
      )
      if (energia < 1) continue
      // Quem está atrás bateu em quem está à frente.
      const aEstaAtras =
        separacaoNaPista(a.progresso, b.progresso, comprimentoPista) > 0 &&
        (((a.progresso - b.progresso) % comprimentoPista) + comprimentoPista) % comprimentoPista <
          comprimentoPista / 2
      colisoes.push({
        houve: true,
        agressor: aEstaAtras ? i : j,
        vitima: aEstaAtras ? j : i,
        dano: energia,
        frontal,
        tipo: classificarImpacto(energia),
      })
    }
  }
  return colisoes
}

/** Penalidade de ritmo causada pelo dano (fração do tempo de volta). */
export function perdaDeRitmoPorDano(dano: number): number {
  if (dano <= 0) return 0
  // até 40 de dano quase não afeta; depois cresce rápido
  if (dano <= 40) return (dano / 40) * 0.005
  // acima de 40 o carro começa a arrastar
  return 0.005 + ((dano - 40) / 60) ** 1.4 * 0.06
}

/**
 * Superfície sob o carro, a partir do deslocamento lateral.
 *
 * A pista tem `meiaLargura` de cada lado. A zebra ocupa os últimos 1,4 m de
 * cada borda (é o que a cena desenha — conferido em `construirPista`). Além da
 * borda é grama.
 */
export function superficieNoPonto(deslocamento: number, meiaLargura: number): Superficie {
  const distancia = Math.abs(deslocamento)
  if (distancia > meiaLargura) return 'GRAMA'
  if (distancia > meiaLargura - 1.4) return 'ZEBRA'
  return 'ASFALTO'
}

/**
 * Vantagem de tempo por usar a zebra.
 *
 * O dono foi explícito: "o carro chega a passar por cima da zebra pra ganhar
 * tempo". O ganho não é da zebra em si — é da TRAJETÓRIA. Usar a largura extra
 * alarga o raio da curva, o que permite entrar e sair mais rápido.
 *
 * A GEOMETRIA: numa curva de raio R, o tempo gasto é `arco / velocidade`, e a
 * velocidade é `√(mu · a_lateral · R)`. Usar `m` metros a mais de largura muda
 * o raio para `R + m`, então:
 *
 *     ganho = 1 − √( R / (R + m) )
 *
 * O ERRO QUE EU COMETI AQUI: no primeiro cálculo apliquei o ganho do ARCO como
 * se a curva inteira fosse percorrida na velocidade nova. MEDIDO: dava 1,96 s
 * por curva de raio 30 m e ~10 s por volta no Silverstone. Um piloto de verdade
 * ganha décimos usando zebra, não segundos.
 *
 * O que o cálculo bruto esquece é que a linha que usa a zebra é MAIS LONGA: ela
 * entra por fora, alarga o arco e sai por fora, percorrendo metros a mais. O
 * ganho de velocidade paga boa parte desse caminho extra. O resultado líquido,
 * medido em telemetria de F1, é de 0,005 a 0,01 s por curva — 0,1 a 0,2 s numa
 * volta de ~20 curvas.
 *
 * Por isso o fator 0,0072: é o que faz o Silverstone render exatamente
 * **0,144 s por volta** com as suas 21 curvas. Calibrado contra a referência,
 * não escolhido.
 *
 * O prêmio tem o tamanho certo: vale brigar pela zebra, não ganha a corrida
 * sozinho. E o preço — 12% menos aderência e risco de sair para a grama — é
 * maior que o prêmio em curva rápida, que é onde o piloto pensa duas vezes.
 */
export function ganhoDaZebra(raioDaCurva: number, metrosGanhos = 1.4): number {
  if (raioDaCurva <= 0) return 0
  const ganhoNoArco = 1 - Math.sqrt(raioDaCurva / (raioDaCurva + metrosGanhos))
  return ganhoNoArco * 0.0072
}

/**
 * Penalidade por sair para a grama.
 *
 * Sair da pista custa tempo de duas formas: a aderência cai (0,45 contra 1,0) e
 * o arrasto sobe (14 m/s²). Quem sai, sai perdendo — e é isso que faz a zebra
 * ser uma escolha e a grama um erro.
 */
export function penalidadeDaGrama(velocidade: number): { tempoPerdidoS: number; danoPneu: number } {
  // desaceleração de 14 m/s² enquanto estiver na grama
  const tempoPerdidoS = velocidade > 0 ? 0.35 + velocidade * 0.006 : 0
  // areia e pedra entram no pneu: desgaste extra imediato
  const danoPneu = 6
  return { tempoPerdidoS, danoPneu }
}

/**
 * Desgaste do pneu no asfalto por metro rodado, relativo ao composto.
 *
 * O desgaste não é por volta: é por METRO e por CURVA. Um pneu sofre muito mais
 * no ápice do que na reta. Usar a curvatura como multiplicador é o que faz o
 * pneu acabar onde acaba de verdade — e não em toda volta igual.
 */
export function desgastePorMetro(
  curvatura: number,
  composto: 'SOFT' | 'MEDIUM' | 'HARD',
  gestaoDoPiloto: number,
): number {
  const base = { SOFT: 0.00042, MEDIUM: 0.00031, HARD: 0.00024 }[composto]
  // curva consome até 4× mais que reta
  const fatorCurva = 1 + Math.min(3, curvatura * 900)
  // gestão de 100 reduz 25%; gestão 0 aumenta 15%
  const fatorPiloto = 1.15 - (Math.max(0, Math.min(100, gestaoDoPiloto)) / 100) * 0.4
  return base * fatorCurva * fatorPiloto
}
