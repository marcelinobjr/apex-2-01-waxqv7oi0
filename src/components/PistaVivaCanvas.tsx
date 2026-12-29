/**
 * PISTA-VIVA-02 (29/12/2026) — A PISTA DESENHADA, VISTA DE CIMA E DE PERTO.
 *
 * DECISÃO DO DONO, textual: "1, sim, 2 zoom variável, se tornando bolinhas
 * quando muito distante".
 *
 * COMO FUNCIONA (e por que assim):
 *
 * 1. A PISTA É DESENHADA UMA VEZ, no `cacheRef`, num canvas do tamanho total do
 *    circuito em metros × a escala de detalhe. Grama, escape, zebra, asfalto,
 *    muro e arquibancada não mudam com o zoom — se fossem redesenhados a cada
 *    quadro, com centenas de pontos e milhares de polígonos, o celular engasgaria.
 *    Esta é a diferença entre um desenho bonito e um jogo que roda.
 *
 * 2. A CÂMERA É UM RECORTE desse canvas. `ppm` = pixels por metro. Zoom alto vê
 *    poucos metros com detalhe; zoom baixo vê a volta inteira. É o "variável" que
 *    ele pediu, contínuo — nenhum salto de escala.
 *
 * 3. A 3ª REGRA DELE: "se tornando bolinhas quando muito distante". Abaixo de
 *    1,7 px/m o carro de 5,6 m teria 9 px e viraria borrão; a partir daí ele é
 *    desenhado como bolinha com a cor da equipe — legível, de propósito.
 *
 * 4. POSIÇÃO NÃO É INVENTADA. Cada carro vem de `posicaoDoCarro`, com o gap real
 *    do motor sobre a duração da volta. Quem está 8,4 s atrás num circuito de
 *    72 s aparece 11,7% de volta atrás.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { carroPorCor } from '@/services/car2dSprite'
import { carregarPista, posicaoDoCarro, type Pista } from '@/services/pistaViva'
import type { Circuit } from '@/data/game'

export interface CarroNaPista {
  driverId: string
  sigla: string
  cor: string
  gapS: number
  posicao: number
  isPlayer: boolean
  noBox?: boolean
  dnf?: boolean
  composto?: string
}

export interface PistaVivaCanvasProps {
  circuit: Circuit
  carros: CarroNaPista[]
  volta: number
  fracaoVolta: number
  duracaoVoltaS: number
  totalVoltas: number
  focoDriverId?: string | null
  onFocar?: (driverId: string) => void
  alturaPx?: number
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

const ESCALA_DETALHE = 3.4
const LIMITE_BOLINHA = 1.7

const CORES_PNEU: Record<string, string> = {
  SOFT: '#e33b3b',
  MEDIUM: '#f0c93a',
  HARD: '#e6e8ec',
  INTERMEDIATE: '#3fc46a',
  WET: '#3a7de3',
}

let spriteCache: HTMLImageElement | null = null
let spritePronto = false
let spriteErro = false

function spriteCarros(): HTMLImageElement | null {
  if (spritePronto) return spriteCache
  if (spriteErro) return null
  if (!spriteCache) {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (!img.naturalWidth) {
        spriteErro = true
        return
      }
      spriteCache = img
      spritePronto = true
    }
    img.onerror = () => {
      spriteErro = true
    }
    img.src =
      'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/kcrcjp9t3s07sdh/carros_f1_2d_v1_hfasntqdzh.webp'
  }
  return null
}

/** Desenha a pista inteira, em metros, num canvas de cache. */
function renderizarPista(pista: Pista): HTMLCanvasElement {
  const n = pista.pts.length
  const xs = pista.pts.map((p) => p[0])
  const ys = pista.pts.map((p) => p[1])
  const minX = Math.min(...xs) - 80
  const maxX = Math.max(...xs) + 80
  const minY = Math.min(...ys) - 80
  const maxY = Math.max(...ys) + 80
  const largM = maxX - minX
  const altM = maxY - minY
  const e = ESCALA_DETALHE

  const cv = document.createElement('canvas')
  cv.width = Math.max(64, Math.round(largM * e))
  cv.height = Math.max(64, Math.round(altM * e))
  const g = cv.getContext('2d')
  if (!g) return cv

  const X = (x: number) => (x - minX) * e
  const Y = (y: number) => (y - minY) * e
  const pts = pista.pts
  const nrm = pista.normais
  const meio = pista.larguraM / 2

  g.fillStyle = GRAMA_A
  g.fillRect(0, 0, cv.width, cv.height)
  g.fillStyle = GRAMA_B
  const faixaM = 26
  for (let y = 0; y < altM; y += faixaM * 2) {
    g.fillRect(0, Y(minY + y), cv.width, faixaM * e)
  }

  const fita = (offset: number, largura: number, i0 = 0, i1 = n) => {
    g.beginPath()
    for (let i = i0; i < i1; i++) {
      const p = pts[i % n]
      const q = nrm[i % n]
      const x = p[0] + q[0] * offset
      const y = p[1] + q[1] * offset
      if (i === i0) g.moveTo(X(x), Y(y))
      else g.lineTo(X(x), Y(y))
    }
    const off2 = offset + (offset >= 0 ? largura : -largura)
    for (let i = i1 - 1; i >= i0; i--) {
      const p = pts[i % n]
      const q = nrm[i % n]
      g.lineTo(X(p[0] + q[0] * off2), Y(p[1] + q[1] * off2))
    }
    g.closePath()
  }

  // 1. área de escape, só nas curvas
  for (const trecho of pista.curvas) {
    const i0 = Math.max(0, trecho.i0 - 5)
    const i1 = Math.min(n, trecho.i1 + 6)
    if (i1 - i0 < 3) continue
    g.fillStyle = CASCALHO
    fita(-(meio + pista.escapeM), pista.escapeM * 2, i0, i1)
    g.fill()
    g.fillStyle = CASCALHO2
    fita(-(meio + pista.escapeM * 0.55), pista.escapeM * 1.1, i0, i1)
    g.fill()
  }

  // 2. asfalto + trilha de borracha
  g.fillStyle = ASFALTO
  fita(-meio, pista.larguraM)
  g.fill()
  g.fillStyle = TRILHA
  fita(-meio * 0.45, meio * 0.9)
  g.fill()

  // 3. zebra vermelha e branca nos dois bordos
  const bloco = Math.max(2, Math.round(3.5 / 3))
  for (let i = 0; i < n; i += bloco) {
    const i1 = Math.min(n, i + bloco + 1)
    if (i1 - i < 2) continue
    g.fillStyle = Math.floor(i / bloco) % 2 === 0 ? ZEBRA_V : ZEBRA_B
    for (const lado of [1, -1]) {
      g.beginPath()
      for (let j = i; j < i1; j++) {
        const p = pts[j]
        const q = nrm[j]
        const x = p[0] + q[0] * lado * meio
        const y = p[1] + q[1] * lado * meio
        if (j === i) g.moveTo(X(x), Y(y))
        else g.lineTo(X(x), Y(y))
      }
      for (let j = i1 - 1; j >= i; j--) {
        const p = pts[j]
        const q = nrm[j]
        g.lineTo(X(p[0] + q[0] * lado * (meio + 1.3)), Y(p[1] + q[1] * lado * (meio + 1.3)))
      }
      g.closePath()
      g.fill()
    }
  }

  // 4. linha branca por dentro da zebra
  g.strokeStyle = BRANCO
  g.lineWidth = Math.max(1, 0.28 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = nrm[i % n]
      const x = p[0] + q[0] * lado * (meio + 1.5)
      const y = p[1] + q[1] * lado * (meio + 1.5)
      if (i === 0) g.moveTo(X(x), Y(y))
      else g.lineTo(X(x), Y(y))
    }
    g.stroke()
  }

  // 5. arquibancada na reta mais longa
  const { i0: r0, i1: r1 } = pista.reta
  if (r1 - r0 > 12) {
    for (let k = 0; k < 7; k++) {
      g.fillStyle = k % 2 === 0 ? ARQ_A : ARQ_B
      fita(meio + 21 + k * 3.4, 2.9, r0, r1)
      g.fill()
    }
    g.fillStyle = TELHADO
    fita(meio + 18, 2.4, r0, r1)
    g.fill()
  }

  // 6. muro de proteção
  g.strokeStyle = MURO
  g.lineWidth = Math.max(1, 0.45 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = nrm[i % n]
      const x = p[0] + q[0] * lado * (meio + 2.2)
      const y = p[1] + q[1] * lado * (meio + 2.2)
      if (i === 0) g.moveTo(X(x), Y(y))
      else g.lineTo(X(x), Y(y))
    }
    g.stroke()
  }

  // 7. linha de chegada em xadrez
  {
    const idx = Math.floor(pista.chegada * n) % n
    const p = pts[idx]
    const q = nrm[idx]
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

  // 8. trajeto do box
  if (pista.pit && pista.pit.length > 2) {
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.strokeStyle = '#2f3238'
    g.lineWidth = Math.max(3, 7 * e)
    g.beginPath()
    pista.pit.forEach((p, i) => {
      if (i === 0) g.moveTo(X(p[0]), Y(p[1]))
      else g.lineTo(X(p[0]), Y(p[1]))
    })
    g.stroke()
    g.strokeStyle = '#5b6472'
    g.lineWidth = Math.max(1, 1.2 * e)
    g.stroke()
  }

  cv.dataset.minX = String(minX)
  cv.dataset.minY = String(minY)
  cv.dataset.escala = String(e)
  return cv
}

export function PistaVivaCanvas({
  circuit,
  carros,
  volta,
  fracaoVolta,
  duracaoVoltaS,
  totalVoltas,
  focoDriverId,
  onFocar,
  alturaPx,
}: PistaVivaCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const cacheRef = useRef<HTMLCanvasElement | null>(null)
  const [pista, setPista] = useState<Pista | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [zoomManual, setZoomManual] = useState(1)
  const [ppm, setPpm] = useState(6)
  const [seguindo, setSeguindo] = useState<string | null>(null)
  const [alturaCss, setAlturaCss] = useState(alturaPx || 360)

  useEffect(() => {
    let ativo = true
    setPista(null)
    setErro(null)
    cacheRef.current = null
    carregarPista(circuit)
      .then((p) => {
        if (!ativo) return
        cacheRef.current = renderizarPista(p)
        setPista(p)
      })
      .catch((e) => {
        if (ativo) setErro(e instanceof Error ? e.message : 'Falha ao abrir a pista.')
      })
    return () => {
      ativo = false
    }
  }, [circuit])

  const vivo = useMemo(() => carros.filter((c) => !c.dnf), [carros])

  const alvo = useMemo(() => {
    const id = seguindo || focoDriverId
    const escolhido = id ? vivo.find((c) => c.driverId === id) : undefined
    if (escolhido) return escolhido
    const doJogador = vivo.find((c) => c.isPlayer)
    if (doJogador) return doJogador
    return [...vivo].sort((a, b) => a.posicao - b.posicao)[0] || null
  }, [vivo, focoDriverId, seguindo])

  const pilotosDoJogador = useMemo(() => carros.filter((c) => c.isPlayer), [carros])

  const desenhar = useCallback(() => {
    const cv = canvasRef.current
    const cache = cacheRef.current
    if (!cv || !cache || !pista) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const larguraCss = cv.clientWidth || 360
    const altura = alturaCss || cv.clientHeight || 360
    if (cv.width !== Math.round(larguraCss * dpr) || cv.height !== Math.round(altura * dpr)) {
      cv.width = Math.round(larguraCss * dpr)
      cv.height = Math.round(altura * dpr)
    }
    const g = cv.getContext('2d')
    if (!g) return
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.fillStyle = '#0b0d11'
    g.fillRect(0, 0, larguraCss, altura)

    const minX = Number(cache.dataset.minX || 0)
    const minY = Number(cache.dataset.minY || 0)
    const e = Number(cache.dataset.escala || ESCALA_DETALHE)

    const pos = vivo.map((c) => ({
      carro: c,
      ...posicaoDoCarro(pista, fracaoVolta, c.gapS, duracaoVoltaS),
    }))

    // ---- ZOOM VARIÁVEL ----------------------------------------------------
    // Abre conforme o pelotão se espalha. O espalhamento é medido em METROS — o
    // que importa na tela — e não em número de carros. Depois entram o ajuste
    // manual e o tamanho da tela.
    const gaps = pos.map((p) => p.carro.gapS).sort((a, b) => a - b)
    const medianaGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0
    const spreadM = (medianaGap / Math.max(1, duracaoVoltaS)) * pista.comprimentoM
    // 9 px/m é "de perto": a pista de 15 m ocupa 135 px e o carro, ~50 px.
    // 1,2 px/m é o limite em que o carro vira bolinha (regra do dono).
    const base = Math.max(1.2, 9 - spreadM * 0.0042)
    const escalaTela = Math.max(0.6, Math.min(1.65, larguraCss / 390))
    const ppmAtual = Math.max(1.15, Math.min(9, base * escalaTela * zoomManual))
    if (Math.abs(ppmAtual - ppm) > 0.02) setPpm(ppmAtual)

    const alvoPos = alvo ? pos.find((p) => p.carro.driverId === alvo.driverId) : null
    const cx = alvoPos?.x ?? 0
    const cy = alvoPos?.y ?? 0

    const k = ppmAtual / e // pixels do cache por pixel de tela
    const meiaLarg = larguraCss / 2
    const meiaAlt = altura / 2
    const origemX = (cx - minX) * e
    const origemY = (cy - minY) * e

    g.save()
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(
      cache,
      origemX - meiaLarg / k,
      origemY - meiaAlt / k,
      larguraCss / k,
      altura / k,
      0,
      0,
      larguraCss,
      altura,
    )
    g.restore()

    const paraTela = (x: number, y: number) => ({
      x: (x - cx) * ppmAtual + meiaLarg,
      y: (y - cy) * ppmAtual + meiaAlt,
    })

    const modoBolinha = ppmAtual < LIMITE_BOLINHA

    for (const p of pos) {
      const t = paraTela(p.x, p.y)
      if (t.x < -70 || t.y < -70 || t.x > larguraCss + 70 || t.y > altura + 70) continue
      const c = p.carro
      const cor = c.cor || '#8b93a7'
      const foco = alvo?.driverId === c.driverId

      if (modoBolinha) {
        g.beginPath()
        g.arc(t.x, t.y, foco ? 6 : 4, 0, Math.PI * 2)
        g.fillStyle = cor
        g.fill()
        g.lineWidth = foco ? 2 : 1
        g.strokeStyle = foco ? '#ffffff' : 'rgba(0,0,0,.65)'
        g.stroke()
        const composto = CORES_PNEU[String(c.composto || '').toUpperCase()]
        if (composto) {
          g.beginPath()
          g.arc(t.x, t.y, foco ? 8.5 : 6.5, 0, Math.PI * 2)
          g.strokeStyle = composto
          g.lineWidth = 1.4
          g.stroke()
        }
        if (c.posicao <= 3 || foco) {
          g.font = '700 9px ui-monospace, monospace'
          g.fillStyle = '#ffffff'
          g.textAlign = 'center'
          g.fillText(String(c.posicao), t.x, t.y - (foco ? 13 : 8))
        }
        continue
      }

      const comprimentoPx = Math.max(14, 5.6 * ppmAtual)
      const sprite = spriteCarros()
      if (sprite) {
        const { col, row } = carroPorCor(cor)
        const celL = 160
        const celA = 256
        const alturaDesenho = comprimentoPx * 1.1
        const larguraDesenho = alturaDesenho * (celL / celA)
        g.save()
        g.translate(t.x, t.y)
        // a arte do acervo tem o nariz para CIMA: +90° alinha ao eixo da pista
        g.rotate(((p.anguloGraus + 90) * Math.PI) / 180)
        g.shadowColor = 'rgba(0,0,0,.6)'
        g.shadowBlur = Math.max(2, comprimentoPx * 0.2)
        g.shadowOffsetX = comprimentoPx * 0.05
        g.shadowOffsetY = comprimentoPx * 0.08
        g.drawImage(
          sprite,
          col * celL,
          row * celA,
          celL,
          celA,
          -larguraDesenho / 2,
          -alturaDesenho / 2,
          larguraDesenho,
          alturaDesenho,
        )
        g.restore()
      } else {
        g.fillStyle = cor
        g.fillRect(
          t.x - comprimentoPx / 2,
          t.y - comprimentoPx / 4,
          comprimentoPx,
          comprimentoPx / 2,
        )
      }

      if (foco) {
        g.beginPath()
        g.arc(t.x, t.y, comprimentoPx * 0.8, 0, Math.PI * 2)
        g.strokeStyle = 'rgba(0,214,190,.95)'
        g.lineWidth = 1.8
        g.setLineDash([4, 3])
        g.stroke()
        g.setLineDash([])
      }

      if (foco || (ppmAtual > 3.4 && c.posicao <= 3)) {
        const txt = foco ? `${c.sigla} · P${c.posicao}` : `P${c.posicao} ${c.sigla}`
        g.font = '700 10px ui-monospace, monospace'
        const larg = g.measureText(txt).width + 10
        const bx = t.x - larg / 2
        const by = t.y - comprimentoPx * 0.98
        g.fillStyle = 'rgba(8,10,14,.9)'
        g.beginPath()
        g.roundRect(bx, by, larg, 15, 4)
        g.fill()
        g.strokeStyle = foco ? 'rgba(0,214,190,.9)' : 'rgba(255,255,255,.22)'
        g.lineWidth = 1
        g.stroke()
        g.fillStyle = foco ? '#00d6be' : '#dfe3ea'
        g.textAlign = 'center'
        g.fillText(txt, t.x, by + 11)
      }
    }

    const hud = `VOLTA ${Math.max(1, Math.min(volta, totalVoltas))}/${totalVoltas}`
    g.font = '700 10px ui-monospace, monospace'
    g.textAlign = 'left'
    const wHud = g.measureText(hud).width + 16
    g.fillStyle = 'rgba(8,10,14,.85)'
    g.beginPath()
    g.roundRect(8, 8, wHud, 20, 5)
    g.fill()
    g.fillStyle = '#eef1f6'
    g.fillText(hud, 16, 22)
  }, [
    pista,
    vivo,
    fracaoVolta,
    duracaoVoltaS,
    volta,
    totalVoltas,
    alvo,
    zoomManual,
    ppm,
    alturaCss,
  ])

  useEffect(() => {
    const id = requestAnimationFrame(desenhar)
    return () => cancelAnimationFrame(id)
  }, [desenhar])

  useEffect(() => {
    const aoRedimensionar = () => {
      setAlturaCss(alturaPx || 360)
      desenhar()
    }
    window.addEventListener('resize', aoRedimensionar)
    return () => window.removeEventListener('resize', aoRedimensionar)
  }, [desenhar, alturaPx])

  const altura = alturaPx || alturaCss

  return (
    <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-[#0b0d11]">
      {erro && (
        <div className="p-6 text-xs font-mono text-red-300">
          {erro}
          <div className="mt-1 text-[10px] text-muted-foreground">
            O traçado vem do SVG oficial do circuito.
          </div>
        </div>
      )}
      {!erro && !pista && (
        <div
          className="flex items-center justify-center text-xs font-mono text-muted-foreground"
          style={{ height: altura }}
        >
          Convertendo o traçado para metros…
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="w-full block touch-manipulation"
        style={{ height: altura }}
        aria-label={`Pista de ${circuit.nome} vista de cima`}
      />

      {/* "podendo alternar entre eles": os carros da equipe do jogador */}
      <div className="absolute top-2 right-2 flex flex-col gap-1 items-end">
        {pilotosDoJogador.map((c) => {
          const ativo = alvo?.driverId === c.driverId
          return (
            <button
              key={c.driverId}
              type="button"
              onClick={() => {
                setSeguindo(c.driverId)
                onFocar?.(c.driverId)
              }}
              className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-mono font-bold backdrop-blur transition-colors ${
                ativo
                  ? 'border-primary bg-primary/25 text-primary'
                  : 'border-white/15 bg-black/65 text-slate-200 hover:border-white/35'
              }`}
              title={`Acompanhar ${c.sigla}`}
            >
              <span className="w-2 h-2 rounded-sm" style={{ background: c.cor }} />
              {c.sigla}
            </button>
          )
        })}
      </div>

      <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 px-1.5 py-1 backdrop-blur">
        <button
          type="button"
          onClick={() => setZoomManual((z) => Math.max(0.55, z / 1.35))}
          className="w-6 h-6 rounded text-slate-200 hover:bg-white/10 font-bold leading-none"
          title="Afastar"
          aria-label="Afastar"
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
          aria-label="Aproximar"
        >
          +
        </button>
      </div>
    </div>
  )
}
