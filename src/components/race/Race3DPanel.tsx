import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Car, LoaderCircle } from 'lucide-react'
import { carregarPista, type Track } from '@/lib/race3d/track'
import {
  ancorarPosicoes,
  avancarPosicoes,
  puxarParaAncora,
  posicaoDeProgresso,
  progressoDoLider,
  type CarroAoVivo,
} from '@/lib/race3d/livePositions'
import { perfilEmCache, type PerfilDaVolta } from '@/lib/race3d/carPhysics'
import {
  deslocamentoLateral,
  linhaParaIntencao,
  montarLinhasDeCorrida,
  type Intencao,
  type LinhaDeCorrida,
} from '@/lib/race3d/racingLine'
import { resolverContatos, superficieNoPonto, type Superficie } from '@/lib/race3d/contacto'
import { aplicarImpacto, carroIntacto, pecasAtingidas, type DanoDoCarro } from '@/lib/race3d/damage'
import {
  avancarParada,
  concluirParada,
  decidirParada,
  deficitDoCarro,
  entrarNoBox,
  marcarPecaEmConserto,
  paradasVazias,
  resumoDaParada,
} from '@/lib/race3d/pitStop'
import {
  distanciaAoEixo,
  estadoInicial,
  passoFisica,
  pilotoAutomatico,
  recuperarParaPista,
  type EstadoCarro,
} from '@/lib/race3d/carDynamics'
import {
  criarCena,
  type CameraMode,
  type CarVisual,
  type Race3DSceneHandle,
} from '@/lib/race3d/scene'

/**
 * Corrida 3D ao vivo — substitui o bloco do mapa 2D na tela de corrida.
 *
 * RECEBE EXATAMENTE O QUE O MAPA 2D RECEBE (`CircuitLiveMap`), para poder ficar
 * no mesmo lugar sem mudar a página: o circuito, a ordem ao vivo (carro + piloto
 * + resultado), a volta atual e o tempo de referência.
 *
 * É SÓ LEITURA: não grava resultado, não altera classificação, não toca no banco.
 *
 * Câmeras: cockpit (a visão de dentro, que o dono pediu), perseguição, torre e
 * beira da pista — com botão para alternar entre os DOIS pilotos do jogador.
 *
 * CARRO: o modelo dedicado de corrida ainda não existe no repositório de assets
 * (404 medido em 26/12). A cena tenta uma cascata e, se todas falharem, desenha
 * um F1 simplificado por código — a corrida nunca fica sem carro.
 */

/** Cascata do modelo do carro: a primeira que carregar vence. */
const CAR_MODEL_URLS = [
  // 1) o modelo dedicado de corrida (leve, 3 LODs) — ainda não existe; 404 hoje
  'https://cdn.jsdelivr.net/gh/marcelinobjr/apex-gp-manager-2-assets@main/carro/apex_f1_2026Corrida.glb',
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/apex_f1_2026Corrida.glb',
  // 2) o modelo leve (1,53 MB) — existe e serve bem para vários carros
  'https://cdn.jsdelivr.net/gh/marcelinobjr/apex-gp-manager-2-assets@main/carro/apex_f1_2026.glb',
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/apex_f1_2026.glb',
  // 3) a vitrine (2,44 MB) — mais pesada, último recurso de arte
  'https://cdn.jsdelivr.net/gh/marcelinobjr/apex-gp-manager-2-assets@main/carro/apex_f1_2026_vitrine.glb',
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro/apex_f1_2026_vitrine.glb',
]

/** Formato que a página de corrida já usa (igual ao CircuitLiveMap). */
export interface LiveOrderItem {
  car: {
    driverId: string
    position: number
    gapToLeaderS: number
    lapTimeS: number
    status: string
  }
  drv: {
    id: string
    nome: string
    sigla: string
  }
  res: {
    isPlayerTeam: boolean
    teamColor: string
    teamId?: string
  }
}

export interface Race3DPanelProps {
  /** Objeto do circuito — precisa de `id` (para achar o SVG) e `nome`. */
  circuito: { id: string | number; nome: string }
  liveOrder: LiveOrderItem[]
  /** Volta atual, com fração (ex.: 12,35). */
  currentLap: number
  totalLaps: number
  /** Tempo de volta de referência, em segundos. */
  referenceLapTimeS?: number
  /**
   * Quanto tempo, em milissegundos REAIS de tela, uma volta leva para ser
   * percorrida. É o que permite ao carro ANDAR entre um passo e outro.
   *
   * 3D-MOVIMENTO-01 (26/12/2026): o dono mandou o vídeo com "nao esta andando".
   * MEDIDO: a página entrega `currentLap` INTEIRO (4, 5, 6…), então a fração
   * `currentLap - floor(currentLap)` era SEMPRE 0. O líder ficava parado no mesmo
   * ponto da pista e, quando o passo virava, saltava o comprimento de uma volta
   * inteira. A tela dizia "volta 4" e o carro não saía do lugar.
   *
   * Agora o painel interpola com `requestAnimationFrame` entre um passo e outro,
   * avançando 0→1 na duração informada. Sem este valor, usa `referenceLapTimeS`.
   */
  lapDurationMs?: number
  /**
   * A corrida está rodando? Quando `false`, o carro fica PARADO.
   *
   * 3D-MOVIMENTO-02 (26/12/2026): o vídeo do dono mostrou a tela pausada na
   * "volta 12 · 77.87s" por 16 segundos e o 3D continuando a girar. O relógio da
   * volta rodava independente do estado da página. Se a tela está pausada, o
   * carro tem de estar parado — senão o 3D conta uma corrida que não está
   * acontecendo.
   */
  playing?: boolean
  /**
   * MOSTRAR SÓ ESTE CARRO — 3D-UM-CARRO-01 (26/12/2026).
   *
   * Pedido do dono: "tira todos os carro e so deixa 1. vamos trabalhar nele e
   * depois adicionamos os demais".
   *
   * Com um piloto aqui, o painel desenha APENAS ele: os outros 21 saem da cena.
   * É o modo de trabalho no modelo do carro (física, atitude, câmera) sem o
   * ruído de 22 malhas se sobrepondo. `null`/ausente = campo completo, como era.
   */
  apenasDriverId?: string | null
  /** Piloto selecionado na página (sincroniza com o resto da tela). */
  selectedDriverId?: string | null
  onSelectDriver?: (driverId: string) => void
}

const CAMERAS: Array<{ modo: CameraMode; rotulo: string }> = [
  { modo: 'cockpit', rotulo: 'Cockpit' },
  { modo: 'perseguição', rotulo: 'Perseguição' },
  { modo: 'torre', rotulo: 'Torre' },
  { modo: 'beira', rotulo: 'Beira' },
]

/** Converte o número do circuito (1..43) para o id do cadastro (CIR-0001..). */
function idDoCadastro(circuito: { id: string | number }): string {
  const bruto = String(circuito.id ?? '')
  if (bruto.toUpperCase().startsWith('CIR-')) return bruto.toUpperCase()
  const n = Number(bruto)
  if (Number.isFinite(n) && n > 0) return `CIR-${String(n).padStart(4, '0')}`
  // fallback: Interlagos, para nunca ficar sem pista
  return 'CIR-0021'
}

export function Race3DPanel({
  circuito,
  liveOrder,
  currentLap,
  totalLaps,
  referenceLapTimeS = 80,
  lapDurationMs,
  playing = true,
  apenasDriverId = null,
  selectedDriverId,
  onSelectDriver,
}: Race3DPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const cenaRef = useRef<Race3DSceneHandle | null>(null)

  // 3D-MOVIMENTO-01: fração da volta, animada em tempo real.
  //
  // `currentLap` chega INTEIRO da página. Para o carro andar, precisamos da
  // fração variando de 0 a 1 entre um passo e o seguinte. O relógio começa
  // quando a volta muda e é reiniciado a cada passo; o rAF só lê o relógio.
  const [fracaoAnimada, setFracaoAnimada] = useState(0)
  const inicioDaVoltaRef = useRef<number>(0)
  const rafRef = useRef<number | null>(null)
  // Espelho da fração em ref: ao pausar e retomar, o efeito precisa saber onde
  // o carro estava SEM depender de re-render (o estado só é lido no próximo render).
  const fracaoAnimadaRef = useRef<number>(0)
  // 3D-INDEPENDENTES-01: estado do avanço por carro, lido no laço de quadro.
  const progressosRef = useRef<Map<string, number>>(new Map())
  const carrosRef = useRef<CarroAoVivo[]>([])
  const trackRef = useRef<Track | null>(null)
  const ultimoQuadroRef = useRef<number>(0)
  // 3D-FISICA-01: perfil de velocidade e velocidade anterior por carro.
  const perfisRef = useRef<Map<string, PerfilDaVolta>>(new Map())
  const velocidadeAnteriorRef = useRef<Map<string, number>>(new Map())
  // 3D-DINAMICA-01: estado FÍSICO de cada carro (posição livre, heading, deriva).
  // A partir daqui o carro NÃO segue o traçado: ele é dirigido por forças.
  const dinamicaRef = useRef<Map<string, EstadoCarro>>(new Map())
  const volanteRef = useRef<Map<string, number>>(new Map())
  // 3D-AERO-01: configuração de asa (0 baixa carga … 1 alta carga) e ambiente
  // do circuito. 0,55 = circuito misto, que é o padrão do jogo.
  const asaRef = useRef<number>(0.55)
  const ambienteRef = useRef<{ altitudeM: number; temperaturaC: number }>({
    altitudeM: 0,
    temperaturaC: 22,
  })
  const referenceLapTimeSRef = useRef<number>(referenceLapTimeS)
  referenceLapTimeSRef.current = referenceLapTimeS
  // TRACADO-01/02: as três linhas de corrida da pista, calculadas uma vez.
  const linhasRef = useRef<Map<LinhaDeCorrida, Float64Array> | null>(null)
  // CONTATO-01: dano de cada carro nesta corrida (0..100) e a superfície em que
  // ele está agora. É o que permite bater, quebrar e mostrar o pneu na grama.
  const danoRef = useRef<Map<string, DanoDoCarro>>(new Map())
  const superficieRef = useRef<Map<string, Superficie>>(new Map())
  const [batidas, setBatidas] = useState<number>(0)
  /** CONTATO-02: últimas coisas que quebraram, para mostrar na tela. */
  const [avisos, setAvisos] = useState<string[]>([])
  /**
   * PIT-01: paradas no box para consertar. O déficit que elas geram é somado na
   * âncora de cada carro — é o que faz a parada existir no desenho sem brigar
   * com o resultado homologado.
   */
  const paradasRef = useRef(paradasVazias())
  /** Volta em que cada carro entrou no box pela última vez (decisão 1×/volta). */
  const ultimaDecisaoRef = useRef<Map<string, number>>(new Map())
  /**
   * CONTATO-01 — TEMPO DE RESFRIAMENTO POR PAR.
   *
   * MEDIDO no harness: a mesma colisão contava 3 vezes no mesmo segundo, porque
   * o laço de quadro roda 60 vezes por segundo e os dois carros continuam em
   * contato por vários quadros. Resultado: 49 de energia viravam 147 de dano.
   *
   * Chave = "idA|idB" ordenada. Depois de um toque, aquele par não conta de
   * novo por 1,2 s (~100 m de corrida) — tempo para se separarem.
   */
  const ultimoToqueRef = useRef<Map<string, number>>(new Map())
  // PACING-FIX-01: a âncora da volta, para o laço puxar cada carro até ela
  // suavemente em vez de saltar de uma vez.
  const ancorasRef = useRef<Map<string, number>>(new Map())
  // Linha que cada carro está seguindo AGORA. Muda ao longo da prova conforme a
  // intenção (atacar, defender, catapultar) — é o que cria as ultrapassagens.
  const linhaDoCarroRef = useRef<Map<string, LinhaDeCorrida>>(new Map())
  const duracaoDaVoltaMs = Math.max(
    300,
    lapDurationMs && lapDurationMs > 0 ? lapDurationMs : referenceLapTimeS * 1000,
  )
  // A duração muda sem remontar o efeito; o rAF lê sempre o valor atual.
  const duracaoRef = useRef(duracaoDaVoltaMs)
  duracaoRef.current = duracaoDaVoltaMs
  const chaveDaVolta = Math.floor(currentLap)

  const [track, setTrack] = useState<Track | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [carregandoPista, setCarregandoPista] = useState(true)
  const [carregandoCarro, setCarregandoCarro] = useState(true)
  const [fonteDoCarro, setFonteDoCarro] = useState('')
  const [fps, setFps] = useState(0)
  const [camera, setCamera] = useState<CameraMode>('cockpit')

  // Pilotos do jogador (até 2) — são entre eles que o botão alterna.
  const meusPilotos = useMemo(() => liveOrder.filter((item) => item.res.isPlayerTeam), [liveOrder])

  // Qual piloto está sendo observado: o selecionado na página, ou o primeiro meu.
  const foco = useMemo(() => {
    if (selectedDriverId && liveOrder.some((i) => i.car.driverId === selectedDriverId)) {
      return selectedDriverId
    }
    return meusPilotos[0]?.car.driverId ?? liveOrder[0]?.car.driverId ?? ''
  }, [selectedDriverId, liveOrder, meusPilotos])

  // 3D-UM-CARRO-01: o campo que vai para a TELA. Com `apenasDriverId`, só ele.
  // 3D-UM-CARRO-01: com UM carro, a tela mostra um só — nunca 22.
  // Se o piloto pedido não estiver no frame, cai para o primeiro carro do
  // jogador e, na falta dele, para o líder. Cair no campo completo seria o
  // oposto do pedido ("tira todos os carro e so deixa 1").
  const campoVisivel = useMemo(() => {
    if (!apenasDriverId) return liveOrder
    const so = liveOrder.filter((i) => i.car.driverId === apenasDriverId)
    if (so.length > 0) return so
    const meu = liveOrder.find((i) => i.res.isPlayerTeam)
    if (meu) return [meu]
    return liveOrder.slice(0, 1)
  }, [liveOrder, apenasDriverId])

  // Visual de cada carro: cor REAL da equipe + destaque nos carros do jogador.
  const visuais = useMemo<CarVisual[]>(() => {
    return campoVisivel.map((item) => ({
      driverId: item.car.driverId,
      color: item.res.teamColor || '#c8102e',
      accent: '#f2f2f2',
      destaque: item.res.isPlayerTeam,
    }))
  }, [campoVisivel])

  // 1) carrega a pista do circuito
  useEffect(() => {
    let cancelado = false
    setCarregandoPista(true)
    setErro(null)
    carregarPista(idDoCadastro(circuito))
      .then((t) => {
        if (cancelado) return
        setTrack(t)
        setCarregandoPista(false)
      })
      .catch((e) => {
        if (cancelado) return
        setErro(e instanceof Error ? e.message : String(e))
        setCarregandoPista(false)
      })
    return () => {
      cancelado = true
    }
  }, [circuito.id])

  // 2) cria a cena quando a pista e os carros estiverem prontos
  useEffect(() => {
    const container = containerRef.current
    if (!container || !track || visuais.length === 0) return

    cenaRef.current?.dispose()
    cenaRef.current = null
    container.innerHTML = ''

    try {
      cenaRef.current = criarCena({
        container,
        carModelUrls: CAR_MODEL_URLS,
        track,
        visuais,
        foco,
        camera,
        onFrame: (info) => {
          setFps(info.fps)
          setCarregandoCarro(info.carregando)
          if (info.fonteDoCarro) setFonteDoCarro(info.fonteDoCarro)
        },
      })
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    }

    return () => {
      cenaRef.current?.dispose()
      cenaRef.current = null
    }
    // recria quando a pista muda OU quando o número de carros muda (22 → 1).
    // A cena também remove quem sobrou, mas recriar com a lista certa é o
    // caminho mais seguro: nenhum clone antigo sobrevive de um modo para outro.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, visuais.length, visuais.map((v) => v.driverId).join(',')])

  /**
   * TRACADO-01/02 — QUEM VAI POR ONDE NESTE QUADRO.
   *
   * O dono: "os carros costumam tangenciar as curvas... é assim que se
   * ultrapassa na f1, sem contar o vácuo nas retas".
   *
   * Para cada carro, olha quem está imediatamente à frente e decide a intenção:
   *
   *   ATACAR     está a menos de 1,2 s de alguém, na mesma volta -> corta por
   *              dentro e sai da linha do de frente, que é a ultrapassagem.
   *   DEFENDER   tem alguém a menos de 1,2 s atrás -> fecha a porta por dentro.
   *   CATAPULTAR vinha de trás e acabou de passar            -> abre para fora
   *                                                             para não ser
   *                                                             reultrapassado.
   *   NEUTRO     sozinho na pista                             -> linha padrão.
   *
   * A agressividade vem da posição em relação ao vizinho: quanto mais perto,
   * mais o piloto arrisca.
   *
   * É SÓ DESENHO: não altera posição, tempo nem classificação.
   */
  function decidirDeslocamentos(
    t: Track,
    carros: CarroAoVivo[],
    progressos: Map<string, number>,
    linhas: Map<LinhaDeCorrida, Float64Array>,
  ): Map<string, number> {
    const mapa = new Map<string, number>()
    const tempoRef = referenceLapTimeSRef.current

    // Ordena por progresso para saber quem está imediatamente à frente.
    const ordenados = [...carros].sort(
      (a, b) => (progressos.get(b.driverId) ?? 0) - (progressos.get(a.driverId) ?? 0),
    )

    for (let i = 0; i < ordenados.length; i++) {
      const carro = ordenados[i]
      const meu = progressos.get(carro.driverId) ?? 0
      const metrosPorSegundo = t.length / (tempoRef > 5 ? tempoRef : 80)

      // Quem está à frente (o próximo na ordem) e a distância em segundos.
      const daFrente = i > 0 ? ordenados[i - 1] : null
      const deTras = i < ordenados.length - 1 ? ordenados[i + 1] : null
      const gapFrenteS = daFrente
        ? Math.max(0, ((progressos.get(daFrente.driverId) ?? 0) - meu) / metrosPorSegundo)
        : 999
      const gapTrasS = deTras
        ? Math.max(0, (meu - (progressos.get(deTras.driverId) ?? 0)) / metrosPorSegundo)
        : 999

      // A intenção depende do gap, e a agressividade cresce conforme ele fecha.
      let intencao: Intencao = 'NEUTRO'
      let agressividade = 0.4

      if (gapFrenteS < 1.2 && gapFrenteS > 0.15) {
        // colado atrás: tenta passar
        intencao = 'ATACAR'
        agressividade = Math.min(1, 0.55 + (1.2 - gapFrenteS) * 0.5)
      } else if (gapTrasS < 1.0 && gapTrasS > 0.15) {
        // perseguido: fecha a porta
        intencao = 'DEFENDER'
        agressividade = Math.min(1, 0.5 + (1.0 - gapTrasS) * 0.5)
      } else if (gapFrenteS < 2.6) {
        // na zona de vácuo, mas sem estar colado ainda
        intencao = 'CATAPULTAR'
        agressividade = 0.45
      }

      const linha = linhaParaIntencao(intencao, agressividade)
      linhaDoCarroRef.current.set(carro.driverId, linha)

      // Tentativa de ultrapassagem soma um desvio lateral extra.
      let ataque = 0
      if (intencao === 'ATACAR' && daFrente) {
        // vai para o lado oposto da linha do de frente — é por ali que se passa
        const deslocFrente = deslocamentoLateral(
          t,
          linhas,
          linhaDoCarroRef.current.get(daFrente.driverId) ?? 'PADRAO',
          progressos.get(daFrente.driverId) ?? 0,
        )
        ataque = deslocFrente > 0 ? -0.7 : 0.7
      }

      const desloc = deslocamentoLateral(t, linhas, linha, meu, ataque)
      mapa.set(carro.driverId, desloc)
    }

    return mapa
  }

  // 3a) 3D-MOVIMENTO-01: relógio da volta.
  //
  // Reinicia a cada passo (`chaveDaVolta`) e, enquanto houver um carro em
  // movimento, avança a fração de 0 a 1 na duração da volta. É isto que faz o
  // carro andar de forma contínua em vez de saltar uma volta inteira.
  useEffect(() => {
    // 3D-MOVIMENTO-02: pausado = carro parado.
    // Desligar o rAF é o que congela o carro exatamente onde ele está — a fração
    // fica no valor atual em vez de voltar a zero (o que faria o carro "teleportar"
    // para a linha de largada ao pausar).
    if (!playing) {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      return
    }

    // Retoma de onde parou: o relógio conta a partir da fração já exibida.
    const deslocamento = fracaoAnimadaRef.current * duracaoRef.current
    inicioDaVoltaRef.current = performance.now() - deslocamento
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current)

    const passo = () => {
      const agora = performance.now()
      const decorrido = agora - inicioDaVoltaRef.current
      const fracao =
        (((decorrido % duracaoRef.current) + duracaoRef.current) % duracaoRef.current) /
        duracaoRef.current
      fracaoAnimadaRef.current = fracao

      // 3D-INDEPENDENTES-01: cada carro anda pela SUA velocidade, quadro a
      // quadro. É isto que faz o campo abrir e fechar como uma corrida de
      // verdade, em vez de 22 carros colados andando como um bloco.
      const t = trackRef.current
      const carros = carrosRef.current
      if (t && carros.length > 0) {
        const dtSeg = Math.min(0.05, (agora - ultimoQuadroRef.current) / 1000)
        ultimoQuadroRef.current = agora

        // 3D-DINAMICA-01 — DESLIGADO ATÉ A CALIBRAGEM FECHAR.
        //
        // O módulo `carDynamics.ts` está escrito e compila (física de dois eixos,
        // curva de pneu tanh, saturação de aderência). Mas MEDIDO no harness, o
        // carro gira sem controle em TODOS os cenários testados: 155° de deriva e
        // saída de pista a 75% do limite. Ligar isso no laboratório entregaria um
        // carro rodando em círculos — pior que o trilho.
        //
        // O que está ATIVO abaixo é o avanço independente por velocidade (827) e
        // a posição interpolada (832), que já eliminam o movimento em degraus.
        // Para religar a dinâmica: troque `USAR_DINAMICA` para true.
        // 3D-AERO-01: LIGADO. A calibragem fechou.
        //
        // As três causas do "carro gira sem controle" foram encontradas e
        // corrigidas, cada uma medida no harness:
        //   1. LIMITE DO PNEU com `/2` a mais — o carro tinha metade da
        //      aderência que deveria (6.654 N quando a curva pedia 13.287 N).
        //   2. MOTOR com tração constante até 414 km/h — ele acelerava enquanto
        //      o freio atuava e chegava a 208 km/h com alvo em 121.
        //   3. ARRASTO inventado, sem relação com a asa configurada.
        //
        // Depois das correções: deriva de 0–4° do ritmo de passeio ao limite
        // físico, estável, e só sai da pista quando o volante é travado (45% de
        // saturação) — que é exatamente o comportamento de um carro.
        // 3D-DINAMICA-02 (26/12/2026) — DESLIGADO OUTRA VEZ. MEDIDO NA PISTA REAL.
        //
        // Depois de corrigir os três bugs de física, o harness em curva de raio
        // fixo ficou estável (deriva 0-4°). Mas ao rodar na pista REAL do
        // Silverstone — com 134 amostras, curvas de raio variado e reta — o
        // resultado foi:
        //
        //   86% do tempo fora do eixo da pista
        //   chega a 278 m do asfalto (a pista tem 12 m de meia-largura)
        //   1 volta em 140 s (o correto seria ~88 s)
        //   deriva de até 180° (o carro chega a andar de ré)
        //
        // Ou seja: em curva de raio constante o modelo é estável; numa pista de
        // verdade ele se perde. O que falta não é ajuste de constante — é o
        // RASTREADOR (o piloto que corrige o rumo a cada quadro olhando o ponto
        // da pista adiante) e um controlador de velocidade que freie ANTES da
        // curva, não dentro dela.
        //
        // Isso é trabalho de iteração com vídeo, não de um turno. Enquanto não
        // fechar, o trilho entrega o que o dono já aprovou (movimento contínuo,
        // velocidade variando, inclinação) sem o carro na grama.
        const USAR_DINAMICA = false
        if (!USAR_DINAMICA) {
          // TRACADO-01/02: as três linhas da pista, calculadas uma vez.
          if (!linhasRef.current) linhasRef.current = montarLinhasDeCorrida(t)
          const linhas = linhasRef.current

          // VACUO-01: o deslocamento tem de sair ANTES do avanço, porque é ele
          // que decide se um carro está no vácuo do outro (mesma faixa ou não).
          // Calcular depois seria usar a posição de ontem para a conta de hoje.
          const deslocamentos = decidirDeslocamentos(t, carros, progressosRef.current, linhas)

          // CONTATO-01: a superfície de cada carro PRECISA ser conhecida antes
          // de avançar — é ela que decide se ele ganha (zebra) ou perde (grama)
          // velocidade neste quadro.
          const superficiesDoQuadro = new Map<string, Superficie>()
          for (const carro of carros) {
            const d = deslocamentos.get(carro.driverId) ?? 0
            superficiesDoQuadro.set(carro.driverId, superficieNoPonto(d, t.halfWidth))
          }

          const avancados = avancarPosicoes(
            t,
            carros,
            progressosRef.current,
            dtSeg,
            referenceLapTimeSRef.current,
            perfisRef.current,
            deslocamentos,
            superficiesDoQuadro,
            danoRef.current,
          )
          // PIT-01: quem está no box NÃO anda. A âncora é ignorada enquanto a
          // parada durar — é o que faz o carro ficar parado de verdade.
          for (const id of paradasRef.current.noBox.keys()) {
            const atual = progressosRef.current.get(id)
            if (atual != null) avancados.set(id, atual)
          }

          // PACING-FIX-01: puxa cada carro para a âncora SUAVEMENTE. Sem isso a
          // diferença entre o avanço estimado e o número do resultado aparecia
          // como um pulo a cada volta — era o "um pouco picotando" do dono.
          //
          // PIT-01: a âncora leva o DÉFICIT do carro. Sem isso a parada seria
          // desfeita no quadro seguinte: a reancoragem o puxaria de volta ao
          // ponto que o resultado manda, e o carro nunca teria perdido nada.
          const paradasAgora = paradasRef.current
          for (const [id, alvo] of ancorasRef.current) {
            const atual = avancados.get(id)
            if (atual == null) continue
            if (paradasAgora.noBox.has(id)) continue // parado: não puxa
            const comDeficit = alvo + deficitDoCarro(id, paradasAgora)
            avancados.set(id, puxarParaAncora(atual, comDeficit, dtSeg))
          }

          progressosRef.current = avancados
          const velAnt = velocidadeAnteriorRef.current

          // CONTATO-01 — DOIS CARROS NÃO OCUPAM O MESMO LUGAR.
          //
          // O dono: "dois carros nao podem ocupar o mesmo lugar no espaço. tem
          // que ter o toque, quebra, batida, amassar".
          //
          // Aqui, a cada quadro, olhamos todo par de carros que está a menos de
          // um comprimento de distância E na mesma faixa. Quem está atrás bateu
          // em quem está à frente, e o dano sai da diferença de velocidade — não
          // de um sorteio. O carro que chega a 100 de dano abandona.
          const paraContato = carros
            .filter((c) => !(danoRef.current.get(c.driverId)?.abandonou ?? false))
            .map((c) => ({
              driverId: c.driverId,
              progresso: avancados.get(c.driverId) ?? 0,
              deslocamento: deslocamentos.get(c.driverId) ?? 0,
              // velocidade média do carro: o contato precisa da diferença REAL
              // entre os dois, e a média pela volta do carro já a dá
              velocidade: t.length / (c.lapTimeS > 5 ? c.lapTimeS : referenceLapTimeSRef.current),
            }))
          const colisoesDoQuadro = resolverContatos(paraContato, t.length)
          if (colisoesDoQuadro.length > 0) {
            let novas = 0
            for (const col of colisoesDoQuadro) {
              const agressor = paraContato[col.agressor]?.driverId
              const vitima = paraContato[col.vitima]?.driverId
              if (!agressor || !vitima) continue
              // RESFRIAMENTO DO PAR: sem isto a mesma batida contava 60×/s.
              // MEDIDO no harness: 49 de energia viravam 147 de dano em 3 quadros.
              const chavePar = [agressor, vitima].sort().join('|')
              const ultimo = ultimoToqueRef.current.get(chavePar) ?? -1e9
              if (performance.now() - ultimo < 1200) continue
              ultimoToqueRef.current.set(chavePar, performance.now())
              // CONTATO-02 — A BATIDA QUEBRA UMA PEÇA, NÃO "UM NÚMERO".
              //
              // O dono: "a batida pode quebrar uma asa e fazer o carro perder
              // velocidade e tempos, possíveis de reparo no box ou quebrar o
              // carro fazendo abandonar".
              //
              // O que quebra depende de ONDE e de QUÃO FORTE bateu — não é
              // sorteio. Quem bate de frente perde a asa dianteira; quem leva
              // por trás perde a traseira e o assoalho; acima de 55 de energia
              // entra na suspensão e a corrida acaba ali.
              const dAgressor = danoRef.current.get(agressor) ?? carroIntacto()
              const dVitima = danoRef.current.get(vitima) ?? carroIntacto()
              if (dAgressor.abandonou || dVitima.abandonou) continue

              const frontal = col.frontal
              const rAgr = aplicarImpacto(
                dAgressor,
                pecasAtingidas(col.dano, frontal, 'AGRESSOR'),
                col.dano,
                frontal,
              )
              const rVit = aplicarImpacto(
                dVitima,
                pecasAtingidas(col.dano, frontal, 'VITIMA'),
                col.dano,
                frontal,
              )
              danoRef.current.set(agressor, dAgressor)
              danoRef.current.set(vitima, dVitima)

              // aviso para a tela: o que quebrou, quem abandonou
              const nomeCurto = (id: string) => id.replace(/^pil_/, '').slice(-3).toUpperCase()
              if (rAgr.texto) {
                setAvisos((l) =>
                  [
                    ...l,
                    `${nomeCurto(agressor)}: ${rAgr.texto}${rAgr.abandonou ? ' — ABANDONOU' : ''}`,
                  ].slice(-4),
                )
              }
              if (rVit.texto) {
                setAvisos((l) =>
                  [
                    ...l,
                    `${nomeCurto(vitima)}: ${rVit.texto}${rVit.abandonou ? ' — ABANDONOU' : ''}`,
                  ].slice(-4),
                )
              }
              novas++
            }
            if (novas > 0) setBatidas((n) => n + novas)
          }

          // PIT-01 — A PARADA NO BOX PARA CONSERTAR.
          //
          // O dono: "possíveis de reparo no box". Até aqui a peça quebrava e o
          // carro sofria até a bandeirada; ninguém podia consertar.
          //
          // Agora, uma vez por VOLTA, a equipe verifica se vale parar (é conta:
          // custo de seguir × voltas que faltam, contra o tempo de reparo). Se
          // vale, o carro entra, fica parado o tempo da peça, e o tempo perdido
          // vira DÉFICIT EM METROS — que é somado na âncora e por isso não é
          // desfeito pela reancoragem.
          const paradas = paradasRef.current
          for (const carro of carros) {
            const id = carro.driverId
            const estadoDano = danoRef.current.get(id)
            if (!estadoDano) continue

            // 1) já está no box: conta o tempo e fecha quando zerar
            if (paradas.noBox.has(id)) {
              if (avancarParada(id, dtSeg, paradas)) {
                const r = concluirParada(id, paradas, estadoDano, t, referenceLapTimeSRef.current)
                if (r?.peca) {
                  setAvisos((l) =>
                    [
                      ...l,
                      `${id.replace(/^pil_/, '').slice(-3).toUpperCase()}: ${r.peca} trocada no box (−${r.deficit.toFixed(0)} m)`,
                    ].slice(-4),
                  )
                }
              }
              continue
            }

            // 2) decide entrar — uma vez por volta, não a 60 quadros por segundo
            const voltaAtual = Math.floor(currentLap)
            const ultima = ultimaDecisaoRef.current.get(id) ?? -1
            if (ultima === voltaAtual) continue
            ultimaDecisaoRef.current.set(id, voltaAtual)

            const decisao = decidirParada(estadoDano, voltaAtual, totalLaps, false)
            if (decisao) {
              entrarNoBox(id, decisao.peca, decisao.segundos, voltaAtual, paradas)
              marcarPecaEmConserto(id, decisao.peca)
              setAvisos((l) =>
                [
                  ...l,
                  `${id.replace(/^pil_/, '').slice(-3).toUpperCase()}: entra no box (${decisao.peca}, ${decisao.segundos}s)`,
                ].slice(-4),
              )
            }
          }

          const posicoesTrilho = carros.map((carro) => {
            const meu = avancados.get(carro.driverId) ?? 0
            const desloc = deslocamentos.get(carro.driverId) ?? 0

            // CONTATO-01: em que superfície o pneu está agora. Decide a altura
            // do carro (asfalto 0,01 / zebra 0,02 / grama 0,03) e alimenta a
            // perda de aderência.
            const superficie = superficieNoPonto(desloc, t.halfWidth)
            superficieRef.current.set(carro.driverId, superficie)
            const altura = superficie === 'GRAMA' ? 0.03 : superficie === 'ZEBRA' ? 0.02 : 0.01

            // PIT-01: no box, o carro é desenhado PARADO no pit lane. Sem isso
            // ele apareceria andando na pista enquanto o tempo de reparo corria.
            const estaNoBox = paradas.noBox.has(carro.driverId) || carro.status === 'PIT'
            const p = posicaoDeProgresso(
              t,
              carro,
              meu,
              referenceLapTimeSRef.current,
              estaNoBox,
              perfisRef.current.get(carro.driverId),
              velAnt.get(carro.driverId),
              dtSeg,
              desloc,
            )
            velAnt.set(carro.driverId, p.velocidade)
            // quem bateu e chegou a 100 sai da pista e não é mais desenhado
            const dano = danoRef.current.get(carro.driverId)
            return {
              ...p,
              alturaDaPista: altura,
              fora: p.fora || (dano?.abandonou ?? false),
              freando: p.freando || String(superficie) === 'GRAMA',
            }
          })
          cenaRef.current?.atualizar(posicoesTrilho)
          setFracaoAnimada(fracao)
          rafRef.current = requestAnimationFrame(passo)
          return
        }

        //
        // Aqui antes se calculava a posição lendo a distância percorrida sobre a
        // linha central: o carro não podia sair dela, não escorregava e não
        // rodava — era autorama. Agora cada carro tem um ESTADO FÍSICO
        // (posição livre, heading, velocidade vetorial) e a posição sai da
        // integração das forças. O piloto automático pede o volante; quem decide
        // se o carro obedece é a aderência do pneu.
        const dinamicas = dinamicaRef.current
        const posicoes = carros.map((carro) => {
          const progresso = progressosRef.current.get(carro.driverId) ?? 0
          let estado = dinamicas.get(carro.driverId)
          if (!estado) {
            estado = estadoInicial(t, progresso)
            dinamicas.set(carro.driverId, estado)
          }

          // O piloto pede; a física responde.
          const volanteAnterior = volanteRef.current.get(carro.driverId) ?? 0
          const entrada = pilotoAutomatico(
            estado,
            t,
            progresso +
              (Math.hypot(estado.vx, estado.vz) * (performance.now() - (agora - dtSeg * 1000))) /
                1000,
            volanteAnterior,
          )
          volanteRef.current.set(carro.driverId, entrada.volante)
          // 3D-AERO-01: asa e ambiente do circuito entram na conta do downforce.
          // Altitude muda a densidade do ar (México é 17% mais rarefeito que
          // Interlagos), e a asa muda aderência nas curvas ao custo de reta.
          let novo = passoFisica(estado, entrada, t, dtSeg, asaRef.current, ambienteRef.current, 0)

          // 3D-DINAMICA-02 — O CARRO FICAVA NA GRAMA.
          //
          // Antes: eu só recolocava o carro se ele estivesse FORA da pista E
          // quase parado (`velocidade < 3`). Se ele saísse andando, ficava na
          // grama para sempre — foi o que o vídeo mostrou (o carro some da
          // câmera e a tela fica só com o asfalto).
          //
          // Agora há uma ZONA DE RECUPERAÇÃO: saiu mais de 1,5 largura de pista
          // (ou seja, não é só encostar na zebra), o carro volta para o eixo no
          // ponto onde está. O limite de 1,5 dá margem para ele escorregar de
          // verdade sem ser teletransportado a cada toque.
          const distanciaDoEixo = distanciaAoEixo(t, novo.x, novo.z)
          const longeDemais = distanciaDoEixo > t.halfWidth * 1.5
          const perdido = distanciaDoEixo > t.halfWidth * 4
          if (longeDemais) {
            const regresso = recuperarParaPista(t, progresso)
            // se está perdido, zera o momento; se só saiu, mantém o ímpeto
            if (!perdido) {
              regresso.vx = novo.vx * 0.4
              regresso.vz = novo.vz * 0.4
            }
            novo = regresso
          }
          dinamicas.set(carro.driverId, novo)

          // O progresso acompanha a posição FÍSICA (é o que a câmera e o
          // adversário enxergam), não o contrário.
          const rumo = Math.atan2(novo.vx, novo.vz)
          const vel = Math.hypot(novo.vx, novo.vz)
          const deriva = Math.abs(
            Math.atan2(Math.sin(novo.heading - rumo), Math.cos(novo.heading - rumo)),
          )
          const anterior = velocidadeAnteriorRef.current.get(carro.driverId)
          velocidadeAnteriorRef.current.set(carro.driverId, vel)

          return {
            driverId: carro.driverId,
            progresso,
            posicao: { x: novo.x, z: novo.z },
            rumo: novo.heading + Math.PI / 2,
            velocidade: vel,
            roll: Math.max(-0.09, Math.min(0.09, -deriva * Math.sign(novo.omega) * 0.5)),
            pitch: Math.max(
              -0.05,
              Math.min(0.05, -((vel - (anterior ?? vel)) / Math.max(0.001, dtSeg)) * 0.002),
            ),
            freando: entrada.freio > 0.05,
            fracaoDaVolta: (((progresso % t.length) + t.length) % t.length) / t.length,
            voltasAtras: 0,
            fora: carro.status === 'DNF' || carro.status === 'DNS',
            noBox: carro.status === 'PIT',
          }
        })
        cenaRef.current?.atualizar(posicoes)
      }

      setFracaoAnimada(fracao)
      rafRef.current = requestAnimationFrame(passo)
    }
    rafRef.current = requestAnimationFrame(passo)

    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    // `playing` entra aqui: pausar e retomar tem de ligar/desligar o relógio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveDaVolta, playing])

  // 3) alimenta a cena com as posições a cada mudança do estado da corrida
  useEffect(() => {
    if (!track || !cenaRef.current) return

    // 3D-UM-CARRO-01: só os carros que a TELA mostra. O gap continua sendo o do
    // resultado (referência ao líder) — a posição dele na pista não muda por
    // estar sozinho; muda só quantos são desenhados.
    const carros: CarroAoVivo[] = campoVisivel.map((item) => ({
      driverId: item.car.driverId,
      driverShort: item.drv.sigla,
      driverName: item.drv.nome,
      position: item.car.position,
      gapToLeaderS: item.car.gapToLeaderS || 0,
      lapTimeS: item.car.lapTimeS || 0,
      status: item.car.status,
      teamColor: item.res.teamColor,
      isPlayerTeam: item.res.isPlayerTeam,
      teamId: item.res.teamId,
    }))

    // 3D-MOVIMENTO-01: a fração vem do RELÓGIO (animada), não do `currentLap`.
    // Antes: `currentLap - floor(currentLap)` com inteiro = 0 sempre → carro parado.
    const voltasCompletas = Math.max(0, Math.floor(currentLap))
    const progressoLider = progressoDoLider(track, voltasCompletas, fracaoAnimada)

    // 3D-INDEPENDENTES-01: ANCORA no ponto que o resultado manda. O avanço
    // entre uma volta e outra é feito no laço de quadro, carro por carro.
    //
    // PACING-FIX-01 — "um pouco picotando". A âncora era aplicada de UMA VEZ,
    // num quadro só: o avanço por carro é uma estimativa, a âncora é o número
    // do resultado, e a diferença entre os dois aparecia como um pulo a cada
    // volta. Com 22 carros, sempre havia um pulando — a tela piscava.
    //
    // Agora a âncora é gravada em `ancorasRef` e o laço de quadro puxa cada
    // carro para ela SUAVEMENTE (exponencial em ~0,55 s). A posição continua
    // concordando com o resultado homologado, mas nenhum carro salta.
    const ancoras = ancorarPosicoes(
      track,
      carros,
      progressoLider,
      referenceLapTimeS,
      progressosRef.current.size > 0 ? progressosRef.current : undefined,
    )
    ancorasRef.current = ancoras
    // na primeira montagem não há posição anterior: entra direto na âncora
    if (progressosRef.current.size === 0) progressosRef.current = ancoras
    carrosRef.current = carros
    trackRef.current = track
    ultimoQuadroRef.current = performance.now()

    // 3D-FISICA-01: perfil de velocidade por carro. Cada um acelera e freia
    // conforme a CURVATURA REAL da pista, escalado para o tempo de volta dele.
    const perfis = new Map<string, PerfilDaVolta>()
    for (const carro of carros) {
      perfis.set(
        carro.driverId,
        perfilEmCache(
          track,
          carro.lapTimeS > 5 ? carro.lapTimeS : referenceLapTimeS,
          track.pista.id,
        ),
      )
    }
    perfisRef.current = perfis
    velocidadeAnteriorRef.current = new Map()

    // 3D-DINAMICA-02 (26/12/2026) — A FÍSICA PRECISA SER REANCORADA.
    //
    // MEDIDO no vídeo do dono (20:41): o carro desaparece da câmera. A causa:
    // eu ancorava `progressosRef` a cada volta (a verdade homologada) mas o
    // ESTADO FÍSICO (`dinamicaRef`) seguia livre para sempre. A cada volta ele
    // acumulava o erro de integração; depois de 14 voltas estava fora da cena.
    //
    // Correção: ao reancorar o progresso, o estado físico volta para o ponto que
    // o resultado manda — com a velocidade preservada, para não haver tranco.
    // É o equivalente a "o carro está onde o resultado diz; a física só decide
    // o que acontece entre um ponto do resultado e o seguinte".
    const dinamicas = dinamicaRef.current
    for (const carro of carros) {
      const progressoAgora = ancoras.get(carro.driverId) ?? 0
      const anterior = dinamicas.get(carro.driverId)
      const novoInicio = estadoInicial(track, progressoAgora)
      // preserva o momento: a velocidade continua, só a posição é corrigida
      if (anterior) {
        novoInicio.vx = anterior.vx
        novoInicio.vz = anterior.vz
        novoInicio.omega = anterior.omega * 0.5
      }
      dinamicas.set(carro.driverId, novoInicio)
    }

    const posicoes = carros.map((carro) =>
      posicaoDeProgresso(
        track,
        carro,
        ancoras.get(carro.driverId) ?? 0,
        referenceLapTimeS,
        carro.status === 'PIT',
      ),
    )
    cenaRef.current.atualizar(posicoes)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, campoVisivel, currentLap, referenceLapTimeS])

  // 4) câmera e foco
  useEffect(() => {
    cenaRef.current?.setCamera(camera, foco)
  }, [camera, foco])

  const alternarPiloto = () => {
    if (meusPilotos.length < 2) return
    const atual = meusPilotos.findIndex((p) => p.car.driverId === foco)
    const proximo = meusPilotos[(atual + 1) % meusPilotos.length]
    if (proximo) onSelectDriver?.(proximo.car.driverId)
  }

  const pilotoObservado = liveOrder.find((i) => i.car.driverId === foco)

  return (
    <div className="relative h-[320px] w-full overflow-hidden rounded-xl sm:h-[380px]">
      <div ref={containerRef} className="absolute inset-0" />

      {carregandoPista && (
        <div className="absolute inset-0 grid place-items-center bg-black/80 text-white">
          <div className="flex items-center gap-2 text-sm">
            <LoaderCircle className="size-4 animate-spin" />
            Lendo o traçado de {circuito.nome}…
          </div>
        </div>
      )}

      {erro && (
        <div className="absolute inset-0 grid place-items-center bg-black/85 p-4 text-center text-white">
          <div className="max-w-md space-y-1">
            <p className="text-sm font-semibold">O 3D não abriu</p>
            <p className="text-xs text-white/70">{erro}</p>
          </div>
        </div>
      )}

      {/* CONTATO-02: o que quebrou e quem abandonou, na própria tela do 3D.
          Antes a batida acontecia em silêncio — o carro perdia ritmo e o dono
          não tinha como saber por quê. */}
      {avisos.length > 0 && (
        <div className="pointer-events-none absolute left-2 top-2 flex max-w-[70%] flex-col gap-1">
          {avisos.slice(-3).map((a, i) => (
            <div
              key={`${a}-${i}`}
              className="rounded bg-black/75 px-2 py-1 text-[11px] font-medium text-amber-300 shadow"
            >
              {a}
            </div>
          ))}
        </div>
      )}

      {!erro && !carregandoPista && (
        <>
          {/* Câmeras — barra fina no topo, para não tapar a pista */}
          <div className="absolute left-2 top-2 flex flex-wrap items-center gap-1">
            <Camera className="mr-1 size-3.5 text-white/60" />
            {CAMERAS.map((c) => (
              <button
                key={c.modo}
                type="button"
                onClick={() => setCamera(c.modo)}
                className={`rounded px-2 py-0.5 text-[11px] backdrop-blur transition ${
                  camera === c.modo
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-black/50 text-white/80 hover:bg-black/70'
                }`}
              >
                {c.rotulo}
              </button>
            ))}
          </div>

          {/* Troca de piloto (só aparece com dois carros do jogador) */}
          {meusPilotos.length > 1 && (
            <button
              type="button"
              onClick={alternarPiloto}
              className="absolute right-2 top-2 flex items-center gap-1 rounded bg-black/50 px-2 py-1 text-[11px] text-white backdrop-blur hover:bg-black/70"
              title="Alternar entre os meus pilotos"
            >
              <Car className="size-3.5" />
              {pilotoObservado ? pilotoObservado.drv.sigla : '—'}
            </button>
          )}

          {/* Rodapé: quadros por segundo e qual modelo de carro está em uso */}
          <div className="absolute bottom-2 left-2 flex max-w-[92%] flex-wrap items-center gap-2 rounded bg-black/50 px-2 py-0.5 text-[10px] tabular-nums text-white/70 backdrop-blur">
            <span>{fps} quadros/s</span>
            {carregandoCarro && <span className="text-amber-300">carregando carro…</span>}
            {!carregandoCarro && fonteDoCarro && (
              <span className="text-white/45">{fonteDoCarro}</span>
            )}
          </div>
        </>
      )}
    </div>
  )
}

export default Race3DPanel
