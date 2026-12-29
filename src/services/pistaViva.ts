/**
 * PISTA-VIVA-01 (29/12/2026) — O TRAÇADO EM METROS.
 *
 * PEDIDO DO DONO: "temos que construir as pistas de perto, com largura, zebras,
 * arquibancadas, áreas de escape. a visualização deve ser de perto mostrando os
 * meus carros, podendo alternar entre eles."
 *
 * O QUE EXISTIA: `CircuitLiveMap` desenhava o traçado como um caminho fino num
 * SVG de 1600×900, com os carros como círculos de raio fixo. Não havia LARGURA,
 * nem escala, nem zebra, nem escape — era um mini-mapa, e o dono foi direto:
 * "a corrida 2d nao ficou nada do que queríamos".
 *
 * O QUE ESTE SERVIÇO ENTREGA: a mesma geometria oficial (o `#track` do SVG
 * canônico) convertida para METROS, com a régua real de cada circuito. A régua
 * está em `public/pistas-meta.json` (`mpp` = metros por pixel do desenho) e a
 * largura da pista também (`largura_m`, 11 m em Mônaco, 15 m em Interlagos).
 * A partir daí tudo é medido em metros: carro de 5,6 m, zebra de 1,3 m, escape
 * de 26 m, arquibancada de 24 m.
 *
 * POR QUE ISSO IMPORTA: sem escala, "de perto" é impossível. O zoom do jogo tem
 * de ser um número em pixels por metro — e para isso o traçado precisa estar em
 * metros. Este é o alicerce; o desenho vive em `PistaVivaCanvas`.
 *
 * ARMADILHA MEDIDA (não repetir): `#track` NÃO começa na linha de chegada. O SVG
 * declara onde ela fica em `data-progress` do `#finish_line` (Silverstone 0,51561;
 * Interlagos 0,98566). Usar o começo do desenho como largada põe o carro
 * atravessando a faixa no meio da volta — foi o defeito MAPA-FINISH-01, que
 * afetava Silverstone em 3.022 m. Aqui a chegada é sempre aplicada.
 */

import { assetsResolver } from '@/services/assetsResolver'
import type { Circuit } from '@/data/game'

export interface Pista {
  id: string
  nome: string
  /** Pontos do traçado em METROS, centrados na origem. */
  pts: Array<[number, number]>
  /** Normal (perpendicular) de cada ponto, unitária — dá o eixo da pista. */
  normais: Array<[number, number]>
  /** Comprimento real do traçado, em metros. */
  comprimentoM: number
  /** Largura real da pista, em metros (11 ou 15 no catálogo). */
  larguraM: number
  /** Onde a linha de chegada cai no traçado, como fração 0..1. */
  chegada: number
  /** Metros por pixel do desenho original (a régua do circuito). */
  mpp: number
  /** Raio da área de escape, em metros. */
  escapeM: number
  /** O mesmo traçado, como `Path2D` em metros — o desenho usa isto. */
  path: Path2D | null
  /** Trechos de curva (índices), onde a área de escape aparece. */
  curvas: Array<{ i0: number; i1: number }>
  /** Trecho reto mais longo (índices) — onde fica a arquibancada. */
  reta: { i0: number; i1: number }
  /** Trajeto do box, em metros (quando o SVG declara `#pit`). */
  pit: Array<[number, number]> | null
  pitPath: Path2D | null
}

interface MetaPista {
  id: string
  nome: string
  svg: string
  mpp: number
  km: number
  largura_m: number
  chegada: number
  inv: boolean
}

const cacheMeta = new Map<string, MetaPista>()
const cachePista = new Map<string, Pista>()

async function carregarMeta(id: string): Promise<MetaPista> {
  if (cacheMeta.size === 0) {
    const res = await fetch('/pistas-meta.json')
    if (!res.ok) throw new Error(`Lista de pistas indisponível (HTTP ${res.status}).`)
    const lista = (await res.json()) as MetaPista[]
    for (const m of lista) cacheMeta.set(m.id, m)
  }
  const meta = cacheMeta.get(id)
  if (!meta) throw new Error(`O circuito ${id} não está na lista de pistas.`)
  return meta
}

/** Caminho oculto no DOM, para poder usar `getPointAtLength` do navegador. */
function amostrarCaminho(d: string, passoM: number, mpp: number): Array<[number, number]> {
  const ns = 'http://www.w3.org/2000/svg'
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText =
    'position:absolute;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none'
  const svg = document.createElementNS(ns, 'svg')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', d)
  svg.appendChild(path)
  host.appendChild(svg)
  document.body.appendChild(host)

  try {
    const totalPx = path.getTotalLength()
    if (!Number.isFinite(totalPx) || totalPx <= 0) {
      throw new Error('O traçado do circuito não tem comprimento válido.')
    }
    const totalM = totalPx * mpp
    const passoPx = Math.max(0.35, passoM / mpp)
    const n = Math.max(64, Math.round(totalPx / passoPx))
    const pts: Array<[number, number]> = []
    for (let i = 0; i < n; i++) {
      const p = path.getPointAtLength((i / n) * totalPx)
      pts.push([p.x * mpp, p.y * mpp])
    }
    return pts
  } finally {
    host.remove()
  }
}

function normaisDe(pts: Array<[number, number]>): Array<[number, number]> {
  const n = pts.length
  const out: Array<[number, number]> = []
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 2 + n) % n]
    const b = pts[(i + 2) % n]
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const m = Math.hypot(dx, dy) || 1
    out.push([-dy / m, dx / m])
  }
  // Suaviza: o traçado vem amostrado de um desenho à mão e o serrilhado aparece
  // na zebra e no muro, que são desenhados ao longo da normal.
  for (let passada = 0; passada < 3; passada++) {
    const tmp: Array<[number, number]> = []
    for (let i = 0; i < n; i++) {
      const a = out[(i - 1 + n) % n]
      const b = out[i]
      const c = out[(i + 1) % n]
      tmp.push([(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4])
    }
    for (let i = 0; i < n; i++) {
      const m = Math.hypot(tmp[i][0], tmp[i][1]) || 1
      out[i] = [tmp[i][0] / m, tmp[i][1] / m]
    }
  }
  return out
}

function curvatura(pts: Array<[number, number]>, i: number, janela = 8): number {
  const n = pts.length
  const a = pts[(i - janela + n) % n]
  const b = pts[i]
  const c = pts[(i + janela) % n]
  const abx = b[0] - a[0]
  const aby = b[1] - a[1]
  const bcx = c[0] - b[0]
  const bcy = c[1] - b[1]
  const cross = abx * bcy - aby * bcx
  const comp = Math.hypot(bcx, bcy) || 1
  // 1/raio aproximado, escalado para um número legível
  return (cross / (comp * comp)) * 60
}

/** Trechos onde há curva de verdade — é onde entra a área de escape. */
function trechosDeCurva(pts: Array<[number, number]>): Array<{ i0: number; i1: number }> {
  const n = pts.length
  const idx: number[] = []
  for (let i = 0; i < n; i++) {
    if (Math.abs(curvatura(pts, i)) > 1.1) idx.push(i)
  }
  if (idx.length === 0) return []
  const blocos: Array<{ i0: number; i1: number }> = []
  let ini = idx[0]
  let ant = idx[0]
  for (let k = 1; k < idx.length; k++) {
    if (idx[k] - ant <= 4) {
      ant = idx[k]
      continue
    }
    blocos.push({ i0: ini, i1: ant })
    ini = idx[k]
    ant = idx[k]
  }
  blocos.push({ i0: ini, i1: ant })
  return blocos
}

/** O trecho mais reto e longo — onde a arquibancada faz sentido. */
function maiorReta(pts: Array<[number, number]>): { i0: number; i1: number } {
  const n = pts.length
  const janela = Math.max(20, Math.round(n * 0.06))
  let melhor = Number.POSITIVE_INFINITY
  let i0 = 0
  for (let i = 0; i < n - janela; i += 2) {
    let soma = 0
    for (let j = i; j < i + janela; j += 4) soma += Math.abs(curvatura(pts, j % n))
    if (soma < melhor) {
      melhor = soma
      i0 = i
    }
  }
  return { i0, i1: i0 + janela }
}

function pontosParaPath(pts: Array<[number, number]>, fechar = true): Path2D | null {
  if (typeof Path2D === 'undefined' || pts.length < 3) return null
  const p = new Path2D()
  p.moveTo(pts[0][0], pts[0][1])
  for (let i = 1; i < pts.length; i++) p.lineTo(pts[i][0], pts[i][1])
  if (fechar) p.closePath()
  return p
}

/**
 * Carrega a pista de um circuito em metros. Memoriza por id: a conversão usa
 * `getPointAtLength` (que é caro) e não precisa acontecer duas vezes.
 */
export async function carregarPista(circuit: Circuit, urlSvg?: string): Promise<Pista> {
  const id = String(circuit.id)
  const cache = cachePista.get(id)
  if (cache) return cache

  const meta = await carregarMeta(id)
  const url = urlSvg || assetsResolver.circuitSvg(circuit.id)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Traçado de ${circuit.nome} indisponível (HTTP ${res.status}).`)
  const texto = await res.text()

  const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
  const track = doc.querySelector('path#track') || doc.querySelector('path')
  if (!track) throw new Error(`O SVG de ${circuit.nome} não tem o caminho da pista.`)
  const d = track.getAttribute('d') || ''
  if (!d) throw new Error(`O caminho da pista de ${circuit.nome} está vazio.`)

  const mpp = meta.mpp
  const pontos = amostrarCaminho(d, 3, mpp)
  if (meta.inv) pontos.reverse()

  // Centra na origem: o desenho pode estar em qualquer canto do viewBox.
  const cx = pontos.reduce((s, p) => s + p[0], 0) / pontos.length
  const cy = pontos.reduce((s, p) => s + p[1], 0) / pontos.length
  const pts = pontos.map(([x, y]) => [x - cx, y - cy] as [number, number])

  const normais = normaisDe(pts)
  const comprimentoM = pts.reduce((soma, p, i) => {
    const q = pts[(i + 1) % pts.length]
    return soma + Math.hypot(q[0] - p[0], q[1] - p[1])
  }, 0)

  // A chegada vem do `data-progress` da linha desenhada; o catálogo é a reserva.
  const linhaChegada = doc.querySelector('#finish_line')
  const progressoLinha = Number(linhaChegada?.getAttribute('data-progress'))
  const chegada =
    Number.isFinite(progressoLinha) && progressoLinha > 0
      ? progressoLinha
      : Number.isFinite(meta.chegada)
        ? meta.chegada
        : 0

  // Box
  let pit: Array<[number, number]> | null = null
  const pitEl = doc.querySelector('path#pit')
  const dPit = pitEl?.getAttribute('d')
  if (dPit) {
    try {
      pit = amostrarCaminho(dPit, 6, mpp).map(([x, y]) => [x - cx, y - cy] as [number, number])
    } catch {
      pit = null
    }
  }

  const pista: Pista = {
    id,
    nome: circuit.nome,
    pts,
    normais,
    comprimentoM,
    larguraM: Number.isFinite(meta.largura_m) ? meta.largura_m : 15,
    chegada: ((chegada % 1) + 1) % 1,
    mpp,
    escapeM: 26,
    path: pontosParaPath(pts),
    curvas: trechosDeCurva(pts),
    reta: maiorReta(pts),
    pit,
    pitPath: pit ? pontosParaPath(pit, false) : null,
  }
  cachePista.set(id, pista)
  return pista
}

/**
 * Onde cada carro está, em metros, a partir da posição na volta.
 *
 * `fracaoLider` é o quanto da volta o líder já percorreu (0..1) — é o relógio
 * da animação. Todos os outros saem do GAP real do motor: quem está 8,4 s atrás
 * num circuito de 72 s está 0,117 de volta atrás. Assim a distância entre os
 * carros na tela corresponde à distância na classificação, e o carro que para no
 * box some para o fim do pelotão. Nada disso é posição inventada.
 */
export function posicaoDoCarro(
  pista: Pista,
  fracaoLider: number,
  gapS: number,
  duracaoVoltaS: number,
): { idx: number; x: number; y: number; anguloGraus: number; progresso: number } {
  const duracao = duracaoVoltaS > 1 ? duracaoVoltaS : 90
  const atras = gapS / duracao
  const fracao = (((fracaoLider - atras) % 1) + 1) % 1
  // O desenho do SVG começa onde começa; a volta começa na linha de chegada.
  const progresso = (((pista.chegada + fracao) % 1) + 1) % 1
  const n = pista.pts.length
  const idx = Math.min(n - 1, Math.max(0, Math.floor(progresso * n)))
  const [x, y] = pista.pts[idx]
  const frente = pista.pts[(idx + 2) % n]
  const anguloGraus = (Math.atan2(frente[1] - y, frente[0] - x) * 180) / Math.PI
  return { idx, x, y, anguloGraus, progresso }
}

export const pistaVivaService = { carregarPista, posicaoDoCarro }
