/**
 * TRACADO-01 (29/12/2026) — AS TRÊS LINHAS, O VÁCUO E O TOQUE.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "a largura da pista. tá muito estreita, cê vê que mal não dá pra um carro
 *    ultrapassar o outro. E dois corpos não podem ocupar o mesmo lugar no
 *    espaço. Se tem toque, te danifica o carro, se bateu, bateu. Então não pode
 *    ser isso, tem que ter ultrapassagem. Tem que pegar um carro pegar vácuo no
 *    outro na reta, e aí tem aquelas três tipos de formas de fazer curva que eu
 *    mandei pra você, pro outro que você usou no 3D."
 *
 * O ERRO ERA MEU, E ERA MULTIPLICAÇÃO, NÃO MODELO:
 *
 * O carro era desenhado com
 *     altDes = comprimentoPx * 0,95
 *     largDes = altDes * (2144/715)
 * e a arte é um carro DEITADO (comprimento na horizontal, 2144 px). Portanto
 * `largDes` era o COMPRIMENTO e `altDes` a LARGURA. Na pista de 15 m, a 6 px/m,
 * o carro saía com 16,0 m de comprimento e 5,3 m de largura — mais largo que
 * meio autódromo. Dois carros lado a lado somavam 10,6 m de 15 m e não sobrava
 * pista. Não era a largura da pista: era o carro 3× maior que o real.
 *
 * Este módulo traz o que o 3D já fazia em `race3d/racingLine`.
 */

/** Dimensões reais de um F1 (medidas, não estimadas). */
export const CARRO = {
  comprimentoM: 5.6,
  larguraM: 1.87,
} as const

/** Os três traçados do 3D, em fração da meia-largura. */
export type LinhaDeCorrida = 'INTERNA' | 'PADRAO' | 'EXTERNA'

/**
 * Cada linha tem duas escolhas: quanto corta o ápice e quanto abre na entrada.
 * A INTERNA corta tudo por dentro e abre pouco; a EXTERNA abre tudo e corta
 * menos — é a linha que carrega velocidade na saída.
 *
 * MEDIDO com meia-largura 7,5 m, mantendo o corpo dentro da pista
 * (limite 6,46 m = 7,5 − 1,87/2 − 0,10):
 *
 *            entrada   1/4    ÁPICE   3/4    saída
 *   INTERNA   −1,24   +1,27   +6,46   −3,31  −1,24
 *   PADRAO    −2,56   −0,01   +5,85   −4,66  −2,56
 *   EXTERNA   −3,80   −1,33   +4,35   −5,83  −3,80
 *
 * Separação INTERNA × EXTERNA no ápice = 2,12 m, contra 1,87 m de largura do
 * carro: CABE ultrapassagem. Era exatamente isto que faltava.
 */
export const LINHA: Record<LinhaDeCorrida, { apice: number; abre: number }> = {
  INTERNA: { apice: 0.94, abre: 0.3 },
  PADRAO: { apice: 0.78, abre: 0.62 },
  EXTERNA: { apice: 0.58, abre: 0.92 },
}

const suave = (t: number) => t * t * (3 - 2 * t)

/**
 * Forma normalizada da curva: 0 na entrada e na saída, 1 no ápice.
 * u vai de −1 (entrada) a +1 (saída), com 0 no ápice.
 */
export function formaDaCurva(u: number): number {
  if (u <= -1 || u >= 1) return 0
  if (u <= -0.35) return suave((u + 1) / 0.65) * 0.35
  if (u <= 0) return 0.35 + 0.65 * suave((u + 0.35) / 0.35)
  if (u <= 0.5) return 1 - 1.25 * suave(u / 0.5)
  return Math.max(0, -0.25 + 0.25 * suave((u - 0.5) / 0.5))
}

/**
 * Offset lateral (m) que a linha pede num ponto da curva.
 *
 * `fase` 0..1 dentro da curva (0 = entrada, 0,5 = ápice, 1 = saída).
 * O resultado é limitado para que o CORPO do carro caiba na pista.
 */
export function offsetDaLinha(params: {
  curvatura: number
  fase: number
  meiaLargura: number
  linha: LinhaDeCorrida
}): number {
  const k = Math.abs(params.curvatura)
  if (k < 0.0015) return 0
  const sentido = Math.sign(params.curvatura) || 1
  const p = LINHA[params.linha]
  const f = formaDaCurva((Math.max(0, Math.min(1, params.fase)) - 0.5) * 2)
  const bruto = p.apice * params.meiaLargura * f - p.abre * params.meiaLargura * (1 - f) * 0.55
  const limite = Math.max(1, params.meiaLargura - CARRO.larguraM / 2 - 0.1)
  return sentido * Math.max(-limite, Math.min(limite, bruto))
}

/**
 * VÁCUO — quanto de arrasto o carro de trás economiza, 0..1.
 *
 * Vale até 100 m e é máximo quando os dois estão alinhados na mesma faixa
 * lateral. Sair para fora quebra o vácuo: é por isso que ultrapassar custa.
 */
export function vacuo(params: {
  sDeTras: number
  sDaFrente: number
  offDeTras: number
  offDaFrente: number
  comprimentoM: number
  meiaLargura: number
}): number {
  let d = Math.abs(params.sDaFrente - params.sDeTras) % params.comprimentoM
  if (d > params.comprimentoM / 2) d = params.comprimentoM - d
  if (d > 100 || d < 2) return 0
  const alinhamento = Math.max(
    0,
    1 - Math.abs(params.offDeTras - params.offDaFrente) / (params.meiaLargura * 1.4),
  )
  const proximidade = Math.min(1, 15 / Math.max(6, d))
  return alinhamento * proximidade
}

/**
 * TOQUE — dois corpos não ocupam o mesmo lugar.
 *
 * Mede em METROS: se os dois ocupam o mesmo trecho de pista (distância
 * longitudinal menor que o comprimento de um carro) E estão a menos de uma
 * largura de carro na lateral, houve toque.
 *
 * Quem encosta atrás bate a asa dianteira no difusor do da frente; quem faz o
 * movimento lateral bate rodas e suspensão. O dano tira velocidade e, acima de
 * um limite, faz o carro rodar.
 */
export function detectarToque(params: {
  a: { s: number; off: number; movendoParaDentro: boolean }
  b: { s: number; off: number; movendoParaDentro: boolean }
  comprimentoM: number
}): {
  houve: boolean
  danoAsaA: number
  danoAsaB: number
  danoSuspensaoA: number
  danoSuspensaoB: number
  perdaVA: number
  perdaVB: number
  descricao: string
} {
  const nulo = {
    houve: false,
    danoAsaA: 0,
    danoAsaB: 0,
    danoSuspensaoA: 0,
    danoSuspensaoB: 0,
    perdaVA: 0,
    perdaVB: 0,
    descricao: '',
  }

  let ds = params.b.s - params.a.s
  ds = ((ds % params.comprimentoM) + params.comprimentoM) % params.comprimentoM
  if (ds > params.comprimentoM / 2) ds -= params.comprimentoM

  const sobreposicaoLong = CARRO.comprimentoM - Math.abs(ds)
  if (sobreposicaoLong <= 0) return nulo

  const dOff = Math.abs(params.a.off - params.b.off)
  if (dOff >= CARRO.larguraM) return nulo

  const encostadaTraseira = Math.abs(ds) < CARRO.comprimentoM * 0.55
  const lateral = CARRO.larguraM - dOff
  const severidade = (lateral / CARRO.larguraM) * (sobreposicaoLong / CARRO.comprimentoM)

  const danoAsa = Math.min(0.55, 0.3 + severidade * 0.5)
  const danoSusp = Math.min(0.35, severidade * 0.45)
  const perda = severidade * 7
  const quemBateA = ds > 0

  return {
    houve: true,
    danoAsaA: quemBateA ? danoAsa : danoAsa * 0.5,
    danoAsaB: quemBateA ? danoAsa * 0.5 : danoAsa,
    danoSuspensaoA: params.a.movendoParaDentro ? danoSusp : danoSusp * 0.6,
    danoSuspensaoB: params.b.movendoParaDentro ? danoSusp : danoSusp * 0.6,
    perdaVA: perda,
    perdaVB: perda,
    descricao: encostadaTraseira
      ? `Toque: ${quemBateA ? 'carro 1' : 'carro 2'} encostou a asa dianteira no difusor`
      : `Toque lateral: rodas se tocaram (${lateral.toFixed(2)} m de sobreposição)`,
  }
}

/**
 * PROA TAMPADA — a regra que impede o fantasma.
 *
 * O QUE ESTAVA ERRADO (medido em 31/12): a versão anterior agia até 5,04 m de
 * distância (90% do comprimento do carro) e, ao agir, DESLOCAVA a faixa do carro
 * de trás para 1,99 m do vizinho. Como o vizinho também se desloca, o alvo mudava
 * a cada passo: o carro perseguia uma faixa que nunca alcançava, ficava com
 * `vLat` permanente e `guinada` de 57° — 0,5 km/h para sempre. Era a causa do
 * grid que não largava.
 *
 * O QUE ELA FAZ AGORA:
 *   - só age quando há SOBREPOSIÇÃO real (distância menor que o comprimento do
 *     carro + 0,10 m). A 4 m os dois ocupam o mesmo trecho; a 5,9 m, não;
 *   - o alvo é calculado uma única vez e não muda mais: sem oscilação;
 *   - quando o carro está exatamente na faixa do outro, escolhe o lado da pista
 *     onde há mais espaço, em vez de sempre o mesmo;
 *   - a folga é a largura do carro + 0,08 m, o mínimo para não encostar.
 */
export function limitarPorProa(params: {
  offPedido: number
  offOutro: number
  dsOutro: number
  comprimentoM: number
  meiaLargura?: number
}): number {
  let ds = params.dsOutro
  ds = ((ds % params.comprimentoM) + params.comprimentoM) % params.comprimentoM
  if (ds > params.comprimentoM / 2) ds -= params.comprimentoM

  // Só existe conflito quando os dois ocupam o MESMO trecho de pista.
  if (Math.abs(ds) >= CARRO.comprimentoM + 0.1) return params.offPedido

  const minimo = CARRO.larguraM + 0.08
  const gap = params.offPedido - params.offOutro
  if (Math.abs(gap) >= minimo) return params.offPedido

  // Empate: escolhe o lado com mais pista livre, não sempre o mesmo.
  const meio = params.meiaLargura ?? 7.5
  let lado = 0
  if (gap === 0) {
    const espacoEsq = meio + params.offOutro
    const espacoDir = meio - params.offOutro
    lado = espacoDireita(espacoEsq, espacoDir)
  } else {
    lado = Math.sign(gap)
  }
  return params.offOutro + lado * minimo
}

/** Um se o lado direito da pista tem mais espaço; −1 se o esquerdo. */
function espacoDireita(esq: number, dir: number): 1 | -1 {
  return dir >= esq ? 1 : -1
}
/** Intenção do carro — decide a linha, como no 3D. */
export type Intencao = 'ATACAR' | 'DEFENDER' | 'NEUTRO' | 'CATAPULTAR'

export function linhaParaIntencao(intencao: Intencao, agressividade: number): LinhaDeCorrida {
  const a = Math.max(0, Math.min(1, agressividade))
  switch (intencao) {
    case 'ATACAR':
      return a > 0.45 ? 'INTERNA' : 'PADRAO'
    case 'DEFENDER':
      return 'INTERNA'
    case 'CATAPULTAR':
      return 'EXTERNA'
    default:
      return a > 0.7 ? 'INTERNA' : 'PADRAO'
  }
}

/** Envelope de cada traçado, em fração da meia-largura (o do 3D, ajustado). */
export const ENVELOPE: Record<LinhaDeCorrida, number> = {
  INTERNA: 0.94,
  PADRAO: 0.78,
  EXTERNA: 0.58,
}
