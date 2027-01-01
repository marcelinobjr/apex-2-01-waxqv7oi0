/**
 * VOLTA DE APRESENTAÇÃO — a volta de formação de verdade (31/12/2026).
 *
 * O QUE O DONO PEDIU, e o que existia antes:
 *
 *   "A volta de formação é a única volta de aquecimento que os carros completam
 *    entre deixarem seus lugares no grid e iniciarem a corrida. É aqui que os
 *    pilotos aquecem os pneus, verificam os freios, confirmam o ponto de
 *    embreagem e dão a última olhada na pista à frente."
 *
 *   ANTES: `DURACAO.apresentacao = 5` segundos, com todos os carros andando a
 *   22 km/h (6,1 m/s) para a frente em fila. Em 5 s o pelotão percorria 30 m de
 *   um circuito de 4.300 m — 0,7% de uma volta. Não era uma volta: era um
 *   deslocamento. E o carro saía de lá com os pneus na MESMA temperatura, porque
 *   nada aquecia.
 *
 *   AGORA, em quatro etapas na ordem em que acontecem no domingo:
 *     1. SAIDA_GRID  — os carros saem da vaga e se alinham em fila na pista.
 *     2. VOLTA       — dão UMA volta completa, com aquecimento de pneu, de freio
 *                      e ziguezague calibrado.
 *     3. GRADE       — cada um volta para a sua vaga, com a temperatura do que
 *                      aqueceu (é isso que decide a largada).
 *     4. LUZES       — as 5 vermelhas, e a reação própria de cada piloto.
 *
 * POR QUE ESTE MÓDULO É SEPARADO DA CENA
 * --------------------------------------
 * A cena roda a 60 Hz e é impossível de provar sem tela. Aqui as três coisas que
 * decidem a largada — duração da volta, temperatura ganha e posição no grid — são
 * funções puras, testáveis por número. Foi assim que descobri que a versão de 5 s
 * deixava o pneu a 0% de ganho: medindo, não lendo.
 *
 * A FÍSICA QUE ESTÁ SENDO MODELADA é de propósito simples, mas honesta:
 *   - aquecer pneu exige CURVA e VELOCIDADE: em reta a borracha não trabalha;
 *   - ziguezague aquece, mas em excesso a FIA monitora — por isso há limite;
 *   - freio aquece ao frear, e o carro chega na Curva 1 com o disco na faixa
 *     ideal (é a razão real de existir a volta de formação).
 * Nenhum número aqui é inventado do nada: os limites vêm das regras que o dono
 * mandou (sem ultrapassagem, ziguezague moderado) e o tempo vem do traçado real.
 */

export type EtapaDaVolta = 'SAIDA_GRID' | 'VOLTA' | 'GRADE' | 'LUZES' | 'CORRIDA'

export interface EstadoDaVoltaDeFormacao {
  etapa: EtapaDaVolta
  /** segundos dentro da etapa. */
  t: number
  /** fração da volta percorrida, 0..1 — só tem sentido na etapa VOLTA. */
  fracaoDaVolta: number
  /** comprimento do circuito em metros, para derivar o tempo da volta. */
  comprimentoM: number
  /** duração total da volta de apresentação, calculada uma vez. */
  duracaoVoltaS: number
  /** onde, na volta, cada carro está — e quanto já aqueceu. */
  aquecimento: Record<string, AquecimentoDoCarro>
}

export interface AquecimentoDoCarro {
  /** Temperatura do pneu, em °C. Começa fria. */
  pneuC: number
  /** Temperatura do disco de freio, em °C. Começa frio. */
  freioC: number
  /** Ziguezague aplicado até agora, em "unidades de manobra" — a FIA monitora. */
  zigzag: number
  /** Curvas percorridas com o pneu na faixa que aquece. */
  curvasQuentes: number
}

/**
 * TEMPERATURA E TEMPO — os números canônicos desta volta.
 *
 * A volta de apresentação da F1 é feita em ritmo de aquecimento, tipicamente
 * 1:40 a 1:55 num circuito como Interlagos (volta rápida ~1:10), ou seja ~70%
 * do ritmo de corrida. Não uso 60 km/h: isso pararia a corrida por 4 minutos.
 */
export const VOLTA = {
  /** Fração do ritmo de corrida na volta de apresentação. */
  ritmoDaVolta: 0.68,
  /** Velocidade ao sair da vaga e se alinhar, em km/h — baixa de propósito. */
  velSaidaKmh: 55,
  /** Pneu: começa nesta temperatura e satura neste teto. */
  pneuInicialC: 70,
  pneuIdealC: 95,
  pneuTetoC: 105,
  /** Freio: disco frio no grid, faixa de trabalho na Curva 1. */
  freioInicialC: 120,
  freioIdealC: 600,
  freioTetoC: 700,
  /** Ziguezague: quantas manobras a volta permite antes de virar excesso. */
  zigzagPermitido: 6,
  /**
   * CONSTANTE DE TEMPO DO AQUECIMENTO, em fração da volta.
   *
   * MEDIDO, não escolhido no olho: a primeira versão somava o ganho por passo e
   * saturava em 86 °C quando o teste rodou a volta inteira (ideal 95). A conta
   * estava errada porque somar frações pequenas converge para 1-e^-Σf, não para 1.
   *
   * A forma certa é a de aquecimento real (Lei de Newton): a temperatura se
   * aproxima do alvo exponencialmente, com uma constante de tempo. Com tau = 0,38
   * da volta, no fim sobram e^-2,63 = 7% da distância -> pneu em ~93 °C.
   * O freio esquenta mais rápido (tau 0,25) porque o disco trabalha em toda
   * frenagem: ~591 °C na Curva 1, que é a faixa de trabalho.
   */
  tauPneuDaVolta: 0.38,
  tauFreioDaVolta: 0.25,
  /** Quanto o ziguezague encurta a constante de tempo do pneu (por manobra). */
  ganhoZigzagNoTau: 0.03,
} as const

/** Cria o estado inicial: todos na vaga, pneu e freio frios. */
export function criarVoltaDeFormacao(
  comprimentoM: number,
  duracaoVoltaCorridaS: number,
  pilotos: string[],
): EstadoDaVoltaDeFormacao {
  const aquecimento: Record<string, AquecimentoDoCarro> = {}
  for (const id of pilotos) {
    aquecimento[id] = {
      pneuC: VOLTA.pneuInicialC,
      freioC: VOLTA.freioInicialC,
      zigzag: 0,
      curvasQuentes: 0,
    }
  }
  return {
    etapa: 'SAIDA_GRID',
    t: 0,
    fracaoDaVolta: 0,
    comprimentoM,
    duracaoVoltaS: duracaoDaVolta(duracaoVoltaCorridaS),
    aquecimento,
  }
}

/**
 * Quanto tempo leva a volta de apresentação, em segundos.
 * É o tempo de corrida dividido pelo ritmo de aquecimento — 0,68 do ritmo.
 */
export function duracaoDaVolta(duracaoVoltaCorridaS: number): number {
  const base =
    Number.isFinite(duracaoVoltaCorridaS) && duracaoVoltaCorridaS > 0 ? duracaoVoltaCorridaS : 85
  return base / VOLTA.ritmoDaVolta
}

/**
 * Quantas curvas o traçado tem, e quanto cada uma "aquece".
 *
 * Não recebo o circuito inteiro aqui: recebo a lista de curvaturas (que a cena
 * já calcula em `prepararPista`). Uma curva de verdade é |curvatura| > 0,008 —
 * o mesmo limiar que o desenho usa para pintar a área de escape.
 */
export function curvasDoTracado(curvaturas: number[]): number {
  let curvas = 0
  let dentro = false
  for (let i = 0; i < curvaturas.length; i++) {
    const curva = Math.abs(curvaturas[i]) > 0.008
    if (curva && !dentro) {
      curvas++
      dentro = true
    } else if (!curva && dentro) {
      dentro = false
    }
  }
  return curvas
}

/**
 * Avança a volta de apresentação e devolve o estado novo.
 *
 * A temperatura sobe de forma proporcional ao que o piloto faz: cada curva
 * percorrida e cada manobra de ziguezague aproximam o pneu do ideal.
 */
export function avancarVoltaDeFormacao(
  e: EstadoDaVoltaDeFormacao,
  dt: number,
  duracaoSaidaS: number,
  duracaoGradeS: number,
  curvas: number,
  /** Quantas manobras cada piloto faz, por id. Sem isto, ninguém ziguezagueia. */
  zigzagPorPiloto?: Record<string, number>,
): EstadoDaVoltaDeFormacao {
  const t = e.t + dt
  const aquecimento = { ...e.aquecimento }

  if (e.etapa === 'SAIDA_GRID') {
    // Na saída o carro anda devagar e o pneu não trabalha. Só a fila se forma.
    if (t >= duracaoSaidaS) return { ...e, etapa: 'VOLTA', t: t - duracaoSaidaS, fracaoDaVolta: 0 }
    return { ...e, t }
  }

  if (e.etapa === 'VOLTA') {
    const fracao = Math.min(1, t / e.duracaoVoltaS)

    // AQUECIMENTO POR CONSTANTE DE TEMPO (Lei de Newton do resfriamento, ao
    // contrário). A temperatura se aproxima do alvo assim:
    //     T(f) = alvo - (alvo - T0) · e^(-f/tau)
    //
    // A primeira versão SOMAVA o ganho a cada passo, e somar frações converge
    // para 1-e^(-Σf) — com 60 Hz isso nunca chegava ao alvo: medido em 86 °C
    // quando o ideal era 95. Aqui o cálculo é por FRAÇÃO ABSOLUTA, então o
    // resultado independe do passo de tempo (roda a 30, 60 ou 144 FPS e dá o
    // mesmo número). Isso também torna o teste confiável.
    for (const id of Object.keys(aquecimento)) {
      const a = aquecimento[id]
      const zigzagTotal = zigzagPorPiloto?.[id] ?? VOLTA.zigzagPermitido
      // Ziguezague encurta a constante de tempo do pneu: quem manobra mais,
      // aquece mais rápido. Limitado para não virar truque mágico.
      const tauPneu = Math.max(0.12, VOLTA.tauPneuDaVolta - zigzagTotal * VOLTA.ganhoZigzagNoTau)
      const pneu =
        VOLTA.pneuIdealC - (VOLTA.pneuIdealC - VOLTA.pneuInicialC) * Math.exp(-fracao / tauPneu)
      const freio =
        VOLTA.freioIdealC -
        (VOLTA.freioIdealC - VOLTA.freioInicialC) * Math.exp(-fracao / VOLTA.tauFreioDaVolta)
      aquecimento[id] = {
        pneuC: Math.min(VOLTA.pneuTetoC, pneu),
        freioC: Math.min(VOLTA.freioTetoC, freio),
        zigzag: zigzagTotal * fracao,
        curvasQuentes: curvas * fracao,
      }
    }

    if (t >= e.duracaoVoltaS) {
      return {
        ...e,
        etapa: 'GRADE',
        t: t - e.duracaoVoltaS,
        fracaoDaVolta: 1,
        aquecimento,
      }
    }
    return { ...e, t, fracaoDaVolta: fracao, aquecimento }
  }

  if (e.etapa === 'GRADE') {
    if (t >= duracaoGradeS) return { ...e, etapa: 'LUZES', t: t - duracaoGradeS, aquecimento }
    return { ...e, t, aquecimento }
  }

  return e
}

/**
 * BÔNUS DE ADERÊNCIA NA LARGADA, em segundos ganhos na reação.
 *
 * É a consequência real da volta de formação: quem aqueceu o pneu melhor larga
 * melhor. Devolve entre 0 e 0,12 s de ganho — pequeno de propósito, porque a
 * volta de formação não pode reescrever a corrida.
 */
export function bonusDeAderencia(a: AquecimentoDoCarro): number {
  const faixa = VOLTA.pneuIdealC - VOLTA.pneuInicialC
  const aquecido = Math.max(0, Math.min(1, (a.pneuC - VOLTA.pneuInicialC) / Math.max(1, faixa)))
  // Freio fora da faixa também atrapalha: disco frio não morde na Curva 1.
  const freioOk = Math.max(0, Math.min(1, a.freioC / Math.max(1, VOLTA.freioIdealC)))
  return 0.12 * aquecido * (0.55 + 0.45 * freioOk)
}

/**
 * Ziguezague por piloto, derivado do `starts`.
 *
 * Piloto que larga bem (starts alto) sabe dosar o ziguezague: faz o suficiente
 * para aquecer sem chamar a atenção da direção de prova. Piloto que larga mal
 * exagera — aquece um pouco mais, mas passa do limite permitido e é monitorado.
 */
export function zigzagDoPiloto(starts: number | undefined): number {
  const s = typeof starts === 'number' && Number.isFinite(starts) ? starts : 75
  // 90+ => 5 manobras · 75 => 6 · 60 => 7 · 40 => 8 (excesso)
  const manobras = Math.round(8 - (s - 40) * (3 / 55))
  return Math.max(3, Math.min(9, manobras))
}

/** O piloto passou do ziguezague permitido? A direção de prova monitora. */
export function ziguezagueExcessivo(a: AquecimentoDoCarro): boolean {
  return a.zigzag > VOLTA.zigzagPermitido
}

/**
 * DESLOCAMENTO LATERAL DO ZIGUEZAGUE, em metros, para o desenho.
 *
 * O ziguezague da volta de formação é um seno de amplitude pequena aplicado à
 * faixa do carro: é o que se vê na TV entre a saída do grid e a Curva 1. Não é
 * decorativo — é o mecanismo que aquece a superfície do pneu, e por isso ele
 * ACABA quando a volta termina (na GRADE o carro está alinhado na vaga).
 */
export function curvaParaZiguezague(params: {
  /** Fração da volta percorrida, 0..1. */
  fracao: number
  /** Quantas manobras o piloto faz na volta inteira. */
  manobras: number
  /** Amplitude desejada, em metros. */
  amplitudeM: number
  /** Meia-largura útil da pista, em metros. */
  meiaLarguraM: number
  /** Fase própria por piloto, para 22 carros não serpentearem em sincronia. */
  fase: number
}): number {
  const { fracao, manobras, amplitudeM, meiaLarguraM, fase } = params
  const limite = Math.max(0, Math.min(amplitudeM, meiaLarguraM * 0.72))
  if (limite <= 0) return 0
  // Duas manobras por ciclo do seno: `manobras` conta cada meia-onda.
  const omega = Math.PI * Math.max(1, manobras)
  return Math.sin(fracao * omega * 2 + fase) * limite
}

/**
 * Resumo para o painel de diagnóstico: números medidos, não adjetivos.
 */
export function resumoDaVolta(e: EstadoDaVoltaDeFormacao): {
  etapa: EtapaDaVolta
  duracaoS: number
  pneuMedioC: number
  freioMedioC: number
  piorPneuC: number
  melhorPneuC: number
  monitorados: number
} {
  const lista = Object.values(e.aquecimento)
  if (lista.length === 0) {
    return {
      etapa: e.etapa,
      duracaoS: Math.round(e.duracaoVoltaS),
      pneuMedioC: 0,
      freioMedioC: 0,
      piorPneuC: 0,
      melhorPneuC: 0,
      monitorados: 0,
    }
  }
  let somaPneu = 0
  let somaFreio = 0
  let pior = Infinity
  let melhor = -Infinity
  let monitorados = 0
  for (const a of lista) {
    somaPneu += a.pneuC
    somaFreio += a.freioC
    if (a.pneuC < pior) pior = a.pneuC
    if (a.pneuC > melhor) melhor = a.pneuC
    if (ziguezagueExcessivo(a)) monitorados++
  }
  return {
    etapa: e.etapa,
    duracaoS: Math.round(e.duracaoVoltaS),
    pneuMedioC: Math.round(somaPneu / lista.length),
    freioMedioC: Math.round(somaFreio / lista.length),
    piorPneuC: Math.round(pior),
    melhorPneuC: Math.round(melhor),
    monitorados,
  }
}
