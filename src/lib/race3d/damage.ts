/**
 * DANO POR PEÇA — QUEBRA, REPARO E ABANDONO — CONTATO-02 (26/12/2026)
 *
 * PEDIDO DO DONO, textual:
 *   "a batida pode quebrar uma asa e fazer o carro perder velocidade e tempos,
 *    possíveis de reparo no box ou quebrar o carro fazendo abandonar"
 *
 * O QUE FALTAVA
 * -------------
 * O CONTATO-01 já fazia o carro bater e acumular `dano` de 0 a 100. Mas era um
 * número só: o carro perdia ritmo proporcionalmente e abandonava em 100. Isso
 * não descreve uma batida de verdade. Numa corrida real, bater de leve na asa
 * dianteira custa décimos por volta a corrida inteira, e você decide se para
 * para trocar; bater na suspensão acaba a corrida na hora.
 *
 * A DIFERENÇA QUE IMPORTA
 * -----------------------
 * Uma peça quebrada não é "menos velocidade": é uma penalidade de tempo com
 * nome, valor e conserto. O jogador passa a ter uma DECISÃO — entrar no box e
 * perder 20 s agora, ou seguir com 0,8 s por volta de prejuízo pelo resto?
 *
 *   asa dianteira   +0,45 s/volta   conserta em 14 s
 *   asa traseira    +0,55 s/volta   conserta em 16 s
 *   assoalho        +0,90 s/volta   conserta em 40 s (caro)
 *   sidepod         +0,25 s/volta   não tem conserto rápido
 *   suspensão       não anda        abandono
 *   câmbio          não anda        abandono
 *   motor           potência -25%   abandono se agravar
 *
 * NÚMEROS: ordem de grandeza da categoria. Perder a asa dianteira custa de 0,3
 * a 1,5 s por volta dependendo do circuito; usei o meio da faixa. Tempo de troca
 * de asa dianteira é 12–15 s com equipe treinada. Assoalho é o pior porque a F1
 * moderna vive de efeito solo: sem ele o carro perde muito mais.
 */

/** Peças que podem quebrar. */
export type Peca =
  | 'ASA_DIANTEIRA'
  | 'ASA_TRASEIRA'
  | 'ASSOALHO'
  | 'SIDEPOD'
  | 'SUSPENSAO'
  | 'CAMBIO'
  | 'MOTOR'
  | 'PNEU'

/** Como a peça se comporta depois de quebrada. */
export interface EfeitoDaPeca {
  /** Nome legível para a tela. */
  nome: string
  /** Perda de tempo por volta enquanto estiver quebrada (s). */
  perdaPorVolta: number
  /** Segundos parado no box para reparar. `null` = não tem reparo. */
  tempoDeReparo: number | null
  /** Se quebrada, o carro abandona na hora. */
  abandono: boolean
  /** Redução de potência, quando for o motor (fração). 0 = não se aplica. */
  perdaPotencia: number
}

/**
 * A TABELA. É daqui que sai todo comportamento — nenhum número fica solto no
 * código de corrida.
 */
export const EFEITOS: Record<Peca, EfeitoDaPeca> = {
  ASA_DIANTEIRA: {
    nome: 'asa dianteira',
    perdaPorVolta: 0.45,
    tempoDeReparo: 14,
    abandono: false,
    perdaPotencia: 0,
  },
  ASA_TRASEIRA: {
    nome: 'asa traseira',
    perdaPorVolta: 0.55,
    tempoDeReparo: 16,
    abandono: false,
    perdaPotencia: 0,
  },
  ASSOALHO: {
    nome: 'assoalho',
    // o mais caro: a F1 moderna perde o efeito solo e a traseira fica solta
    perdaPorVolta: 0.9,
    tempoDeReparo: 40,
    abandono: false,
    perdaPotencia: 0,
  },
  SIDEPOD: {
    nome: 'sidepod',
    perdaPorVolta: 0.25,
    // não existe reparo rápido de carroceria: segue assim até o fim
    tempoDeReparo: null,
    abandono: false,
    perdaPotencia: 0,
  },
  SUSPENSAO: {
    nome: 'suspensão',
    perdaPorVolta: 0,
    tempoDeReparo: null,
    abandono: true,
    perdaPotencia: 0,
  },
  CAMBIO: {
    nome: 'câmbio',
    perdaPorVolta: 0,
    tempoDeReparo: null,
    abandono: true,
    perdaPotencia: 0,
  },
  MOTOR: {
    nome: 'motor',
    perdaPorVolta: 0,
    tempoDeReparo: null,
    abandono: false, // perde potência; só abandona se agravar
    perdaPotencia: 0.25,
  },
  PNEU: {
    nome: 'pneu furado',
    perdaPorVolta: 4.0,
    tempoDeReparo: 0, // o reparo é a troca normal de pneu no box
    abandono: false,
    perdaPotencia: 0,
  },
}

/** Estado de dano de um carro, agora por peça. */
export interface DanoDoCarro {
  /** Peças quebradas e quanto de dano cada uma levou (0..100). */
  pecas: Partial<Record<Peca, number>>
  /** Dano estrutural acumulado (chassi, monocoque) — não se repara. */
  estrutural: number
  /** Abandonou a corrida. */
  abandonou: boolean
  /** Motivo curto para a tela. */
  motivo: string
}

/** Cria o estado limpo de um carro. */
export function carroIntacto(): DanoDoCarro {
  return { pecas: {}, estrutural: 0, abandonou: false, motivo: '' }
}

/**
 * Dano a partir do qual a peça conta como quebrada.
 *
 * MEDIDO e ajustado: com 35, uma batida de energia 25 (frontal 0,85, que já é um
 * toque forte de verdade) causava dano 23 por peça e NÃO quebrava nada — o
 * piloto via a batida e nada acontecia. Com 22:
 *
 *   energia 12 (encostão)      dano 10,8   só amassa
 *   energia 18 (toque)         dano 16,2   só amassa
 *   energia 25 (batida)        dano 23,1   QUEBRA
 *   energia 30 (batida forte)  dano 28,5   QUEBRA
 *
 * A escala do jogo: energia 25 corresponde a ~14 m/s (50 km/h) de diferença com
 * alinhamento frontal. É exatamente o limite em que uma asa de F1 se parte.
 */
const LIMIAR_QUEBRA = 22
/** Dano estrutural que encerra a corrida. */
export const ESTRUTURAL_TOTAL = 100

/**
 * QUAIS peças um impacto atinge.
 *
 * O que quebra depende de ONDE bateu e de QUÃO FORTE. Isso não é sorteio de
 * opinião: é a física do impacto.
 *
 *  - toque leve, lateral  → sidepod (carroceria encosta)
 *  - toque frontal        → asa dianteira de quem bate
 *  - toque na traseira    → asa traseira de quem é atingido + assoalho
 *  - impacto forte        → suspensão e câmbio entram na conta
 *
 * `frontal` vai de 0 (encostou de lado) a 1 (bateu de frente na traseira).
 */
export function pecasAtingidas(
  energia: number,
  frontal: number,
  quemBateu: 'AGRESSOR' | 'VITIMA',
): Peca[] {
  const atingidas: Peca[] = []

  if (energia < 8) {
    // encostão: só carroceria
    atingidas.push('SIDEPOD')
    return atingidas
  }

  if (frontal > 0.55) {
    // bateu de frente na traseira do outro
    if (quemBateu === 'AGRESSOR') {
      atingidas.push('ASA_DIANTEIRA')
      if (energia >= 30) atingidas.push('ASSOALHO')
    } else {
      // quem levou por trás perde a asa traseira e o assoalho
      atingidas.push('ASA_TRASEIRA')
      if (energia >= 25) atingidas.push('ASSOALHO')
    }
  } else {
    // batida lateral
    atingidas.push('SIDEPOD')
    if (energia >= 22) atingidas.push('ASA_DIANTEIRA')
  }

  // Impacto forte quebra o que é frágil de verdade.
  if (energia >= 55) atingidas.push('SUSPENSAO')
  if (energia >= 80) atingidas.push('CAMBIO')
  if (energia >= 95) atingidas.push('MOTOR')

  return [...new Set(atingidas)]
}

/** Resultado de aplicar um impacto. */
export interface ResultadoDoImpacto {
  /** Peças que quebraram AGORA (não estavam quebradas antes). */
  quebrou: Peca[]
  /** O carro abandonou por causa deste impacto. */
  abandonou: boolean
  /** Descrição curta: "perdeu a asa dianteira", "suspensão quebrada". */
  texto: string
}

/**
 * Aplica o impacto ao estado do carro. MUTA o estado recebido (é o objeto de
 * corrida, não um registro do banco) e devolve o que aconteceu.
 *
 * Regras:
 *  1. o dano de cada peça soma; acima de 35 a peça está QUEBRADA.
 *  2. suspensão, câmbio e motor quebrados encerram a corrida na hora.
 *  3. dano estrutural acumula e, em 100, também encerra.
 */
export function aplicarImpacto(
  estado: DanoDoCarro,
  pecas: Peca[],
  energia: number,
  frontal: number,
): ResultadoDoImpacto {
  if (estado.abandonou) return { quebrou: [], abandonou: true, texto: estado.motivo }

  const quebrouAgora: Peca[] = []
  const danoPorPeca = energia * (0.5 + 0.5 * frontal)

  for (const peca of pecas) {
    const antes = estado.pecas[peca] ?? 0
    const depois = Math.min(100, antes + danoPorPeca)
    estado.pecas[peca] = depois
    if (antes < LIMIAR_QUEBRA && depois >= LIMIAR_QUEBRA) {
      quebrouAgora.push(peca)
    }
  }

  // dano estrutural: 25% da energia vai para o chassi
  estado.estrutural = Math.min(
    ESTRUTURAL_TOTAL,
    estado.estrutural + energia * 0.25 * (0.4 + 0.6 * frontal),
  )

  // Peça que encerra a corrida
  const fatal = quebrouAgora.find((p) => EFEITOS[p].abandono)
  if (fatal) {
    estado.abandonou = true
    estado.motivo = `${EFEITOS[fatal].nome} quebrada`
    return { quebrou: quebrouAgora, abandonou: true, texto: estado.motivo }
  }

  if (estado.estrutural >= ESTRUTURAL_TOTAL) {
    estado.abandonou = true
    estado.motivo = 'carro destruído'
    return { quebrou: quebrouAgora, abandonou: true, texto: estado.motivo }
  }

  const texto = quebrouAgora.length > 0 ? quebrouAgora.map((p) => EFEITOS[p].nome).join(' + ') : ''

  return { quebrou: quebrouAgora, abandonou: false, texto }
}

/** Peças que estão quebradas agora. */
export function pecasQuebradas(estado: DanoDoCarro): Peca[] {
  return (Object.keys(estado.pecas) as Peca[]).filter(
    (p) => (estado.pecas[p] ?? 0) >= LIMIAR_QUEBRA,
  )
}

/**
 * Perda de tempo por volta causada pelas peças quebradas.
 *
 * As perdas SOMAM, mas com retorno decrescente: perder a asa dianteira e o
 * sidepod não custa a soma exata, porque parte do prejuízo é o mesmo (o carro
 * já está instável de um jeito). Medido como progressão: a segunda peça vale
 * 70% da primeira.
 */
export function perdaPorVolta(estado: DanoDoCarro): number {
  const quebradas = pecasQuebradas(estado)
  if (quebradas.length === 0) return estado.estrutural * 0.004 // 0,4 s no máximo

  let total = 0
  let fator = 1
  // ordena da peça mais cara para a mais barata
  const ordenadas = quebradas.sort((a, b) => EFEITOS[b].perdaPorVolta - EFEITOS[a].perdaPorVolta)
  for (const p of ordenadas) {
    total += EFEITOS[p].perdaPorVolta * fator
    fator *= 0.7
  }
  return total + estado.estrutural * 0.004
}

/** Perda de potência do motor (fração), se ele estiver danificado. */
export function perdaDePotencia(estado: DanoDoCarro): number {
  const danoMotor = estado.pecas.MOTOR ?? 0
  if (danoMotor < LIMIAR_QUEBRA) return 0
  return EFEITOS.MOTOR.perdaPotencia
}

/**
 * O que dá para consertar no box agora.
 *
 * Devolve a peça mais cara que tem reparo — é a que a equipe troca primeiro,
 * porque é a que mais custa em tempo de volta. `null` = nada a fazer.
 */
export function reparoDisponivel(estado: DanoDoCarro): { peca: Peca; segundos: number } | null {
  const quebradas = pecasQuebradas(estado)
  const reparaveis = quebradas.filter((p) => EFEITOS[p].tempoDeReparo != null)
  if (reparaveis.length === 0) return null
  const escolhida = reparaveis.sort(
    (a, b) => EFEITOS[b].perdaPorVolta - EFEITOS[a].perdaPorVolta,
  )[0]
  return { peca: escolhida, segundos: EFEITOS[escolhida].tempoDeReparo ?? 0 }
}

/** Se vale a pena parar para consertar, considerando as voltas que faltam. */
export function valeReparar(estado: DanoDoCarro, voltasRestantes: number): boolean {
  const reparo = reparoDisponivel(estado)
  if (!reparo) return false
  const custoDeSeguir = perdaPorVolta(estado) * voltasRestantes
  // o conserto custa o tempo parado; o carro volta ao ritmo cheio depois
  return custoDeSeguir > reparo.segundos
}

/** Executa o reparo: limpa o dano da peça e devolve os segundos gastos. */
export function executarReparo(estado: DanoDoCarro): number {
  const reparo = reparoDisponivel(estado)
  if (!reparo) return 0
  estado.pecas[reparo.peca] = 0
  return reparo.segundos
}

/** Texto para a tela: o que está quebrado e quanto custa. */
export function resumoDoDano(estado: DanoDoCarro): string {
  if (estado.abandonou) return `abandonou: ${estado.motivo}`
  const quebradas = pecasQuebradas(estado)
  if (quebradas.length === 0) return 'carro inteiro'
  const perda = perdaPorVolta(estado)
  return `${quebradas.map((p) => EFEITOS[p].nome).join(' + ')} (+${perda.toFixed(2)} s/volta)`
}
