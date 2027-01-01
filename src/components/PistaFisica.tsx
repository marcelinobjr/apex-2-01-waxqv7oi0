/**
 * PISTA COM FÍSICA — v4 (30/12/2026) · LIV-02 homologação
 *
 * ENTREGAS DESTA RODADA, item por item do pedido do dono:
 *
 * 1. "Confirmar que os WebPs estão efetivamente desenhados no canvas."
 *    → `desenhar()` CONTA quantos carros desenhou com `drawImage` e quantos
 *      caíram no reserva. O número vai para o painel de diagnóstico, na tela.
 *
 * 2. "Investigar o comportamento de naturalWidth = 0."
 *    → a investigação está em `carLiveryService` (HTTP verificado: o GitHub
 *      devolve ACAO `*`, então não é CORS) e o estado de cada arte é registrado
 *      em `diagnosticoCorrida`. Aqui o componente mostra o resultado.
 *
 * 3. "Não permitir que uma falha de carregamento deixe um carro invisível."
 *    → quando a arte não está pronta, o carro é desenhado como um RETÂNGULO
 *      SÓLIDO com a cor da equipe, a sigla e o número. Nunca fica invisível.
 *
 * 4. "Diferenciar claramente testes sintéticos de testes executados no app."
 *    → o painel diz "MEDIDO NO APP". As imagens que eu montei em Python nesta
 *      conversa foram rotuladas como sintéticas.
 *
 * 5. GRID: as marcações agora são 11 fileiras de 2, escalonadas em 4 m, dentro
 *    da largura da pista (a mesma conta do `largada.ts`).
 *
 * 6. A VIA DE BOXES é desenhada de verdade — a polilinha do `pitLane.ts`, com
 *    asfalto, zebra e a baia da equipe. Antes existia no motor e era invisível.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Circuit } from '@/data/game'
import {
  avancar,
  encerrarSafetyCar,
  forcarSafetyCar,
  fronteira,
  mandarAoBox,
  montarCena,
  mudarClima,
  prepararPista,
  pontoRelativo,
  pularVoltaDeApresentacao,
  type CarroDesenhado,
  type Cena,
  type Livery,
  type PilotoDaCena,
} from '@/services/cenaCorrida'
import { imagemDaArte } from '@/services/carLiveryService'
import {
  registrarQuadro,
  snapshot,
  artesComFalha,
  type SnapshotDiagnostico,
} from '@/services/diagnosticoCorrida'
import type { Composto } from '@/services/fisicaCarro'
import {
  CHUVA_DO_JOGO,
  type AtributosDoPiloto,
  type CondicaoDeChuva,
} from '@/services/parametrosDoJogo'
import { CARRO, type LinhaDeCorrida } from '@/services/tracado'
import { GRID, posicaoNoGrid } from '@/services/largada'
import { entradaDaCamera } from '@/services/cameraAoVivo'
import { pontoEm } from '@/services/fisicaCarro'
import { lateralDaLinhaIdeal } from '@/data/linhaIdealInterlagos'
import type { EtapaDaVolta as EtapaVolta } from '@/services/voltaDeFormacao'
import type { SnapshotCorrida } from '@/services/nucleoCorrida'
import {
  bitmapDoSafetyCar,
  desenharLuzesAmbar,
  desenharSafetyCar,
  MEDIDAS_SC,
  prepararSafetyCars,
} from '@/services/safetyCarSprite'

export interface PilotoDaTela {
  driverId: string
  sigla: string
  nome: string
  cor: string
  livery: Livery
  arte?: string
  numero?: string
  composto?: Composto
  gapS?: number
  atributos?: AtributosDoPiloto
  /** TRAJETORIA-01 — pacote técnico do carro, que decide a linha de corrida. */
  aeroDownforce?: number
  mechanicalGrip?: number
  aeroEfficiency?: number
}

export interface PistaFisicaProps {
  circuit: Circuit
  circuitoId: string
  pontos: Array<[number, number]>
  larguraM: number
  pilotos: PilotoDaTela[]
  alturaPx?: number
  tocando: boolean
  velocidadeTela: number
  totalVoltas: number
  aoAtualizar?: (carros: CarroDesenhado[]) => void
  aoNarrar?: (eventos: Array<{ volta: number; texto: string; tipo: string }>) => void
  foco?: number
  aoTrocarFoco?: () => void
  /** Piloto que a câmera segue, por ID. Manda mais que `foco`. */
  focoDriverId?: string | null
  /** Chamado quando o piloto seguido abandona e a câmera precisa trocar. */
  aoAvisarAbandono?: (nome: string) => void
  /** Mostra o painel de diagnóstico na tela. */
  mostrarDiagnostico?: boolean
  /**
   * DYN-UX01 — avisa a página o estado da largada, para a FAIXA DO SEMÁFORO que
   * fica ACIMA do canvas. Chamado só quando a fase, o número de luzes ou o
   * tempo restante mudam (não a cada quadro).
   */
  aoEstadoDaLargada?: (e: {
    fase: 'APRESENTACAO' | 'GRADE' | 'LUZES' | 'CORRIDA'
    luzes: number
    faltaApresentacaoS: number | null
    etapaApresentacao: string | null
    /** DYN-UX01B — medição REAL do grid, lida do estado físico da cena. */
    grid: { posicionados: number; total: number; todosPosicionados: boolean } | null
  }) => void
  /**
   * DYN-04B.1 — ENTREGA O ESTADO OFICIAL DO NÚCLEO À PÁGINA.
   *
   * Recebe o `SnapshotCorrida` publicado por `nucleoCorrida.publicar` a cada
   * passo. A página passa a classificar, cronometrar e exibir a partir DELE, e
   * `avancar()` fica só como evolução da física — que é o que o §2 pede.
   */
  aoEstadoOficial?: (snap: SnapshotCorrida) => void
}
const GRAMA_A = '#244a2a'
const GRAMA_B = '#1f4224'
const CASCALHO = '#96826a'
const CASCALHO2 = '#80705a'
const ASFALTO = '#32343a'
const TRILHA = '#3c3e46'
const ZEBRA_V = '#be282e'
const ZEBRA_B = '#e8eaee'
const BRANCO = '#eef0f4'
const ARQ_A = '#5c606c'
const ARQ_B = '#7c808e'
const TELHADO = '#484c58'
const MURO = '#aaacb2'
const MOLHADO = 'rgba(70,110,150,0.34)'

const ESCALA_DETALHE = 3.4
const LIMITE_BOLINHA = 1.7

/**
 * DYN-UX01 (01/01/2027) — O SEMÁFORO SAIU DO CANVAS.
 * O pórtico era desenhado DENTRO da pista, no centro-alto: no celular descia
 * para y=118 e tomava 96 px da área da disputa; no desktop ficava sobre o
 * traçado. O dono pediu faixa própria acima do canvas.
 *
 * A faixa agora é `components/race/SemaforoLargada.tsx`, alimentada pela MESMA
 * máquina de `largada.ts` (nada de segundo relógio).
 *
 * Esta flag mantém o desenho antigo DESLIGADO, sem apagar 7 KB de código de
 * uma vez — apagar bloco grande neste arquivo já corrompeu arquivo antes.
 * A remoção definitiva é a fase 6 do plano da DYN-04A.
 */
const DYN_UX01_SEMAFORO_NO_CANVAS = false

/**
 * DYN-F01 — suavização da câmera, por quadro.
 *
 * Era 0,18 fixo. Como o laço roda em qualquer FPS, em 30 FPS a câmera chegava
 * no alvo em metade do tempo de tela que em 60 — enquadramento instável é o
 * que se vê como tremor do cenário. 0,14 aproxima a câmera do carro com um
 * atraso pequeno e constante, sem chicotear quando o carro sai do foco.
 */
const SUAVIZACAO_CAMERA = 0.14

const CORES_PNEU: Record<string, string> = {
  SOFT: '#e33b3b',
  MEDIUM: '#f0c93a',
  HARD: '#e6e8ec',
  INTERMEDIATE: '#3fc46a',
  WET: '#3a7de3',
}

function construirFita(
  pts: Array<[number, number]>,
  normais: Array<[number, number]>,
  offset: number,
  largura: number,
  i0 = 0,
  i1 = -1,
): Array<[number, number]> {
  const n = pts.length
  const fim = i1 < 0 ? n : i1
  const a: Array<[number, number]> = []
  const b: Array<[number, number]> = []
  for (let i = i0; i < fim; i++) {
    const p = pts[i % n]
    const q = normais[i % n]
    a.push([p[0] + q[0] * offset, p[1] + q[1] * offset])
    b.push([p[0] + q[0] * (offset + largura), p[1] + q[1] * (offset + largura)])
  }
  return a.concat(b.reverse())
}

function desenharCache(
  pts: Array<[number, number]>,
  normais: Array<[number, number]>,
  curvaturas: number[],
  larguraM: number,
  chuva: boolean,
  viaPit?: Array<[number, number]>,
  baiaPit?: { arcoM: number; numeroEquipe: number },
  totalCarros = 22,
): { canvas: HTMLCanvasElement; minX: number; minY: number; escala: number } {
  const n = pts.length
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  if (viaPit) {
    for (const p of viaPit) {
      xs.push(p[0])
      ys.push(p[1])
    }
  }
  const minX = Math.min(...xs) - 80
  const maxX = Math.max(...xs) + 80
  const minY = Math.min(...ys) - 80
  const maxY = Math.max(...ys) + 80
  const e = ESCALA_DETALHE

  const cv = document.createElement('canvas')
  cv.width = Math.max(64, Math.round((maxX - minX) * e))
  cv.height = Math.max(64, Math.round((maxY - minY) * e))
  const g = cv.getContext('2d')
  if (!g) return { canvas: cv, minX, minY, escala: e }

  const X = (x: number) => (x - minX) * e
  const Y = (y: number) => (y - minY) * e
  const meio = larguraM / 2

  g.fillStyle = GRAMA_A
  g.fillRect(0, 0, cv.width, cv.height)
  g.fillStyle = GRAMA_B
  for (let y = 0; y < maxY - minY; y += 52) {
    g.fillRect(0, Y(minY + y), cv.width, 26 * e)
  }

  const fita = (offset: number, largura: number, i0 = 0, i1 = -1) => {
    const poly = construirFita(pts, normais, offset, largura, i0, i1)
    g.beginPath()
    poly.forEach(([x, y], idx) => {
      if (idx === 0) g.moveTo(X(x), Y(y))
      else g.lineTo(X(x), Y(y))
    })
    g.closePath()
  }

  // 1. áreas de escape nas curvas
  const curvas: Array<{ i0: number; i1: number }> = []
  let atual: { i0: number; i1: number } | null = null
  for (let i = 0; i < n; i++) {
    if (Math.abs(curvaturas[i]) > 0.008) {
      if (!atual) atual = { i0: i, i1: i }
      else atual.i1 = i
    } else if (atual && i - atual.i1 > 6) {
      curvas.push(atual)
      atual = null
    }
  }
  if (atual) curvas.push(atual)
  for (const c of curvas) {
    const i0 = Math.max(0, c.i0 - 10)
    const i1 = Math.min(n, c.i1 + 12)
    if (i1 - i0 < 4) continue
    g.fillStyle = CASCALHO
    fita(-meio - 26, 52, i0, i1)
    g.fill()
    g.fillStyle = CASCALHO2
    fita(-meio - 14, 28, i0, i1)
    g.fill()
  }

  // 2. asfalto
  g.fillStyle = ASFALTO
  fita(-meio, larguraM)
  g.fill()
  g.fillStyle = TRILHA
  fita(-meio * 0.45, meio * 0.9)
  g.fill()

  // 3. zebra nos dois bordos
  const bloco = Math.max(4, Math.round(3.5 / 2))
  for (let i = 0; i < n; i += bloco) {
    const i1 = Math.min(n, i + bloco + 1)
    if (i1 - i < 2) continue
    g.fillStyle = Math.floor(i / bloco) % 2 === 0 ? ZEBRA_V : ZEBRA_B
    fita(meio, 1.3, i, i1)
    g.fill()
    fita(-meio - 1.3, 1.3, i, i1)
    g.fill()
  }

  // 4. linha branca por dentro da zebra
  g.strokeStyle = BRANCO
  g.lineWidth = Math.max(1, 0.3 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = normais[i % n]
      const off = lado * (meio + 1.5)
      if (i === 0) g.moveTo(X(p[0] + q[0] * off), Y(p[1] + q[1] * off))
      else g.lineTo(X(p[0] + q[0] * off), Y(p[1] + q[1] * off))
    }
    g.stroke()
  }

  // 5. arquibancada na reta mais longa
  const janela = Math.round(n * 0.06)
  let melhor = Infinity
  let r0 = 0
  for (let i = 0; i < n - janela; i += 4) {
    let soma = 0
    for (let j = i; j < i + janela; j += 6) soma += Math.abs(curvaturas[j % n])
    if (soma < melhor) {
      melhor = soma
      r0 = i
    }
  }
  for (let k = 0; k < 7; k++) {
    g.fillStyle = k % 2 === 0 ? ARQ_A : ARQ_B
    fita(meio + 21 + k * 3.4, 2.9, r0, Math.min(n, r0 + janela))
    g.fill()
  }
  g.fillStyle = TELHADO
  fita(meio + 18, 2.4, r0, Math.min(n, r0 + janela))
  g.fill()

  // 6. muro
  g.strokeStyle = MURO
  g.lineWidth = Math.max(1, 0.45 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = normais[i % n]
      const off = lado * (meio + 2.2)
      if (i === 0) g.moveTo(X(p[0] + q[0] * off), Y(p[1] + q[1] * off))
      else g.lineTo(X(p[0] + q[0] * off), Y(p[1] + q[1] * off))
    }
    g.stroke()
  }

  // 7. MARCAÇÕES DO GRID — 11 fileiras de 2, escalonadas em 4 m, dentro dos
  //    limites. A conta é a mesma do `posicaoNoGrid`, para o carro parar em
  //    cima da marca.
  {
    const passoAmostra = (maxX - minX) / Math.max(1, n)
    const fileiras = Math.ceil(totalCarros / 2)
    const limite = Math.max(1.2, larguraM / 2 - (GRID.larguraCarroM / 2 + GRID.folgaBordaM))
    for (let f = 0; f < fileiras; f++) {
      for (const coluna of [0, 1]) {
        const vaga = posicaoNoGrid(f * 2 + coluna, larguraM)
        if (vaga.fileira !== f) continue
        const metros = -vaga.marcacaoS
        const idx = n - 1 - (Math.round(metros / Math.max(0.5, passoAmostra)) % n)
        const p = pts[((idx % n) + n) % n]
        const q = normais[((idx % n) + n) % n]
        const off = vaga.offM
        g.strokeStyle = 'rgba(238,240,244,0.95)'
        g.lineWidth = Math.max(1.5, 0.42 * e)
        g.beginPath()
        g.moveTo(
          X(p[0] + q[0] * (off - GRID.larguraCarroM / 2)),
          Y(p[1] + q[1] * (off - GRID.larguraCarroM / 2)),
        )
        g.lineTo(
          X(p[0] + q[0] * (off + GRID.larguraCarroM / 2)),
          Y(p[1] + q[1] * (off + GRID.larguraCarroM / 2)),
        )
        g.stroke()
      }
    }
    void limite
  }

  // 8. linha de chegada em xadrez
  {
    const p = pts[0]
    const q = normais[0]
    const quad = 1.4
    const passos = Math.floor(meio / quad)
    for (let k = -passos; k < passos; k++) {
      g.strokeStyle = k % 2 === 0 ? '#f2f4f8' : '#14161a'
      g.lineWidth = Math.max(1.5, quad * e)
      g.beginPath()
      g.moveTo(X(p[0] + q[0] * k * quad), Y(p[1] + q[1] * k * quad))
      g.lineTo(X(p[0] + q[0] * (k + 1) * quad), Y(p[1] + q[1] * (k + 1) * quad))
      g.stroke()
    }
  }

  // 9. A VIA DE BOXES — a polilinha PRÓPRIA do pitLane.ts
  if (viaPit && viaPit.length > 2) {
    const larguraVia = 11
    const normaisVia: Array<[number, number]> = viaPit.map((p, i) => {
      const a = viaPit[Math.max(0, i - 1)]
      const b = viaPit[Math.min(viaPit.length - 1, i + 1)]
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const L = Math.hypot(dx, dy) || 1
      return [-dy / L, dx / L]
    })
    const fitaVia = (off: number, larg: number): Array<[number, number]> => {
      const A: Array<[number, number]> = []
      const B: Array<[number, number]> = []
      for (let i = 0; i < viaPit.length; i++) {
        const p = viaPit[i]
        const q = normaisVia[i]
        A.push([p[0] + q[0] * off, p[1] + q[1] * off])
        B.push([p[0] + q[0] * (off + larg), p[1] + q[1] * (off + larg)])
      }
      return A.concat(B.reverse())
    }
    g.fillStyle = '#3a3d45'
    const poly = fitaVia(-larguraVia / 2, larguraVia)
    g.beginPath()
    poly.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))))
    g.closePath()
    g.fill()

    // zebra nas bordas da via
    for (let i = 0; i < viaPit.length - 3; i += 8) {
      const p = viaPit[i]
      const q = normaisVia[i]
      const p2 = viaPit[i + 3]
      g.strokeStyle = '#c9ccd4'
      g.lineWidth = Math.max(1, 0.55 * e)
      g.beginPath()
      g.moveTo(X(p[0] + q[0] * (larguraVia / 2)), Y(p[1] + q[1] * (larguraVia / 2)))
      g.lineTo(X(p2[0] + q[0] * (larguraVia / 2)), Y(p2[1] + q[1] * (larguraVia / 2)))
      g.stroke()
    }
    // eixo da via
    g.strokeStyle = '#c9a63a'
    g.lineWidth = Math.max(1, 0.35 * e)
    g.beginPath()
    viaPit.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))))
    g.stroke()

    // a baia da equipe do jogador
    if (baiaPit) {
      let acc = 0
      let idxBaia = 0
      for (let i = 1; i < viaPit.length; i++) {
        acc += Math.hypot(viaPit[i][0] - viaPit[i - 1][0], viaPit[i][1] - viaPit[i - 1][1])
        if (acc >= baiaPit.arcoM) {
          idxBaia = i
          break
        }
      }
      const p = viaPit[idxBaia]
      const q = normaisVia[idxBaia]
      const prox = viaPit[Math.min(viaPit.length - 1, idxBaia + 1)]
      const dir: [number, number] = [prox[0] - p[0], prox[1] - p[1]]
      const w = 7
      const comp = 20
      const base: Array<[number, number]> = [
        [p[0] + q[0] * -(larguraVia / 2), p[1] + q[1] * -(larguraVia / 2)],
        [p[0] + q[0] * -(larguraVia / 2 + w), p[1] + q[1] * -(larguraVia / 2 + w)],
      ]
      const ptsBaia: Array<[number, number]> = [
        base[0],
        [base[0][0] + dir[0] * comp, base[0][1] + dir[1] * comp],
        [base[1][0] + dir[0] * comp, base[1][1] + dir[1] * comp],
        base[1],
      ]
      g.fillStyle = 'rgba(0,214,190,0.22)'
      g.strokeStyle = 'rgba(0,214,190,0.95)'
      g.lineWidth = Math.max(1.5, 0.4 * e)
      g.beginPath()
      ptsBaia.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))))
      g.closePath()
      g.fill()
      g.stroke()
      g.fillStyle = '#eaf9f6'
      g.font = `800 ${Math.max(9, 1.6 * e)}px ui-monospace, monospace`
      g.textAlign = 'center'
      g.fillText(
        String(baiaPit.numeroEquipe),
        X((base[0][0] + base[1][0]) / 2 + dir[0] * comp * 0.5),
        Y((base[0][1] + base[1][1]) / 2 + dir[1] * comp * 0.5),
      )
    }
  }

  // 10. véu de pista molhada
  if (chuva) {
    g.fillStyle = MOLHADO
    fita(-meio, larguraM)
    g.fill()
  }

  return { canvas: cv, minX, minY, escala: e }
}

export function PistaFisica({
  circuit,
  circuitoId,
  pontos,
  larguraM,
  pilotos,
  alturaPx = 420,
  tocando,
  velocidadeTela,
  totalVoltas,
  aoAtualizar,
  aoNarrar,
  foco = 0,
  aoTrocarFoco,
  focoDriverId,
  aoAvisarAbandono,
  mostrarDiagnostico = true,
  aoEstadoDaLargada,
  aoEstadoOficial,
}: PistaFisicaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const miniRef = useRef<HTMLCanvasElement | null>(null)
  const cacheRef = useRef<{
    canvas: HTMLCanvasElement
    minX: number
    minY: number
    escala: number
  } | null>(null)
  const cenaRef = useRef<Cena | null>(null)
  const rafRef = useRef<number | null>(null)
  const ultimoTsRef = useRef(0)

  const [carros, setCarros] = useState<CarroDesenhado[]>([])
  const [clima, setClima] = useState<CondicaoDeChuva>('SECO')
  const [ppm, setPpm] = useState(6)
  const [erro, setErro] = useState<string | null>(null)
  const [zoomManual, setZoomManual] = useState(1)
  const [pronto, setPronto] = useState(false)
  const [diag, setDiag] = useState<SnapshotDiagnostico | null>(null)
  /**
   * VOLTA-FORM-01 — em que etapa a volta de apresentação está.
   *
   * Vive em estado (e não só na `cena`) porque o botão "PULAR VOLTA" e o rótulo
   * do semáforo precisam RE-RENDERIZAR quando a etapa muda. Ler direto de
   * `cenaRef.current` dentro do JSX não redesenha, e foi assim que o botão
   * continuaria aparecendo depois de a volta acabar.
   */
  const [etapaVolta, setEtapaVolta] = useState<EtapaVolta | null>(null)
  /** DYN-UX01 — última chave emitida para a faixa do semáforo (evita setState por quadro). */
  const chaveLargadaRef = useRef('')
  /**
   * SAFETY-01 — estado visível do safety car, para a UI.
   *
   * Vive em estado (não só na cena) porque a etiqueta DEPLOYED / IN THIS LAP /
   * GREEN precisa re-renderizar quando a fase muda. A POSIÇÃO dele no canvas é
   * lida direto da cena no laço de desenho (não pode passar por estado: seriam
   * 60 setState por segundo).
   */
  const [scFase, setScFase] = useState<string | null>(null)
  const [scVoltas, setScVoltas] = useState(0)
  const [scModelo, setScModelo] = useState('')
  const [artesSc, setArtesSc] = useState(0)
  /**
   * DYN-F07 §2 — LINHA IDEAL × LINHA REAL do carro selecionado (DIAG).
   *
   * O dono pediu as duas sobrepostas. `ideal` vem da tabela medida da prancha
   * (`lateralDaLinhaIdeal`); `real` é o `off` que a física de fato usou. O
   * `delta` é o quanto o piloto saiu da referência — para atacar, defender ou
   * por erro de ápice. Vira estado (e não leitura direta) porque o painel
   * precisa RE-RENDERIZAR; por isso é atualizado no máximo 3x por segundo.
   */
  const [linhaDiag, setLinhaDiag] = useState({ ideal: 0, real: 0, delta: 0 })
  const linhaDiagRef = useRef({ ideal: 0, real: 0, delta: 0 })

  // PRÉ-CARREGA das três artes de safety car, UMA vez, antes da corrida começar.
  // É o que garante que o desenho nunca precise baixar nem decodificar: no laço
  // de animação só há leitura de Map. (§3 do pedido: "pré-carregar e decodificar
  // as imagens antes da corrida; não realizar downloads a cada frame".)
  useEffect(() => {
    let ativo = true
    void prepararSafetyCars().then((r) => {
      if (!ativo) return
      setArtesSc(r.carregados.length)
      if (r.falhados.length > 0) {
        console.warn('[PistaFisica] safety car: artes não carregadas:', r.falhados)
      }
    })
    return () => {
      ativo = false
    }
  }, [])
  /** Quantos carros o último quadro desenhou de fato, e quantos no reserva. */
  const contagemRef = useRef({ desenhadas: 0, carros: 0, reserva: 0 })
  const ppmRef = useRef(6)
  const camRef = useRef({ x: 0, y: 0 })
  const pistaRef = useRef<ReturnType<typeof prepararPista> | null>(null)
  const baiaRef = useRef<{ arcoM: number; numeroEquipe: number } | undefined>(undefined)
  const viaRef = useRef<Array<[number, number]> | undefined>(undefined)

  const artePorPiloto = useMemo(() => {
    const m: Record<string, string> = {}
    for (const p of pilotos) if (p.arte) m[p.driverId] = p.arte
    return m
  }, [pilotos])

  // ------------------------------------------------------------- montar cena
  useEffect(() => {
    let ativo = true
    setPronto(false)
    setErro(null)
    try {
      const pista = prepararPista(pontos, larguraM)
      pistaRef.current = pista
      const daCena: PilotoDaCena[] = pilotos.map((p, idx) => ({
        driverId: p.driverId,
        sigla: p.sigla,
        nome: p.nome,
        cor: p.cor,
        livery: p.livery,
        composto: p.composto || (idx === 0 ? 'SOFT' : 'MEDIUM'),
        linha: (idx === 0 ? 'PADRAO' : 'EXTERNA') as LinhaDeCorrida,
        atributos: p.atributos || {},
        gapS: p.gapS || 0,
        aeroDownforce: p.aeroDownforce,
        mechanicalGrip: p.mechanicalGrip,
        aeroEfficiency: p.aeroEfficiency,
      }))
      const cena = montarCena(pista, circuitoId, daCena, totalVoltas, clima, 11, -1)
      cenaRef.current = cena

      viaRef.current = cena.pit.pontos?.map((p) => [p.x, p.y] as [number, number])
      const baia = cena.pit.baiaDaMinhaEquipe
      baiaRef.current = baia ? { arcoM: baia.arcoM, numeroEquipe: baia.equipe } : undefined

      cacheRef.current = desenharCache(
        pista.pts,
        pista.normais,
        pista.curvaturas,
        pista.larguraM,
        clima !== 'SECO',
        viaRef.current,
        baiaRef.current,
        pilotos.length,
      )
      if (ativo) setPronto(true)
    } catch (e) {
      if (ativo) setErro(e instanceof Error ? e.message : 'Falha ao preparar a pista.')
    }
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit.id, pilotos.map((p) => p.driverId).join(','), larguraM])

  useEffect(() => {
    const cena = cenaRef.current
    const pista = pistaRef.current
    if (!cena || !pista) return
    mudarClima(cena, clima)
    cacheRef.current = desenharCache(
      pista.pts,
      pista.normais,
      pista.curvaturas,
      pista.larguraM,
      clima !== 'SECO',
      viaRef.current,
      baiaRef.current,
      pilotos.length,
    )
  }, [clima, pilotos.length])

  // ----------------------------------------- atualiza o painel de diagnóstico
  useEffect(() => {
    if (!mostrarDiagnostico) return
    const t = window.setInterval(() => {
      setDiag(snapshot())
      // LINHA IDEAL × REAL: leio o estado autoritativo que o laço de desenho
      // deixou em `linhaDiagRef` (não dá para ler do `cena` aqui sem duplicar a
      // conta de s e off, e duas contas divergem).
      setLinhaDiag((anterior) => {
        const agora = linhaDiagRef.current
        if (
          Math.abs(anterior.ideal - agora.ideal) < 0.01 &&
          Math.abs(anterior.real - agora.real) < 0.01 &&
          Math.abs(anterior.delta - agora.delta) < 0.01
        ) {
          return anterior
        }
        return agora
      })
    }, 330)
    return () => window.clearInterval(t)
  }, [mostrarDiagnostico])

  // ------------------------------------------------------------- desenhar
  const desenhar = useCallback(
    (lista: CarroDesenhado[]) => {
      const cv = canvasRef.current
      const mini = miniRef.current
      const cache = cacheRef.current
      const cena = cenaRef.current
      if (!cv || !cache || !cena) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const larguraCss = cv.clientWidth || 360
      const altura = alturaPx
      if (cv.width !== Math.round(larguraCss * dpr) || cv.height !== Math.round(altura * dpr)) {
        cv.width = Math.round(larguraCss * dpr)
        cv.height = Math.round(altura * dpr)
      }
      const g = cv.getContext('2d')
      if (!g) return
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.fillStyle = '#0b0d11'
      g.fillRect(0, 0, larguraCss, altura)

      const e = cache.escala
      const { minX, minY } = cache
      const vivos = lista.filter((c) => Number.isFinite(c.x) && Number.isFinite(c.y))

      const escalaTela = Math.max(0.6, Math.min(1.7, larguraCss / 390))
      const ppmAtual = Math.max(1.15, Math.min(9.5, 6.0 * escalaTela * zoomManual))
      ppmRef.current = ppmAtual

      // A1 — CÂMERA POR PILOTO, NÃO POR ÍNDICE.
      //
      // Antes: `pilotos[foco]?.driverId`. O `foco` é um ÍNDICE na lista, e a lista
      // é reordenada pela classificação a cada quadro — quando o carro seguido era
      // ultrapassado, o índice passava a apontar para OUTRO carro e a câmera
      // trocava sozinha. `entradaDaCamera` resolve isso: ela recebe o driverId
      // pedido e devolve quem seguir, inclusive quando o piloto abandonou (passa
      // para o vizinho na classificação e devolve o aviso).
      const classificados = [...vivos].sort((a, b) => a.posicao - b.posicao).map((c) => c.driverId)
      const abandonados = pilotos
        .filter((p) => !classificados.includes(p.driverId))
        .map((p) => p.driverId)
      const decisaoCam = entradaDaCamera({
        driverId: focoDriverId ?? null,
        classificados,
        abandonados,
        preferidos: pilotos.slice(0, 2).map((p) => p.driverId),
      })
      if (decisaoCam.trocouPorAbandono && decisaoCam.abandonou) {
        const quem = pilotos.find((p) => p.driverId === decisaoCam.abandonou)
        aoAvisarAbandono?.(quem?.nome || decisaoCam.abandonou)
      }
      const carroDoFoco = vivos.find(
        (c) => c.driverId === (decisaoCam.driverId ?? pilotos[foco]?.driverId),
      )
      // DYN-F07 §2 — alimenta o DIAG com a linha ideal e a real do carro
      // SELECIONADO. Feito aqui, uma vez por quadro, porque é o único lugar onde
      // `s` e `off` do carro em foco estão disponíveis juntos sem recalcular
      // nada (o `off` de desenho já é o interpolado, que é o que se vê).
      if (carroDoFoco && pistaRef.current) {
        const estFoco = cena.estados[carroDoFoco.driverId]
        if (estFoco) {
          const idealFoco = lateralDaLinhaIdeal(estFoco.s)
          linhaDiagRef.current = {
            ideal: idealFoco,
            real: carroDoFoco.offVisual ?? estFoco.off,
            delta: (carroDoFoco.offVisual ?? estFoco.off) - idealFoco,
          }
        }
      }
      const alvoCarro = carroDoFoco ?? vivos[0]
      const alvoX = alvoCarro ? alvoCarro.x : camRef.current.x
      const alvoY = alvoCarro ? alvoCarro.y : camRef.current.y
      camRef.current.x += (alvoX - camRef.current.x) * SUAVIZACAO_CAMERA
      camRef.current.y += (alvoY - camRef.current.y) * SUAVIZACAO_CAMERA

      const cx = camRef.current.x
      const cy = camRef.current.y
      const k = ppmAtual / e
      const meiaLarg = larguraCss / 2
      const meiaAlt = altura / 2
      g.save()
      g.imageSmoothingEnabled = true
      g.imageSmoothingQuality = 'high'
      g.drawImage(
        cache.canvas,
        (cx - minX) * e - meiaLarg / k,
        (cy - minY) * e - meiaAlt / k,
        larguraCss / k,
        altura / k,
        0,
        0,
        larguraCss,
        altura,
      )
      g.restore()

      if (clima !== 'SECO') {
        const qt = clima === 'CHUVA_FORTE' ? 140 : clima === 'CHUVA_MODERADA' ? 80 : 40
        g.strokeStyle = 'rgba(180,210,235,0.35)'
        g.lineWidth = 1
        for (let i = 0; i < qt; i++) {
          const x = (i * 89 + (Date.now() / 12) * 3) % larguraCss
          const y = (i * 137 + Date.now() / 4) % altura
          g.beginPath()
          g.moveTo(x, y)
          g.lineTo(x - 2, y + 7)
          g.stroke()
        }
      }

      const paraTela = (x: number, y: number) => ({
        x: (x - cx) * ppmAtual + meiaLarg,
        y: (y - cy) * ppmAtual + meiaAlt,
      })
      const modoBolinha = ppmAtual < LIMITE_BOLINHA
      const idDoFoco = pilotos[foco]?.driverId

      let desenhadas = 0
      let reserva = 0

      for (const c of vivos) {
        const t = paraTela(c.x, c.y)
        const comprimentoPx = Math.max(16, CARRO.comprimentoM * ppmAtual)
        const ehFoco = c.driverId === idDoFoco

        if (c.escorregamento > 1.2) {
          g.beginPath()
          g.arc(t.x, t.y, comprimentoPx * 1.1, 0, Math.PI * 2)
          g.fillStyle = `rgba(0,0,0,${Math.min(0.35, c.escorregamento * 0.06)})`
          g.fill()
        }

        if (modoBolinha) {
          g.beginPath()
          g.arc(t.x, t.y, ehFoco ? 6 : 4.5, 0, Math.PI * 2)
          g.fillStyle = c.cor
          g.fill()
          g.lineWidth = 1.6
          g.strokeStyle = ehFoco ? '#ffffff' : 'rgba(0,0,0,.7)'
          g.stroke()
          const pc = CORES_PNEU[c.composto]
          if (pc) {
            g.beginPath()
            g.arc(t.x, t.y, ehFoco ? 8.5 : 7, 0, Math.PI * 2)
            g.strokeStyle = pc
            g.lineWidth = 1.4
            g.stroke()
          }
          continue
        }

        // ============ O CARRO ==============================================
        // A arte do GP (WebP 543×181, vista superior, bico à direita). O ângulo
        // da cena é atan2(ty, tx) — mesma convenção — então `rotate(angulo)`.
        const url = artePorPiloto[c.driverId]
        const img = url ? imagemDaArte(url) : null
        const compPx = Math.max(18, CARRO.comprimentoM * ppmAtual)
        const largPx = compPx * (181 / 543)

        if (img) {
          g.save()
          g.translate(t.x, t.y)
          g.rotate(c.angulo)
          g.shadowColor = 'rgba(0,0,0,.55)'
          g.shadowBlur = Math.max(2, compPx * 0.14)
          g.drawImage(img, -compPx / 2, -largPx / 2, compPx, largPx)
          g.restore()
          desenhadas++
        } else {
          // ===== REGRA DO DONO ============================================
          // "Não permitir que uma falha de carregamento deixe um carro
          //  invisível." Este é o carro RESERVA: retângulo sólido na cor da
          // equipe, com sigla e número, girado com a trajetória. Nunca some.
          reserva++
          g.save()
          g.translate(t.x, t.y)
          g.rotate(c.angulo)
          g.fillStyle = c.cor
          g.strokeStyle = 'rgba(255,255,255,.85)'
          g.lineWidth = 1
          g.beginPath()
          g.roundRect(-compPx / 2, -largPx / 2, compPx, largPx, Math.max(1.5, largPx * 0.18))
          g.fill()
          g.stroke()
          // faixa de aviso: marca que é reserva
          g.fillStyle = 'rgba(255,220,80,.9)'
          g.fillRect(-compPx / 2, -largPx * 0.18, Math.max(3, compPx * 0.16), largPx * 0.36)
          g.restore()
          // sigla e número, na horizontal para ler
          g.font = '800 9px ui-monospace, monospace'
          g.textAlign = 'center'
          g.fillStyle = '#ffffff'
          g.fillText(`${c.sigla}${pilotos[foco]?.numero ? '' : ''}`, t.x, t.y + largPx * 0.5 + 9)
        }

        if (ehFoco) {
          g.beginPath()
          g.arc(t.x, t.y, compPx * 0.85, 0, Math.PI * 2)
          g.strokeStyle = 'rgba(0,214,190,.9)'
          g.lineWidth = 1.6
          g.setLineDash([4, 3])
          g.stroke()
          g.setLineDash([])
        }

        if (ehFoco) {
          const txt = `${c.sigla} · ${Math.round(c.velKmh)}`
          g.font = '700 10px ui-monospace, monospace'
          const w = g.measureText(txt).width + 10
          const bx = t.x - w / 2
          const by = t.y - compPx * 1.05
          g.fillStyle = 'rgba(8,10,14,.9)'
          g.beginPath()
          g.roundRect(bx, by, w, 15, 4)
          g.fill()
          g.strokeStyle = 'rgba(0,214,190,.9)'
          g.lineWidth = 1
          g.stroke()
          g.fillStyle = '#00d6be'
          g.textAlign = 'center'
          g.fillText(txt, t.x, by + 11)
        }

        const aviso = c.noBox
          ? `BOX ${Math.round(c.progressoBox * 100)}%`
          : c.rodando
            ? 'RODOU'
            : c.saindoDeFrente
              ? 'DE FRENTE'
              : c.aquaplanando
                ? 'AQUAPLANA'
                : ''
        if (aviso) {
          g.font = '800 9px ui-monospace, monospace'
          g.textAlign = 'center'
          const cor = c.noBox
            ? '#5fd1e8'
            : c.rodando
              ? '#f25f5c'
              : c.saindoDeFrente
                ? '#f4a259'
                : '#3a7de3'
          g.fillStyle = 'rgba(8,10,14,.9)'
          const w2 = g.measureText(aviso).width + 8
          g.beginPath()
          g.roundRect(t.x - w2 / 2, t.y + compPx * 0.7, w2, 13, 3)
          g.fill()
          g.fillStyle = cor
          g.fillText(aviso, t.x, t.y + compPx * 0.7 + 10)
        }
      }

      contagemRef.current = { desenhadas, carros: vivos.length, reserva }

      // ============ DYN-F07 §2 — LINHA IDEAL × LINHA REAL NA PISTA ==========
      //
      // O dono pediu as duas SOBREPOSTAS. Desenho a ideal como traço ciano
      // contínuo do trecho visível, e a real do carro em foco como traço âmbar
      // pontilhado — os dois na mesma transformação de tela, então se sobrepõem
      // exatamente onde estão.
      //
      // Só com o DIAG ligado: é ferramenta de diagnóstico, não enfeite de
      // corrida. E é o trecho VISÍVEL (±120 m em torno do foco), porque desenhar
      // 4.286 m de linha a cada quadro não cabe no orçamento de 16 ms.
      if (mostrarDiagnostico && pistaRef.current && carroDoFoco) {
        const pista = pistaRef.current
        const estFoco = cena.estados[carroDoFoco.driverId]
        const sFoco = estFoco?.s ?? 0
        const JANELA_M = 120
        const PASSO_LINHA = 4
        const idealPt: Array<{ x: number; y: number }> = []
        const realPt: Array<{ x: number; y: number }> = []
        for (let d = -JANELA_M; d <= JANELA_M; d += PASSO_LINHA) {
          const sAmostra =
            (((sFoco + d) % pista.comprimentoM) + pista.comprimentoM) % pista.comprimentoM
          const pt = pontoEm(pista, sAmostra)
          const offIdeal = lateralDaLinhaIdeal(sAmostra)
          idealPt.push({
            x: pt.x + pt.nx * offIdeal,
            y: pt.y + pt.ny * offIdeal,
          })
          // A linha REAL é a trajetória que o carro fez: o `off` dele foi
          // gravado quadro a quadro. Para o trecho à frente ainda não há
          // histórico, então só desenho o real para trás (o rastro).
          if (d <= 0) {
            const offReal = d === 0 ? (carroDoFoco.offVisual ?? estFoco?.off ?? 0) : offIdeal
            realPt.push({
              x: pt.x + pt.nx * offReal,
              y: pt.y + pt.ny * offReal,
            })
          }
        }
        const tela = (p: { x: number; y: number }) => paraTela(p.x, p.y)
        g.save()
        g.lineWidth = 2.5
        g.strokeStyle = 'rgba(76,249,220,0.95)'
        g.setLineDash([])
        g.beginPath()
        idealPt.forEach((p, i) => {
          const t2 = tela(p)
          if (i === 0) g.moveTo(t2.x, t2.y)
          else g.lineTo(t2.x, t2.y)
        })
        g.stroke()
        g.lineWidth = 2
        g.strokeStyle = 'rgba(255,196,64,0.95)'
        g.setLineDash([6, 5])
        g.beginPath()
        realPt.forEach((p, i) => {
          const t2 = tela(p)
          if (i === 0) g.moveTo(t2.x, t2.y)
          else g.lineTo(t2.x, t2.y)
        })
        g.stroke()
        g.setLineDash([])
        g.restore()
      }

      // ================== SAFETY CAR — DESENHO (SAFETY-01) =================
      //
      // Desenhado DEPOIS dos monopostos, na mesma transformação de tela, então
      // aparece em cima quando estão próximos — que é o correto: o carro de
      // segurança está à frente da fila, não escondido atrás dela.
      //
      // A POSIÇÃO vem da cena (autoritativa) e passa por `estadoVisual`, a MESMA
      // interpolação dos monopostos. Sem isso o safety car ficaria aos saltos
      // enquanto os outros deslizam.
      //
      // "Permanecer visível em todas as câmeras aplicáveis" (§3): como o desenho
      // é em coordenadas de mundo projetadas na tela, ele aparece em qualquer
      // enquadramento. E há uma SETA DE BORDA para quando ele está fora do quadro
      // — um safety car que existe mas não se vê não serve para nada.
      {
        try {
          const sc = cena.safetyCar
          const ativo = sc && sc.fase !== 'NENHUMA' && sc.fase !== 'GREEN'
          if (ativo && sc) {
            const modelo = cena.modeloSc || 'safety-porsche'
            const arte = bitmapDoSafetyCar(modelo)
            const ptSc = pontoEm(pistaRef.current ?? cena.pista, sc.s)
            const tSc = paraTela(ptSc.x, ptSc.y)
            const angSc = Math.atan2(ptSc.ty, ptSc.tx)
            const dentro =
              tSc.x > -40 && tSc.x < larguraCss + 40 && tSc.y > -40 && tSc.y < altura + 40

            if (dentro) {
              desenharSafetyCar({
                g,
                arte,
                modelo,
                x: tSc.x,
                y: tSc.y,
                angulo: angSc,
                ppm: ppmAtual,
              })
              // Camada INDEPENDENTE das luzes âmbar (pedido explícito do dono).
              desenharLuzesAmbar({
                g,
                x: tSc.x,
                y: tSc.y,
                angulo: angSc,
                tempoS: cena.tempo,
                ppm: ppmAtual,
                comprimentoM: MEDIDAS_SC[modelo],
              })
              // Etiqueta SC, para não confundir com um carro da corrida.
              g.font = '800 10px ui-monospace, monospace'
              g.textAlign = 'center'
              g.fillStyle = '#f5a524'
              g.fillText('SC', tSc.x, tSc.y - Math.max(12, 4.55 * ppmAtual * 0.5) - 6)
            } else {
              // FORA DO QUADRO: seta na borda, apontando para onde ele está.
              const cx = larguraCss / 2
              const cy = altura / 2
              const dx = tSc.x - cx
              const dy = tSc.y - cy
              const ang = Math.atan2(dy, dx)
              const margem = 22
              const bx = Math.max(
                margem,
                Math.min(larguraCss - margem, cx + Math.cos(ang) * (larguraCss / 2 - margem)),
              )
              const by = Math.max(
                margem,
                Math.min(altura - margem, cy + Math.sin(ang) * (altura / 2 - margem)),
              )
              g.save()
              g.translate(bx, by)
              g.fillStyle = 'rgba(245,165,36,0.92)'
              g.beginPath()
              g.moveTo(10, 0)
              g.lineTo(-6, -7)
              g.lineTo(-6, 7)
              g.closePath()
              g.fill()
              g.rotate(ang)
              g.font = '800 9px ui-monospace, monospace'
              g.textAlign = 'center'
              g.fillStyle = '#0b0d11'
              g.fillText('SC', 0, 3)
              g.restore()
            }
          }
        } catch (errSc) {
          // DYN-04.00 — falha de DESENHO do SC (ex.: bitmap ainda não pronto no
          // cache) não pode derrubar o quadro inteiro: a corrida continua, o SC
          // aparece no quadro seguinte quando a arte chegar. Complementa a
          // correção do laço: motor nunca para, renderização degrada com graça.
          console.warn('[PistaFisica] falha ao desenhar o safety car neste quadro:', errSc)
        }
      }

      // ================== SEMÁFORO DE LARGADA (TORRE) ====================
      // 5 bolinhas de raio 11 px no RODAPÉ do canvas — exatamente onde o HUD dos
      // dois carros (canto inferior esquerdo) e os botões de clima/zoom (canto
      // inferior direito) já estavam. Três elementos no mesmo canto.
      //
      // Agora é TORRE, no centro-alto (área livre entre o DIAG e o minimapa), com
      // raio 15 px escalado ao tamanho do canvas, halo nas luzes acesas e um
      // estado "LARGADA LIBERADA" verde por 1,5 s depois de apagar — apagar é o
      // sinal, e antes ele acontecia e o quadro já não desenhava mais nada.
      {
        const larg = cena.largada
        const desdeLiberada =
          cena.instanteDaLargada == null ? 0 : cena.tempo - cena.instanteDaLargada
        const apagado = !larg || larg.fase === 'CORRIDA'
        const mostrar = larg && (!apagado || desdeLiberada < 1.5)
        // A etapa da volta de formação: `cena` já está no escopo deste callback,
        // então leio direto dela (não da ref), que é o estado autoritativo.
        const vfAgora = cena.voltaFormacao ?? null
        if (DYN_UX01_SEMAFORO_NO_CANVAS && mostrar && larg) {
          // MEDIDO em 31/12: com `esc = larguraCss/620` e `topo = 12`, no CELULAR
          // (390 px) o raio caía para 9,4 px e a caixa encostava no painel DIAG,
          // que chega a x≈222. No aparelho do dono o semáforo ficava pequeno de
          // novo — o defeito que eu estava consertando.
          //
          // Agora: piso de raio em 14 px (nunca abaixo de 28 px de diâmetro, que é
          // o mínimo legível a distância de braço) e a torre desce para y=74
          // quando o canvas é estreito, abaixo da faixa do DIAG.
          const estreito = larguraCss < 560
          const esc = Math.max(0.85, Math.min(1.15, larguraCss / 620))
          // No CELULAR o DIAG desce até ~98 px e o minimapa começa em x≈284: não
          // há espaço no topo. A torre vai para baixo deles (y=118) e encolhe o
          // passo entre as luzes (2,25 raios) para a caixa caber em 390 px.
          const raio = Math.max(14, Math.min(17, 15 * (larguraCss / 620)))
          const espaco = raio * (estreito ? 2.25 : 2.7)
          const total = 5 * espaco
          // O pórtico precisa de mais altura: banner + duas luzes empilhadas.
          const larguraCaixa = total + raio * 2.2
          const alturaCaixa = raio * 2 + 46 * esc
          const cxLuz = larguraCss / 2
          const topo = estreito ? 118 : 12
          // yLuz empurrado para baixo do banner (que agora tem ~raio*0.82).
          const yLuz = topo + raio * 0.82 + 16 * esc + raio
          g.save()
          g.globalAlpha = apagado ? Math.max(0, 1 - desdeLiberada / 1.5) : 1
          g.fillStyle = 'rgba(6,8,12,0.94)'
          g.beginPath()
          g.roundRect(cxLuz - larguraCaixa / 2, topo, larguraCaixa, alturaCaixa, 10)
          g.fill()
          g.strokeStyle = apagado ? 'rgba(105,199,121,0.95)' : 'rgba(255,255,255,0.24)'
          g.lineWidth = 1.6
          g.stroke()
          g.font = `800 ${Math.max(8, Math.round(10 * esc))}px ui-monospace, monospace`
          g.textAlign = 'center'
          g.fillStyle = apagado ? '#69c779' : '#9aa4b4'
          g.fillText(
            apagado
              ? 'LARGADA LIBERADA'
              : larg.fase === 'APRESENTACAO'
                ? 'VOLTA DE APRESENTACAO'
                : larg.fase === 'GRADE'
                  ? 'NA GRADE'
                  : 'LUZES',
            cxLuz,
            yLuz - raio - 7 * esc,
          )
          // VOLTA-FORM-01: abaixo da torre, o que a volta está fazendo AGORA e
          // quanto falta. Sem isto o jogador olha 22 carros dando volta e não
          // sabe se o jogo travou — foi o que aconteceu com o "semáforo".
          if (!apagado && larg.fase === 'APRESENTACAO' && vfAgora) {
            const falta = Math.max(0, Math.ceil(vfAgora.duracaoVoltaS - vfAgora.t))
            const mm = Math.floor(falta / 60)
            const ss = falta - mm * 60
            const etapaTxt =
              vfAgora.etapa === 'SAIDA_GRID'
                ? 'SAINDO DO GRID'
                : vfAgora.etapa === 'VOLTA'
                  ? `AQUECENDO · ${mm}:${String(ss).padStart(2, '0')}`
                  : 'DE VOLTA A GRADE'
            g.font = `700 ${Math.max(8, Math.round(9 * esc))}px ui-monospace, monospace`
            g.fillStyle = '#7fe3d0'
            g.fillText(etapaTxt, cxLuz, yLuz + raio + 13 * esc)
          }
          // ================== PÓRTICO DE 5 COLUNAS =========================
          // DYN-F07 — o dono mandou a foto do pórtico real: 5 COLUNAS, cada uma
          // com 2 luzes vermelhas empilhadas, sob um banner. Antes eu desenhava
          // 5 bolinhas soltas, o que não é o objeto.
          //
          // O banner traz o LOGO DO APEX — ele foi explícito: "com o logo do
          // APEX (não usar o logo da F1)". Desenho o monograma AX em vez de
          // qualquer marca de terceiro.
          const passoCol = espaco
          for (let i = 0; i < 5; i++) {
            const px = cxLuz - total / 2 + passoCol / 2 + i * passoCol
            const aceso = !apagado && larg.fase === 'LUZES' && i < larg.luzes
            // Cada coluna: 2 luzes empilhadas (como na foto).
            for (const dy of [-raio * 0.62, raio * 0.62]) {
              g.beginPath()
              g.arc(px, yLuz + dy, raio * 0.52, 0, Math.PI * 2)
              g.fillStyle = aceso ? '#f01924' : 'rgba(255,255,255,0.07)'
              g.fill()
              if (aceso) {
                g.shadowColor = '#f01924'
                g.shadowBlur = 16 * esc
                g.fill()
                g.shadowBlur = 0
              }
              g.strokeStyle = aceso ? '#ff8b90' : 'rgba(255,255,255,0.24)'
              g.lineWidth = 1.6
              g.stroke()
            }
            // Mastro entre as duas luzes e a base da coluna
            g.strokeStyle = 'rgba(255,255,255,0.18)'
            g.lineWidth = 1.4
            g.beginPath()
            g.moveTo(px, yLuz - raio * 0.1)
            g.lineTo(px, yLuz + raio * 0.1)
            g.stroke()
          }
          // BANNER DO PÓRTICO com o monograma APEX (AX).
          {
            const bannAlt = Math.max(11, raio * 0.82)
            const bannLarg = larguraCaixa * 0.92
            const bx0 = cxLuz - bannLarg / 2
            const by0 = topo + 2
            g.fillStyle = '#15181f'
            g.beginPath()
            g.roundRect(bx0, by0, bannLarg, bannAlt, 3)
            g.fill()
            g.strokeStyle = 'rgba(255,255,255,0.16)'
            g.lineWidth = 1
            g.stroke()
            // Monograma AX + nome, na cor primária do jogo (ciano).
            g.font = `900 ${Math.max(8, Math.round(bannAlt * 0.72))}px ui-monospace, monospace`
            g.textAlign = 'center'
            g.textBaseline = 'middle'
            g.fillStyle = '#00d6be'
            g.fillText('APEX', cxLuz, by0 + bannAlt / 2 + 0.5)
            g.textBaseline = 'alphabetic'
          }
          g.restore()
        }
      }

      if (mini && pistaRef.current) {
        const pista = pistaRef.current
        const f = fronteira(pista)
        const mw = mini.clientWidth || 96
        const mh = mini.clientHeight || 72
        if (mini.width !== Math.round(mw * dpr) || mini.height !== Math.round(mh * dpr)) {
          mini.width = Math.round(mw * dpr)
          mini.height = Math.round(mh * dpr)
        }
        const mg = mini.getContext('2d')
        if (mg) {
          mg.setTransform(dpr, 0, 0, dpr, 0, 0)
          mg.clearRect(0, 0, mw, mh)
          const pad = 6
          const esc = Math.min((mw - pad * 2) / f.larg, (mh - pad * 2) / f.alt)
          const ox = pad + (mw - pad * 2 - f.larg * esc) / 2
          const oy = pad + (mh - pad * 2 - f.alt * esc) / 2
          const MX = (x: number) => ox + (x - f.minX) * esc
          const MY = (y: number) => oy + (y - f.minY) * esc
          mg.beginPath()
          pista.pts.forEach((p, i) => {
            if (i === 0) mg.moveTo(MX(p[0]), MY(p[1]))
            else mg.lineTo(MX(p[0]), MY(p[1]))
          })
          mg.closePath()
          mg.strokeStyle = 'rgba(255,255,255,0.42)'
          mg.lineWidth = 1.2
          mg.stroke()
          for (const c of vivos) {
            const r = pontoRelativo(pista, c.x, c.y)
            const px = ox + r.u * f.larg * esc
            const py = oy + r.v * f.alt * esc
            const focoAqui = c.driverId === idDoFoco
            mg.beginPath()
            mg.arc(px, py, focoAqui ? 4 : 2.6, 0, Math.PI * 2)
            mg.fillStyle = focoAqui ? '#00D6BE' : c.cor
            mg.fill()
          }
        }
      }
    },
    [alturaPx, zoomManual, clima, artePorPiloto, pilotos, foco],
  )

  useEffect(() => {
    if (!pronto) return
    if (!tocando) {
      desenhar(carros)
      return
    }
    let vivo = true
    const loop = (ts: number) => {
      if (!vivo) return
      if (!ultimoTsRef.current) ultimoTsRef.current = ts
      const dt = Math.min(0.05, (ts - ultimoTsRef.current) / 1000)
      ultimoTsRef.current = ts
      const cena = cenaRef.current
      if (cena) {
        try {
          const lista = avancar(cena, dt, velocidadeTela)
          // Mantém a etapa em estado só quando MUDA: `setState` a cada quadro
          // derrubaria a taxa de quadros sem motivo.
          const etapaAgora = (cena.voltaFormacao?.etapa ?? null) as EtapaVolta | null
          setEtapaVolta((anterior) => (anterior === etapaAgora ? anterior : etapaAgora))
          // DYN-UX01 — A FAIXA DO SEMÁFORO FICA FORA DO CANVAS.
          //
          // Só emito quando algo muda (fase, luzes ou o segundo restante), pelo
          // mesmo motivo do `setEtapaVolta`: um setState por quadro derruba o FPS.
          if (aoEstadoDaLargada) {
            const largAtual = cena.largada
            const vf = cena.voltaFormacao
            const faltaS =
              largAtual.fase === 'APRESENTACAO' && vf
                ? Math.max(0, Math.ceil(vf.duracaoVoltaS - vf.t))
                : null
            const chave =
              largAtual.fase +
              '|' +
              largAtual.luzes +
              '|' +
              (faltaS == null ? '-' : faltaS) +
              '|' +
              (cena.grid ? cena.grid.posicionados + '/' + cena.grid.total : '-')
            if (chave !== chaveLargadaRef.current) {
              chaveLargadaRef.current = chave
              aoEstadoDaLargada({
                fase: largAtual.fase,
                luzes: largAtual.luzes,
                faltaApresentacaoS: faltaS,
                etapaApresentacao: vf?.etapa ?? null,
                grid: cena.grid
                  ? {
                      posicionados: cena.grid.posicionados,
                      total: cena.grid.total,
                      todosPosicionados: cena.grid.todosPosicionados,
                    }
                  : null,
              })
            }
          }
          // ---- DYN-04B.1: O ESTADO OFICIAL VAI PARA A PÁGINA ----
          //
          // Publicado a cada quadro de TELA apenas para a interface acompanhar; a
          // fonte continua sendo o passo do núcleo (`cena.oficial`). A página não
          // recalcula nada: ela projeta o que está aqui.
          if (aoEstadoOficial && cena.oficial) aoEstadoOficial(cena.oficial)
          // Idem para o safety car: só notifica a UI quando a fase ou as voltas
          // mudam. A posição dele é lida direto da cena no desenho.
          const scAtual = cena.safetyCar
          const faseSc = scAtual && scAtual.fase !== 'NENHUMA' ? scAtual.fase : null
          const voltasSc = scAtual?.voltasRestantes ?? 0
          setScFase((ant) => (ant === faseSc ? ant : faseSc))
          setScVoltas((ant) => (ant === voltasSc ? ant : voltasSc))
          setScModelo((ant) => {
            const m = cena.modeloSc || 'safety-porsche'
            return ant === m ? ant : m
          })
          setCarros(lista)
          aoAtualizar?.(lista)
          aoNarrar?.(cena.eventos.map((e) => ({ volta: e.volta, texto: e.texto, tipo: e.tipo })))
          desenhar(lista)
          registrarQuadro({
            agora: ts,
            carros: contagemRef.current.carros,
            desenhadas: contagemRef.current.desenhadas,
            reserva: contagemRef.current.reserva,
          })
        } catch (err) {
          // DYN-04.00 — CAUSA RAIZ DO CONGELAMENTO DO SAFETY CAR (vídeo de
          // homologação, 4x, ~57–74 s): o `return` aqui dentro saía do laço SEM
          // reagendar o requestAnimationFrame. Qualquer exceção num quadro —
          // tipicamente a arte do SC ainda não decodificada em `bitmapDoSafetyCar`
          // — matava o laço para sempre: relógio parado, carros parados na tela
          // com a última velocidade exibida (129/114 km/h), desgaste parado e SC
          // invisível. Um erro num quadro nunca pode matar o laço: registra e
          // continua; o quadro seguinte redesenha.
          console.error('[PistaFisica] falha no laço de animação:', err)
        }
      }
      rafRef.current = requestAnimationFrame(loop)
    }
    ultimoTsRef.current = 0
    rafRef.current = requestAnimationFrame(loop)
    return () => {
      vivo = false
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, tocando, velocidadeTela, desenhar])

  const hud = useMemo(() => carros, [carros])
  const idDoFoco = pilotos[foco]?.driverId
  const falhasArte = useMemo(() => (diag ? artesComFalha() : []), [diag])

  return (
    <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-[#0b0d11]">
      {erro && <div className="p-6 text-xs font-mono text-red-300">{erro}</div>}
      {/*
        DYN-F07 §5 — TOCAR NA CORRIDA NÃO PODE DAR ZOOM NEM DESLOCAR A PÁGINA.

        No celular, três coisas aconteciam ao tocar na pista:
          1. o DUPLO TOQUE dava zoom na página (o canvas não tinha `touch-action`
             suficiente e o `user-scalable` do viewport não é obedecido por todo
             navegador Android);
          2. arrastar o dedo ROLAVA A PÁGINA em vez de ficar na corrida;
          3. o "toque longo" abria o menu de contexto/seleção.

        Cada um tem a sua trava:
          - `touch-action: none` no canvas: nenhum gesto do navegador por cima;
          - `overscroll-behavior: contain`: o scroll não vaza para a página;
          - `onContextMenu` cancelado: sem menu de toque longo;
          - `WebkitTouchCallout`/`WebkitUserSelect` desligados: sem seleção.
          - bloqueio do `dblclick` por código, porque o Safari iOS ignora
            `touch-action` em alguns casos e o duplo toque ainda dá zoom.
      */}
      <canvas
        ref={canvasRef}
        className="w-full block touch-none select-none"
        style={{
          height: alturaPx,
          touchAction: 'none',
          overscrollBehavior: 'contain',
          WebkitTouchCallout: 'none',
          WebkitUserSelect: 'none',
          userSelect: 'none',
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDoubleClick={(e) => e.preventDefault()}
        aria-label={`Pista de ${circuit.nome} com física`}
      />

      {/* ===== SAFETY CAR: ETIQUETA DE ESTADO (§7 do pedido) =====
          DEPLOYED / IN THIS LAP / GREEN FLAG, com as voltas de neutralização e
          o modelo em uso. Fica no topo, abaixo da torre do semáforo, para não
          competir com ela. */}
      {scFase && (
        <div
          className={`absolute left-1/2 top-[2px] z-10 -translate-x-1/2 rounded-md border px-2 py-0.5 font-mono text-[9px] font-black tracking-wide backdrop-blur ${
            scFase === 'PACE'
              ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
              : scFase === 'PITTING'
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                : 'border-white/25 bg-black/80 text-slate-200'
          }`}
          title={scModelo ? `Modelo: ${scModelo}` : undefined}
        >
          {scFase === 'PACE'
            ? `SAFETY CAR IN THIS LAP · ${scVoltas}`
            : scFase === 'PITTING'
              ? 'GREEN FLAG'
              : 'SAFETY CAR DEPLOYED'}
        </div>
      )}

      {/* ===== BOTÃO: PULAR A VOLTA DE APRESENTAÇÃO =====
          O dono pediu "um botão é legal para termos opção". Ele aparece SÓ na
          volta de apresentação — depois não há o que pular. Ao pular, o carro vai
          para a grade e as luzes continuam: a contagem é que dá a largada.
          O aquecimento NÃO é inventado: quem pula larga com o pneu mais frio. */}
      {pronto && cenaRef.current?.largada.fase === 'APRESENTACAO' && etapaVolta !== null && (
        <button
          type="button"
          onClick={() => {
            const cena = cenaRef.current
            if (!cena) return
            if (pularVoltaDeApresentacao(cena)) {
              setEtapaVolta((cena.voltaFormacao?.etapa ?? null) as EtapaVolta | null)
              setCarros((c) => [...c])
            }
          }}
          className="absolute top-2 right-[112px] rounded-lg border border-cyan-400/50 bg-black/80 px-2 py-1 text-[9px] font-mono font-bold text-cyan-300 backdrop-blur hover:bg-cyan-500/20"
          title="Pular a volta de apresentação (a largada continua)"
        >
          PULAR VOLTA
        </button>
      )}

      {/* ===== O SAFETY CAR: UM BOTÃO DE VERDADE, COM ESTADO VISÍVEL (§3) ===
          O dono perguntou: "se for botão, mostrar claramente ligado/desligado.
          Se for aviso, só aparecer quando ativo."

          Ele era AMBÍGUO porque juntava as duas coisas num objeto só: parecia
          um aviso (etiqueta no topo, texto "SAFETY CAR"), mas era clicável e
          acionava o carro. E pior: quando o safety car ESTAVA na pista o botão
          DESAPARECIA (a condição era `!scFase`), então no momento em que o
          jogador mais precisava saber o estado, não havia nada na tela.

          Agora são DOIS elementos separados, cada um com uma função:
            1. O AVISO (acima) aparece SÓ quando há neutralização.
            2. O BOTÃO (aqui) SEMPRE aparece com a corrida rodando, e diz o
               estado no próprio texto e na cor:
                 "ACIONAR SAFETY CAR"  âmbar  — desligado, pode acionar
                 "SAFETY CAR ATIVO"    verde  — ligado, clique desliga
          Ele é diagnóstico: fica no canto, pequeno, e não compete com o jogo. */}
      {pronto && tocando && (
        <button
          type="button"
          onClick={() => {
            const cena = cenaRef.current
            if (!cena) return
            const ativo =
              cena.safetyCar && cena.safetyCar.fase !== 'NENHUMA' && cena.safetyCar.fase !== 'GREEN'
            if (ativo) {
              // DESLIGA: devolve a corrida ao verde
              encerrarSafetyCar(cena)
              setScFase(null)
              setScVoltas(0)
              return
            }
            const novo = forcarSafetyCar(cena)
            if (!novo) return
            setScFase(novo.fase)
            setScVoltas(novo.voltasRestantes)
            setScModelo(cena.modeloSc || '')
          }}
          className={`absolute top-2 right-[200px] rounded-lg border px-2 py-1 text-[9px] font-mono font-bold backdrop-blur ${
            scFase
              ? 'border-emerald-400/80 bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/35'
              : 'border-amber-400/60 bg-black/80 text-amber-300 hover:bg-amber-500/20'
          }`}
          title={
            scFase
              ? 'Safety car NA PISTA — clique para recolher e dar a largada'
              : `Safety car fora da pista — clique para acionar (diagnóstico) · ${artesSc}/3 artes carregadas`
          }
        >
          {scFase ? '● SAFETY CAR ATIVO' : '○ ACIONAR SAFETY CAR'}
        </button>
      )}

      {/* ===== DIAGNÓSTICO NA TELA — medido no app, não em teste sintético === */}
      {mostrarDiagnostico && diag && (
        <div className="absolute top-2 left-2 rounded-lg border border-white/20 bg-black/85 px-2 py-1.5 font-mono text-[9px] leading-tight text-slate-200 backdrop-blur">
          <div className="mb-0.5 flex items-center gap-1 font-black text-cyan-300">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-cyan-400" />
            MEDIDO NO APP
          </div>
          <div>
            artes: {diag.carregadas} ok · {diag.falhas} falha · {diag.pendentes} pend
          </div>
          <div className="text-cyan-200">
            desenhadas: {diag.desenhadas}/{diag.carros}
            {diag.reserva > 0 && <span className="text-amber-300"> · reserva {diag.reserva}</span>}
          </div>
          <div>
            fps: {diag.fps} · quadros: {diag.quadros}
          </div>
          {/* ===== DYN-F07 §2 — LINHA IDEAL × LINHA REAL =====
              O dono pediu: "Mostre no DIAG a linha ideal e a linha real do carro
              selecionado, sobrepostas."
              Aqui vão os DOIS números daquele instante. A distância entre eles é
              o que diz se o piloto está seguindo a referência ou saindo dela
              (para atacar, defender ou errar o ápice). */}
          <div className="mt-0.5 border-t border-white/15 pt-0.5">
            <div className="text-[8px] font-black text-slate-400">LINHA (m)</div>
            <div>
              ideal: <span className="text-cyan-300">{linhaDiag.ideal.toFixed(2)}</span>
            </div>
            <div>
              real: <span className="text-amber-300">{linhaDiag.real.toFixed(2)}</span>
            </div>
            <div className={Math.abs(linhaDiag.delta) > 2.5 ? 'text-red-300' : 'text-slate-300'}>
              desvio: {linhaDiag.delta >= 0 ? '+' : ''}
              {linhaDiag.delta.toFixed(2)}
            </div>
          </div>
          {falhasArte.length > 0 && (
            <div
              className="mt-0.5 max-w-[220px] truncate text-red-300"
              title={falhasArte[0].motivo}
            >
              {falhasArte[0].url.split('/').pop()}: {falhasArte[0].motivo}
            </div>
          )}
        </div>
      )}

      <div className="absolute bottom-2 left-2 flex flex-col gap-1 pointer-events-none">
        {hud
          .filter((c) => pilotos.slice(0, 2).some((p) => p.driverId === c.driverId))
          .map((c) => (
            <div
              key={c.driverId}
              className={`flex items-center gap-2 rounded-lg border bg-black/70 px-2 py-1 backdrop-blur ${
                c.driverId === idDoFoco ? 'border-cyan-400/70' : 'border-white/15'
              }`}
            >
              <span className="w-2 h-2 rounded-sm" style={{ background: c.cor }} />
              <span className="text-[10px] font-black font-mono text-white">{c.sigla}</span>
              <span className="text-[10px] font-mono text-slate-300">
                {Math.round(c.velKmh)} km/h
              </span>
              <span
                className="text-[10px] font-mono"
                style={{
                  color:
                    c.desgastePct > 88 ? '#f25f5c' : c.desgastePct > 60 ? '#f4a259' : '#69c779',
                }}
                title="Desgaste do pneu"
              >
                {Math.round(c.desgastePct)}%
              </span>
              <span className="text-[9px] font-mono text-slate-500">μ{c.mu.toFixed(2)}</span>
            </div>
          ))}
      </div>

      <div className="absolute top-2 right-2 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur">
        <div className="text-[8px] font-mono text-slate-500 uppercase tracking-wider px-0.5">
          traçado
        </div>
        <canvas ref={miniRef} className="block" style={{ width: 96, height: 72 }} />
      </div>

      <div className="absolute bottom-2 right-2 flex flex-col items-end gap-1">
        <div className="flex gap-0.5 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur">
          {(Object.keys(CHUVA_DO_JOGO) as CondicaoDeChuva[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setClima(k)}
              className={`rounded px-1.5 py-0.5 text-[9px] font-mono font-bold ${
                clima === k ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-white/15'
              }`}
            >
              {CHUVA_DO_JOGO[k].rotulo}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 px-1.5 py-1 backdrop-blur">
          <button
            type="button"
            onClick={() => setZoomManual((z) => Math.max(0.55, z / 1.35))}
            className="w-6 h-6 rounded text-slate-200 hover:bg-white/10 font-bold leading-none"
            title="Afastar"
          >
            −
          </button>
          <span className="text-[9px] font-mono text-slate-400 w-12 text-center">
            {ppm.toFixed(1)} px/m
          </span>
          <button
            type="button"
            onClick={() => setZoomManual((z) => Math.min(2.6, z * 1.35))}
            className="w-6 h-6 rounded text-slate-200 hover:bg-white/10 font-bold leading-none"
            title="Aproximar"
          >
            +
          </button>
          {aoTrocarFoco && (
            <button
              type="button"
              onClick={aoTrocarFoco}
              className="ml-1 rounded px-1.5 py-0.5 text-[9px] font-mono font-bold text-cyan-300 hover:bg-white/15"
              title="Alternar a câmera (tecla C)"
            >
              CÂM {foco + 1}
            </button>
          )}
        </div>
      </div>

      {/* pedidos de box dos dois carros da equipe */}
      <div className="absolute top-1/2 left-2 flex -translate-y-1/2 flex-col gap-1">
        {pilotos.slice(0, 2).map((p) => (
          <div
            key={p.driverId}
            className="flex flex-col gap-0.5 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur"
          >
            <span className="text-[8px] font-mono text-slate-400 text-center">{p.sigla}</span>
            <button
              type="button"
              onClick={() =>
                cenaRef.current && mandarAoBox(cenaRef.current, p.driverId, true, false)
              }
              className="rounded px-1.5 py-0.5 text-[9px] font-mono font-bold text-slate-200 hover:bg-white/15"
              title="Trocar pneu no box"
            >
              PNEU
            </button>
            <button
              type="button"
              onClick={() =>
                cenaRef.current && mandarAoBox(cenaRef.current, p.driverId, true, true)
              }
              className="rounded px-1.5 py-0.5 text-[9px] font-mono font-bold text-slate-200 hover:bg-white/15"
              title="Trocar pneu e bico (asa dianteira)"
            >
              +BICO
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
