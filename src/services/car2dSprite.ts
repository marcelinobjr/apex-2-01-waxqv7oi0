/**
 * CORRIDA-2D-01 (29/12/2026) — OS CARROS VISTOS DE CIMA.
 *
 * PEDIDO DO DONO: "crie a página de corrida 2d com modelos do novo carro de f1
 * vistos de cima".
 *
 * A ARTE É DELE, NÃO MINHA: o acervo do projeto (`vista_superior/`, 33 PNG
 * 683×1024 com transparência) já tinha os monopostos em vista superior, com
 * asa, cockpit, rodas e pintura completas. O que faltava era o jogo usá-las —
 * a corrida desenhava CÍRCULOS com o número da posição.
 *
 * POR QUE UM SPRITE E NÃO 33 ARQUIVOS: os 33 PNG originais somam 12,3 MB. Num
 * sprite único (WebP, 8×5 células de 160×256, 1280×1280) os mesmos 33 carros
 * custam 672 KB em UMA requisição — é o que a corrida 2D precisava para abrir
 * rápido. O arquivo vive no próprio backend (`brand_assets`, leitura pública):
 * `/api/files/brand_assets/kcrcjp9t3s07sdh/carros_f1_2d_v1_hfasntqdzh.webp`.
 *
 * ESCOLHA DO CARRO POR COR, NÃO POR ÍNDICE: cada célula foi medida (cor de
 * pintura dominante, ignorando os pneus pretos) e o serviço escolhe a célula
 * mais próxima da cor primária da equipe. Assim a Mercedes sai prata/ciano e a
 * Ferrari vermelha sem eu precisar amarrar 33 ids de equipe à mão — e uma equipe
 * nova (Challenger, novato) cai na cor mais parecida em vez de ficar sem carro.
 */

/** Célula do sprite por arquivo de origem, com a cor de pintura MEDIDA em cada um. */
const CARROS: Array<{ arquivo: string; cor: string }> = [
  { arquivo: 'VS_0001', cor: '#740a0a' },
  { arquivo: 'VS_0002', cor: '#1f354a' },
  { arquivo: 'VS_0003', cor: '#0a35b4' },
  { arquivo: 'VS_0004', cor: '#0a1f35' },
  { arquivo: 'VS_0005', cor: '#0a5f5f' },
  { arquivo: 'VS_0006', cor: '#f40a0a' },
  { arquivo: 'VS_0007', cor: '#f4df0a' },
  { arquivo: 'VS_0008', cor: '#f40a0a' },
  { arquivo: 'VS_0009', cor: '#f4b40a' },
  { arquivo: 'VS_0010', cor: '#0a4a35' },
  { arquivo: 'VS_0011', cor: '#c90a0a' },
  { arquivo: 'VS_0012', cor: '#f4b40a' },
  { arquivo: 'VS_0013', cor: '#f41f35' },
  { arquivo: 'VS_0014', cor: '#c90a0a' },
  { arquivo: 'VS_0015', cor: '#0a7435' },
  { arquivo: 'VS_0016', cor: '#f4c90a' },
  { arquivo: 'VS_0017', cor: '#f4c95f' },
  { arquivo: 'VS_0018', cor: '#f48a0a' },
  { arquivo: 'VS_0019', cor: '#0ac9df' },
  { arquivo: 'VS_0020', cor: '#f40a0a' },
  { arquivo: 'VS_0021', cor: '#f40a0a' },
  { arquivo: 'VS_0022', cor: '#0a1fb4' },
  { arquivo: 'VS_0023', cor: '#1f354a' },
  { arquivo: 'VS_0024', cor: '#f4df0a' },
  { arquivo: 'VS_0025', cor: '#5ff435' },
  { arquivo: 'VS_0026', cor: '#0a1f4a' },
  { arquivo: 'VS_0027', cor: '#f40a0a' },
  { arquivo: 'VS_0028', cor: '#0a1f8a' },
  { arquivo: 'VS_0029', cor: '#f48a0a' },
  { arquivo: 'VS_0030', cor: '#b435f4' },
  { arquivo: 'VS_0031', cor: '#f40a0a' },
  { arquivo: 'VS_0032', cor: '#0a4a35' },
  { arquivo: 'VS_0033', cor: '#0a74f4' },
]

/** Dimensões do sprite (medidas no arquivo publicado). */
export const SPRITE = {
  url: 'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/kcrcjp9t3s07sdh/carros_f1_2d_v1_hfasntqdzh.webp',
  largura: 1280,
  altura: 1280,
  colunas: 8,
  linhas: 5,
  celulaLargura: 160,
  celulaAltura: 256,
} as const

/** Proporção do carro dentro da célula (arte 683×1024 ⇒ ~0,57). */
export const PROPORCAO_CARRO = 0.57

function hexParaHsv(hex: string): { h: number; s: number; v: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  let h = 0
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max === 0 ? 0 : d / max, v: max }
}

/**
 * Posição de recorte (background-position) do carro mais parecido com a cor
 * da equipe. Devolve o background-position em % do sprite, que é o formato que
 * o CSS aceita para uma célula de grade.
 */
export function carroPorCor(corDaEquipe: string | undefined | null): {
  col: number
  row: number
  backgroundPosition: string
  arquivo: string
} {
  const alvo = hexParaHsv(corDaEquipe || '') || { h: 0, s: 0, v: 0.75 }

  let melhor = 0
  let melhorCusto = Number.POSITIVE_INFINITY

  CARROS.forEach((carro, indice) => {
    const c = hexParaHsv(carro.cor)
    if (!c) return
    // Distância com a matiz circular (o vermelho vizinho do vermelho não é o
    // oposto), mais peso na saturação: cinza/branco não pode virar amarelo.
    let dh = Math.abs(c.h - alvo.h)
    if (dh > 180) dh = 360 - dh
    const ds = Math.abs(c.s - alvo.s) * 90
    const dv = Math.abs(c.v - alvo.v) * 60
    // Cor sem saturação (prata/branco) só compete com outra sem saturação.
    const custo = alvo.s < 0.18 ? ds * 2 + dh * 0.15 + dv : dh + ds + dv
    if (custo < melhorCusto) {
      melhorCusto = custo
      melhor = indice
    }
  })

  const col = melhor % SPRITE.colunas
  const row = Math.floor(melhor / SPRITE.colunas)
  // background-position em %: 0%,0% é a primeira célula; 100%,100% a última.
  const px = (col / (SPRITE.colunas - 1)) * 100
  const py = (row / (SPRITE.linhas - 1)) * 100

  return {
    col,
    row,
    backgroundPosition: `${px.toFixed(3)}% ${py.toFixed(3)}%`,
    arquivo: CARROS[melhor].arquivo,
  }
}

/**
 * Estilo CSS de um carro visto de cima, pronto para um <div> de `tamanho` px de
 * altura. O sprite é aplicado como background com `background-size` de 8×5
 * células — a técnica padrão de sprite sheet, sem recorte por JS.
 */
export function estiloCarro2D(corDaEquipe: string | undefined, tamanhoPx: number) {
  const { backgroundPosition } = carroPorCor(corDaEquipe)
  const altura = tamanhoPx
  const largura = Math.round(tamanhoPx * PROPORCAO_CARRO)
  return {
    width: `${largura}px`,
    height: `${altura}px`,
    backgroundImage: `url(${SPRITE.url})`,
    backgroundSize: `${SPRITE.colunas * 100}% ${SPRITE.linhas * 100}%`,
    backgroundPosition,
    backgroundRepeat: 'no-repeat',
    backgroundClip: 'content-box',
  } as const
}

export const car2dService = { carroPorCor, estiloCarro2D, SPRITE }
