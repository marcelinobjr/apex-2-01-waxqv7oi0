/**
 * LIVERY-08 — DECALQUE COM A ARTE REAL (box-projection UV).
 *
 * O PROBLEMA DAS VERSÕES ANTERIORES
 * ---------------------------------
 * O modelo APEX_F1_2026_UV_CANDIDATO tem TEXCOORD_0, mas a ilha UV da
 * carroceria é feita de TIRAS de poucos milímetros — medido em uv_ilhas.py.
 * Pintar uma cor por triângulo funciona (dá a divisão de cor), mas NENHUM
 * desenho 2D cabe ali: texto e forma saem fatiados e espelhados.
 *
 * A SOLUÇÃO: jogar fora o UV e projetar em 6 painéis planos (box projection).
 * Com isso a LATERAL do carro vira uma chapa retangular de 5,56 m de
 * comprimento — e aí um desenho 2D pousa nela como decalque.
 *
 * MEDIDO com marca assimétrica no painel (três letras e uma barra no topo):
 *   - o eixo V sai INVERTIDO nas laterais (a barra do topo aparecia embaixo);
 *   - a face +Z mostra o desenho ESPELHADO (o "REVOLUT" saía "TULOVER").
 *
 * LIVERY-08 — A ARTE REAL
 * -----------------------
 * Marcelino subiu cinco PNGs em `carro/` no repositório de assets, recortados
 * da textura oficial `Audi_R26_APEX_Livery_Completa_4096x2048.png` com o fundo
 * removido por flood fill. Nada foi redesenhado: "Revolut", "Castrol",
 * "visit QATAR", "bp", "ninjaOne." e os anéis da Audi são os da arte original.
 *
 * Cada vista pousa no painel correspondente:
 *   -Z e +Z  ->  audi_lateral.png   (o painel grande, onde o texto vive)
 *   +Y       ->  audi_topo.png
 *   -X       ->  audi_frente.png    (o modelo aponta a frente para -X)
 *   +X       ->  audi_traseira.png
 *   -Y       ->  cor escura (o assoalho não é pintado)
 *
 * Se a rede falhar, cai no desenho gerado por código — a garagem nunca fica
 * vazia.
 */

import * as THREE from 'three'

export interface CoresDaLivery {
  principal: string
  secundaria: string
  destaque: string
  equipe: string
}

/** Lado do atlas. 2048 basta: o painel lateral tem 377 px de altura. */
const ATLAS = 2048

const BASE_ASSETS =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/carro'

/** As cinco vistas reais, por nome de arquivo no repositório. */
const ARTES_REAIS: Record<
  string,
  { lateral: string; topo: string; frente: string; traseira: string }
> = {
  Audi: {
    lateral: `${BASE_ASSETS}/audi_lateral.png`,
    topo: `${BASE_ASSETS}/audi_topo.png`,
    frente: `${BASE_ASSETS}/audi_frente.png`,
    traseira: `${BASE_ASSETS}/audi_traseira.png`,
  },
}

/** As 6 regiões do atlas: chave 'sinal+eixo' -> retângulo em UV. */
function regioes(alturaPainel: number): Record<string, [number, number, number, number]> {
  const h = alturaPainel / ATLAS
  return {
    '-X': [0.0, 0.0, 0.5, h],
    '+X': [0.5, 0.0, 1.0, h],
    '-Z': [0.0, h, 1.0, 2 * h],
    '+Z': [0.0, 2 * h, 1.0, 3 * h],
    '-Y': [0.0, 3 * h, 0.5, 4 * h],
    '+Y': [0.5, 3 * h, 1.0, 4 * h],
  }
}

/** Carrega uma imagem; devolve null se falhar (nunca rejeita). */
function carregarImagem(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

/** Encaixa uma imagem num retângulo mantendo o aspecto (nunca estica). */
function encaixar(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  espelhar: boolean,
): void {
  const e = Math.min(w / img.width, h / img.height)
  const lw = img.width * e
  const lh = img.height * e
  const px = x + (w - lw) / 2
  const py = y + (h - lh) / 2
  ctx.save()
  if (espelhar) {
    ctx.translate(x + w, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(img, x + w - (px + lw), py, lw, lh)
  } else {
    ctx.drawImage(img, px, py, lw, lh)
  }
  ctx.restore()
}

/** Desenha o atlas a partir das cinco vistas reais. */
function desenharAtlasReal(
  ctx: CanvasRenderingContext2D,
  imgs: {
    lateral: HTMLImageElement
    topo: HTMLImageElement
    frente: HTMLImageElement
    traseira: HTMLImageElement
  },
  cores: CoresDaLivery,
  alturaPainel: number,
): void {
  const R = regioes(alturaPainel)

  // fundo: a cor principal cobre o que as artes não alcançarem
  ctx.fillStyle = cores.principal
  ctx.fillRect(0, 0, ATLAS, ATLAS)

  // ---- LATERAIS: o painel grande ----
  for (const chave of ['-Z', '+Z'] as const) {
    const [x0, y0, x1, y1] = R[chave]
    const W = (x1 - x0) * ATLAS
    const H = (y1 - y0) * ATLAS
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 * ATLAS, y0 * ATLAS, W, H)
    ctx.clip()
    // a arte fica centrada; o que sobra é a cor base (o carro é mais
    // comprido que a arte, 5,55:1 contra 4,73:1 — nunca esticar)
    encaixar(ctx, imgs.lateral, x0 * ATLAS, y0 * ATLAS, W, H, chave === '+Z')
    ctx.restore()
  }

  // ---- TOPO ----
  {
    const [x0, y0, x1, y1] = R['+Y']
    const W = (x1 - x0) * ATLAS
    const H = (y1 - y0) * ATLAS
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 * ATLAS, y0 * ATLAS, W, H)
    ctx.clip()
    encaixar(ctx, imgs.topo, x0 * ATLAS, y0 * ATLAS, W, H, false)
    ctx.restore()
  }

  // ---- FRENTE (-X) e TRASEIRA (+X) ----
  for (const [chave, img] of [
    ['-X', imgs.frente],
    ['+X', imgs.traseira],
  ] as const) {
    const [x0, y0, x1, y1] = R[chave]
    const W = (x1 - x0) * ATLAS
    const H = (y1 - y0) * ATLAS
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 * ATLAS, y0 * ATLAS, W, H)
    ctx.clip()
    encaixar(ctx, img, x0 * ATLAS, y0 * ATLAS, W, H, false)
    ctx.restore()
  }

  // ---- ASSOALHO: sempre escuro, não se pinta o fundo do carro ----
  {
    const [x0, y0, x1, y1] = R['-Y']
    ctx.fillStyle = '#161618'
    ctx.fillRect(x0 * ATLAS, y0 * ATLAS, (x1 - x0) * ATLAS, (y1 - y0) * ATLAS)
  }
}

/** Desenho gerado, para equipes sem arte real (e reserva se a rede falhar). */
function desenharAtlasGerado(
  ctx: CanvasRenderingContext2D,
  cores: CoresDaLivery,
  alturaPainel: number,
): void {
  const R = regioes(alturaPainel)
  const p = cores.principal
  const s = cores.secundaria
  const d = cores.destaque

  ctx.fillStyle = p
  ctx.fillRect(0, 0, ATLAS, ATLAS)

  for (const chave of ['-Z', '+Z'] as const) {
    const [x0, y0, x1, y1] = R[chave]
    const W = (x1 - x0) * ATLAS
    const H = (y1 - y0) * ATLAS
    ctx.save()
    ctx.beginPath()
    ctx.rect(x0 * ATLAS, y0 * ATLAS, W, H)
    ctx.clip()
    ctx.translate(x0 * ATLAS, y0 * ATLAS)
    ctx.fillStyle = p
    ctx.fillRect(0, 0, W, H)
    ctx.fillStyle = s
    ctx.fillRect(W * 0.78, 0, W * 0.22, H)
    ctx.fillRect(0, H * 0.86, W, H * 0.14)
    ctx.fillStyle = d
    ctx.fillRect(W * 0.34, H * 0.28, W * 0.38, H * 0.46)
    ctx.restore()
  }

  const [tx0, ty0, tx1, ty1] = R['+Y']
  ctx.fillStyle = p
  ctx.fillRect(tx0 * ATLAS, ty0 * ATLAS, (tx1 - tx0) * ATLAS, (ty1 - ty0) * ATLAS)

  const [fx0, fy0, fx1, fy1] = R['-Y']
  ctx.fillStyle = '#161618'
  ctx.fillRect(fx0 * ATLAS, fy0 * ATLAS, (fx1 - fx0) * ATLAS, (fy1 - fy0) * ATLAS)
}

/**
 * Troca o TEXCOORD_0 dos meshes pintáveis por box projection e devolve o atlas.
 *
 * É assíncrono porque as artes reais vêm por rede. Se qualquer imagem falhar,
 * usa o desenho gerado.
 */
export async function gerarDecalque(
  modelo: THREE.Object3D,
  cores: CoresDaLivery,
  materiaisPintaveis: string[],
): Promise<THREE.CanvasTexture | null> {
  modelo.updateMatrixWorld(true)

  // ---- 1. limites REAIS dos vértices pintáveis ----
  let xMin = Infinity
  let xMax = -Infinity
  let yMin = Infinity
  let yMax = -Infinity
  let zMin = Infinity
  let zMax = -Infinity
  const meshes: THREE.Mesh[] = []
  const v = new THREE.Vector3()

  modelo.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const nome = (mats[0]?.name ?? '').toUpperCase()
    if (!materiaisPintaveis.some((m) => nome.includes(m))) return
    meshes.push(mesh)
    const pos = mesh.geometry.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      if (v.x < xMin) xMin = v.x
      if (v.x > xMax) xMax = v.x
      if (v.y < yMin) yMin = v.y
      if (v.y > yMax) yMax = v.y
      if (v.z < zMin) zMin = v.z
      if (v.z > zMax) zMax = v.z
    }
  })
  if (meshes.length === 0) return null

  const extX = xMax - xMin || 1
  const extY = yMax - yMin || 1
  const extZ = zMax - zMin || 1
  // o painel lateral respeita a proporção REAL do carro (5,55:1)
  const alturaPainel = Math.round((ATLAS * extY) / extX)

  // ---- 2. o atlas ----
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS
  canvas.height = ATLAS
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const fontes = ARTES_REAIS[cores.equipe]
  let usouArteReal = false
  if (fontes) {
    const [lateral, topo, frente, traseira] = await Promise.all([
      carregarImagem(fontes.lateral),
      carregarImagem(fontes.topo),
      carregarImagem(fontes.frente),
      carregarImagem(fontes.traseira),
    ])
    if (lateral && topo && frente && traseira) {
      desenharAtlasReal(ctx, { lateral, topo, frente, traseira }, cores, alturaPainel)
      usouArteReal = true
    }
  }
  if (!usouArteReal) desenharAtlasGerado(ctx, cores, alturaPainel)

  // ---- 3. troca o UV de cada mesh por box projection ----
  const R = regioes(alturaPainel)
  const min = [xMin, yMin, zMin]
  const ext = [extX, extY, extZ]
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()

  for (const mesh of meshes) {
    const geo = mesh.geometry
    const pos = geo.getAttribute('position')
    const index = geo.getIndex()
    const uv = new Float32Array(pos.count * 2)

    const total = index ? index.count : pos.count
    for (let i = 0; i < total; i += 3) {
      const a = index ? index.getX(i) : i
      const b = index ? index.getX(i + 1) : i + 1
      const c = index ? index.getX(i + 2) : i + 2

      vA.fromBufferAttribute(pos, a).applyMatrix4(mesh.matrixWorld)
      vB.fromBufferAttribute(pos, b).applyMatrix4(mesh.matrixWorld)
      vC.fromBufferAttribute(pos, c).applyMatrix4(mesh.matrixWorld)

      // normal da face -> eixo dominante -> qual painel do atlas
      const e1x = vB.x - vA.x
      const e1y = vB.y - vA.y
      const e1z = vB.z - vA.z
      const e2x = vC.x - vA.x
      const e2y = vC.y - vA.y
      const e2z = vC.z - vA.z
      const nx = e1y * e2z - e1z * e2y
      const ny = e1z * e2x - e1x * e2z
      const nz = e1x * e2y - e1y * e2x
      const ax = Math.abs(nx)
      const ay = Math.abs(ny)
      const az = Math.abs(nz)

      let eixo: 0 | 1 | 2
      let sinal: number
      if (ax >= ay && ax >= az) {
        eixo = 0
        sinal = nx >= 0 ? 1 : -1
      } else if (ay >= ax && ay >= az) {
        eixo = 1
        sinal = ny >= 0 ? 1 : -1
      } else {
        eixo = 2
        sinal = nz >= 0 ? 1 : -1
      }
      const chave = `${sinal > 0 ? '+' : '-'}${eixo === 0 ? 'X' : eixo === 1 ? 'Y' : 'Z'}`
      const [u0, v0, u1, v1] = R[chave]
      const e = eixo === 0 ? [1, 2] : eixo === 1 ? [0, 2] : [0, 1]

      for (const k of [a, b, c]) {
        const w = k === a ? vA : k === b ? vB : vC
        const c0 = e[0] === 0 ? w.x : e[0] === 1 ? w.y : w.z
        const c1 = e[1] === 0 ? w.x : e[1] === 1 ? w.y : w.z
        let u = (c0 - min[e[0]]) / ext[e[0]]
        let vv = (c1 - min[e[1]]) / ext[e[1]]
        // DIAGNOSTICADO: V sai invertido nas laterais (a barra do topo do
        // painel aparecia no fundo do carro) e +Z espelha em U.
        if (eixo === 2) vv = 1 - vv
        if (eixo === 2 && sinal > 0) u = 1 - u
        if (eixo === 1 && sinal < 0) vv = 1 - vv
        uv[k * 2] = u0 + u * (u1 - u0)
        uv[k * 2 + 1] = v0 + vv * (v1 - v0)
      }
    }

    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
    geo.attributes.uv.needsUpdate = true
  }

  const textura = new THREE.CanvasTexture(canvas)
  textura.colorSpace = THREE.SRGBColorSpace
  textura.anisotropy = 8
  textura.generateMipmaps = true
  textura.minFilter = THREE.LinearMipmapLinearFilter
  textura.needsUpdate = true
  return textura
}

/** Exportado para o teste de regressão. */
export const __decalqueTeste = { regioes, ATLAS, ARTES_REAIS }
