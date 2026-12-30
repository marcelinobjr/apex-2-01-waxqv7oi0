/**
 * PISTA COM FÍSICA — v3 (30/12/2026) · LIV-02 PARTE 2
 *
 * O QUE MUDOU NESTA ENTREGA, item por item do pedido do dono:
 *
 * 1. "Substitua os carros antigos desenhados pelo PistaFisica pelas imagens WebP
 *    selecionadas pelo carLiveryService."
 *    FEITO. Sumiram `CARRO_BRANCO`, `CARRO_AUDI` e o sprite `SPRITE_33` com
 *    `carroPorCor` (que escolhia o carro pela COR — errado). Agora cada piloto
 *    traz a sua `arte` (URL do WebP de 543×181, vista superior) resolvida pelo
 *    `carLiveryService` a partir do CAR_por_GP.csv do circuito.
 *
 * 2. "Considere o eixo horizontal, apontando para a direita, como a orientação
 *    frontal padrão dos sprites."
 *    O motor entrega `angulo = atan2(ty, tx)`: 0 = +X da tela (direita).
 *    O sprite aponta para a direita. Logo: `rotate(angulo)` e NADA MAIS.
 *    O código antigo somava `+ Math.PI / 2` porque o sprite anterior era
 *    vertical — era isso que deixava os carros de través.
 *
 * 3. "Rotacione cada carro conforme a direção efetiva da trajetória."
 *    `c.angulo` já vem da tangente (ou da polilinha, quando está na via de
 *    boxes), somada à guinada de derrapagem. O desenho usa esse ângulo direto.
 *
 * 4. "Garanta que os carros acompanhem curvas, ultrapassagens, boxes, paradas e
 *    retornos à pista."
 *    Curvas e ultrapassagens vêm de `avancar` (motor intocado, como pedido).
 *    O box usa a polilinha própria (`pitLane.ts`), e o carro anda por ELA.
 *
 * 5. "Utilize o CSV por GP para selecionar automaticamente as liveries
 *    especiais." — feito no `carLiveryService.prepararGridDoGp`.
 *
 * AS DIMENSÕES DO CARRO NA PISTA: 5,60 m × 1,87 m (F1 real). A arte tem razão
 * 3,0 (543/181), então o desenho respeita a razão da PRÓPRIA arte e a escala da
 * pista em px/m. Nada de deformar.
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
import { imagemDaArte } from '@/services/carLiveryService'
import type { Composto } from '@/services/fisicaCarro'
import {
  CHUVA_DO_JOGO,
  type AtributosDoPiloto,
  type CondicaoDeChuva,
} from '@/services/parametrosDoJogo'
import { CARRO, type LinhaDeCorrida } from '@/services/tracado'

export interface PilotoDaTela {
  driverId: string
  sigla: string
  nome: string
  cor: string
  livery: Livery
  /**
   * URL do WebP de vista superior (pasta `corrida/`, 543×181), resolvida pelo
   * carLiveryService. É ESTA imagem que vai para o canvas.
   */
  arte?: string
  /** Número estampado no carro (vem da própria arte, mas serve para o HUD). */
  numero?: string
  composto?: Composto
  gapS?: number
  atributos?: AtributosDoPiloto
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
  /** Recebe as ultimas frases da narracao a cada quadro. */
  aoNarrar?: (eventos: Array<{ volta: number; texto: string; tipo: string }>) => void
  /**
   * Qual piloto a câmera segue (índice em `pilotos`). Pedido do dono:
   * "a câmera tem que seguir o piloto 1 ou 2 podendo alternar entre eles".
   */
  foco?: number
  /** Avisa a página quando o usuário troca o foco pela tecla. */
  aoTrocarFoco?: () => void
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

/**
 * FITA CENTRADA — o conserto do asfalto deslocado (29/12/2026).
 * O segundo lado fica em `offset + largura` SEMPRE. A versão anterior subtraía
 * a largura quando o offset era negativo, e jogava a pista 15 m para o lado.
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
  /**
   * A polilinha da via de boxes (pitLane.ts). Desenhada de verdade, com asfalto
   * próprio, zebra e a baia da equipe do jogador — antes a via existia no motor
   * e era INVISÍVEL na tela.
   */
  viaPit?: Array<[number, number]>,
  baiaPit?: { arcoM: number; numeroEquipe: number },
): { canvas: HTMLCanvasElement; minX: number; minY: number; escala: number } {
  const n = pts.length
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  if (viaPit) for (const p of viaPit) xs.push(p[0])
  if (viaPit) for (const p of viaPit) ys.push(p[1])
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

  // 7. MARCAÇÕES DO GRID — atrás da linha de chegada, com a ASA DIANTEIRA
  //    alinhada à marca (o centro fica 2,80 m atrás dela).
  {
    const passoM = 8
    const primeira = 9
    const passoAmostra = (maxX - minX) / Math.max(1, n)
    const quantas = 10
    for (let f = 0; f < quantas; f++) {
      const metros = primeira + f * passoM
      const idx = n - 1 - (Math.round(metros / Math.max(0.5, passoAmostra)) % n)
      const p = pts[((idx % n) + n) % n]
      const q = normais[((idx % n) + n) % n]
      const lado = f % 2 === 0 ? -1 : 1
      const inicio = lado < 0 ? -meio : 0.35
      const fim = lado < 0 ? -0.35 : meio
      g.strokeStyle = 'rgba(238,240,244,0.95)'
      g.lineWidth = Math.max(1.5, 0.42 * e)
      g.beginPath()
      g.moveTo(X(p[0] + q[0] * inicio), Y(p[1] + q[1] * inicio))
      g.lineTo(X(p[0] + q[0] * fim), Y(p[1] + q[1] * fim))
      g.stroke()
    }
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

  // 9. A VIA DE BOXES DE VERDADE — a polilinha PRÓPRIA do pitLane.ts, fora da
  //    pista, com asfalto, zebra nas duas bordas e a baia pintada. Antes a via
  //    existia no motor e não aparecia na tela: era uma faixa deslocada da
  //    pista, que o carro nem percorria.
  if (viaPit && viaPit.length > 2) {
    const larguraVia = 11
    const tracar = (lista: Array<[number, number]>) => {
      g.beginPath()
      lista.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))))
    }
    // eixo da via (para achar a normal de cada ponto)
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
    // asfalto da via
    g.fillStyle = '#3a3d45'
    tracar(fitaVia(-larguraVia / 2, larguraVia))
    g.closePath()
    g.fill()
    // zebra nas duas bordas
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
    // faixa amarela no eixo da via
    g.strokeStyle = '#c9a63a'
    g.lineWidth = Math.max(1, 0.35 * e)
    tracar(viaPit)
    g.stroke()

    // A BAIA DA EQUIPE DO JOGADOR — marcada no arco, como o carro a percorre.
    if (baiaPit) {
      const arco = baiaPit.arcoM
      // encontra o ponto da polilinha que está a `arco` metros do início
      let acc = 0
      let idxBaia = 0
      for (let i = 1; i < viaPit.length; i++) {
        acc += Math.hypot(viaPit[i][0] - viaPit[i - 1][0], viaPit[i][1] - viaPit[i - 1][1])
        if (acc >= arco) {
          idxBaia = i
          break
        }
      }
      const p = viaPit[idxBaia]
      const q = normaisVia[idxBaia]
      // retângulo da baia, pintado do lado de fora da via
      const ladoBaia = -1
      g.fillStyle = 'rgba(0,214,190,0.20)'
      g.strokeStyle = 'rgba(0,214,190,0.95)'
      g.lineWidth = Math.max(1.5, 0.4 * e)
      const w = 7
      const l = 18
      const canto = (dx: number, dy: number): [number, number] => [
        p[0] +
          q[0] * (ladoBaia * (larguraVia / 2 + dy)) +
          (viaPit[Math.min(viaPit.length - 1, idxBaia + 1)][0] - p[0]) * dx,
        p[1] +
          q[1] * (ladoBaia * (larguraVia / 2 + dy)) +
          (viaPit[Math.min(viaPit.length - 1, idxBaia + 1)][1] - p[1]) * dx,
      ]
      const ptsBaia = [canto(0, 0), canto(1, 0), canto(1, w), canto(0, w)]
      g.beginPath()
      ptsBaia.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))))
      g.closePath()
      g.fill()
      g.stroke()
      // número da equipe na baia
      g.fillStyle = '#eaf9f6'
      g.font = `800 ${Math.max(8, 1.5 * e)}px ui-monospace, monospace`
      g.textAlign = 'center'
      g.fillText(
        String(baiaPit.numeroEquipe),
        X(p[0] + q[0] * ladoBaia * (larguraVia / 2 + w / 2)),
        Y(p[1] + q[1] * ladoBaia * (larguraVia / 2 + w / 2)),
      )
      void l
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
  const [artesProntas, setArtesProntas] = useState(0)
  const ppmRef = useRef(6)
  const camRef = useRef({ x: 0, y: 0 })
  const pistaRef = useRef<ReturnType<typeof prepararPista> | null>(null)

  /** Arte por driverId — o que o carLiveryService resolveu para este GP. */
  const artePorPiloto = useMemo(() => {
    const m: Record<string, string> = {}
    for (const p of pilotos) if (p.arte) m[p.driverId] = p.arte
    return m
  }, [pilotos])

  const baiaRef = useRef<{ arcoM: number; numeroEquipe: number } | undefined>(undefined)
  const viaRef = useRef<Array<[number, number]> | undefined>(undefined)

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
      }))
      const cena = montarCena(pista, circuitoId, daCena, totalVoltas, clima)
      cenaRef.current = cena

      // A polilinha da via e a baia da equipe, lidas do proprio motor.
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
      viaRef.current,
      baiaRef.current,
    )
  }, [clima])

  // --------------------------------------------------- espera as artes (item 7)
  useEffect(() => {
    let ativo = true
    const urls = Object.values(artePorPiloto)
    if (urls.length === 0) return
    const conta = () => {
      if (!ativo) return
      setArtesProntas(urls.filter((u) => imagemDaArte(u)).length)
    }
    conta()
    const t = window.setInterval(conta, 250)
    return () => {
      ativo = false
      window.clearInterval(t)
    }
  }, [artePorPiloto])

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

      // ===================== CÂMERA ======================================
      // Zoom FIXO (a pista não "respira") e o centro segue o piloto escolhido,
      // deslizando 18% por quadro. A troca de foco é instantânea no alvo.
      const escalaTela = Math.max(0.6, Math.min(1.7, larguraCss / 390))
      const ppmAtual = Math.max(1.15, Math.min(9.5, 6.0 * escalaTela * zoomManual))
      ppmRef.current = ppmAtual

      const carroDoFoco = vivos.find((c) => c.driverId === pilotos[foco]?.driverId)
      const alvoCarro = carroDoFoco ?? vivos[0]
      const alvoX = alvoCarro ? alvoCarro.x : camRef.current.x
      const alvoY = alvoCarro ? alvoCarro.y : camRef.current.y
      camRef.current.x += (alvoX - camRef.current.x) * 0.18
      camRef.current.y += (alvoY - camRef.current.y) * 0.18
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

        // ============ O CARRO: O WEBP DE VISTA SUPERIOR, SEM DESENHO ======
        // A arte tem 543×181 (razão 3,0) e o bico aponta para +X. O ângulo da
        // cena é atan2(ty, tx) — mesma convenção. Então `rotate(angulo)`.
        const url = artePorPiloto[c.driverId]
        const img = url ? imagemDaArte(url) : null
        if (img) {
          const compPx = Math.max(18, CARRO.comprimentoM * ppmAtual)
          const largPx = compPx * (181 / 543)
          g.save()
          g.translate(t.x, t.y)
          g.rotate(c.angulo)
          g.shadowColor = 'rgba(0,0,0,.55)'
          g.shadowBlur = Math.max(2, compPx * 0.14)
          g.drawImage(img, -compPx / 2, -largPx / 2, compPx, largPx)
          g.restore()
        } else {
          // Ainda carregando (ou falhou): marca discreta, NUNCA um carro falso.
          g.beginPath()
          g.arc(t.x, t.y, Math.max(4, comprimentoPx * 0.22), 0, Math.PI * 2)
          g.fillStyle = 'rgba(255,255,255,0.35)'
          g.fill()
        }

        if (ehFoco) {
          g.beginPath()
          g.arc(t.x, t.y, comprimentoPx * 0.85, 0, Math.PI * 2)
          g.strokeStyle = 'rgba(0,214,190,.9)'
          g.lineWidth = 1.6
          g.setLineDash([4, 3])
          g.stroke()
          g.setLineDash([])
        }

        const txt = `${c.sigla} · ${Math.round(c.velKmh)}`
        g.font = '700 10px ui-monospace, monospace'
        const w = g.measureText(txt).width + 10
        const bx = t.x - w / 2
        const by = t.y - comprimentoPx * 1.05
        g.fillStyle = 'rgba(8,10,14,.9)'
        g.beginPath()
        g.roundRect(bx, by, w, 15, 4)
        g.fill()
        g.strokeStyle = ehFoco ? 'rgba(0,214,190,.9)' : 'rgba(255,255,255,.2)'
        g.lineWidth = 1
        g.stroke()
        g.fillStyle = ehFoco ? '#00d6be' : '#dfe3ea'
        g.textAlign = 'center'
        g.fillText(txt, t.x, by + 11)

        const aviso = c.noBox
          ? `BOX ${Math.round(c.progressoBox * 100)}%`
          : c.rodando
            ? 'RODOU'
            : c.saindoDeFrente
              ? 'DE FRENTE'
              : c.aquaplanando
                ? 'AQUAPLANA'
                : c.naZebra
                  ? 'ZEBRA'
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
                : c.aquaplanando
                  ? '#3a7de3'
                  : '#9aa3b2'
          g.fillStyle = 'rgba(8,10,14,.9)'
          const w2 = g.measureText(aviso).width + 8
          g.beginPath()
          g.roundRect(t.x - w2 / 2, t.y + comprimentoPx * 0.7, w2, 13, 3)
          g.fill()
          g.fillStyle = cor
          g.fillText(aviso, t.x, t.y + comprimentoPx * 0.7 + 10)
        }
      }

      // ================== AS 5 LUZES DE LARGADA ==========================
      {
        const larg = cena.largada
        if (larg && larg.fase !== 'CORRIDA') {
          const cxLuz = larguraCss / 2
          const yLuz = altura - 26
          const raio = 11
          const espaco = 30
          const total = 5 * espaco
          g.save()
          g.fillStyle = 'rgba(6,8,12,0.92)'
          g.beginPath()
          g.roundRect(cxLuz - total / 2 - 14, yLuz - raio - 10, total + 28, raio * 2 + 20, 8)
          g.fill()
          g.strokeStyle = 'rgba(255,255,255,0.18)'
          g.lineWidth = 1
          g.stroke()
          for (let i = 0; i < 5; i++) {
            const px = cxLuz - total / 2 + espaco / 2 + i * espaco
            const aceso = larg.fase === 'LUZES' && i < larg.luzes
            g.beginPath()
            g.arc(px, yLuz, raio, 0, Math.PI * 2)
            g.fillStyle = aceso ? '#f01924' : 'rgba(255,255,255,0.06)'
            g.fill()
            if (aceso) {
              g.shadowColor = '#f01924'
              g.shadowBlur = 16
              g.fill()
              g.shadowBlur = 0
            }
            g.strokeStyle = aceso ? '#ff7a80' : 'rgba(255,255,255,0.22)'
            g.lineWidth = 1.5
            g.stroke()
          }
          const rotulo =
            larg.fase === 'APRESENTACAO'
              ? 'VOLTA DE APRESENTACAO'
              : larg.fase === 'GRADE'
                ? 'NA GRADE'
                : 'LUZES'
          g.font = '800 9px ui-monospace, monospace'
          g.textAlign = 'center'
          g.fillStyle = '#9aa4b4'
          g.fillText(rotulo, cxLuz, yLuz + raio + 16)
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
            mg.arc(px, py, focoAqui ? 4 : 3.2, 0, Math.PI * 2)
            mg.fillStyle = focoAqui ? '#00D6BE' : c.cor
            mg.fill()
            mg.lineWidth = 1
            mg.strokeStyle = 'rgba(0,0,0,.8)'
            mg.stroke()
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
          setCarros(lista)
          aoAtualizar?.(lista)
          aoNarrar?.(cena.eventos.map((e) => ({ volta: e.volta, texto: e.texto, tipo: e.tipo })))
          desenhar(lista)
        } catch (e) {
          // Sem isto, uma exceção dentro do requestAnimationFrame mata o laço em
          // silêncio: o botão fica em "Pausar" e os carros parados em 0 km/h.
          console.error('[PistaFisica] falha no laço de animação:', e)
          return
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

  return (
    <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-[#0b0d11]">
      {erro && <div className="p-6 text-xs font-mono text-red-300">{erro}</div>}
      <canvas
        ref={canvasRef}
        className="w-full block touch-manipulation"
        style={{ height: alturaPx }}
        aria-label={`Pista de ${circuit.nome} com física`}
      />

      {artesProntas < pilotos.filter((p) => p.arte).length && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-lg border border-white/20 bg-black/85 px-3 py-2 text-[10px] font-mono text-slate-200">
          carregando carros… {artesProntas}/{pilotos.filter((p) => p.arte).length}
        </div>
      )}

      <div className="absolute top-2 left-2 flex flex-col gap-1 pointer-events-none">
        {hud.map((c) => (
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
                color: c.desgastePct > 88 ? '#f25f5c' : c.desgastePct > 60 ? '#f4a259' : '#69c779',
              }}
              title="Desgaste do pneu"
            >
              {Math.round(c.desgastePct)}%
            </span>
            <span className="text-[9px] font-mono text-slate-500" title="Aderência">
              μ{c.mu.toFixed(2)}
            </span>
            <span className="text-[9px] font-mono text-slate-500">
              {c.temperaturaPneuC.toFixed(0)}°
            </span>
          </div>
        ))}
      </div>

      <div className="absolute top-2 right-2 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur">
        <div className="text-[8px] font-mono text-slate-500 uppercase tracking-wider px-0.5">
          traçado
        </div>
        <canvas ref={miniRef} className="block" style={{ width: 96, height: 72 }} />
      </div>

      <div className="absolute bottom-2 left-2 right-2 flex flex-wrap items-end justify-between gap-1.5">
        <div className="flex flex-wrap gap-1">
          {pilotos.map((p) => (
            <div
              key={p.driverId}
              className="flex gap-0.5 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur"
            >
              <span className="text-[9px] font-mono text-slate-400 self-center px-1">
                {p.sigla}
              </span>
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
        <div className="flex gap-0.5 rounded-lg border border-white/15 bg-black/70 p-1 backdrop-blur">
          {(Object.keys(CHUVA_DO_JOGO) as CondicaoDeChuva[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setClima(k)}
              className={`rounded px-1.5 py-0.5 text-[9px] font-mono font-bold ${
                clima === k ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-white/15'
              }`}
              title={`Aderência ${(CHUVA_DO_JOGO[k].aderenciaPista * 100).toFixed(0)}%`}
            >
              {CHUVA_DO_JOGO[k].rotulo}
            </button>
          ))}
        </div>
      </div>

      <div className="absolute bottom-14 right-2 flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 px-1.5 py-1 backdrop-blur">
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
  )
}
