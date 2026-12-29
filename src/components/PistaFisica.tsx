/**
 * PISTA COM FÍSICA — v2 (29/12/2026)
 *
 * O QUE MUDOU, item por item do pedido do dono:
 *
 * 1. "o asfalto esta deslocado"
 *    DEFEITO MEDIDO E CORRIGIDO. A função `fita()` fechava o polígono assim:
 *
 *      const off2 = offset + (offset >= 0 ? largura : -largura)
 *
 *    Com o asfalto chamado como `fita(-7.5, 15)` — offset NEGATIVO — o segundo
 *    lado ia para `-7.5 + (-15) = -22.5`. A pista era desenhada de −7,5 m a
 *    −22,5 m do centro: inteira 15 m ao lado do traçado, e "andando" para fora
 *    em toda curva. A correção é `offset + largura` SEMPRE.
 *    Ver `construirFita()`, com a conta no comentário.
 *
 * 2. "vamos usar o carro da audi e o carro branco"
 *    Cada carro traz `livery`: 'branco' (o carro base dele, 2144×715) ou 'audi'
 *    (o mesmo carro com a faixa vermelha do template Audi).
 *
 * 3. "quero uma miniatura do traçado pra saber onde estamos (os dois carros somente)"
 *    Mini-mapa no canto com o traçado inteiro e só os dois pontos.
 *
 * 4. "box com troca de pneus, troca de bico e chuvas"
 *    Botões por carro (pneu / pneu+bico) e para trocar a condição de chuva, que
 *    altera a aderência na hora pelo modelo do jogo.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Circuit } from '@/data/game'
import {
  avancar,
  fronteira,
  mandarAoBox,
  montarCena,
  mudarClima,
  prepararPista,
  pontoRelativo,
  type CarroDesenhado,
  type Cena,
  type Livery,
  type PilotoDaCena,
} from '@/services/cenaCorrida'
import { carroPorCor } from '@/services/car2dSprite'
import type { Composto } from '@/services/fisicaCarro'
import {
  CHUVA_DO_JOGO,
  type AtributosDoPiloto,
  type CondicaoDeChuva,
} from '@/services/parametrosDoJogo'

export interface PistaFisicaProps {
  circuit: Circuit
  circuitoId: string
  pontos: Array<[number, number]>
  larguraM: number
  pilotos: Array<{
    driverId: string
    sigla: string
    nome: string
    cor: string
    livery: Livery
    composto?: Composto
    gapS?: number
    atributos?: AtributosDoPiloto
  }>
  alturaPx?: number
  tocando: boolean
  velocidadeTela: number
  totalVoltas: number
  aoAtualizar?: (carros: CarroDesenhado[]) => void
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

const CORES_PNEU: Record<string, string> = {
  SOFT: '#e33b3b',
  MEDIUM: '#f0c93a',
  HARD: '#e6e8ec',
  INTERMEDIATE: '#3fc46a',
  WET: '#3a7de3',
}

const CARRO_BRANCO =
  'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/tbzafsevrni79uz/carro_base_2d_v2_kcbkr7182s.png'
const SPRITE_33 =
  'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/kcrcjp9t3s07sdh/carros_f1_2d_v1_hfasntqdzh.webp'

const imagens: Record<string, HTMLImageElement> = {}

function carregarImagem(url: string): HTMLImageElement | null {
  const img = imagens[url]
  if (img && img.complete && img.naturalWidth > 0) return img
  if (!img) {
    const nova = new Image()
    nova.crossOrigin = 'anonymous'
    nova.src = url
    imagens[url] = nova
  }
  return null
}

/**
 * FITA CENTRADA — o conserto do asfalto deslocado.
 *
 * Desenha um polígono ao longo do traçado, começando em `offset` metros da
 * normal e com `largura` metros de espessura. O segundo lado fica em
 * `offset + largura` SEMPRE — a versão anterior subtraía a largura quando o
 * offset era negativo, e era isso que jogava a pista 15 m para o lado.
 *
 *   construirFita(7.5, 15)   → de  +7,5 a +22,5  (escape externo, lado A)
 *   construirFita(-22.5, 15) → de −22,5 a −7,5   (escape externo, lado B)
 *   construirFita(-7.5, 15)  → de  −7,5 a +7,5   (ASFALTO, centrado)
 */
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
): { canvas: HTMLCanvasElement; minX: number; minY: number; escala: number } {
  const n = pts.length
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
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

  // 1. área de escape nas curvas, SIMÉTRICA nos dois lados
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

  // 2. ASFALTO centrado no traçado
  g.fillStyle = ASFALTO
  fita(-meio, larguraM)
  g.fill()
  g.fillStyle = TRILHA
  fita(-meio * 0.45, meio * 0.9)
  g.fill()

  // 3. zebra nos dois bordos, simétrica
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

  // 7. linha de chegada em xadrez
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

  // 8. véu de pista molhada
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
}: PistaFisicaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const miniRef = useRef<HTMLCanvasElement | null>(null)
  const cacheRef = useRef<{ canvas: HTMLCanvasElement; minX: number; minY: number; escala: number } | null>(null)
  const cenaRef = useRef<Cena | null>(null)
  const rafRef = useRef<number | null>(null)
  const ultimoTsRef = useRef(0)

  const [carros, setCarros] = useState<CarroDesenhado[]>([])
  const [clima, setClima] = useState<CondicaoDeChuva>('SECO')
  const [ppm, setPpm] = useState(6)
  const [erro, setErro] = useState<string | null>(null)
  const [zoomManual, setZoomManual] = useState(1)
  const [pronto, setPronto] = useState(false)

  const pistaRef = useRef<ReturnType<typeof prepararPista> | null>(null)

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
        linha: idx === 0 ? 'tangente' : 'interna',
        atributos: p.atributos || {},
        gapS: p.gapS || 0,
      }))
      const cena = montarCena(pista, circuitoId, daCena, totalVoltas, clima)
      cenaRef.current = cena
      cacheRef.current = desenharCache(
        pista.pts,
        pista.normais,
        pista.curvaturas,
        pista.larguraM,
        clima !== 'SECO',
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

  // --------------------------------------------- troca de clima → redesenha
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
    )
  }, [clima])
