/**
 * SAFETY CAR — CARREGAMENTO E DESENHO DAS ARTES (DYN-F06-SC, 01/01/2027).
 *
 * O QUE O DONO EXIGIU NA SEÇÃO 3, e como cada item é cumprido:
 *
 *   "Utilizar o mecanismo existente de carregamento de assets do GitHub."
 *      → as artes vivem em `marcelinobjr/apex-gp-manager-2-assets`, servidas por
 *        raw, exatamente como `pneus/` e os SVGs dos circuitos.
 *
 *   "Pré-carregar e decodificar as imagens antes da corrida."
 *      → `prepararSafetyCars()` é chamado no efeito de montagem, ANTES de a cena
 *        existir. Devolve Promise; quem desenha só usa o que já está pronto.
 *
 *   "Manter cache dos bitmaps."
 *      → `resolvidas` é um Map de módulo. O `<img>` decodificado não é recriado.
 *
 *   "Não realizar downloads ou decodificação a cada frame."
 *      → `bitmapDoSafetyCar()` só LÊ do Map. Não há `new Image()` no caminho de
 *        desenho. É a diferença entre 60 leituras de Map por segundo e 60
 *        decodificações de WEBP de 1,3 MB por segundo.
 *
 *   "Renderizar na escala métrica da pista" / "Preservar as proporções".
 *      → desenha a partir do COMPRIMENTO em metros; a largura vem da proporção
 *        real da arte (1774/887 = 2,000). Safety car de rua é mais curto que um
 *        F1: 4,55-4,61 m contra 5,60 m.
 *
 *   "Rotacionar conforme sua trajetória" / "Aplicar a interpolação já existente".
 *      → recebe `angulo` já calculado pela cena (mesma convenção `atan2(ty,tx)`
 *        dos monopostos); `s`/`off` vêm de `estadoVisual()`.
 *
 *   "Sinalização luminosa âmbar intermitente como camada gráfica independente."
 *      → `desenharLuzesAmbar()` é função separada, chamada DEPOIS do carro, e
 *        pisca com o TEMPO DE SIMULAÇÃO — a 2x e 4x o pisca acompanha a corrida.
 *
 *   "Selecionar um dos três modelos por GP, de forma determinística."
 *      → `modeloDoCircuito()` em `safetyCar.ts`, semente = id do circuito.
 *
 *   "Não trocar o modelo durante a corrida."
 *      → resolvido UMA vez em `montarCena` e guardado em `cena.modeloSc`.
 */

/**
 * BASE DOS ASSETS — o repositório dedicado que o dono publicou.
 *
 * Separado do repositório principal de propósito: arte não precisa entrar no
 * bundle, e o upload do Skip só aceita texto.
 */
export const BASE_ASSETS_SC =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-assets/main/safety-cars'

/** Os três modelos, com o arquivo publicado de cada um. */
export const ARQUIVO_DO_MODELO: Record<string, string> = {
  'safety-porsche': 'SC_01_PORSCHE.webp',
  'safety-amg': 'SC_02_MERCEDES.webp',
  'safety-aston': 'SC_03_ASTON_MARTIN.webp',
}

/**
 * MEDIDAS DO SAFETY CAR, em metros.
 *
 * É um carro de RUA: Porsche 911 GT3 RS tem 4,57 m; AMG GT Black Series 4,61 m;
 * Aston Vantage 4,55 m. A LARGURA não é declarada — vem da proporção da arte,
 * que é o que garante "preservar as proporções originais".
 */
export const MEDIDAS_SC: Record<string, number> = {
  'safety-porsche': 4.57,
  'safety-amg': 4.61,
  'safety-aston': 4.55,
}

export const COMPRIMENTO_SC_PADRAO = 4.55

/** O que o desenho precisa saber de cada arte carregada. */
export interface ArteDoSafetyCar {
  imagem: HTMLImageElement
  /** Largura/altura da arte, medida no próprio bitmap. */
  proporcao: number
  /** URL de origem, para o diagnóstico dizer QUAL falhou. */
  url: string
}

/**
 * CACHE DAS ARTES RESOLVIDAS — leitura SÍNCRONA no laço de desenho.
 *
 * O `await` dentro de `requestAnimationFrame` quebraria a fluidez, então a arte
 * pronta fica aqui depois do pré-carregamento. Chave: URL.
 */
const resolvidas = new Map<string, ArteDoSafetyCar>()

/** Cache das promessas: dois pedidos simultâneos não baixam duas vezes. */
const emAndamento = new Map<string, Promise<ArteDoSafetyCar | null>>()

/** Diagnóstico: o que falhou e por quê, para o painel DIAG. */
const falhas = new Map<string, string>()

function urlDoModelo(modelo: string): string {
  const arquivo = ARQUIVO_DO_MODELO[modelo] || ARQUIVO_DO_MODELO['safety-porsche']
  return `${BASE_ASSETS_SC}/${arquivo}`
}

/**
 * Carrega UMA arte. Nunca rejeita: devolve `null` e registra o motivo.
 *
 * `crossOrigin = 'anonymous'` é obrigatório: sem ele o canvas fica "tainted" e
 * o `drawImage` de imagem remota é recusado. Mesmo motivo já documentado em
 * `carLiveryService`.
 */
function carregarUma(modelo: string): Promise<ArteDoSafetyCar | null> {
  const url = urlDoModelo(modelo)
  const pronto = resolvidas.get(url)
  if (pronto) return Promise.resolve(pronto)
  const jaEmAndamento = emAndamento.get(url)
  if (jaEmAndamento) return jaEmAndamento

  const promessa = new Promise<ArteDoSafetyCar | null>((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      if (!img.naturalWidth || !img.naturalHeight) {
        falhas.set(url, 'onload com naturalWidth 0')
        resolve(null)
        return
      }
      const arte: ArteDoSafetyCar = {
        imagem: img,
        proporcao: img.naturalWidth / img.naturalHeight,
        url,
      }
      resolvidas.set(url, arte)
      resolve(arte)
    }
    img.onerror = () => {
      falhas.set(url, 'erro ao carregar (rede, CORS ou 404)')
      resolve(null)
    }
    img.src = url
  })

  emAndamento.set(url, promessa)
  return promessa
}

/**
 * PRÉ-CARREGA as três artes, em paralelo, e registra para leitura síncrona.
 *
 * É o ponto de entrada usado pela tela. A corrida pode começar sem todas — se o
 * modelo do circuito falhar, quem desenha cai no primeiro que existir.
 */
export async function prepararSafetyCars(): Promise<{
  carregados: string[]
  falhados: string[]
  faltando: string[]
}> {
  const modelos = Object.keys(ARQUIVO_DO_MODELO)
  const artes = await Promise.all(modelos.map((m) => carregarUma(m)))
  const carregados: string[] = []
  const falhados: string[] = []
  modelos.forEach((m, i) => {
    if (artes[i]) carregados.push(m)
    else falhados.push(m)
  })
  // Modelo no sorteio sem arquivo mapeado: erro de catálogo, não de rede.
  const faltando = modelos.filter((m) => !ARQUIVO_DO_MODELO[m])
  return { carregados, falhados, faltando }
}

/**
 * BITMAP DO MODELO, pronto para desenhar — LEITURA PURA do cache.
 *
 * Chamada a cada quadro. NÃO baixa, NÃO decodifica e NÃO cria `Image`. Se a arte
 * ainda não chegou, devolve `null` e quem desenha usa a silhueta de reserva.
 * Se o modelo pedido falhou, devolve o primeiro disponível — o safety car
 * aparece com outro modelo em vez de não aparecer.
 */
export function bitmapDoSafetyCar(modeloPreferido: string): ArteDoSafetyCar | null {
  const proprio = resolvidas.get(urlDoModelo(modeloPreferido))
  if (proprio) return proprio
  for (const outro of Object.keys(ARQUIVO_DO_MODELO)) {
    const r = resolvidas.get(urlDoModelo(outro))
    if (r) return r
  }
  return null
}

/** Diagnóstico para o painel: quais falharam e por quê. */
export function falhasDoSafetyCar(): Array<{ url: string; motivo: string }> {
  return [...falhas.entries()].map(([url, motivo]) => ({ url, motivo }))
}

/** Quantas artes estão prontas para desenhar (para o DIAG). */
export function artesProntasDoSafetyCar(): number {
  return resolvidas.size
}

/** Limpa o cache. Só para teste — no jogo a arte vive enquanto a página viver. */
export function limparCacheSafetyCar(): void {
  resolvidas.clear()
  emAndamento.clear()
  falhas.clear()
}

/**
 * DESENHA O SAFETY CAR.
 *
 * Recebe o contexto já em coordenadas de TELA (o mesmo dos monopostos), a
 * posição, o ângulo e o px/m do quadro. Não decide física: ângulo e posição vêm
 * da cena.
 *
 * A ORIGEM é o CENTRO do carro, como nos monopostos — girar em torno de um canto
 * faria o carro orbitar um ponto em vez de girar sobre si.
 */
export function desenharSafetyCar(params: {
  g: CanvasRenderingContext2D
  arte: ArteDoSafetyCar | null
  modelo: string
  x: number
  y: number
  angulo: number
  /** Pixels por metro do quadro atual — a escala métrica da pista. */
  ppm: number
  /** Folga mínima em px, para o carro nunca sumir no zoom afastado. */
  minimoPx?: number
}): void {
  const { g, arte, modelo, x, y, angulo, ppm, minimoPx = 16 } = params
  const comprimentoM = MEDIDAS_SC[modelo] ?? COMPRIMENTO_SC_PADRAO
  const compM = Math.max(minimoPx, comprimentoM * ppm)

  if (arte) {
    const largPm = compM / arte.proporcao
    g.save()
    g.translate(x, y)
    g.rotate(angulo)
    g.shadowColor = 'rgba(0,0,0,.5)'
    g.shadowBlur = Math.max(2, compM * 0.12)
    g.drawImage(arte.imagem, -compM / 2, -largPm / 2, compM, largPm)
    g.restore()
    return
  }

  // Alternativa sem arte: silhueta âmbar. A regra do monoposto vale aqui também
  // — falha de carregamento NÃO deixa carro invisível.
  const largPm = compM / 2
  g.save()
  g.translate(x, y)
  g.rotate(angulo)
  g.fillStyle = '#f5a524'
  g.strokeStyle = 'rgba(0,0,0,.55)'
  g.lineWidth = 1.5
  g.beginPath()
  g.roundRect(-compM / 2, -largPm / 2, compM, largPm, Math.max(1.5, largPm * 0.2))
  g.fill()
  g.stroke()
  g.fillStyle = 'rgba(20,22,28,.85)'
  g.fillRect(-compM * 0.18, -largPm / 2, compM * 0.36, largPm)
  g.restore()

  g.font = '800 9px ui-monospace, monospace'
  g.textAlign = 'center'
  g.fillStyle = '#f5a524'
  g.fillText('SC', x, y - largPm / 2 - 4)
}

/**
 * LUZES ÂMBAR INTERMITENTES — camada independente (seção 3 do pedido).
 *
 * Separada do `desenharSafetyCar` por dois motivos:
 *   - o dono pediu "camada gráfica independente";
 *   - o pisca depende do TEMPO DE SIMULAÇÃO. A 4x o carro atravessa a tela mais
 *     rápido e o pisca tem de acompanhar; com `Date.now()` as luzes piscariam em
 *     ritmo de relógio de parede enquanto o carro voa.
 *
 * Padrão de safety car: barra de teto alternada, ~2 Hz.
 */
export function desenharLuzesAmbar(params: {
  g: CanvasRenderingContext2D
  x: number
  y: number
  angulo: number
  /** Tempo de SIMULAÇÃO, em segundos. */
  tempoS: number
  /** Pixels por metro do quadro. */
  ppm: number
  /** Comprimento do carro em metros, para a barra acompanhar o modelo. */
  comprimentoM?: number
}): void {
  const { g, x, y, angulo, tempoS, ppm } = params
  const fase = tempoS * 2
  const aceso = fase - Math.floor(fase) < 0.5

  g.save()
  g.translate(x, y)
  g.rotate(angulo)

  const comp = Math.max(14, (params.comprimentoM ?? 4.55) * ppm)
  const barraComp = comp * 0.17
  const barraAlt = comp * 0.075
  const bx = -barraComp / 2
  const by = -barraAlt / 2

  g.fillStyle = 'rgba(18,20,26,0.92)'
  g.beginPath()
  g.roundRect(bx - 1.5, by - 1.5, barraComp + 3, barraAlt + 3, 2)
  g.fill()

  const leds = 4
  const ledW = barraComp / leds
  for (let i = 0; i < leds; i++) {
    // Alternado: par pisca no começo do ciclo, ímpar no meio.
    const nesteLed = i % 2 === 0 ? aceso : !aceso
    g.fillStyle = nesteLed ? '#ffb020' : 'rgba(120,90,30,0.55)'
    g.fillRect(bx + i * ledW + 0.6, by + 0.6, ledW - 1.2, barraAlt - 1.2)
    if (nesteLed) {
      g.shadowColor = '#ffb020'
      g.shadowBlur = Math.max(4, comp * 0.09)
      g.fillRect(bx + i * ledW + 0.6, by + 0.6, ledW - 1.2, barraAlt - 1.2)
      g.shadowBlur = 0
    }
  }
  g.restore()
}
