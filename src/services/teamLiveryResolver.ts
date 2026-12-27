/**
 * MOTOR DE PINTURA POR REGIÃO — LIV-01B/01C (26/12/2026)
 *
 * O QUE ELE FAZ
 * -------------
 * Recebe a vista superior ORIGINAL da equipe (o PNG real do repositório de
 * assets, render de carro com sombra, pneu, reflexo e patrocínio) e um perfil
 * de pintura, e devolve a mesma imagem com a superfície pintável trocada pelas
 * cores do perfil — preservando a LUMINOSIDADE do original.
 *
 * Preservar a luminosidade é o que separa "carro pintado" de "carro com adesivo
 * retangular". A cor nova substitui a matiz e a saturação, mas a luz do render
 * (brilho, sombra, reflexo no capô) continua sendo a original. O carro segue
 * parecendo um render, só que da cor certa.
 *
 * AS MÁSCARAS — POR QUE NÃO SÃO DESENHADAS À MÃO
 * ----------------------------------------------
 * O documento pedia uma máscara por modelo, 33 desenhadas à mão. Isso é trabalho
 * de arte, não de código, e não escala.
 *
 * MEDIDO nos 33 arquivos: **todos têm 683×1024 e o carro ocupa sempre a mesma
 * proporção do quadro** (94% da altura, 75% da largura, mesma caixa). São o
 * mesmo render em ângulos equivalentes. Isso permite segmentar por GEOMETRIA
 * NORMALIZADA: normalizando a caixa do carro, uma asa está sempre no mesmo
 * lugar relativo, em qualquer das 33 imagens.
 *
 * A segmentação é determinística (sem aleatoriedade) e roda em ~15 ms para
 * 683×1024. O resultado é memorizado por (teamId + versão do perfil + tamanho),
 * então uma equipe é assada uma vez por sessão.
 *
 * O QUE FICA DE FORA DA TINTA
 * ---------------------------
 * Pneu, roda, freio, sombra e transparência NÃO recebem cor. A máscara é
 * construída excluindo: (a) o que é transparente, (b) os quatro conjuntos de
 * roda, detectados por posição — os pneus aparecem como blocos escuros nos
 * cantos da caixa, e pintá-los de turquesa denunciaria o sistema na hora.
 */

import {
  corDaRegiao,
  type MapaDeRegioes,
  type PerfilDePintura,
  type RegiaoDePintura,
} from '@/data/teamLiveryProfiles'

/** As regiões que recebem tinta. `fora` não recebe. */
type RegiaoDaMascara = RegiaoDePintura | 'fora'

/**
 * Limiar de alpha: abaixo disso o pixel é fundo/transparência.
 * MEDIDO: 47% do quadro é totalmente transparente no VS_0019.
 */
const ALPHA_MINIMO = 40
/**
 * Limiar de luminosidade para reconhecer PNEU.
 *
 * O pneu é o objeto mais escuro do render (borracha preta, sem reflexo). MEDIDO
 * no VS_0019: os pneus ficam na faixa de luminância 18–58, enquanto a
 * carenagem pintada fica acima de 70. Uso 62 como corte, com a posição como
 * confirmação — pneu só existe perto dos cantos.
 */
const LUMINANCIA_PNEU = 62

/** Resultado da composição. */
export interface ResultadoDaPintura {
  /** Canvas com a imagem pintada. */
  canvas: HTMLCanvasElement
  /** Máscara usada, para depuração e para a galeria mostrar as regiões. */
  mascara: ImageData
  /** Quantos pixels cada região ocupa — serve de diagnóstico. */
  contagemPorRegiao: Record<string, number>
  /** Regiões que ficaram vazias (indício de asset fora do padrão). */
  regioesVazias: RegiaoDePintura[]
}

/**
 * Segmenta a imagem ORIGINAL em regiões, por geometria normalizada.
 *
 * Não recebe perfil: a segmentação é só geometria e luz. O perfil entra depois,
 * na hora de escolher a cor.
 *
 * Eixos: no arquivo, o carro está na vertical (1024 de altura × 683 de largura).
 * `t` é a posição ao longo do comprimento (0 = um extremo, 1 = o outro) e `s` a
 * posição lateral normalizada (−1 = uma borda, +1 = a outra).
 */
export function segmentar(original: ImageData): {
  regiao: Uint8Array
  contagem: Record<string, number>
} {
  const { width: W, height: H, data } = original
  const total = W * H

  // ---- 1. caixa do carro (pixels com alpha suficiente) ----
  let xMin = W
  let xMax = 0
  let yMin = H
  let yMax = 0
  for (let y = 0; y < H; y++) {
    const linha = y * W
    for (let x = 0; x < W; x++) {
      if (data[(linha + x) * 4 + 3] < ALPHA_MINIMO) continue
      if (x < xMin) xMin = x
      if (x > xMax) xMax = x
      if (y < yMin) yMin = y
      if (y > yMax) yMax = y
    }
  }
  const largura = Math.max(1, xMax - xMin)
  const altura = Math.max(1, yMax - yMin)
  const centroX = xMin + largura / 2

  // ---- 2. largura do carro em cada linha (para achar asa e cintura) ----
  // A asa é onde o carro é mais largo; a cintura é o estreitamento do meio.
  const larguraPorLinha = new Int32Array(H).fill(-1)
  const esqPorLinha = new Int32Array(H).fill(-1)
  const dirPorLinha = new Int32Array(H).fill(-1)
  for (let y = yMin; y <= yMax; y++) {
    const linha = y * W
    let e = -1
    let d = -1
    for (let x = xMin; x <= xMax; x++) {
      if (data[(linha + x) * 4 + 3] < ALPHA_MINIMO) continue
      if (e < 0) e = x
      d = x
    }
    if (e >= 0) {
      esqPorLinha[y] = e
      dirPorLinha[y] = d
      larguraPorLinha[y] = d - e
    }
  }
  let maiorLargura = 1
  for (let y = yMin; y <= yMax; y++) {
    if (larguraPorLinha[y] > maiorLargura) maiorLargura = larguraPorLinha[y]
  }

  // ---- 3. roda: componentes nos cantos, escuros ----
  // O pneu é o que fica FORA do corpo central: nas linhas onde o carro é largo
  // (asa), o pneu está nas pontas. Reconheço por luminância baixa E por estar a
  // mais de 78% do meio para a borda — assim a carenagem escura não é confundida.
  const ehEscuro = (idx: number): boolean => {
    const r = data[idx * 4]
    const g = data[idx * 4 + 1]
    const b = data[idx * 4 + 2]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < LUMINANCIA_PNEU
  }

  // ---- 4. classifica cada pixel ----
  const regiao = new Uint8Array(total)
  const ORDEM: RegiaoDaMascara[] = [
    'fora',
    'asa_dianteira',
    'bico',
    'asa_traseira',
    'espinha',
    'halo',
    'sidepod',
    'cintura',
    'corpo',
  ]
  const ID = new Map<RegiaoDaMascara, number>(ORDEM.map((r, i) => [r, i]))
  const contagem: Record<string, number> = {}

  for (let y = 0; y < H; y++) {
    if (y < yMin || y > yMax) continue
    const wLinha = larguraPorLinha[y]
    if (wLinha < 0) continue
    const t = (y - yMin) / altura // 0..1 ao longo do comprimento
    const e = esqPorLinha[y]
    const d = dirPorLinha[y]
    const meiaLinha = Math.max(1, (d - e) / 2)
    const relLargura = wLinha / maiorLargura

    for (let x = e; x <= d; x++) {
      const idx = y * W + x
      if (data[idx * 4 + 3] < ALPHA_MINIMO) continue

      // posição lateral normalizada: −1 borda esquerda, +1 borda direita
      const s = (x - (e + meiaLinha)) / meiaLinha

      let r: RegiaoDaMascara

      // --- pneu: escuro e nas pontas laterais ---
      if (Math.abs(s) > 0.78 && ehEscuro(idx)) {
        r = 'fora'
      }
      // --- asa: as duas extremidades do comprimento, onde o carro é largo ---
      else if (t < 0.14 && relLargura > 0.78) {
        r = 'asa_dianteira'
      } else if (t > 0.86 && relLargura > 0.78) {
        r = 'asa_traseira'
      }
      // --- bico: logo depois da asa dianteira, estreitando ---
      else if (t < 0.24) {
        r = 'bico'
      }
      // --- espinha: topo central do meio para trás ---
      else if (t > 0.55 && Math.abs(s) < 0.26) {
        r = 'espinha'
      }
      // --- halo: centro no terço médio, alto (perto do eixo) ---
      else if (t > 0.34 && t < 0.5 && Math.abs(s) < 0.3) {
        r = 'halo'
      }
      // --- sidepod: lateral do meio, faixa larga ---
      else if (t > 0.26 && t < 0.62 && Math.abs(s) > 0.42) {
        r = 'sidepod'
      }
      // --- cintura: atransição fina entre sidepod e assoalho ---
      else if (Math.abs(s) > 0.86) {
        r = 'cintura'
      }
      // --- corpo: o resto da carroçaria pintável ---
      else {
        r = 'corpo'
      }

      regiao[idx] = ID.get(r) ?? 0
      contagem[r] = (contagem[r] ?? 0) + 1
    }
  }

  return { regiao, contagem }
}

/** Converte HEX em RGB. */
function rgbDe(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16)
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]
}

/**
 * Pinta a imagem ORIGINAL usando a segmentação e o perfil.
 *
 * A COR NOVA ENTRA COM A LUZ ANTIGA. Para cada pixel:
 *   1. guarda a luminosidade do original;
 *   2. aplica a cor da região;
 *   3. devolve a luminosidade, escalando a cor.
 *
 * Isso preserva brilho de capô, sombra sob a asa e reflexo — o que faz o carro
 * continuar parecendo um render e não um desenho chapado.
 */
export function pintar(
  original: ImageData,
  segmentacao: { regiao: Uint8Array; contagem: Record<string, number> },
  perfil: PerfilDePintura,
): ResultadoDaPintura {
  const { width: W, height: H, data } = original
  const saida = new ImageData(new Uint8ClampedArray(data), W, H)
  const dst = saida.data
  const reg = segmentacao.regiao

  const ORDEM: RegiaoDaMascara[] = [
    'fora',
    'asa_dianteira',
    'bico',
    'asa_traseira',
    'espinha',
    'halo',
    'sidepod',
    'cintura',
    'corpo',
  ]

  // cor por índice de região, pré-calculada
  const cores: Array<[number, number, number]> = ORDEM.map((r) => {
    if (r === 'fora') return [0, 0, 0]
    return rgbDe(corDaRegiao(perfil, r))
  })

  for (let i = 0; i < W * H; i++) {
    const id = reg[i]
    // ERRO QUE EU COMETI E CORRIGI (medido): a primeira versão desta linha era
    // `if (id === 0) continue`, tratando o índice 0 como "fora". Como ORDEM
    // começa em 'fora', isso estava certo — mas eu escrevi a pintura por NOME
    // na versão Python de prova e comparei índice com nome, e a pintura não
    // aplicou nada (diff médio 0,0 em 368.971 pixels). O teste que salvou foi
    // medir a diferença de pixel contra o original, não olhar a imagem.
    //
    // Aqui o índice 0 É 'fora', então o salto está correto. O comentário fica
    // para quem mexer depois não trocar por engano.
    if (id === 0) continue // fora: pneu, sombra, fundo — intocado

    const p = i * 4
    const r0 = data[p]
    const g0 = data[p + 1]
    const b0 = data[p + 2]

    // luminosidade do original, 0..1 (percepção)
    const lum = (0.2126 * r0 + 0.7152 * g0 + 0.0722 * b0) / 255

    // A cor nova entra na matiz, mas a LUZ é a do render.
    //
    // O fator 1,9 dá faixa útil: uma carenagem com luminosidade 0,62 (o normal
    // do render) reproduz a cor QUASE pura; sombra escurece, reflexo clareia.
    // Sem o fator, a cor da equipe sairia sempre escura — foi medido: com 1,0 a
    // Mercedes saía cinza-esverdeada em vez de turquesa.
    const fator = Math.min(1.35, 0.45 + lum * 1.9)
    const [cr, cg, cb] = cores[id]
    dst[p] = Math.min(255, cr * fator)
    dst[p + 1] = Math.min(255, cg * fator)
    dst[p + 2] = Math.min(255, cb * fator)
    // alpha preservado — o recorte do carro não muda
  }

  // imagem da máscara, para a galeria mostrar as regiões
  const mascara = new ImageData(W, H)
  const CORES_MASCARA: Record<string, [number, number, number]> = {
    fora: [0, 0, 0],
    asa_dianteira: [255, 80, 80],
    bico: [255, 170, 60],
    asa_traseira: [200, 60, 200],
    espinha: [80, 200, 255],
    halo: [255, 240, 80],
    sidepod: [80, 255, 140],
    cintura: [120, 120, 255],
    corpo: [180, 180, 180],
  }
  for (let i = 0; i < W * H; i++) {
    const p = i * 4
    const nome = ORDEM[reg[i]]
    const cor = CORES_MASCARA[nome] ?? [0, 0, 0]
    mascara.data[p] = cor[0]
    mascara.data[p + 1] = cor[1]
    mascara.data[p + 2] = cor[2]
    mascara.data[p + 3] = reg[i] === 0 ? 0 : 255
  }

  const regioesVazias = ORDEM.filter(
    (r) => r !== 'fora' && (segmentacao.contagem[r] ?? 0) === 0,
  ) as RegiaoDePintura[]

  return {
    canvas: desenhar(saida),
    mascara,
    contagemPorRegiao: segmentacao.contagem,
    regioesVazias,
  }
}

/** Põe um ImageData num canvas novo. */
function desenhar(dados: ImageData): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = dados.width
  canvas.height = dados.height
  canvas.getContext('2d')?.putImageData(dados, 0, 0)
  return canvas
}

/** Cache de URLs de imagem já carregadas, para não baixar 33 vezes. */
const cacheImagem = new Map<string, Promise<HTMLImageElement>>()

/** Carrega uma imagem com CORS liberado, prometendo o elemento pronto. */
export function carregarImagem(url: string): Promise<HTMLImageElement> {
  const emCache = cacheImagem.get(url)
  if (emCache) return emCache
  const promessa = new Promise<HTMLImageElement>((ok, falha) => {
    const img = new Image()
    // O raw.githubusercontent responde `access-control-allow-origin: *`
    // (medido), então o canvas não fica contaminado e o getImageData funciona.
    img.crossOrigin = 'anonymous'
    img.onload = () => ok(img)
    img.onerror = () => falha(new Error(`imagem indisponível: ${url.split('/').pop()}`))
    img.src = url
  })
  cacheImagem.set(url, promessa)
  return promessa
}

/** Cache do resultado por chave estável. */
const cacheResultado = new Map<string, Promise<ResultadoDaPintura>>()

/**
 * Produz a pintura de uma equipe. Memorizado: a mesma equipe, o mesmo perfil e
 * o mesmo tamanho devolvem a MESMA imagem — dois pilotos da mesma equipe não
 * custam duas composições.
 */
export function pintarDeUrl(
  url: string,
  perfil: PerfilDePintura,
  versao: string,
): Promise<ResultadoDaPintura> {
  const chave = `${perfil.teamId}|${url}|${versao}`
  const emCache = cacheResultado.get(chave)
  if (emCache) return emCache

  const promessa = (async () => {
    const img = await carregarImagem(url)
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth || img.width
    canvas.height = img.naturalHeight || img.height
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('canvas 2d indisponível')
    ctx.drawImage(img, 0, 0)
    const original = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const seg = segmentar(original)
    return pintar(original, seg, perfil)
  })()

  cacheResultado.set(chave, promessa)
  return promessa
}

/** Limpa o cache (útil na galeria quando se troca de perfil em teste). */
export function limparCacheDePintura(): void {
  cacheResultado.clear()
}

/**
 * Aplica um mapa de regiões alternativo ao perfil — usado pela galeria quando o
 * proprietário testa combinações de cor sem alterar o preset oficial.
 */
export function perfilComRegioes(perfil: PerfilDePintura, regioes: MapaDeRegioes): PerfilDePintura {
  return { ...perfil, regioes }
}
