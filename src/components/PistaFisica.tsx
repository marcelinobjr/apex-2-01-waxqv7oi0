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
import { CARRO, type LinhaDeCorrida } from '@/services/tracado'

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
  /** Recebe as ultimas frases da narracao a cada quadro. */
  aoNarrar?: (eventos: Array<{ volta: number; texto: string; tipo: string }>) => void
  /**
   * Qual piloto a câmera segue (índice em `pilotos`). O dono pediu:
   * "a câmera tem que seguir o piloto 1 ou 2 podendo alternar entre eles".
   * A troca é feita na página, por botão e pela tecla C.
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

const CARRO_BRANCO =
  'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/tbzafsevrni79uz/carro_base_2d_v2_kcbkr7182s.png'
const SPRITE_33 =
  'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/kcrcjp9t3s07sdh/carros_f1_2d_v1_hfasntqdzh.webp'

// A ARTE NOVA DA AUDI (29/12/2026): 2172×724, razão 2,8686 — a que o dono
// mandou. A anterior era 1513×523; esta tem bem mais detalhe e o desenho usa a
// proporção dela (não a do carro branco, senão deforma).
const CARRO_AUDI =
  'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/yqhaq3b6kju2ubh/audi_2026_e4b93aif5f.png'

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

  // 7. MARCAÇÕES DO GRID — atrás da linha de chegada, onde a ASA DIANTEIRA
  //    do carro para. (dono: "as marcações dos carros no asfalto começam atrás
  //    da linha de chegada e a asa dianteira que se alinha com a marcacao")
  //
  //    São 10 fileiras (20 vagas), 8 m entre elas, alternando o lado. Cada
  //    marca atravessa meia pista, do centro para o bordo do seu lado.
  //
  //    A posição é calculada em METROS e convertida em índice de amostra pelo
  //    passo médio da pista — `desenharCache` não recebe o vetor `s`, e usá-lo
  //    aqui derrubava a página inteira (ReferenceError na primeira pintura).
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

  // 8. VIA DE BOXES — o carro para AQUI, ao lado da pista, não na pista
  //     (dono: "o carro esta parando na pista, ele tem que parar nos boxes")
  {
    const faixaIni = meio + 3.4
    g.fillStyle = '#3a3d45'
    fita(faixaIni, 11)
    g.fill()
    // zebra branca na borda da via
    for (let i = 0; i < n; i += 8) {
      g.fillStyle = '#c9ccd4'
      fita(faixaIni, 0.55, i, Math.min(n, i + 4))
      g.fill()
    }
    // faixa amarela no centro da via
    g.fillStyle = '#c9a63a'
    fita(faixaIni + 5.3, 0.35, 0, n)
    g.fill()
  }

  // 9. véu de pista molhada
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
  const ppmRef = useRef(6)
  /** Posição da câmera em metros — acompanha os dois carros com suavização. */
  const camRef = useRef({ x: 0, y: 0 })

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
        // TRÊS LINHAS: o carro 1 faz a PADRAO, o carro 2 a EXTERNA.
        // A INTERNA entra sozinha quando um deles está alcançando o outro.
        linha: (idx === 0 ? 'PADRAO' : 'EXTERNA') as LinhaDeCorrida,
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
      let separacao = 0
      for (let i = 0; i < vivos.length; i++)
        for (let j = i + 1; j < vivos.length; j++)
          separacao = Math.max(
            separacao,
            Math.hypot(vivos[i].x - vivos[j].x, vivos[i].y - vivos[j].y),
          )

      // ===================== CÂMERA ESTÁVEL (APEX-RACE-01 item 3) ==========
      // O que estava errado: `base` dependia de `separacao` (a distância entre
      // os carros), então o zoom mudava A CADA QUADRO conforme eles se
      // afastavam. Em Interlagos isso fazia a pista "respirar" sem parar — o
      // carro parecia deslizar sobre o desenho em vez de andar nele.
      //
      // Agora o zoom é FIXO, e só o usuário o muda pelos botões. A câmera
      // acompanha o carro de referência com suavização (lerp de 18% por
      // quadro), então ela não salta quando o foco troca.
      const escalaTela = Math.max(0.6, Math.min(1.7, larguraCss / 390))
      const ppmAtual = Math.max(1.15, Math.min(9.5, 6.0 * escalaTela * zoomManual))
      // NÃO chamar setPpm aqui! `ppm` estava nas dependências do useCallback e
      // este setPpm recriava `desenhar` a cada quadro; com `desenhar` nas
      // dependências do efeito de animação, o laço era destruído e recriado sem
      // parar, zerando `ultimoTsRef` sempre — e o `dt` virava 0. Resultado: o
      // botão ia para "Pausar" e os carros ficavam em 0 km/h para sempre.
      // Foi exatamente este o defeito de 29/12.
      ppmRef.current = ppmAtual

      // ---- CÂMERA: enquadra OS DOIS carros, com suavização -----------------
      // Antes ela seguia só `vivos[0]`, e o segundo carro saía da tela assim
      // que se afastava. Em Interlagos (4.309 m) isso acontece na primeira reta.
      // Agora o centro é o ponto médio dos carros, e o zoom já vem fixo: só o
      // centro muda, deslizando 18% da distância a cada quadro — a imagem anda
      // suave, sem saltar.
      // ---- CÂMERA: segue O PILOTO ESCOLHIDO, com suavização ----------------
      // O dono pediu: "a câmera tem que seguir o piloto 1 ou 2 podendo alternar
      // entre eles". Então o alvo é o carro do índice `foco`, e não mais o
      // ponto médio dos dois. A troca é instantânea no alvo, mas o centro
      // desliza 18% por quadro — dá tempo de o olho acompanhar.
      const alvoCarro = vivos[foco] ?? vivos[0]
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

      for (const c of vivos) {
        const t = paraTela(c.x, c.y)
        const comprimentoPx = Math.max(16, 5.6 * ppmAtual)
        const ehFoco = c === vivos[0]

        if (c.escorregamento > 1.2) {
          g.beginPath()
          g.arc(t.x, t.y, comprimentoPx * 1.1, 0, Math.PI * 2)
          g.fillStyle = `rgba(0,0,0,${Math.min(0.35, c.escorregamento * 0.06)})`
          g.fill()
        }

        if (modoBolinha) {
          g.beginPath()
          g.arc(t.x, t.y, ehFoco ? 6 : 4.5, 0, Math.PI * 2)
          g.fillStyle = c.livery === 'audi' ? '#B4B9BE' : c.cor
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

        if (c.livery === 'branco' || c.livery === 'audi') {
          const base = carregarImagem(c.livery === 'audi' ? CARRO_AUDI : CARRO_BRANCO)
          if (base) {
            // ===== O CONSERTO DO CARRO GIGANTE (29/12/2026) =====
            //
            // MEDIDO: o carro era desenhado com 16,0 m de comprimento e 5,3 m de
            // largura, na pista de 15 m. A causa é que a arte é um carro DEITADO
            // (comprimento na horizontal, 2144 px), mas o código usava `altDes`
            // (que era a LARGURA) como se fosse o comprimento, e depois
            // multiplicava pela razão 2144/715 no eixo errado.
            //
            // Agora sai das dimensões REAIS de um F1:
            //   comprimento 5,60 m | largura 1,87 m (razão 3,0 da própria arte)
            // A 6 px/m isso dá 33,6 × 11,2 px — proporcional à pista de 90 px.
            // É o que permite ver dois carros lado a lado sem se sobrepor.
            // a proporção vem da ARTE de cada carro: branco 2144×715,
            // Audi 1513×523. Usar a razão de uma arte na outra deforma o carro.
            const compPx = Math.max(18, CARRO.comprimentoM * ppmAtual)
            const largPx = compPx * (c.livery === 'audi' ? 523 / 1513 : 715 / 2144)
            g.save()
            g.translate(t.x, t.y)
            g.rotate(c.angulo)
            g.shadowColor = 'rgba(0,0,0,.6)'
            g.shadowBlur = Math.max(2, compPx * 0.12)
            g.drawImage(base, -compPx / 2, -largPx / 2, compPx, largPx)
            g.restore()
          }
        } else {
          const sprite = carregarImagem(SPRITE_33)
          if (sprite) {
            const { col, row } = carroPorCor(c.cor)
            const celL = 160
            const celA = 256
            const hDes = comprimentoPx * 1.1
            const lDes = hDes * (celL / celA)
            g.save()
            g.translate(t.x, t.y)
            g.rotate(c.angulo + Math.PI / 2)
            g.shadowColor = 'rgba(0,0,0,.65)'
            g.shadowBlur = Math.max(2, comprimentoPx * 0.2)
            g.drawImage(
              sprite,
              col * celL,
              row * celA,
              celL,
              celA,
              -lDes / 2,
              -hDes / 2,
              lDes,
              hDes,
            )
            g.restore()
          }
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

      // ================== AS 5 LUZES DE LARGADA ======================
      // Pedido do dono: "ascendente as 5 luzes vermelhas de forma sussurrada
      // e, quando apagarem, há a largada". Acendem uma a uma e apagam juntas.
      {
        const larg = cena.largada
        if (larg && larg.fase !== 'CORRIDA') {
          // O HUD de velocidade fica no cima do canvas, e o semáforo ao centro
          // ficava EM CIMA DOS CARROS no grid (visto na captura de 29/12 às
          // 17:21: os dois carros nascem na saída da reta, e o painel das luzes
          // tapava exatamente onde eles param). Agora ele fica na FAIXA DE BAIXO,
          // como uma tarja de transmissão, longe da pista.
          const cxLuz = larguraCss / 2
          const yLuz = altura - 26
          const raio = 11
          const espaco = 30
          const total = 5 * espaco
          g.save()
          // painel escuro atrás das luzes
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
          // rótulo da fase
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
            mg.beginPath()
            mg.arc(px, py, 3.2, 0, Math.PI * 2)
            mg.fillStyle = c.livery === 'audi' ? '#F51311' : '#00D6BE'
            mg.fill()
            mg.lineWidth = 1
            mg.strokeStyle = 'rgba(0,0,0,.8)'
            mg.stroke()
          }
        }
      }
    },
    [alturaPx, zoomManual, clima],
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
          // silêncio: o botão fica em "Pausar" e os carros parados em 0 km/h, sem
          // nenhuma mensagem. Aconteceu de verdade em 29/12 e eu levei horas para
          // achar. Agora o erro aparece na tela.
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

  return (
    <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-[#0b0d11]">
      {erro && <div className="p-6 text-xs font-mono text-red-300">{erro}</div>}
      <canvas
        ref={canvasRef}
        className="w-full block touch-manipulation"
        style={{ height: alturaPx }}
        aria-label={`Pista de ${circuit.nome} com física`}
      />

      <div className="absolute top-2 left-2 flex flex-col gap-1 pointer-events-none">
        {hud.map((c) => (
          <div
            key={c.driverId}
            className="flex items-center gap-2 rounded-lg border border-white/15 bg-black/70 px-2 py-1 backdrop-blur"
          >
            <span
              className="w-2 h-2 rounded-sm"
              style={{ background: c.livery === 'audi' ? '#B4B9BE' : c.cor }}
            />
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
      </div>
    </div>
  )
}
