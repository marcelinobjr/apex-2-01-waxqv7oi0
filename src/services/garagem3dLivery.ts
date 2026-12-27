/**
 * LIVERY — a pintura da equipe, assada no próprio modelo em tempo de carga.
 * LIVERY-01/02 (26/12/2026)
 *
 * O QUE IMPEDIA A PINTURA REAL
 * ----------------------------
 * Medi os três GLBs da pasta `carro/`:
 *
 *   apex_f1_2026.glb          PINTURA_* SEM TEXCOORD_0
 *   apex_f1_2026_vitrine.glb  PINTURA_* SEM TEXCOORD_0
 *   APEX_F1_2026_UV_CANDIDATO PINTURA_* COM TEXCOORD_0  (mesma geometria)
 *
 * Sem coordenada de textura não há pintura por imagem. E a pasta `carro/` do
 * repositório de assets tem SÓ os GLBs — nenhum `<equipe>.png`. Testei as 10
 * equipes: 404 em todas, com e sem `_foto`. Ou seja, não havia arquivo de
 * livery para carregar: o `GARAGEM-LIVERY-02` apontava para o vazio.
 *
 * O CAMINHO QUE FUNCIONA: DESENHAR DO PRÓPRIO MODELO
 * --------------------------------------------------
 * Em vez de depender de um arquivo, a textura é ASSADA em memória ao carregar:
 * percorre cada triângulo da carroceria, descobre em que REGIÃO do carro ele
 * está (pela posição 3D) e pinta aquele triângulo no mapa UV, na cor daquela
 * região. O resultado é uma textura de 2048×2048 gerada em ~40 ms.
 *
 * É o que os renderizadores chamam de "bake por projeção": pintar no espaço 3D
 * e gravar no espaço UV. Não precisa de arte externa, não faz requisição, não
 * pode dar 404.
 *
 * O QUE ESTE MÓDULO ENTREGA, E O QUE NÃO ENTREGA
 * ----------------------------------------------
 * ENTREGA: a cor da equipe na proporção certa, com asa dianteira e traseira em
 * cor de contraste, espinha dorsal, faixa de cintura e halo. Reconhecível como
 * a equipe pela cor e pelo esquema.
 *
 * NÃO ENTREGA: a réplica exata da livery de fábrica (patrocínio, degradê,
 * linhas específicas). Isso exige arte 2D desenhada no molde UV — trabalho de
 * artista gráfico com o arquivo na mão — ou o arquivo de textura pronto. Não é
 * código, e o conector desta conta não transporta binário para o repositório.
 *
 * MEDIDO no modelo: as regiões do carro caem numa fatia estreita do mapa
 * (V entre 0,32 e 0,38 na maior parte), por isso o desenho é feito POR
 * TRIÂNGULO e não por retângulos fixos no mapa — retângulo fixo acertaria uma
 * peça e erraria as outras.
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

      const cor = corDaRegiao(regiaoDe(xn, yn, zn), cores)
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
  Audi: { principal: '#D4D6D8', secundaria: '#D82932', destaque: '#ffffff', equipe: 'Audi' },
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
  if (achada) return achada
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
