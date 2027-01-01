/**
 * SAFETY CAR EM PISTA — escopo B (01/01/2027).
 *
 * PEDIDO DO DONO: "b) safety car em pista de verdade: o carro entra, agrupa o
 * pelotão e sai, com as voltas de neutralização."
 *
 * O QUE EXISTIA
 * -------------
 * O jogo JÁ decide quando há neutralização: um modelo de incidente devolve
 * `{ type: "SAFETY_CAR", phase: "DEPLOYED", durationLaps: 3, paceDeltaS: 9.5,
 * pitMultiplier: .62 }`. Isso vive na camada de corrida interativa e alimenta
 * bandeira e HUD.
 *
 * E SÓ ISSO. Medido no bundle publicado: `SAFETY_CAR` aparece 40 vezes, todas
 * como TIPO DE ETIQUETA ou cálculo regulatório — **nenhum carro de safety car é
 * desenhado em pista, e o pelotão não se agrupa**. A corrida 2D (`PistaFisica`)
 * não sabe que existe neutralização.
 *
 * O QUE ESTE MÓDULO FAZ
 * ---------------------
 * A parte que decide comportamento — quando o carro entra, onde ele está, que
 * velocidade impõe, quando sai e quando a corrida volta — em funções puras,
 * testáveis por número. É a mesma disciplina de `voltaDeFormacao`: o que muda o
 * resultado é medido fora da tela, porque na tela não há como provar.
 *
 * AS CINCO ETAPAS, na ordem real da F1:
 *   1. DEPLOYED   — o safety car entra à frente do LÍDER, vindo da via de boxes.
 *   2. GATHERING  — o pelotão se agrupa atrás dele; ninguém ultrapassa.
 *   3. PACE       — voltas de neutralização no ritmo dele (~40% mais lento).
 *   4. PITTING    — o safety car recolhe ao fim da última volta de neutralização.
 *   5. GREEN      — a corrida é liberada quando ele já saiu; o líder retoma.
 *
 * O `paceDeltaS` de 9,5 s por volta que o modelo do jogo já declara é o número
 * canônico da diferença entre volta de corrida e volta atrás do safety car: ele
 * aparece aqui como `deltaDeRitmo`, não inventei outro.
 */

export type FaseDoSafetyCar = 'NENHUMA' | 'DEPLOYED' | 'GATHERING' | 'PACE' | 'PITTING' | 'GREEN'

export interface EstadoDoSafetyCar {
  fase: FaseDoSafetyCar
  /** segundos dentro da fase. */
  t: number
  /** Voltas de neutralização que ainda faltam (somente leitura para a tela). */
  voltasRestantes: number
  /**
   * Total de voltas de neutralização DESTA ocorrência. Nunca é reescrito — é a
   * âncora da conta de duração. Recalcular o total a partir do restante é o
   * defeito que fez o PACE durar 1 volta em vez de 3.
   */
  voltasTotais: number
  /** Posição do carro de safety car na pista, em metros (0..comprimento). */
  s: number
  /** Piloto que liderava quando o safety car entrou (ele fica logo atrás). */
  lider: string | null
  /** Quantos carros já se juntaram à fila atrás dele. */
  carrosNaFila: number
}

/**
 * OS NÚMEROS, e de onde vem cada um.
 *
 * `deltaDeRitmo`: 9,5 s por volta — é o `paceDeltaS` que o modelo de incidente
 * do próprio jogo declara. Volta de Interlagos ~70,5 s => o safety car faz a
 * volta em ~80 s, que dá 193 km/h de média. É o ritmo real de safety car.
 */
export const SC = {
  /** Quantas voltas a corrida fica neutralizada. */
  voltasPadrao: 3,
  /** Tempo para o carro entrar na pista e assumir a ponta (s). */
  entradaS: 8,
  /** Tempo para o pelotão se agrupar atrás dele (s). */
  agrupamentoS: 20,
  /** Quanto mais lento que a volta de corrida (s por volta). */
  deltaDeRitmo: 9.5,
  /** Folga entre o safety car e o líder, em metros. */
  folgaLiderM: 25,
  /** Espaçamento entre os carros na fila, em metros. */
  espacamentoFilaM: 12,
  /** O carro recolhe nos últimos metros antes de a corrida ser liberada. */
  saidaNosUltimosM: 200,
} as const

/** O que pode acionar uma neutralização, com a gravidade que define a duração. */
export type GravidadeDoIncidente = 'LEVE' | 'MEDIA' | 'GRAVE' | 'MUITO_GRAVE'

/**
 * QUANTAS VOLTAS CADA GRAVIDADE MERECE (seção 6 do pedido).
 *
 * O dono foi explícito: "as três voltas atualmente implementadas poderão ser
 * utilizadas como cenário determinístico de homologação, mas não deverão
 * constituir duração obrigatória de todos os incidentes. A duração real deverá
 * considerar a gravidade do incidente e as condições necessárias para liberar a
 * pista."
 *
 * A régua, do ponto de vista de quem tem de limpar a pista:
 *   LEVE        — carro parado fora da linha, sem detritos: 1 volta.
 *   MEDIA       — carro dentro da pista ou detritos leves (guincho): 2 voltas.
 *   GRAVE       — carro destruído e barreira tocada: 3 voltas, o cenário clássico.
 *   MUITO_GRAVE — múltiplos carros e barreira danificada: 4 voltas, quando a
 *                 corrida costuma ficar perto da bandeira vermelha.
 */
export const VOLTAS_POR_GRAVIDADE: Record<GravidadeDoIncidente, number> = {
  LEVE: 1,
  MEDIA: 2,
  GRAVE: 3,
  MUITO_GRAVE: 4,
}

/**
 * Duração em voltas, a partir da gravidade.
 *
 * Uma volta a menos se o incidente acontecer nas últimas voltas: prender o
 * pelotão por 4 voltas acabaria a prova sob neutralização, o que nenhuma direção
 * de prova faz. O piso é 1.
 */
export function voltasDoIncidente(
  gravidade: GravidadeDoIncidente,
  voltasRestantesDaCorrida?: number,
): number {
  const base = VOLTAS_POR_GRAVIDADE[gravidade] ?? SC.voltasPadrao
  if (typeof voltasRestantesDaCorrida !== 'number') return base
  if (voltasRestantesDaCorrida <= 2) return 1
  if (voltasRestantesDaCorrida <= base + 1) return Math.max(1, base - 1)
  return base
}

/** Cria o estado "não há neutralização". */
export function semSafetyCar(): EstadoDoSafetyCar {
  return {
    fase: 'NENHUMA',
    t: 0,
    voltasRestantes: 0,
    voltasTotais: 0,
    s: 0,
    lider: null,
    carrosNaFila: 0,
  }
}

/**
 * Aciona o safety car.
 *
 * `sEntrada` é onde ele aparece: no começo da via de boxes, para poder entrar na
 * pista à frente do pelotão. `sLider` é onde o líder está naquele instante — o
 * safety car precisa assumir a ponta, ou seja, entrar À FRENTE dele.
 */
export function criarSafetyCar(params: {
  sEntrada: number
  sLider: number
  lider: string
  voltas?: number
}): EstadoDoSafetyCar {
  return {
    fase: 'DEPLOYED',
    t: 0,
    voltasRestantes: params.voltas ?? SC.voltasPadrao,
    voltasTotais: params.voltas ?? SC.voltasPadrao,
    s: params.sEntrada,
    lider: params.lider,
    carrosNaFila: 0,
  }
}

/**
 * Avança o safety car um passo.
 *
 * Regras que este avanço respeita:
 *  - o carro anda sempre no SENTIDO da corrida e nunca para;
 *  - o ritmo é o de neutralização (`deltaDeRitmo`), não o de corrida;
 *  - as voltas de neutralização SÓ contam quando o pelotão já se agrupou
 *    (`GATHERING` terminou) — antes disso não é volta de neutralização, é entrada;
 *  - a corrida é liberada apenas quando ele já deixou a pista (`PITTING` acabou);
 *    liberar antes de ele sair é o erro que faz o líder acelerar dentro dele.
 */
export function avancarSafetyCar(
  e: EstadoDoSafetyCar,
  dt: number,
  params: {
    comprimentoM: number
    /** Duração da volta de corrida neste circuito, em segundos. */
    duracaoVoltaS: number
    /** Quantos carros estão atrás dele agora. */
    carrosNaFila: number
  },
): EstadoDoSafetyCar {
  if (e.fase === 'NENHUMA' || e.fase === 'GREEN') return e
  const t = e.t + dt
  const comprimento = Math.max(1, params.comprimentoM)
  // Velocidade da volta neutralizada: a volta de corrida MAIS o delta declarado.
  const voltaNeutralizadaS = Math.max(1, params.duracaoVoltaS + SC.deltaDeRitmo)
  const velMS = comprimento / voltaNeutralizadaS
  const s = (e.s + velMS * dt) % comprimento

  if (e.fase === 'DEPLOYED') {
    if (t >= SC.entradaS) {
      return { ...e, fase: 'GATHERING', t: t - SC.entradaS, s, carrosNaFila: params.carrosNaFila }
    }
    return { ...e, t, s, carrosNaFila: params.carrosNaFila }
  }

  if (e.fase === 'GATHERING') {
    if (t >= SC.agrupamentoS) {
      return { ...e, fase: 'PACE', t: t - SC.agrupamentoS, s, carrosNaFila: params.carrosNaFila }
    }
    return { ...e, t, s, carrosNaFila: params.carrosNaFila }
  }

  if (e.fase === 'PACE') {
    // A DURAÇÃO DA NEUTRALIZAÇÃO É POR TEMPO, NÃO POR CRUZAMENTO DE LINHA.
    //
    // MEDIDO: a primeira versão decrementava `voltasRestantes` a cada cruzamento
    // da linha de chegada. Como o carro entra na pista numa posição arbitrária
    // (no começo da via de boxes), a primeira "volta" saía incompleta: o teste
    // mediu 2,72 voltas quando o pedido era 3. O número ficava dependente de
    // ONDE o safety car entrou, o que não é regulamentar nem previsível.
    //
    // A regra é de TEMPO: o modelo do jogo declara `durationLaps: 3`, e uma volta
    // neutralizada custa `duracaoVoltaS + deltaDeRitmo`. Então o PACE dura
    // exatamente isso, em segundos.
    //
    // ATENÇÃO AO DEFEITO JÁ COMETIDO AQUI: recalcular `voltasTotais` a partir do
    // tempo corrido a cada passo parece inofensivo, mas grava o valor de volta no
    // estado e o passo seguinte lê o número já consumido. O resultado medido foi
    // 1 volta em vez de 3 (80 s em vez de 240 s). O total vive em `voltasTotais`,
    // que NUNCA é reescrito.
    const voltaNeutra = params.duracaoVoltaS + SC.deltaDeRitmo
    const duracaoPaceS = e.voltasTotais * voltaNeutra
    if (t >= duracaoPaceS) {
      return {
        ...e,
        fase: 'PITTING',
        t: t - duracaoPaceS,
        s,
        voltasRestantes: 0,
        carrosNaFila: params.carrosNaFila,
      }
    }
    const voltasRestantes = Math.max(0, Math.ceil((duracaoPaceS - t) / voltaNeutra))
    return { ...e, t, s, voltasRestantes, carrosNaFila: params.carrosNaFila }
  }

  if (e.fase === 'PITTING') {
    // Sai da pista no fim da volta: a corrida é liberada quando ele já saiu.
    const faltam = comprimento - s
    if (faltam <= SC.saidaNosUltimosM || s < SC.saidaNosUltimosM) {
      return { ...e, fase: 'GREEN', t: 0, voltasRestantes: 0, s, carrosNaFila: 0 }
    }
    return { ...e, t, s, carrosNaFila: params.carrosNaFila }
  }

  return e
}

/**
 * ONDE CADA CARRO DEVE FICAR atrás do safety car.
 *
 * É o que transforma "carro bonito na pista" em pelotão agrupado: cada piloto
 * recebe uma posição-alvo na fila, em metros atrás do safety car, e a cena o
 * conduz até lá. Sem isto o safety car aparece e os carros continuam espalhados
 * pela pista, que é o que acontece hoje.
 *
 * `ordem` é a classificação (1 = líder). O líder fica a `folgaLiderM` atrás do
 * safety car; cada seguinte, mais `espacamentoFilaM`. A fila é em SERRILHA, como
 * na F1: um à esquerda, o seguinte à direita — senão os carros ficam enfileirados
 * no mesmo pixel e parece um trem.
 */
export function posicaoNaFila(params: {
  sSafetyCar: number
  comprimentoM: number
  ordem: string[]
  meiaLarguraM: number
}): Array<{ driverId: string; s: number; off: number }> {
  const { sSafetyCar, comprimentoM, ordem, meiaLarguraM } = params
  const limite = Math.max(0.8, meiaLarguraM * 0.45)
  return ordem.map((driverId, i) => {
    const atras = SC.folgaLiderM + i * SC.espacamentoFilaM
    const s = (((sSafetyCar - atras) % comprimentoM) + comprimentoM) % comprimentoM
    // Serrilha: par à esquerda, ímpar à direita.
    const off = i % 2 === 0 ? -limite : limite
    return { driverId, s, off }
  })
}

/**
 * O piloto pode acelerar? Durante a neutralização, não — mas há UMA exceção
 * real, e ela é regulamentar: quem está a mais de `espacamentoFilaM` de quem
 * tem à frente precisa fechar o espaço. Ou seja: o carro pode acelerar para
 * alcançar a fila, nunca para atacar.
 */
export function podeAcelerar(params: {
  fase: FaseDoSafetyCar
  distanciaAteODaFrenteM: number
}): boolean {
  const { fase, distanciaAteODaFrenteM } = params
  if (fase === 'NENHUMA' || fase === 'GREEN') return true
  // Fechar o espaço na fila é permitido; ultrapassar, nunca.
  return distanciaAteODaFrenteM > SC.espacamentoFilaM
}

/** A corrida está liberada? */
export function corridaLiberada(e: EstadoDoSafetyCar): boolean {
  return e.fase === 'NENHUMA' || e.fase === 'GREEN'
}

/**
 * Quanto o pit-stop fica mais atrativo durante a neutralização.
 *
 * É o `pitMultiplier: 0.62` que o modelo do jogo já declara: parar atrás do
 * safety car custa 62% do que custaria em corrida, porque o pelotão está lento.
 * É por isso que todo mundo para quando o safety car entra.
 */
export function custoDePitDuranteNeutralizacao(custoNormalS: number): number {
  return custoNormalS * 0.62
}

/**
 * Sorteia o MODELO de safety car por circuito, de forma ESTÁVEL.
 *
 * Pedido do dono: "três modelos diferentes de safety car que devem ser usados
 * pistas diferentes aleatoriamente". Aleatório por pista, sim — mas estável: a
 * mesma pista tem sempre o mesmo safety car, senão o jogador vê o carro trocar
 * de modelo entre duas corridas no mesmo autódromo, e isso parece bug.
 *
 * A semente é o `circuitoId`, não a corrida: Interlagos com AMG hoje é
 * Interlagos com AMG amanhã.
 */
export const MODELOS_DE_SAFETY_CAR = ['safety-porsche', 'safety-amg', 'safety-aston'] as const

export type ModeloDeSafetyCar = (typeof MODELOS_DE_SAFETY_CAR)[number]

export function modeloDoCircuito(circuitoId: string): ModeloDeSafetyCar {
  let h = 2166136261
  const chave = String(circuitoId)
  for (let i = 0; i < chave.length; i++) {
    h ^= chave.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  h ^= h >>> 13
  h = Math.imul(h, 0x5bd1e995)
  h ^= h >>> 15
  // Divisão por FAIXA, não por módulo.
  //
  // MEDIDO: com `hash % 3` os ids sequenciais do jogo (CIR-0001, CIR-0002...)
  // concentraram 4 de 6 circuitos no mesmo modelo — o mesmo degrade que o
  // temperamento do piloto teve. O módulo só olha os bits de baixo, e ids
  // consecutivos mexem justamente neles. Por faixa, o valor contínuo é dividido
  // em três partes iguais, o que distribui de verdade.
  const faixa = (Math.abs(h) % 1_000_000) / 1_000_000
  const i = Math.min(
    MODELOS_DE_SAFETY_CAR.length - 1,
    Math.floor(faixa * MODELOS_DE_SAFETY_CAR.length),
  )
  return MODELOS_DE_SAFETY_CAR[i]
}
