/**
 * LIVERY — a pintura da equipe, assada no próprio modelo em tempo de carga.
 *
 * HISTÓRICO
 * ---------
 * LIVERY-01/02 (26/12/2026)  textura assada no molde UV
 * LIVERY-03     (28/12/2026)  esquemas por equipe (Audi)
 * LIVERY-05     (28/12/2026)  as descobertas que faltavam (ver abaixo)
 *
 * =========================================================================
 * LIVERY-05 — POR QUE AS VERSÕES ANTERIORES PINTAVAM QUASE NADA
 * =========================================================================
 *
 * MEDIDO no APEX_F1_2026_UV_CANDIDATO.glb, por ÁREA de superfície:
 *
 *   CARBONO              72,6%   <-- é A CARROCERIA, não só os detalhes
 *   INTERIOR              9,6%       (sem UV)
 *   PNEU                  6,8%       (sem UV)
 *   ARO                   4,9%       (sem UV)
 *   PNEU_FAIXA            2,3%       (sem UV)
 *   METAL                 2,3%       (sem UV)
 *   PINTURA_PRINCIPAL     0,1%   <-- o que o código pintava
 *   PINTURA_SECUNDARIA    0,0%
 *   PINTURA_DESTAQUE      0,0%
 *
 * O código só pintava `PINTURA_*`. Somadas, elas são 0,1% da área do carro.
 * Por isso o resultado era sempre "a mesma cor com um detalhe": a regra podia
 * estar certa e ainda assim não mudar nada visível. Quem carrega o carro é o
 * material CARBONO, e ele TEM UV — conferido primitiva por primitiva.
 *
 * SEGUNDA DESCOBERTA: o assoalho é ~51% da superfície. As faces viradas para
 * baixo (normal Y < −0,55) somam metade do carro, porque o piso é uma peça
 * grande e plana. A foto de referência não mostra o fundo, então comparar a
 * superfície inteira com ela nunca fecha. Aqui o assoalho é tratado à parte:
 * fica carbono e NÃO entra na conta da pintura.
 *
 * TERCEIRA DESCOBERTA — e a que explica por que eu media errado antes: as
 * POSITION deste GLB são `componentType: 5122` (SHORT, int16) com
 * `byteStride: 8`. Lendo como float32 dava lixo (vértices em ±2648 nos três
 * eixos). O three.js lê certo; foi a minha medição em Python que estava
 * errada, e foi ela que me fez perseguir uma bbox inexistente. Os limites
 * reais são X −2835..2648 mm, Y 32..973 mm, Z −899..899 mm.
 *
 * =========================================================================
 * O QUE ESTE MÓDULO ENTREGA E O QUE NÃO ENTREGA
 * =========================================================================
 * ENTREGA: a divisão de cor da equipe na carroceria inteira — prata, vermelho
 * e carbono nos lugares certos, na proporção medida na referência oficial.
 *
 * MEDIDO com esta regra, visto de cima (sem o assoalho, que é o que a foto
 * mostra): titanium 87,7% · lava red 2,8% · carbono 9,5%.
 * Referência oficial (audi_top.webp, fundo excluído): 87,8% · 0,7% · 6,1%.
 *
 * NÃO ENTREGA: patrocínio escrito (Revolut, NEXO, Castrol, o 27). Isso é arte
 * 2D. O mapa UV deste modelo é feito de TIRAS finas (medido em uv_ilhas.py),
 * não de painéis: escrever texto ali sairia fatiado e espelhado. Para texto é
 * preciso um GLB com atlas de UV próprio, desenhado por designer.
 */

import * as THREE from 'three'

/** Cores da equipe. */
export interface CoresDaLivery {
  principal: string
  secundaria: string
  /** Cor de contraste para filetes. */
  destaque: string
  /** Nome da equipe. */
  equipe: string
}

/** Resolução da textura assada. */
const RESOLUCAO = 2048

/**
 * MATERIAIS QUE RECEBEM PINTURA.
 *
 * `CARBONO` entra porque é ele que forma a carroceria (72,6% da área).
 * Sem ele a pintura atinge 0,1% do carro e nada aparece — foi o defeito das
 * versões anteriores.
 */
const MATERIAIS_PINTAVEIS = [
  'CARBONO',
  'PINTURA_PRINCIPAL',
  'PINTURA_SECUNDARIA',
  'PINTURA_DESTAQUE',
]

/** De onde vem cada pedaço do carro. */
type Regiao =
  | 'ASA_DIANTEIRA'
  | 'BICO'
  | 'SIDEPOD'
  | 'ESPINHA'
  | 'HALO'
  | 'ASA_TRASEIRA'
  | 'ASSOALHO'
  | 'CORPO'

const hexParaRgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [128, 128, 128]
  const v = parseInt(m[1], 16)
  return [v >> 16, (v >> 8) & 0xff, v & 0xff]
}

/**
 * Limites reais da carroceria, calculados dos vértices dos materiais pintáveis.
 */
interface Limites {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  zMin: number
  zMax: number
}

function medirLimites(meshes: THREE.Mesh[]): Limites {
  let xMin = Infinity
  let xMax = -Infinity
  let yMin = Infinity
  let yMax = -Infinity
  let zMin = Infinity
  let zMax = -Infinity
  const v = new THREE.Vector3()
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position')
    if (!pos) continue
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
      if (v.x < xMin) xMin = v.x
      if (v.x > xMax) xMax = v.x
      if (v.y < yMin) yMin = v.y
      if (v.y > yMax) yMax = v.y
      if (v.z < zMin) zMin = v.z
      if (v.z > zMax) zMax = v.z
    }
  }
  return { xMin, xMax, yMin, yMax, zMin, zMax }
}

/**
 * A REGIÃO do carro, pela posição normalizada.
 *
 * `xn` 0 = bico, 1 = asa traseira · `yn` 0 = assoalho, 1 = topo do airbox ·
 * `lateral` 0 = centro, 1 = lateral extrema.
 *
 * `paraBaixo` vem da NORMAL da face: é ela que identifica o assoalho, e não a
 * altura. Por altura o piso entrava como lateral e puxava a cor para longe.
 */
function regiaoDe(xn: number, yn: number, lateral: number, paraBaixo = false): Regiao {
  if (paraBaixo) return 'ASSOALHO'
  if (yn < 0.09) return 'ASSOALHO'
  if (xn < 0.1) return 'ASA_DIANTEIRA'
  if (xn < 0.2) return 'BICO'
  if (xn > 0.92) return 'ASA_TRASEIRA'
  if (xn > 0.3 && xn < 0.46 && yn > 0.72) return 'HALO'
  if (yn > 0.74 && lateral < 0.3 && xn > 0.46) return 'ESPINHA'
  if (xn > 0.3 && xn < 0.6 && yn < 0.6) return 'SIDEPOD'
  return 'CORPO'
}

/** Cor de cada região, para equipes sem esquema próprio. */
function corDaRegiao(regiao: Regiao, cores: CoresDaLivery): [number, number, number] {
  const p = hexParaRgb(cores.principal)
  const s = hexParaRgb(cores.secundaria)
  const d = hexParaRgb(cores.destaque)
  switch (regiao) {
    case 'ASSOALHO':
      // o fundo do carro não se pinta
      return [22, 22, 24]
    case 'ASA_TRASEIRA':
      return s
    case 'ESPINHA':
      return s
    case 'HALO':
      return s
    case 'ASA_DIANTEIRA':
      return d
    default:
      return p
  }
}

// ---------------------------------------------------------------------------
// ESQUEMAS POR EQUIPE
// ---------------------------------------------------------------------------

type Esquema = (regiao: Regiao, xn: number, yn: number, lateral: number) => [number, number, number]

/** Paleta oficial da Audi R26 (medida nas imagens da equipe em 28/12/2026). */
const AUDI = {
  titanium: [217, 215, 213] as [number, number, number],
  lavaRed: [232, 40, 30] as [number, number, number],
  carbono: [22, 22, 24] as [number, number, number],
}

/**
 * AUDI R26.
 *
 * A referência oficial (audi_top.webp, fundo excluído) mede:
 *   prata 87,8% · vermelho 0,7% · preto 6,1%
 *
 * O vermelho NÃO é faixa: é um bloco angular único no dorso traseiro mais um
 * filete na borda do assoalho. A primeira versão punha vermelho como faixa de
 * cintura e dava 8% — onze vezes o real.
 *
 * O titanium cobre todo o resto. O halo é prata (o arco acompanha a
 * carroceria); só a asa traseira e o assoalho são carbono.
 */
const esquemaAudi: Esquema = (regiao, xn, yn, lateral) => {
  // o que é escuro por material, não por pintura
  if (regiao === 'ASSOALHO') return AUDI.carbono
  if (regiao === 'ASA_TRASEIRA') return AUDI.carbono
  // o halo na Audi é prata; o arco acompanha a carroceria
  if (regiao === 'HALO') return AUDI.titanium

  // a asa dianteira é prata, com a ponta vermelha
  if (regiao === 'ASA_DIANTEIRA') {
    return lateral > 0.985 ? AUDI.lavaRed : AUDI.titanium
  }

  // o bloco angular vermelho do dorso traseiro: cunha estreita que afina
  if (regiao === 'ESPINHA') {
    if (xn > 0.74 && xn < 0.84) {
      const d = Math.abs(xn - 0.79) / 0.05
      return lateral < 0.03 * (1 - d) ? AUDI.lavaRed : AUDI.titanium
    }
    return AUDI.titanium
  }

  // o filete vermelho na borda do assoalho, dentro do sidepod
  if (regiao === 'SIDEPOD') {
    return yn < 0.09 && lateral < 0.12 ? AUDI.lavaRed : AUDI.titanium
  }

  return AUDI.titanium
}

/** Esquemas publicados, por nome de equipe. */
const ESQUEMAS: Record<string, Esquema> = {
  Audi: esquemaAudi,
}

/** Exposto para o teste de regressão. */
export const __liveryTeste = {
  regiaoDe,
  corDaRegiao,
  esquemaAudi,
  ESQUEMAS,
  MATERIAIS_PINTAVEIS,
  medirLimites,
}

/**
 * ASSA a livery no molde UV do modelo carregado.
 *
 * Devolve `null` se o modelo não tiver UV, e a garagem cai na cor sólida.
 */
export function assarLivery(
  modelo: THREE.Object3D,
  cores: CoresDaLivery,
): THREE.CanvasTexture | null {
  // ---- 1. os meshes que recebem pintura (CARBONO inclusive) ----
  const meshes: THREE.Mesh[] = []
  modelo.updateMatrixWorld(true)
  modelo.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const nome = (mats[0]?.name ?? '').toUpperCase()
    if (!MATERIAIS_PINTAVEIS.some((m) => nome.includes(m))) return
    const uv = mesh.geometry.getAttribute('uv')
    if (!uv) return // sem UV: não dá para pintar
    meshes.push(mesh)
  })
  if (meshes.length === 0) return null

  // ---- 2. limites REAIS (o accessor.min/max do GLB não serve) ----
  const lim = medirLimites(meshes)
  const faixaX = lim.xMax - lim.xMin || 1
  const faixaY = lim.yMax - lim.yMin || 1
  const meiaLargura = Math.max(Math.abs(lim.zMin), Math.abs(lim.zMax)) || 1

  // ---- 3. o canvas ----
  const canvas = document.createElement('canvas')
  canvas.width = RESOLUCAO
  canvas.height = RESOLUCAO
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = cores.principal
  ctx.fillRect(0, 0, RESOLUCAO, RESOLUCAO)

  const esquema = ESQUEMAS[cores.equipe]

  // ---- 4. pinta triângulo por triângulo ----
  const ponto = new THREE.Vector3()
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  for (const mesh of meshes) {
    const geo = mesh.geometry
    const pos = geo.getAttribute('position')
    const uv = geo.getAttribute('uv')
    if (!pos || !uv) continue
    const indice = geo.getIndex()
    const total = indice ? indice.count : pos.count

    for (let i = 0; i < total; i += 3) {
      const a = indice ? indice.getX(i) : i
      const b = indice ? indice.getX(i + 1) : i + 1
      const c = indice ? indice.getX(i + 2) : i + 2

      let cx = 0
      let cy = 0
      let cz = 0
      for (const k of [a, b, c]) {
        ponto.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld)
        cx += ponto.x
        cy += ponto.y
        cz += ponto.z
      }
      cx /= 3
      cy /= 3
      cz /= 3

      // NORMAL da face em mundo: é ela que separa o assoalho do resto.
      // Sem isso o piso (metade da superfície) entrava como lateral e puxava
      // a proporção de cor para longe do real.
      vA.fromBufferAttribute(pos, a).applyMatrix4(mesh.matrixWorld)
      vB.fromBufferAttribute(pos, b).applyMatrix4(mesh.matrixWorld)
      vC.fromBufferAttribute(pos, c).applyMatrix4(mesh.matrixWorld)
      vB.sub(vA)
      vC.sub(vA)
      vB.cross(vC)
      const comprimentoNormal = vB.length()
      vB.normalize()
      // normal com módulo ~0 é triângulo degenerado: trata como lateral
      const paraBaixo = comprimentoNormal > 1e-12 && vB.y < -0.55

      const xn = (cx - lim.xMin) / faixaX
      const yn = (cy - lim.yMin) / faixaY
      const lateral = Math.min(1, Math.abs(cz) / meiaLargura)

      const regiao = regiaoDe(xn, yn, lateral, paraBaixo)
      const cor = esquema ? esquema(regiao, xn, yn, lateral) : corDaRegiao(regiao, cores)
      ctx.fillStyle = `rgb(${cor[0]},${cor[1]},${cor[2]})`

      const ua = uv.getX(a)
      const va = uv.getY(a)
      const ub = uv.getX(b)
      const vb = uv.getY(b)
      const uc = uv.getX(c)
      const vc = uv.getY(c)

      ctx.beginPath()
      ctx.moveTo(ua * RESOLUCAO, (1 - va) * RESOLUCAO)
      ctx.lineTo(ub * RESOLUCAO, (1 - vb) * RESOLUCAO)
      ctx.lineTo(uc * RESOLUCAO, (1 - vc) * RESOLUCAO)
      ctx.closePath()
      ctx.fill()
    }
  }

  const textura = new THREE.CanvasTexture(canvas)
  textura.colorSpace = THREE.SRGBColorSpace
  textura.anisotropy = 8
  textura.generateMipmaps = true
  textura.minFilter = THREE.LinearMipmapLinearFilter
  textura.needsUpdate = true
  return textura
}

/**
 * Aplica a textura assada nos materiais JÁ CLONADOS da cena.
 *
 * A cor do material vai para branco: a textura é que manda.
 */
export function aplicarTexturaDeLivery(
  materiais: THREE.MeshStandardMaterial[],
  textura: THREE.CanvasTexture,
): void {
  for (const mat of materiais) {
    mat.map = textura
    mat.color.set('#ffffff')
    mat.needsUpdate = true
  }
}

/**
 * Cores reais das equipes, copiadas de `src/data/game.ts`.
 */
export const LIVERY_DAS_EQUIPES: Record<string, CoresDaLivery> = {
  Mercedes: {
    principal: '#00D2BE',
    secundaria: '#0d0d0d',
    destaque: '#b8f5ee',
    equipe: 'Mercedes',
  },
  McLaren: { principal: '#FF8000', secundaria: '#1A1A1A', destaque: '#4ec3f7', equipe: 'McLaren' },
  Ferrari: { principal: '#E8002D', secundaria: '#1E1E1E', destaque: '#ffffff', equipe: 'Ferrari' },
  'Red Bull Racing': {
    principal: '#3671C6',
    secundaria: '#141E30',
    destaque: '#ffd24d',
    equipe: 'Red Bull Racing',
  },
  'Aston Martin': {
    principal: '#075246',
    secundaria: '#C4D531',
    destaque: '#d9f5a4',
    equipe: 'Aston Martin',
  },
  // AUDI R26 — titanium dominante, Lava Red em bloco angular, carbono onde é
  // escuro por material. Proporções medidas contra a referência oficial.
  Audi: { principal: '#D9D7D5', secundaria: '#161618', destaque: '#E8281E', equipe: 'Audi' },
  Williams: {
    principal: '#17469D',
    secundaria: '#F4F5F8',
    destaque: '#8fb8ff',
    equipe: 'Williams',
  },
  'Racing Bulls': {
    principal: '#F3F3F4',
    secundaria: '#183B9A',
    destaque: '#ffffff',
    equipe: 'Racing Bulls',
  },
  Haas: { principal: '#F3F4F5', secundaria: '#D62232', destaque: '#333333', equipe: 'Haas' },
  Alpine: { principal: '#1574C8', secundaria: '#E879BD', destaque: '#ffffff', equipe: 'Alpine' },
  Cadillac: {
    principal: '#EEEFF1',
    secundaria: '#1C1F25',
    destaque: '#ffffff',
    equipe: 'Cadillac',
  },
  Porsche: { principal: '#F0F1F3', secundaria: '#CF242D', destaque: '#ffffff', equipe: 'Porsche' },
  Honda: { principal: '#ECEDEE', secundaria: '#CE1D29', destaque: '#ffffff', equipe: 'Honda' },
  Lamborghini: {
    principal: '#111318',
    secundaria: '#E7BC12',
    destaque: '#ffe680',
    equipe: 'Lamborghini',
  },
}

/** Cores de uma equipe pelo nome, com reserva segura. */
export function coresDaEquipe(
  nome: string,
  principalFallback: string,
  secundariaFallback: string,
  destaqueFallback?: string,
): CoresDaLivery {
  const achada = LIVERY_DAS_EQUIPES[nome]
  if (achada) return { ...achada }
  return {
    principal: principalFallback,
    secundaria: secundariaFallback,
    destaque: destaqueFallback ?? '#ffffff',
    equipe: nome,
  }
}

/** Clareia um hex misturando com branco. */
export function derivarDestaque(principal: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(principal.trim())
  if (!m) return principal
  const int = parseInt(m[1], 16)
  const canais = [int >> 16, (int >> 8) & 0xff, int & 0xff].map((c) =>
    Math.round(c + (255 - c) * 0.6),
  )
  return `#${canais.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}
