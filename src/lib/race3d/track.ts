import * as THREE from 'three'

/**
 * Pistas do APEX em geometria de corrida 3D.
 *
 * A geometria NÃO é desenhada à mão: vem do SVG canônico de cada circuito — o
 * MESMO arquivo que posiciona as bolinhas no mapa 2D. O navegador mede o caminho
 * com `getPointAtLength` (precisão de sub-pixel, inclusive nas curvas Bézier) e
 * a escala em metros vem do cadastro (`svg_m_por_px`). Conferido nos 43: erro de
 * comprimento máximo 2,9% contra o oficial.
 *
 * O SVG é buscado do repositório de assets do APEX. Não há traçado duplicado
 * no projeto: uma fonte de verdade só.
 */

const REPO =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/APEX2_circuitos_43/circuitos/svg'

/** Metadados de uma pista (tabela `pistas-meta.json`). */
export interface PistaMeta {
  id: string
  nome: string
  pais: string
  cidade: string
  /** Nome do arquivo SVG no repositório de assets. */
  svg: string
  /** Metros por pixel do desenho (escala oficial do cadastro). */
  mpp: number
  /** Comprimento oficial (km). */
  km: number
  largura_m: number
  volta_s: number | null
  curvas: number | null
  /** Sentido de corrida inverso ao desenho. */
  inv: boolean
  /** Progresso (0..1) da linha de chegada no desenho. */
  chegada: number
  ativo: boolean
}

export interface TrackSample {
  s: number
  position: THREE.Vector3
  tangent: THREE.Vector3
  normal: THREE.Vector3
  curvature: number
  /** Velocidade máxima que a curva permite (m/s), pela curvatura real. */
  maxSpeed: number
}

export interface Track {
  samples: TrackSample[]
  length: number
  halfWidth: number
  nome: string
  pista: PistaMeta
  /** Distância (m) entre duas amostras. */
  spacing: number
}

/** Aceleração lateral assumida para a velocidade de curva (m/s²). */
const LATERAL_ACCEL = 26
/** Espaçamento entre amostras da pista (m). */
const SAMPLE_SPACING = 4
const MIN_CORNER_SPEED = 15
const MAX_SPEED = 92

let cacheMeta: PistaMeta[] | null = null
const cacheTracado = new Map<string, Array<[number, number]>>()
const cacheTrack = new Map<string, Track>()

/** Carrega a tabela das pistas (uma vez por sessão). */
export async function carregarPistas(): Promise<PistaMeta[]> {
  if (cacheMeta) return cacheMeta
  const resposta = await fetch('/pistas-meta.json')
  if (!resposta.ok) throw new Error(`Lista de pistas indisponível (HTTP ${resposta.status}).`)
  cacheMeta = (await resposta.json()) as PistaMeta[]
  return cacheMeta
}

/**
 * Lê o traçado de um SVG e devolve os pontos em METROS, começando na linha de
 * chegada. Usa o navegador para medir o caminho — não há interpolação nossa.
 */
export async function lerTracado(
  pista: PistaMeta,
  passoMetros = SAMPLE_SPACING,
): Promise<Array<[number, number]>> {
  const emCache = cacheTracado.get(pista.id)
  if (emCache) return emCache

  const resposta = await fetch(`${REPO}/${pista.svg}`)
  if (!resposta.ok)
    throw new Error(`Traçado de ${pista.nome} indisponível (HTTP ${resposta.status}).`)
  const texto = await resposta.text()

  const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
  const svg = doc.querySelector('svg')
  if (!svg) throw new Error(`O SVG de ${pista.nome} está inválido.`)

  // O navegador só calcula comprimento de caminho para SVG montado no documento.
  const hospedeiro = document.createElement('div')
  hospedeiro.setAttribute('aria-hidden', 'true')
  hospedeiro.style.cssText =
    'position:absolute;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none'
  document.body.appendChild(hospedeiro)
  hospedeiro.appendChild(svg)

  try {
    const caminho = svg.querySelector('path#track') as SVGPathElement | null
    if (!caminho) throw new Error(`O traçado de ${pista.nome} não tem o caminho da pista.`)
    const comprimentoPx = caminho.getTotalLength()
    if (!comprimentoPx || comprimentoPx < 10) throw new Error('Comprimento do traçado inválido.')

    const passoPx = passoMetros / pista.mpp
    const quantidade = Math.max(64, Math.round(comprimentoPx / passoPx))

    const pontos: Array<[number, number]> = []
    for (let i = 0; i < quantidade; i += 1) {
      const p = caminho.getPointAtLength((i / quantidade) * comprimentoPx)
      pontos.push([p.x, p.y])
    }

    // sentido de corrida (o cadastro manda quando corre ao contrário do desenho)
    if (pista.inv) pontos.reverse()

    // chegada para o começo da volta
    const salto = Math.round((((pista.chegada % 1) + 1) % 1) * pontos.length) % pontos.length
    const ordenados = salto > 0 ? pontos.slice(salto).concat(pontos.slice(0, salto)) : pontos

    // pixels -> metros, centralizado na origem
    const metros = ordenados.map(([x, y]) => [x * pista.mpp, y * pista.mpp] as [number, number])
    const cx = metros.reduce((a, p) => a + p[0], 0) / metros.length
    const cz = metros.reduce((a, p) => a + p[1], 0) / metros.length
    const normalizado = metros.map(([x, z]) => [x - cx, z - cz] as [number, number])

    cacheTracado.set(pista.id, normalizado)
    return normalizado
  } finally {
    hospedeiro.remove()
  }
}

/** Monta a estrutura da pista: posição, direção, lateral, curvatura e velocidade. */
export function montarPista(pista: PistaMeta, pontos: Array<[number, number]>): Track {
  const vetores = pontos.map(([x, z]) => new THREE.Vector3(x, 0, z))

  let length = 0
  for (let i = 0; i < vetores.length; i += 1) {
    length += vetores[i].distanceTo(vetores[(i + 1) % vetores.length])
  }

  // reamostra uniformemente por comprimento, para a velocidade ficar correta
  const quantidade = Math.max(64, Math.round(length / SAMPLE_SPACING))
  const espacamento = length / quantidade

  const amostras: TrackSample[] = []
  let cursor = 0
  let indice = 0

  for (let i = 0; i < quantidade; i += 1) {
    const alvo = i * espacamento
    while (cursor + vetores[indice].distanceTo(vetores[(indice + 1) % vetores.length]) < alvo) {
      cursor += vetores[indice].distanceTo(vetores[(indice + 1) % vetores.length])
      indice = (indice + 1) % vetores.length
    }
    const a = vetores[indice]
    const b = vetores[(indice + 1) % vetores.length]
    const trecho = a.distanceTo(b) || 1
    const f = (alvo - cursor) / trecho
    const posicao = a.clone().lerp(b, f)

    // direção pelo vizinho à frente e atrás (mais estável que a diferença local)
    const anterior = amostras.length ? amostras[amostras.length - 1].position : posicao
    amostras.push({
      s: alvo,
      position: posicao,
      tangent: new THREE.Vector3(1, 0, 0),
      normal: new THREE.Vector3(0, 0, 1),
      curvature: 0,
      maxSpeed: MAX_SPEED,
    })
    void anterior
  }

  // tangente e curvatura depois de ter todas as posições
  for (let i = 0; i < amostras.length; i += 1) {
    const antes = amostras[(i - 1 + amostras.length) % amostras.length].position
    const depois = amostras[(i + 1) % amostras.length].position
    const tangente = depois.clone().sub(antes).setY(0)
    if (tangente.lengthSq() < 1e-9) tangente.set(1, 0, 0)
    tangente.normalize()
    amostras[i].tangent = tangente
    amostras[i].normal = new THREE.Vector3(-tangente.z, 0, tangente.x).normalize()
  }

  for (let i = 0; i < amostras.length; i += 1) {
    const antes = amostras[(i - 1 + amostras.length) % amostras.length].tangent
    const depois = amostras[(i + 1) % amostras.length].tangent
    const angulo = antes.angleTo(depois)
    const arco = espacamento * 2
    const curvatura = arco > 0.001 ? angulo / arco : 0
    amostras[i].curvature = curvatura
    const curva = curvatura > 0.0005 ? Math.sqrt(LATERAL_ACCEL / curvatura) : MAX_SPEED
    amostras[i].maxSpeed = THREE.MathUtils.clamp(curva, MIN_CORNER_SPEED, MAX_SPEED)
  }

  // recalcula `s` pelo comprimento real acumulado (mais preciso que i * espacamento)
  let acumulado = 0
  for (let i = 0; i < amostras.length; i += 1) {
    if (i > 0) acumulado += amostras[i - 1].position.distanceTo(amostras[i].position)
    amostras[i].s = acumulado
  }

  return {
    samples: amostras,
    length,
    halfWidth: pista.largura_m / 2,
    nome: pista.nome,
    pista,
    spacing: espacamento,
  }
}

/** Interpola posição/direção/lateral na distância percorrida (contínuo, sem degrau). */
export function amostrarEm(
  track: Track,
  distancia: number,
): { position: THREE.Vector3; tangent: THREE.Vector3; normal: THREE.Vector3; maxSpeed: number } {
  const n = track.samples.length
  const volta = ((distancia % track.length) + track.length) % track.length
  const exato = (volta / track.length) * n
  const i = Math.floor(exato) % n
  const j = (i + 1) % n
  const f = exato - Math.floor(exato)
  const a = track.samples[i]
  const b = track.samples[j]
  return {
    position: a.position.clone().lerp(b.position, f),
    tangent: a.tangent.clone().lerp(b.tangent, f).normalize(),
    normal: a.normal.clone().lerp(b.normal, f).normalize(),
    maxSpeed: THREE.MathUtils.lerp(a.maxSpeed, b.maxSpeed, f),
  }
}

/** Carrega uma pista completa (metadados + SVG + geometria), com cache. */
export async function carregarPista(id: string): Promise<Track> {
  const emCache = cacheTrack.get(id)
  if (emCache) return emCache
  const lista = await carregarPistas()
  const pista = lista.find((p) => p.id === id)
  if (!pista) throw new Error(`Pista ${id} não encontrada no cadastro.`)
  const pontos = await lerTracado(pista)
  const track = montarPista(pista, pontos)
  cacheTrack.set(id, track)
  return track
}
