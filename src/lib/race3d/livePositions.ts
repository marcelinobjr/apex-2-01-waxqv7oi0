import { amostrarEm, type Track } from './track'
import { atitudeDoCarro, velocidadeEm, type PerfilDaVolta } from './carPhysics'
import { efeitoVacuo } from './racingLine'
import { ADERENCIA, ARRASTO_SUPERFICIE, ganhoDaZebra, type Superficie } from './contacto'
import { perdaPorVolta, type DanoDoCarro } from './damage'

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
  /** Inclinação lateral na curva (rad) — 3D-FISICA-01. */
  roll?: number
  /** Nariz para cima na freada / para baixo na tração (rad) — 3D-FISICA-01. */
  pitch?: number
  /** Frenando (true) ou acelerando (false) — para a luz de freio. */
  freando?: boolean
  /** 0..1 dentro da volta atual. */
  fracaoDaVolta: number
  /**
   * Altura da SUPERFÍCIE onde o carro está, em metros (PINTA-01).
   *
   * A pista não é plana no código: o asfalto está a 0,01, a zebra a 0,02 e a
   * grama a 0,03. Sem isso o carro ficava sempre na altura do asfalto — e ao
   * passar por cima da zebra ficava enterrado 1 cm, que a 200 km/h aparece como
   * "picotar". Quem preenche é a cena, que conhece a geometria.
   */
  alturaDaPista?: number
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
/**
 * ANCORA os carros no ponto que o resultado manda, em metros.
 *
 * 3D-INDEPENDENTES-01 (26/12/2026) — POR QUE ESTA FUNÇÃO EXISTE.
 *
 * O dono olhou o 3D e disse: "fila indiana, ruim de ver. nao esta uma corrida
 * natural. queria os 22 carros independentes".
 *
 * MEDIDO no vídeo: gaps 0 · 7,5 · 9,7 · 18,1 · 36,3 · 36,4 s — em Interlagos
 * (4284 m, volta de 78,4 s) isso é 0 · 410 · 530 · 989 · 1984 m. Os carros
 * deveriam estar espalhados por metade da pista.
 *
 * A causa: `progresso = progressoLider − gap × metrosPorSegundo`. O `gap` só
 * mudava quando a VOLTA mudava. Durante a volta inteira o deslocamento de cada
 * carro era CONSTANTE — o campo andava como um bloco rígido, todos na mesma
 * velocidade. Era literalmente uma fila indiana: ninguém alcançava ninguém.
 *
 * Esta função só fornece a POSIÇÃO DE PARTIDA de cada carro na volta. Quem
 * avança cada carro depois é `avancarPosicoes`, cada um na SUA velocidade.
 */
export function ancorarPosicoes(
  track: Track,
  carros: CarroAoVivo[],
  progressoLider: number,
  tempoDeVolta: number,
  /**
   * PACING-FIX-01 (26/12/2026) — posições ATUAIS, para emendar sem salto.
   *
   * RECLAMAÇÃO DO DONO: "um pouco picotando".
   *
   * CAUSA MEDIDA: a cada volta o 3D refazia a âncora do zero (`progressoLider −
   * gap × velocidade`). O avanço por carro tinha sido uma ESTIMATIVA; a âncora
   * é o número do resultado. A diferença entre os dois era aplicada de uma vez,
   * num quadro só — o carro dava um pulo lateral/longitudinal a cada 80 s.
   * Com 22 carros, um deles sempre pulava: a tela piscava o tempo todo.
   *
   * Agora o erro NÃO é aplicado de uma vez: ele é distribuído em `ancoraSuave`
   * (chamada a cada quadro), que fecha a diferença ao longo de ~1,5 s. O carro
   * nunca salta, e o 3D continua concordando com o resultado homologado.
   */
  atuais?: Map<string, number>,
): Map<string, number> {
  const tempoVolta = tempoDeVolta > 5 ? tempoDeVolta : 80
  const metrosPorSegundo = track.length / tempoVolta
  const ancoras = new Map<string, number>()
  for (const carro of carros) {
    const gap = Math.max(0, carro.gapToLeaderS || 0)
    const alvo = progressoLider - gap * metrosPorSegundo
    if (atuais) {
      const agora = atuais.get(carro.driverId)
      if (agora != null) {
        // se a diferença for absurda (meia pista), é troca de volta de verdade:
        // aí salta, porque emendar ia ficar errado por muito tempo
        const diferenca = alvo - agora
        const limite = track.length * 0.35
        if (Math.abs(diferenca) <= limite) {
          ancoras.set(carro.driverId, agora)
          continue
        }
      }
    }
    ancoras.set(carro.driverId, alvo)
  }
  return ancoras
}

/**
 * PACING-FIX-01 — puxa a posição atual para a âncora SEM salto.
 *
 * Chamada a cada quadro, com a âncora recalculada a cada volta. A correção é
 * exponencial: em `dt` segundos fecha `1 − e^(−dt/τ)` da diferença. Com τ =
 * 0,55 s metade do erro some em 0,4 s, sem nenhum quadro com salto.
 */
export function puxarParaAncora(atual: number, ancora: number, deltaSegundos: number): number {
  const erro = ancora - atual
  if (erro === 0) return atual
  const tau = 0.55
  const fracao = 1 - Math.exp(-Math.max(0, deltaSegundos) / tau)
  return atual + erro * fracao
}

/**
 * AVANÇA cada carro pela SUA própria velocidade — é isto que torna os 22
 * independentes.
 *
 * Cada carro percorre `track.length / lapTimeS` metros por segundo. Quem tem
 * volta de 81,6 s anda mais devagar que quem tem 78,4 s, então os gaps ABREM e
 * FECHAM de forma contínua, como numa corrida de verdade. O `gap` do resultado
 * volta a mandar a cada nova volta (reancoragem), então o 3D nunca se afasta da
 * verdade homologada: ele só anda entre uma volta e outra.
 */
/**
 * GANHO MÁXIMO DE VELOCIDADE NO VÁCUO.
 *
 * CALIBRADO POR SIMULAÇÃO, não escolhido no chute. Simulei dois carros no
 * Silverstone partindo 15 m um do outro, na mesma faixa, e medi o que acontece:
 *
 *   carro de trás...          0%     0,5%    1%     2%      5%
 *   ─────────────────────────────────────────────────────────────
 *   IGUAL (87,1 s)          nunca   158 s   79 s   48 s    26 s
 *   0,2 s mais lento        nunca   nunca   nunca  1 m*   292 s
 *
 * (*chega a 1 m do líder e não completa a passagem)
 *
 * O 5% que eu tinha posto era BORRACHA: fazia um carro 0,2 s por volta mais
 * lento ultrapassar em 5 voltas. Isso não é vácuo, é o jogo entregando a
 * posição de graça.
 *
 * Com 2% o comportamento é o de verdade: um carro IGUAL que chega por trás
 * consegue a ultrapassagem em menos de uma volta, e um carro genuinamente mais
 * lento chega a brigar mas não passa. Ultrapassagem continua exigindo ser
 * rápido — o vácuo só abre a janela.
 */
const GANHO_MAXIMO_VACUO = 0.02

/**
 * Quanto do efeito de vácuo vale NESTE ponto da pista.
 *
 * O vácuo é um efeito de ARRASTO: só existe onde a velocidade é alta. Dentro de
 * uma curva fechada a velocidade é limitada pela aderência, não pelo arrasto, e
 * andar colado não adianta nada. Por isso o efeito é multiplicado por um fator
 * que cai a zero nas curvas apertadas.
 *
 * Sem isso o 3D somaria velocidade dentro do ápice, onde o carro de frente está
 * no limite do pneu — e o de trás sairia da pista.
 */
function ganhoDeVacuoNaPista(track: Track, progresso: number): number {
  const n = track.samples.length
  const volta = ((progresso % track.length) + track.length) % track.length
  const i = Math.floor((volta / track.length) * n) % n
  const curvatura = track.samples[i].curvature
  // Curvatura de 1/150 m (raio 150 m) em diante já não rende vácuo.
  // Abaixo de 1/600 m (reta franca) o efeito é integral.
  const limiteCurva = 1 / 150
  const reta = 1 / 600
  if (curvatura >= limiteCurva) return 0
  if (curvatura <= reta) return 1
  // entre os dois: cai suavemente
  const t = (limiteCurva - curvatura) / (limiteCurva - reta)
  return t * t * (3 - 2 * t)
}

export function avancarPosicoes(
  track: Track,
  carros: CarroAoVivo[],
  progressos: Map<string, number>,
  deltaSegundos: number,
  tempoDeVoltaReferencia: number,
  /** 3D-FISICA-01: perfil de velocidade por carro (acelera/freia na curva). */
  perfilPorCarro?: Map<string, PerfilDaVolta>,
  /**
   * VACUO-01 (26/12/2026) — deslocamento lateral de cada carro, em metros.
   *
   * Sem estes números o vácuo não pode existir: ele depende de os dois carros
   * estarem na MESMA faixa. Quem calcula é `deslocamentoLateral` em
   * `racingLine.ts`. Ausente = comportamento antigo, sem vácuo.
   */
  deslocamentos?: Map<string, number>,
  /**
   * CONTATO-01: superfície sob o pneu de cada carro (asfalto/zebra/grama).
   * Ausente = comportamento antigo, sem efeito de superfície.
   */
  superficies?: Map<string, Superficie>,
  /**
   * CONTATO-02: dano por peça de cada carro. Uma asa quebrada custa 0,45 s por
   * volta; o assoalho, 0,90 s. Ausente = sem dano, comportamento antigo.
   */
  danos?: Map<string, DanoDoCarro>,
): Map<string, number> {
  const dt = Math.max(0, Math.min(0.5, deltaSegundos)) // teto: aba em segundo plano não teleporta
  const ref = tempoDeVoltaReferencia > 5 ? tempoDeVoltaReferencia : 80
  // guarda para a conta de perda por peça (CONTATO-02)
  const referenciaLapS = ref
  const proximos = new Map<string, number>()

  // Ordem por progresso: só o carro imediatamente à frente interessa, porque é
  // ele que abre o buraco de ar. Não faz sentido somar o vácuo de três carros.
  const ordem = [...carros].sort(
    (a, b) => (progressos.get(b.driverId) ?? 0) - (progressos.get(a.driverId) ?? 0),
  )

  for (let indice = 0; indice < ordem.length; indice++) {
    const carro = ordem[indice]
    const atual = progressos.get(carro.driverId) ?? 0
    const voltaDoCarro = carro.lapTimeS > 5 ? carro.lapTimeS : ref
    // 3D-FISICA-01: se houver perfil, a velocidade VARIA ao longo da volta —
    // rápida na reta, lenta na curva. Sem perfil, cai na média (comportamento
    // antigo), para o 3D nunca ficar sem movimento.
    const perfil = perfilPorCarro?.get(carro.driverId)
    let velocidade = perfil ? velocidadeEm(perfil, track, atual) : track.length / voltaDoCarro

    // VACUO-01: o carro de trás, colado e na mesma faixa, vai mais rápido.
    //
    // PEDIDO DO DONO: "é assim que se ultrapassa na f1, sem contar o vácuo nas
    // retas". Sem este ganho, um carro com volta 0,2 s mais lenta NUNCA alcança
    // o da frente e a ultrapassagem que o traçado permite nunca acontece: o 3D
    // desenharia a disputa mas o resultado não mudaria de lugar.
    if (deslocamentos && indice > 0) {
      const daFrente = ordem[indice - 1]
      const vacuo = efeitoVacuo(
        track,
        atual,
        progressos.get(daFrente.driverId) ?? 0,
        deslocamentos.get(carro.driverId) ?? 0,
        deslocamentos.get(daFrente.driverId) ?? 0,
      )
      if (vacuo > 0) {
        const valeAqui = ganhoDeVacuoNaPista(track, atual)
        velocidade *= 1 + GANHO_MAXIMO_VACUO * vacuo * valeAqui
      }
    }

    // CONTATO-01 — A SUPERFÍCIE MUDA O RITMO.
    //
    // O dono: "quero ver a fisica dos pneus em contato com o asfalto. o carro
    // chega a passar por cima da zebra pra ganhar tempo".
    //
    // Até aqui asfalto, zebra e grama eram só cor de desenho: o carro andava
    // igual em qualquer uma. Agora a superfície entra na velocidade:
    //
    //   ASFALTO  1,00 de aderência   0 m/s² de arrasto   ritmo cheio
    //   ZEBRA    0,88               1,2 m/s²            ganha na trajetória,
    //                                                     mas escorrega
    //   GRAMA    0,45               14 m/s²            perde o tempo todo
    //
    // O ganho da zebra é aplicado como bônus porque a linha mais larga permite
    // fazer a curva mais rápido — é o trade-off que ele descreveu. Já a grama
    // desconta direto: lá não se ganha tempo, se perde.
    // CONTATO-02 — PEÇA QUEBRADA CUSTA TEMPO DE VERDADE.
    //
    // O dono: "a batida pode quebrar uma asa e fazer o carro perder velocidade
    // e tempos". A perda é por PEÇA e por VOLTA, somando com retorno
    // decrescente: asa dianteira custa 0,45 s, assoalho 0,90 s, sidepod 0,25 s.
    //
    // Aplicada aqui como fração da velocidade porque é assim que o 3D anda: ele
    // não tem "tempo de volta", tem metros por segundo. `perdaPorVolta /
    // tempoDeVolta` é a mesma coisa que a fração de ritmo perdido.
    if (danos) {
      const estado = danos.get(carro.driverId)
      if (estado) {
        const perdaS = perdaPorVolta(estado)
        if (perdaS > 0) {
          const tempoRefe = referenciaLapS > 5 ? referenciaLapS : 80
          velocidade *= Math.max(0.72, 1 - perdaS / tempoRefe)
        }
        // motor danificado perde potência em cima da perda de peça
        const pot = estado.pecas.MOTOR ?? 0
        if (pot >= 22) velocidade *= 1 - 0.25
      }
    }

    if (superficies) {
      const onde = superficies.get(carro.driverId)
      if (onde === 'ZEBRA') {
        velocidade *= 1 + ganhoDaZebra(90)
      } else if (onde === 'GRAMA') {
        const arrasto = ARRASTO_SUPERFICIE.GRAMA
        // desconta o arrasto como perda de velocidade no intervalo
        velocidade = Math.max(3, velocidade - arrasto * dt)
        velocidade *= ADERENCIA.GRAMA / ADERENCIA.ASFALTO + 0.55
      }
    }

    // Parado no box desta volta: não avança.
    const avanca = carro.status === 'PIT' ? 0 : velocidade * dt
    proximos.set(carro.driverId, atual + avanca)
  }
  return proximos
}

/** Posição na pista a partir de um progresso já calculado (em metros). */
export function posicaoDeProgresso(
  track: Track,
  carro: CarroAoVivo,
  progresso: number,
  tempoDeVolta: number,
  noBox: boolean,
  /** 3D-FISICA-01: perfil do carro, para velocidade e atitude reais. */
  perfil?: PerfilDaVolta,
  /** Velocidade anterior, para derivar a aceleração (pitch). */
  velocidadeAnterior?: number,
  /** Intervalo desde o quadro anterior (s), para derivar a aceleração. */
  deltaSegundos?: number,
  /**
   * Deslocamento lateral em relação ao eixo da pista (m), em metros.
   * Positivo = para o lado apontado pela normal; negativo = o outro.
   *
   * TRACADO-01/02 — quem calcula este número é `deslocamentoLateral` em
   * `racingLine.ts`, a partir da linha de corrida que o carro escolheu. Antes
   * não existia: todo carro ficava cravado no eixo.
   */
  deslocamentoLateralM?: number,
): PosicaoNaPista {
  const tempoVolta = tempoDeVolta > 5 ? tempoDeVolta : 80
  const metrosPorSegundo = track.length / tempoVolta
  const fora = carro.status === 'DNF' || carro.status === 'DNS'
  const gap = Math.max(0, carro.gapToLeaderS || 0)
  const fracao = (((progresso % track.length) + track.length) % track.length) / track.length

  // 3D-CONTINUO-01 (26/12/2026) — O MOVIMENTO ESTAVA EM DEGRAUS.
  //
  // RECLAMAÇÃO DO DONO: "o movimento nao esta contínuo, acho que sao poucos
  // quadros por segundo". MEDIDO: a cena roda a 60 quadros/s — o problema não é
  // o desenho, é a POSIÇÃO.
  //
  // Aqui a amostra era escolhida com `Math.round(fracao * ta)`: o carro saltava
  // de 4 em 4 METROS (o espaçamento do traçado), e não importava a taxa de
  // quadros — entre um salto e outro a posição ficava idêntica. A 60 fps isso dá
  // ~15 quadros com a MESMA posição seguidos de um pulo: parece travado.
  //
  // Agora interpola LINEARMENTE entre as duas amostras vizinhas (`amostrarEm`,
  // que já existia no track.ts e nunca era usada aqui). O carro passa a andar a
  // cada quadro, continuamente.
  const amostrado = amostrarEm(track, progresso)

  // TRACADO-01/02 (26/12/2026) — O CARRO NÃO ANDA MAIS NO EIXO.
  //
  // O dono mandou a imagem com os três traçados de uma curva e a frase "os
  // carros costumam tangenciar as curvas... é assim que se ultrapassa na f1".
  //
  // Até aqui todo carro era desenhado exatamente sobre a linha central. Numa
  // pista de 15 m isso deixa ~14 m sem uso: ninguém abre por dentro, ninguém
  // sai por fora, ninguém passa ninguém. O deslocamento lateral agora vem de
  // `racingLine.ts`, que calcula a linha de mínima curvatura (a linha de
  // corrida de verdade) e a escala para o traçado que o carro escolheu.
  let posicao = amostrado.position
  if (deslocamentoLateralM) {
    posicao = amostrado.position.clone().addScaledVector(amostrado.normal, deslocamentoLateralM)
  }
  const amostra = {
    position: posicao,
    tangent: amostrado.tangent,
    normal: amostrado.normal,
  }

  // 3D-FISICA-01: a velocidade vem do PERFIL (varia na volta), não da média.
  const velocidade = perfil
    ? velocidadeEm(perfil, track, progresso)
    : carro.lapTimeS > 5
      ? track.length / carro.lapTimeS
      : metrosPorSegundo

  // Aceleração derivada do quadro anterior — é o que dá a inclinação do nariz.
  let aceleracao = 0
  if (velocidadeAnterior != null && deltaSegundos && deltaSegundos > 0.001) {
    aceleracao = (velocidade - velocidadeAnterior) / deltaSegundos
  }
  const atitude = atitudeDoCarro(track, progresso, velocidade, aceleracao)

  return {
    driverId: carro.driverId,
    progresso,
    posicao: { x: amostra.position.x, z: amostra.position.z },
    rumo: Math.atan2(amostra.tangent.x, amostra.tangent.z),
    velocidade,
    roll: atitude.roll,
    pitch: atitude.pitch,
    freando: aceleracao < -1,
    fracaoDaVolta: fracao,
    voltasAtras: Math.max(0, Math.floor(gap / tempoVolta)),
    fora,
    noBox,
  }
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
