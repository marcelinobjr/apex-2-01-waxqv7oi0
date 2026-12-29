/**
 * PISTA-FISICA-01 (29/12/2026) — A PISTA COM OS CARROS DIRIGINDO.
 *
 * DECISÃO DO DONO: "vamos começar com apenas dois carros da mesma equipe pra
 * facilitar, depois colocamos os outros. vamos pensar primeiro na fisica da
 * corrida. nao quero os carros nos trilhos, quero os carros acelerando,
 * fretando, pegando traçados diferentes, pegando as tangentes, zebras, chegando
 * no limite, por vezes rodando, saindo de frente, desgastando pneus".
 *
 * COMO ESTE COMPONENTE FUNCIONA:
 *
 * 1. A PISTA É DESENHADA UMA VEZ, do traçado suavizado em metros (Catmull-Rom a
 *    cada 2 m), num canvas do tamanho do circuito × a escala de detalhe. Grama,
 *    escape, zebra, asfalto, muro e arquibancada não mudam com o zoom.
 *
 * 2. A CADA QUADRO a cena avança (`avancar`): a física integra os dois carros e
 *    devolve posição, ângulo, velocidade e estado do pneu de cada um. O carro
 *    NÃO está no trilho — `off` é o deslocamento dele em metros do centro, e o
 *    ângulo inclui a derrapagem.
 *
 * 3. O ZOOM é variável (decisão dele): perto no começo, abrindo conforme o
 *    pelotão se espalha; abaixo de 1,7 px/m o carro vira bolinha.
 *
 * 4. A HUD mostra o que a física está fazendo: velocidade, uso do pneu, desgaste
 *    e os avisos de RODANDO / SAINDO DE FRENTE / NA ZEBRA.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Circuit } from '@/data/game'
import {
  avancar,
  montarCena,
  prepararPista,
  type CarroDesenhado,
  type Cena,
  type PilotoDaCena,
} from '@/services/cenaCorrida'
import { carroPorCor } from '@/services/car2dSprite'
import type { Composto, Linha } from '@/services/fisicaCarro'

export interface PistaFisicaProps {
  circuit: Circuit
  /** Traçado em metros (do SVG do circuito). */
  pontos: Array<[number, number]>
  larguraM: number
  /** Os dois carros da equipe do jogador. */
  pilotos: Array<{
    driverId: string
    sigla: string
    cor: string
    composto?: Composto
    gapS?: number
  }>
  alturaPx?: number
  /** Está rodando. */
  tocando: boolean
  velocidadeTela: number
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

function renderizarPista(
  pts: Array<[number, number]>,
  normais: Array<[number, number]>,
  curvaturas: number[],
  larguraM: number,
  comprimentoM: number,
): { canvas: HTMLCanvasElement; minX: number; minY: number } {
  const n = pts.length
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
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
  if (!g) return { canvas: cv, minX, minY }

  const X = (x: number) => (x - minX) * e
  const Y = (y: number) => (y - minY) * e
  const meio = larguraM / 2

  g.fillStyle = GRAMA_A
  g.fillRect(0, 0, cv.width, cv.height)
  g.fillStyle = GRAMA_B
  for (let y = 0; y < altM; y += 52) {
    g.fillRect(0, Y(minY + y), cv.width, 26 * e)
  }

  const fita = (offset: number, largura: number, i0 = 0, i1 = n) => {
    g.beginPath()
    for (let i = i0; i < i1; i++) {
      const p = pts[i % n]
      const q = normais[i % n]
      if (i === i0) g.moveTo(X(p[0] + q[0] * offset), Y(p[1] + q[1] * offset))
      else g.lineTo(X(p[0] + q[0] * offset), Y(p[1] + q[1] * offset))
    }
    const off2 = offset + (offset >= 0 ? largura : -largura)
    for (let i = i1 - 1; i >= i0; i--) {
      const p = pts[i % n]
      const q = normais[i % n]
      g.lineTo(X(p[0] + q[0] * off2), Y(p[1] + q[1] * off2))
    }
    g.closePath()
  }

  // área de escape nas curvas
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
    fita(-(meio + 26), 52, i0, i1)
    g.fill()
    g.fillStyle = CASCALHO2
    fita(-(meio + 14), 28, i0, i1)
    g.fill()
  }

  // asfalto
  g.fillStyle = ASFALTO
  fita(-meio, larguraM)
  g.fill()
  g.fillStyle = TRILHA
  fita(-meio * 0.45, meio * 0.9)
  g.fill()

  // zebra
  const bloco = Math.max(4, Math.round(3.5 / 2))
  for (let i = 0; i < n; i += bloco) {
    const i1 = Math.min(n, i + bloco + 1)
    if (i1 - i < 2) continue
    g.fillStyle = Math.floor(i / bloco) % 2 === 0 ? ZEBRA_V : ZEBRA_B
    for (const lado of [1, -1]) {
      g.beginPath()
      for (let j = i; j < i1; j++) {
        const p = pts[j]
        const q = normais[j]
        if (j === i) g.moveTo(X(p[0] + q[0] * lado * meio), Y(p[1] + q[1] * lado * meio))
        else g.lineTo(X(p[0] + q[0] * lado * meio), Y(p[1] + q[1] * lado * meio))
      }
      for (let j = i1 - 1; j >= i; j--) {
        const p = pts[j]
        const q = normais[j]
        g.lineTo(X(p[0] + q[0] * lado * (meio + 1.3)), Y(p[1] + q[1] * lado * (meio + 1.3)))
      }
      g.closePath()
      g.fill()
    }
  }

  // linha branca
  g.strokeStyle = BRANCO
  g.lineWidth = Math.max(1, 0.3 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = normais[i % n]
      if (i === 0)
        g.moveTo(X(p[0] + q[0] * lado * (meio + 1.5)), Y(p[1] + q[1] * lado * (meio + 1.5)))
      else g.lineTo(X(p[0] + q[0] * lado * (meio + 1.5)), Y(p[1] + q[1] * lado * (meio + 1.5)))
    }
    g.stroke()
  }

  // arquibancada na reta mais longa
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

  // muro
  g.strokeStyle = MURO
  g.lineWidth = Math.max(1, 0.45 * e)
  for (const lado of [1, -1]) {
    g.beginPath()
    for (let i = 0; i <= n; i++) {
      const p = pts[i % n]
      const q = normais[i % n]
      if (i === 0)
        g.moveTo(X(p[0] + q[0] * lado * (meio + 2.2)), Y(p[1] + q[1] * lado * (meio + 2.2)))
      else g.lineTo(X(p[0] + q[0] * lado * (meio + 2.2)), Y(p[1] + q[1] * lado * (meio + 2.2)))
    }
    g.stroke()
  }

  // linha de chegada em xadrez (assume s=0 do traçado)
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

  void comprimentoM
  return { canvas: cv, minX, minY }
}

export function PistaFisica({
  circuit,
  pontos,
  larguraM,
  pilotos,
  alturaPx = 420,
  tocando,
  velocidadeTela,
  aoAtualizar,
}: PistaFisicaProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const cacheRef = useRef<{ canvas: HTMLCanvasElement; minX: number; minY: number } | null>(null)
  const cenaRef = useRef<Cena | null>(null)
  const rafRef = useRef<number | null>(null)
  const ultimoTsRef = useRef(0)

  const [carros, setCarros] = useState<CarroDesenhado[]>([])
  const [ppm, setPpm] = useState(6)
  const [erro, setErro] = useState<string | null>(null)
  const [zoomManual, setZoomManual] = useState(1)
  const [pronto, setPronto] = useState(false)

  // ------------------------------------------------------------- montar cena
  useEffect(() => {
    let ativo = true
    setPronto(false)
    setErro(null)
    try {
      const pista = prepararPista(pontos, larguraM)
      const cena = montarCena(
        pista,
        pilotos.map((p, idx) => ({
          driverId: p.driverId,
          sigla: p.sigla,
          cor: p.cor,
          composto: p.composto || (idx === 0 ? 'SOFT' : 'MEDIUM'),
          // LINHAS DIFERENTES de propósito: é o "traçados diferentes" que ele
          // pediu. O primeiro vai de tangente limpa; o segundo é mais agressivo,
          // erra mais e usa a interna.
          linha: (idx === 0 ? 'tangente' : 'interna') as Linha,
          agressividade: idx === 0 ? 0.9 : 1.0,
          erro: idx === 0 ? 0.05 : 0.3,
          semente: idx === 0 ? 0.13 : 0.72,
          gapS: p.gapS || 0,
        })),
      )
      cenaRef.current = cena
      cacheRef.current = renderizarPista(
        pista.pts,
        pista.normais,
        pista.curvaturas,
        pista.larguraM,
        pista.comprimentoM,
      )
      if (ativo) {
        setPronto(true)
        setCarros(
          cena.pilotos.map((p) => ({
            driverId: p.driverId,
            sigla: p.sigla,
            cor: p.cor,
            composto: p.composto,
            x: 0,
            y: 0,
            angulo: 0,
            velKmh: 0,
            usoPneu: 0,
            desgaste: 0,
            temperaturaPneu: 90,
            escorregamento: 0,
            rodando: false,
            saindoDeFrente: false,
            naZebra: false,
            foraDaPista: false,
            voltas: 0,
            tempoVolta: 0,
            melhorVolta: 0,
            totalM: 0,
          })),
        )
      }
    } catch (e) {
      if (ativo) setErro(e instanceof Error ? e.message : 'Falha ao preparar a pista.')
    }
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuit.id, pilotos.map((p) => p.driverId).join(','), larguraM])

  // ------------------------------------------------------------- desenhar
  const desenhar = useCallback(
    (lista: CarroDesenhado[]) => {
      const cv = canvasRef.current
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

      const e = ESCALA_DETALHE
      const { minX, minY } = cache

      // ---- zoom: perto, abrindo conforme os carros se separam -------------
      const vivos = lista.filter((c) => c.x !== 0 || c.y !== 0)
      let separacao = 0
      for (let i = 0; i < vivos.length; i++) {
        for (let j = i + 1; j < vivos.length; j++) {
          separacao = Math.max(
            separacao,
            Math.hypot(vivos[i].x - vivos[j].x, vivos[i].y - vivos[j].y),
          )
        }
      }
      const base = Math.max(1.2, 8.5 - separacao * 0.014)
      const escalaTela = Math.max(0.6, Math.min(1.7, larguraCss / 390))
      const ppmAtual = Math.max(1.15, Math.min(9.5, base * escalaTela * zoomManual))
      if (Math.abs(ppmAtual - ppm) > 0.02) setPpm(ppmAtual)

      // ---- câmera segue o primeiro carro ---------------------------------
      const foco = vivos[0] || { x: 0, y: 0 }
      const cx = foco.x
      const cy = foco.y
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

      const paraTela = (x: number, y: number) => ({
        x: (x - cx) * ppmAtual + meiaLarg,
        y: (y - cy) * ppmAtual + meiaAlt,
      })
      const modoBolinha = ppmAtual < LIMITE_BOLINHA

      for (const c of vivos) {
        const t = paraTela(c.x, c.y)
        const comprimentoPx = Math.max(16, 5.6 * ppmAtual)
        const ehFoco = c === vivos[0]

        // marcas de pneu quando derrapa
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
        } else {
          const sprite = spriteCarros()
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
          } else {
            g.save()
            g.translate(t.x, t.y)
            g.rotate(c.angulo)
            g.fillStyle = c.cor
            g.fillRect(-comprimentoPx / 2, -comprimentoPx / 5, comprimentoPx, comprimentoPx / 2.5)
            g.restore()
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

          // rótulo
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
        }

        // avisos de física, no carro
        const aviso = c.rodando
          ? 'RODOU'
          : c.saindoDeFrente
            ? 'DE FRENTE'
            : c.naZebra
              ? 'ZEBRA'
              : ''
        if (aviso && !modoBolinha) {
          g.font = '800 9px ui-monospace, monospace'
          g.textAlign = 'center'
          const cor = c.rodando ? '#f25f5c' : c.saindoDeFrente ? '#f4a259' : '#9aa3b2'
          g.fillStyle = 'rgba(8,10,14,.9)'
          const w2 = g.measureText(aviso).width + 8
          g.beginPath()
          g.roundRect(t.x - w2 / 2, t.y + comprimentoPx * 0.75, w2, 13, 3)
          g.fill()
          g.fillStyle = cor
          g.fillText(aviso, t.x, t.y + comprimentoPx * 0.75 + 10)
        }
      }
    },
    [alturaPx, ppm, zoomManual],
  )

  // ------------------------------------------------------------- animação
  useEffect(() => {
    if (!pronto) return
    if (!tocando) {
      // pausado: desenha o estado atual e para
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
        const lista = avancar(cena, dt, velocidadeTela)
        setCarros(lista)
        aoAtualizar?.(lista)
        desenhar(lista)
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

  const hud = useMemo(
    () =>
      carros.map((c) => {
        const pneu = Math.min(100, Math.round(c.usoPneu * 100))
        return { ...c, pneu }
      }),
    [carros],
  )

  return (
    <div className="relative rounded-2xl overflow-hidden border border-border/50 bg-[#0b0d11]">
      {erro && <div className="p-6 text-xs font-mono text-red-300">{erro}</div>}
      <canvas
        ref={canvasRef}
        className="w-full block touch-manipulation"
        style={{ height: alturaPx }}
        aria-label={`Pista de ${circuit.nome} com física`}
      />

      {/* HUD: o que a física está fazendo */}
      <div className="absolute top-2 left-2 right-2 flex flex-wrap gap-1.5 pointer-events-none">
        {hud.map((c) => (
          <div
            key={c.driverId}
            className="flex items-center gap-2 rounded-lg border border-white/15 bg-black/70 px-2 py-1 backdrop-blur"
          >
            <span className="w-2 h-2 rounded-sm" style={{ background: c.cor }} />
            <span className="text-[10px] font-black font-mono text-white">{c.sigla}</span>
            <span className="text-[10px] font-mono text-slate-300">
              {Math.round(c.velKmh)} km/h
            </span>
            <span
              className="text-[10px] font-mono"
              style={{
                color: c.pneu > 100 ? '#f25f5c' : c.pneu > 85 ? '#f4a259' : '#69c779',
              }}
              title="Uso do pneu (100% = no limite)"
            >
              {c.pneu}%
            </span>
            <span className="text-[9px] font-mono text-slate-500" title="Desgaste do pneu">
              dsg {Math.round(c.desgaste * 100)}%
            </span>
            {c.melhorVolta > 0 && (
              <span className="text-[9px] font-mono text-cyan-300">
                {c.melhorVolta.toFixed(2)}s
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg border border-white/15 bg-black/70 px-1.5 py-1 backdrop-blur">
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
