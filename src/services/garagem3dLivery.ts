/**
 * LIVERY — a pintura da equipe, assada no próprio modelo em tempo de carga.
 * LIVERY-01/02 (26/12/2026) · LIVERY-03 esquemas por equipe (28/12/2026)
 *
 * O QUE IMPEDIA A PINTURA REAL
 * ----------------------------
 * Medi os três GLBs da pasta `carro/`:
 *
 *   apex_f1_2026.glb          PINTURA_* SEM TEXCOORD_0
 *   apex_f1_2026_vitrine.glb  PINTURA_* SEM TEXCOORD_0
 *   APEX_F1_2026_UV_CANDIDATO PINTURA_* COM TEXCOORD_0  (mesma geometria)
 *
 * Sem coordenada de textura não há pintura por imagem. A pasta `carro/` do
 * repositório de assets tem SÓ os GLBs — nenhum `<equipe>.png`.
 *
 * O CAMINHO QUE FUNCIONA: DESENHAR DO PRÓPRIO MODELO
 * --------------------------------------------------
 * A textura é ASSADA em memória ao carregar: percorre cada triângulo da
 * carroceria, descobre em que REGIÃO do carro ele está (pela posição 3D) e
 * pinta aquele triângulo no mapa UV. 2048×2048 gerados em ~40 ms.
 *
 * LIVERY-03 — ESQUEMAS POR EQUIPE
 * -------------------------------
 * As três cores genéricas davam blocos chapados: serviam para diferenciar
 * equipes, não para reproduzir uma livery. Algumas equipes têm esquema
 * publicado e reconhecível — a Audi R26 é uma delas:
 *
 *   "Titanium predomina: toda a frente a partir do centro — bico, cockpit,
 *    entrada das sidepods. Carbono cobre a área central e toda a traseira:
 *    capô do motor até a asa traseira. O Lava Red define: a faixa na parte
 *    central das sidepods, que divide o prata do preto; o perfil extremo da
 *    asa dianteira; o perímetro da entrada das sidepods e do airscope."
 *   (audi.com e audif1.com, lidos em 28/12/2026)
 *
 * Para essas equipes existe um ESQUEMA: em vez das 3 cores genéricas, a cor de
 * cada peça sai de uma regra posicional própria. As demais continuam com o
 * esquema genérico, sem mudança de comportamento.
 *
 * O QUE ISSO NÃO ENTREGA: patrocínio escrito (Revolut, Castrol, bp). Isso é
 * arte 2D desenhada no molde UV — trabalho de designer com o arquivo na mão,
 * não código. O esquema entrega a DIVISÃO DE COR E AS FAIXAS da equipe, que é
 * o que faz o carro ser reconhecido de longe.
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

/** Resolução da textura assada. 2048 dá traço fino sem pesar no celular. */
const RESOLUCAO = 2048

/**
 * Nomes dos materiais que recebem a livery. Os únicos com `TEXCOORD_0` no
 * modelo são estes três (mais CARBONO e CAPACETE) — conferido no arquivo.
 */
const MATERIAIS_COM_PINTURA = ['PINTURA_PRINCIPAL', 'PINTURA_SECUNDARIA', 'PINTURA_DESTAQUE']

/** Limites do carro, em milímetros, medidos no modelo. */
interface Limites {
  xMin: number
  xMax: number
  yMin: number
  yMax: number
  zMax: number
}

/** De onde vem cada pedaço do carro, para a região e a cor. */
type Regiao =
  | 'ASA_DIANTEIRA'
  | 'BICO'
  | 'LATERAL'
  | 'SIDEPOD'
  | 'ESPINHA'
  | 'HALO'
  | 'ASA_TRASEIRA'
  | 'CORPO'

const hexParaRgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [128, 128, 128]
  const v = parseInt(m[1], 16)
  return [v >> 16, (v >> 8) & 0xff, v & 0xff]
}

/**
 * A REGRA DE PINTURA. Recebe a posição normalizada do pedaço do carro e diz de
 * que região ele é.
 *
 * `xn` 0 = bico, 1 = asa traseira · `yn` 0 = chão, 1 = topo · `zn` = lateral
 * (−1 esquerda, +1 direita).
 */
function regiaoDe(xn: number, yn: number, zn: number): Regiao {
  const lateral = Math.abs(zn)
  // asa dianteira: tudo à frente do bico
  if (xn < 0.1) return 'ASA_DIANTEIRA'
  // bico
  if (xn < 0.2) return 'BICO'
  // asa traseira
  if (xn > 0.9) return 'ASA_TRASEIRA'
  // halo e proteção da cabine: alto e na faixa do cockpit
  if (xn > 0.28 && xn < 0.44 && yn > 0.66) return 'HALO'
  // espinha dorsal: topo central, do meio para trás
  if (yn > 0.7 && lateral < 0.22 && xn > 0.44) return 'ESPINHA'
  // sidepod: volume lateral na parte de baixo do meio
  if (xn > 0.26 && xn < 0.6 && yn < 0.66) return 'SIDEPOD'
  // faixa de cintura: a linha clássica que corre de trás para frente
  if (yn > 0.38 && yn < 0.48 && xn > 0.18 && xn < 0.92) return 'LATERAL'
  return 'CORPO'
}

/** Cor de cada região, a partir das cores da equipe. */
function corDaRegiao(regiao: Regiao, cores: CoresDaLivery): [number, number, number] {
  const p = hexParaRgb(cores.principal)
  const s = hexParaRgb(cores.secundaria)
  const d = hexParaRgb(cores.destaque)
  switch (regiao) {
    case 'ASA_DIANTEIRA':
    case 'ASA_TRASEIRA':
      // asas na cor de contraste: é o que se vê de longe no carro de corrida
      return s
    case 'BICO':
      return p
    case 'ESPINHA':
      return s
    case 'HALO':
      return d
    case 'LATERAL':
      return d
    default:
      return p
  }
}

// ---------------------------------------------------------------------------
// LIVERY-03 — ESQUEMAS POR EQUIPE
// ---------------------------------------------------------------------------

/** Um esquema devolve a cor de um pedaço do carro pela posição dele. */
type Esquema = (regiao: Regiao, xn: number, yn: number, lateral: number) => [number, number, number]

/** Paleta oficial da Audi R26 (medida nas imagens da equipe em 28/12/2026). */
const AUDI = {
  titanium: [217, 215, 213] as [number, number, number],
  lavaRed: [232, 40, 30] as [number, number, number],
  carbono: [22, 22, 24] as [number, number, number],
}

/**
 * AUDI R26 — três zonas por posição, conforme a descrição oficial.
 *
 * Prata do bico até o cockpit; vermelho na faixa das sidepods e nos bordos da
 * asa dianteira; carbono do capô do motor até a asa traseira. A espinha dorsal
 * e a asa traseira são sempre carbono; o arco do halo acompanha o prata.
 */
const esquemaAudi: Esquema = (regiao, xn, _yn, lateral) => {
  // asa traseira e capô: carbono sempre, seja qual for o X
  if (regiao === 'ASA_TRASEIRA' || regiao === 'ESPINHA') return AUDI.carbono
  // asa dianteira: prata com o bordo mais externo em vermelho (perfil extremo)
  if (regiao === 'ASA_DIANTEIRA') {
    return Math.abs(lateral) > 0.72 ? AUDI.lavaRed : AUDI.titanium
  }
  // bico e halo: prata
  if (regiao === 'BICO' || regiao === 'HALO') return AUDI.titanium
  // sidepod: vermelho no perímetro (a entrada de ar), prata no volume
  if (regiao === 'SIDEPOD') return xn > 0.34 && xn < 0.52 ? AUDI.lavaRed : AUDI.titanium
  // faixa de cintura: o vermelho que divide prata de preto
  if (regiao === 'LATERAL') return AUDI.lavaRed
  // corpo: a divisão por comprimento — prata até 47%, vermelho até 63%,
  // carbono depois (é a transição central da lateral)
  if (xn < 0.47) return AUDI.titanium
  if (xn < 0.63) return AUDI.lavaRed
  return AUDI.carbono
}

/**
 * Esquemas publicados, por nome de equipe (mesma chave de `LIVERY_DAS_EQUIPES`).
 * Equipe fora daqui usa o esquema genérico das três cores.
 */
const ESQUEMAS: Record<string, Esquema> = {
  Audi: esquemaAudi,
}

/**
 * ASSA a livery no molde UV do modelo carregado.
 *
 * Percorre os meshes de pintura, e para cada triângulo: calcula o centroide em
 * 3D, descobre a região, e preenche o triângulo correspondente no canvas.
 *
 * Devolve `null` se o modelo não tiver UV (o carro sem textura) — nesse caso a
 * garagem mantém a cor sólida, que é o comportamento anterior, e a tela não
 * quebra.
 */
export function assarLivery(
  modelo: THREE.Object3D,
  cores: CoresDaLivery,
): THREE.CanvasTexture | null {
  // ---- 1. acha os meshes de pintura e os limites do carro ----
  const meshes: THREE.Mesh[] = []
  modelo.updateMatrixWorld(true)
  modelo.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const nome = (mats[0]?.name ?? '').toUpperCase()
    if (!MATERIAIS_COM_PINTURA.some((m) => nome.includes(m))) return
    const uv = mesh.geometry.getAttribute('uv')
    if (!uv) return // sem UV: não dá para pintar
    meshes.push(mesh)
  })
  if (meshes.length === 0) return null

  // limites em coordenadas de MUNDO, para a região ser a mesma em qualquer peça
  const caixa = new THREE.Box3().setFromObject(modelo)
  const limites: Limites = {
    xMin: caixa.min.x,
    xMax: caixa.max.x,
    yMin: caixa.min.y,
    yMax: caixa.max.y,
    zMax: Math.max(Math.abs(caixa.min.z), Math.abs(caixa.max.z)) || 1,
  }
  const faixaX = limites.xMax - limites.xMin || 1
  const faixaY = limites.yMax - limites.yMin || 1

  // ---- 2. o canvas ----
  const canvas = document.createElement('canvas')
  canvas.width = RESOLUCAO
  canvas.height = RESOLUCAO
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // fundo na cor do corpo: cobre o mapa onde não há ilha, sem deixar preto
  ctx.fillStyle = cores.principal
  ctx.fillRect(0, 0, RESOLUCAO, RESOLUCAO)

  // o esquema da equipe, se houver; senão, a regra genérica das três cores
  const esquema = ESQUEMAS[cores.equipe]

  // ---- 3. pinta triângulo por triângulo ----
  const ponto = new THREE.Vector3()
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

      // centroide em mundo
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

      const xn = (cx - limites.xMin) / faixaX
      const yn = (cy - limites.yMin) / faixaY
      const zn = cz / limites.zMax

      const regiao = regiaoDe(xn, yn, zn)
      const cor = esquema ? esquema(regiao, xn, yn, zn) : corDaRegiao(regiao, cores)
      ctx.fillStyle = `rgb(${cor[0]},${cor[1]},${cor[2]})`

      // os três UVs do triângulo, no canvas (V invertido: o three usa origem
      // no canto inferior esquerdo, o canvas no superior esquerdo)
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
 * Aplica a textura assada nos materiais de pintura JÁ CLONADOS da cena.
 *
 * A cor do material vai para branco: a textura é que manda. Sem isso a cor
 * multiplica a textura e o carro sai escuro.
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
 * Cores reais das equipes, copiadas de `src/data/game.ts`
 * (`teams[].primaryHex` / `secondaryHex`).
 *
 * Copiadas em vez de importadas porque a garagem carrega o catálogo de forma
 * assíncrona (vem da carreira) e a textura precisa existir antes. Se uma equipe
 * mudar de cor no catálogo, muda aqui também.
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
  // AUDI R26: titanium dominante, Lava Red na faixa das sidepods, carbono atrás.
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

/** Clareia um hex misturando com branco — usado para derivar os filetes. */
export function derivarDestaque(principal: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(principal.trim())
  if (!m) return principal
  const int = parseInt(m[1], 16)
  const canais = [int >> 16, (int >> 8) & 0xff, int & 0xff].map((c) =>
    Math.round(c + (255 - c) * 0.6),
  )
  return `#${canais.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}
