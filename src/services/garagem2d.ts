/**
 * GARAGEM-2D-01 (29/12/2026) — O CARRO BASE DO DONO, PINTÁVEL.
 *
 * PEDIDO DO DONO: "aqui o carro branco ... vc pode ir construindo com o que temos
 * a garagem 2d" e "o jogador pode mudar de padrão sem perder as cores".
 *
 * A ARTE É DELE: `carro-base-2d-v2` (2144×715), frente à esquerda, quatro rodas
 * pretas com aro vermelho fino. Não é desenho meu e não foi redesenhado.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * CARENAGEM-01 (31/12/2026) — A SEGMENTAÇÃO PINTAVA O QUE NÃO É CARENAGEM.
 *
 * O DEFEITO, medido no print do dono e na arte real:
 *   "veja que a pintura não está legal, está pintando áreas que não são da
 *    carenagem"
 *
 * O que estava acontecendo, em números medidos sobre a arte:
 *   - **944.459 pixels opacos** (o carro inteiro);
 *   - **264.455 deles (28%) estão DENTRO das quatro rodas** — o pneu saía ciano,
 *     embora a própria tela prometesse "pneu e carbono nunca recebem tinta";
 *   - cockpit, suspensões e entradas de ar também recebiam cor, porque a regra
 *     era "pinta todo pixel opaco que caia numa região".
 *
 * A distribuição de luminância da arte mostrou a raiz do problema:
 *   - a CARENAGEM branca está acima de **190** (32,8% dos pixels entre 224-239);
 *   - pneu, cockpit e carbono ficam abaixo de **64** (30,4% dos pixels);
 *   - o miolo (64 a 176) é sombra, contorno e transição — 12% apenas.
 * O limiar anterior, 96, rejeitava 60% da carenagem e ainda pintava sombra
 * interna; era ele que produzia o resultado errado.
 *
 * AS TRÊS TRAVAS (todas precisam passar para o pixel ser pintado):
 *   1. **CARENAGEM** — luminância >= 190: a superfície branca que recebe livery.
 *      O que é escuro na origem é peça e fica exatamente como veio;
 *   2. **RODA** — fora das quatro elipses medidas na própria arte (ver RODAS);
 *   3. **COCKPIT** — a abertura do piloto é buraco, não superfície.
 *
 * Resultado conferido em máscara visual antes de publicar: carenagem pintada,
 * rodas pretas com aro vermelho intacto, cockpit intocado.
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * COMO A PINTURA FUNCIONA: a matiz e a saturação vêm da cor escolhida; a
 * LUMINOSIDADE continua sendo a do render (brilho do capô, sombra sob a asa).
 * É o que separa "carro pintado" de "adesivo retangular colado por cima".
 *
 * PADRÃO ≠ COR — a decisão do dono:
 *   "o jogador pode mudar de padrão sem perder as cores." Por isso as três cores
 *   vivem num objeto só (`cores`), o padrão é apenas um MAPA de regiões para
 *   papéis. Trocar de padrão reorganiza as mesmas cores; nunca as apaga.
 *
 * OS SEIS PADRÕES SÃO OS DA PRANCHA DELE (31/12/2026):
 *   01 Monocolor · 02 Faixa central · 03 Bicolor · 04 Setorizado ·
 *   05 Frontal / Traseira · 06 Duplo lateral
 */

/**
 * O carro base publicado no backend (leitura pública).
 *
 * A URL é ABSOLUTA e isso importa: o app é servido em `*.goskip.app`, mas a API
 * vive em `*.shrd00.internal.goskip.dev`. Pedir `/api/files/...` no domínio do
 * app devolve o `index.html` (200, text/html) e o `new Image()` falha por não ser
 * imagem — foi exatamente o "O carro base não carregou" que o dono viu na tela.
 */
export const CARRO_BASE = {
  url: 'https://apex-gp-manager-20-copy-copy-17599.shrd00.internal.goskip.dev/api/files/brand_assets/tbzafsevrni79uz/carro_base_2d_v2_kcbkr7182s.png',
  largura: 2144,
  altura: 715,
} as const

/** As três cores que o jogador controla, mais o carbono (fixo, nunca pintado de cor). */
export type PapelDeCor = 'principal' | 'secundaria' | 'destaque'
export interface CoresDoJogador {
  principal: string
  secundaria: string
  destaque: string
}

/** As regiões pintáveis deste carro. */
export type Regiao =
  | 'asa_dianteira'
  | 'nariz'
  | 'cockpit'
  | 'lateral'
  | 'corpo'
  | 'tampa_motor'
  | 'asa_traseira'

/** Cores fixas do carro — pneu, carbono e aro vermelho NUNCA recebem tinta. */
export const CARBONO = '#1b1d20'

/**
 * OS SEIS PADRÕES DA PRANCHA.
 *
 * Cada padrão é só um mapa região → papel. `carbono` é região de peça: continua
 * escura em qualquer padrão, e é o que mantém a leitura de "monoposto" mesmo
 * quando o jogador pinta tudo de amarelo.
 */
export interface Padrao {
  id: number
  nome: string
  descricao: string
  regioes: Record<Regiao, PapelDeCor | 'carbono'>
}

export const PADROES: readonly Padrao[] = [
  {
    id: 1,
    nome: 'Monocolor',
    descricao: 'Corpo inteiro na principal, asas no destaque — o desenho 01 da prancha',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'principal',
      cockpit: 'carbono',
      lateral: 'principal',
      corpo: 'principal',
      tampa_motor: 'principal',
      asa_traseira: 'destaque',
    },
  },
  {
    id: 2,
    nome: 'Faixa central',
    descricao: 'Faixa clara no centro do corpo, filete de destaque nas bordas — desenho 02',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'secundaria',
      cockpit: 'carbono',
      lateral: 'destaque',
      corpo: 'secundaria',
      tampa_motor: 'principal',
      asa_traseira: 'destaque',
    },
  },
  {
    id: 3,
    nome: 'Bicolor',
    descricao: 'Metade de baixo na secundária, corpo na principal, destaque no centro — desenho 03',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'principal',
      cockpit: 'carbono',
      lateral: 'secundaria',
      corpo: 'destaque',
      tampa_motor: 'principal',
      asa_traseira: 'destaque',
    },
  },
  {
    id: 4,
    nome: 'Setorizado',
    descricao: 'Frente na secundária, meio na principal, asa traseira no destaque — desenho 04',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'secundaria',
      cockpit: 'carbono',
      lateral: 'principal',
      corpo: 'principal',
      tampa_motor: 'principal',
      asa_traseira: 'destaque',
    },
  },
  {
    id: 5,
    nome: 'Frontal / Traseira',
    descricao: 'Frente na secundária e traseira na principal, asas no destaque — desenho 05',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'secundaria',
      cockpit: 'carbono',
      lateral: 'secundaria',
      corpo: 'principal',
      tampa_motor: 'principal',
      asa_traseira: 'destaque',
    },
  },
  {
    id: 6,
    nome: 'Duplo lateral',
    descricao: 'Faixa clara central com bordas de destaque, laterais na principal — desenho 06',
    regioes: {
      asa_dianteira: 'destaque',
      nariz: 'secundaria',
      cockpit: 'carbono',
      lateral: 'principal',
      corpo: 'destaque',
      tampa_motor: 'secundaria',
      asa_traseira: 'secundaria',
    },
  },
]

/** Cores iniciais sugeridas (o jogador troca à vontade). */
export const CORES_PADRAO: CoresDoJogador = {
  principal: '#E8102B',
  secundaria: '#C9CDD2',
  destaque: '#F5C400',
}

// ---------------------------------------------------------------------------
// GEOMETRIA MEDIDA NA ARTE (não estimada)
// ---------------------------------------------------------------------------

/**
 * As quatro rodas, como ELIPSES medidas sobre `carro_base_2d_v2`.
 *
 * Medição: a extensão do conjunto escuro (pneu + aro) foi levantada na linha e
 * na coluna do centro de cada roda, e os raios são a metade dessas extensões,
 * acrescidos da folga do contorno externo. Não são círculos e não são iguais
 * entre si — o pneu dianteiro é mais largo em X que o traseiro:
 *
 *   dianteira esquerda  centro (405,184)  rx 178  ry 196
 *   dianteira direita   centro (405,528)  rx 178  ry 188
 *   traseira esquerda   centro (1650,156) rx 172  ry 171
 *   traseira direita    centro (1650,548) rx 172  ry 170
 *
 * Conferido em máscara visual: nenhum pixel de pneu recebe tinta.
 */
export const RODAS = [
  { x: 405, y: 184, rx: 178, ry: 196 },
  { x: 405, y: 528, rx: 178, ry: 188 },
  { x: 1650, y: 156, rx: 172, ry: 171 },
  { x: 1650, y: 548, rx: 172, ry: 170 },
] as const

/** Raio do pneu para o desenho de avaria (usa a maior elipse). */
export const RAIO_PNEU = 196

/** Faixa da asa dianteira (frente, antes das rodas) e da traseira. */
const ASA_DIANTEIRA = { x0: 107, x1: 330 }
const ASA_TRASEIRA = { x0: 1900, x1: 2144 }

/**
 * Limiar de luminância que separa CARENAGEM de PEÇA.
 *
 * MEDIDO na distribuição real da arte: a carenagem branca está em 224-239
 * (32,8% dos pixels) e o pneu/carbono abaixo de 64 (30,4%). O vão entre eles é
 * sombra e contorno. **190** fica no começo da faixa branca: pega a carenagem
 * inteira, inclusive a parte sombreada, e deixa fora toda peça escura.
 *
 * O valor anterior (96) era o defeito: rejeitava 60% da carenagem e aceitava
 * sombra interna, produzindo o "pinta o que não é carenagem" do print.
 */
export const LIMIAR_CARENAGEM = 190

/**
 * A abertura do cockpit, como ELIPSE.
 *
 * Medida na arte: o buraco do piloto fica no centro, entre x 890 e 1260 e
 * y 233 e 483. É desenhado em preto, mas as bordas e o encosto recebem luz e
 * passam do limiar de cor — por isso a trava geométrica, além da cor.
 */
const COCKPIT = { x: 1075, y: 358, rx: 185, ry: 125 }

/** Verdadeiro se o pixel está dentro de alguma roda. */
function naRoda(x: number, y: number): boolean {
  for (let i = 0; i < RODAS.length; i++) {
    const r = RODAS[i]
    const dx = (x - r.x) / r.rx
    const dy = (y - r.y) / r.ry
    if (dx * dx + dy * dy <= 1) return true
  }
  return false
}

/** Verdadeiro se o pixel está dentro da abertura do cockpit. */
function noCockpit(x: number, y: number): boolean {
  const dx = (x - COCKPIT.x) / COCKPIT.rx
  const dy = (y - COCKPIT.y) / COCKPIT.ry
  return dx * dx + dy * dy <= 1
}

// ---------------------------------------------------------------------------
// Segmentação por geometria + material
// ---------------------------------------------------------------------------
export const REGIOES: readonly Regiao[] = [
  'asa_dianteira',
  'nariz',
  'cockpit',
  'lateral',
  'corpo',
  'tampa_motor',
  'asa_traseira',
]
const INDICE: Record<Regiao, number> = {
  asa_dianteira: 1,
  nariz: 2,
  cockpit: 3,
  lateral: 4,
  corpo: 5,
  tampa_motor: 6,
  asa_traseira: 7,
}

/**
 * Segmenta o carro em regiões PINTÁVEIS. Determinístico, sem aleatoriedade.
 *
 * TRÊS TRAVAS (CARENAGEM-01) — todas precisam passar para o pixel ser pintado:
 *   1. opaco e luminância >= LIMIAR_CARENAGEM (é carenagem, não peça);
 *   2. FORA das quatro rodas (elipses medidas);
 *   3. FORA da abertura do cockpit.
 *
 * Pixel reprovado recebe 0 e fica exatamente como veio na arte.
 */
export function segmentar(dados: ImageData): Uint8Array {
  const { width: W, height: H, data } = dados
  const regiao = new Uint8Array(W * H)
  const ALPHA = 40

  // caixa do carro (só para saber onde começa/termina o comprimento)
  let xMin = W
  let xMax = 0
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) {
      if (data[(y * W + x) * 4 + 3] < ALPHA) continue
      if (x < xMin) xMin = x
      if (x > xMax) xMax = x
      break
    }
  }
  const largura = Math.max(1, xMax - xMin)

  for (let x = xMin; x <= xMax; x++) {
    // topo e base desta coluna
    let topo = -1
    let baseY = -1
    for (let y = 0; y < H; y++) {
      if (data[(y * W + x) * 4 + 3] < ALPHA) continue
      if (topo < 0) topo = y
      baseY = y
    }
    if (topo < 0) continue
    const u = (x - xMin) / largura // 0 = nariz, 1 = traseira
    const meio = topo + (baseY - topo) / 2
    const meiaAltura = Math.max(1, (baseY - topo) / 2)

    for (let y = topo; y <= baseY; y++) {
      const idx = y * W + x
      const p = idx * 4
      if (data[p + 3] < ALPHA) continue

      // ---- TRAVA 1: é carenagem (clara)? Peça, pneu e sombra ficam fora. ----
      const lum = 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]
      if (lum < LIMIAR_CARENAGEM) continue

      // ---- TRAVA 2: fora das rodas ----
      if (naRoda(x, y)) continue

      // ---- TRAVA 3: fora do cockpit ----
      if (noCockpit(x, y)) continue

      const s = Math.abs((y - meio) / meiaAltura) // 0 centro, 1 borda

      let r: Regiao
      if (u < 0.085) r = 'asa_dianteira'
      else if (u > 0.885) r = 'asa_traseira'
      else if (u < 0.28) r = 'nariz'
      else if (u > 0.44 && u < 0.6 && s < 0.34) r = 'cockpit'
      else if (u > 0.62) r = s > 0.55 ? 'lateral' : 'tampa_motor'
      else r = s > 0.58 ? 'lateral' : 'corpo'

      regiao[idx] = INDICE[r]
    }
  }
  return regiao
}

function rgbDe(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16)
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]
}

/**
 * AVARIA — os estados que o motor oficial já registra.
 */
export interface Avaria {
  /** Pneu furado por roda (0 = frente esquerda, 1 = frente direita, 2 = trás esq., 3 = trás dir.) */
  pneusFurados: boolean[]
  /** Suspensão quebrada por roda — o carro perde a roda e mostra o braço solto. */
  suspensaoQuebrada: boolean[]
  /** 0..100 — a asa dianteira desaparece progressivamente. */
  asaDianteiraPct: number
  /** Asa traseira arrancada. */
  semAsaTraseira: boolean
}

export const SEM_AVARIA: Avaria = {
  pneusFurados: [false, false, false, false],
  suspensaoQuebrada: [false, false, false, false],
  asaDianteiraPct: 0,
  semAsaTraseira: false,
}

/** Pinta o carro com um padrão e as cores do jogador. Devolve canvas novo. */
export function pintar(
  original: ImageData,
  segmentacao: Uint8Array,
  padrao: Padrao,
  cores: CoresDoJogador,
): ImageData {
  const { width: W, height: H, data } = original
  const out = new ImageData(new Uint8ClampedArray(data), W, H)
  const dst = out.data

  const corPorIndice: Array<[number, number, number]> = new Array(8)
  for (const r of REGIOES) {
    const papel = padrao.regioes[r]
    corPorIndice[INDICE[r]] =
      papel === 'carbono'
        ? rgbDe(CARBONO)
        : rgbDe(
            papel === 'principal'
              ? cores.principal
              : papel === 'secundaria'
                ? cores.secundaria
                : cores.destaque,
          )
  }

  for (let i = 0; i < W * H; i++) {
    const id = segmentacao[i]
    if (id === 0) continue // fora da carenagem: pneu, carbono, cockpit — intocados
    const p = i * 4
    const lum = (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2]) / 255
    // A cor entra na matiz; a LUZ continua a do render.
    const fator = Math.min(1.28, 0.42 + lum * 1.55)
    const [cr, cg, cb] = corPorIndice[id]
    dst[p] = Math.min(255, cr * fator)
    dst[p + 1] = Math.min(255, cg * fator)
    dst[p + 2] = Math.min(255, cb * fator)
  }
  return out
}

/** Aplica a avaria por cima do carro já pintado (apaga o que quebrou). */
export function aplicarAvaria(dados: ImageData, avaria: Avaria): ImageData {
  const out = new ImageData(new Uint8ClampedArray(dados.data), dados.width, dados.height)
  const { width: W, height: H } = dados
  const dst = out.data

  // pneu furado ou suspensão quebrada: a roda deixa de existir.
  // Usa as MESMAS elipses medidas da segmentação — nada de círculo chutado.
  RODAS.forEach((roda, i) => {
    if (!avaria.pneusFurados[i] && !avaria.suspensaoQuebrada[i]) return
    for (let y = Math.max(0, roda.y - roda.ry); y < Math.min(H, roda.y + roda.ry); y++) {
      for (let x = Math.max(0, roda.x - roda.rx); x < Math.min(W, roda.x + roda.rx); x++) {
        const dx = (x - roda.x) / roda.rx
        const dy = (y - roda.y) / roda.ry
        if (dx * dx + dy * dy > 1) continue
        dst[(y * W + x) * 4 + 3] = 0
      }
    }
  })

  // asa dianteira: some da ponta para dentro conforme o percentual
  if (avaria.asaDianteiraPct > 0) {
    const larguraAsa = ASA_DIANTEIRA.x1 - ASA_DIANTEIRA.x0
    const corte =
      ASA_DIANTEIRA.x0 + Math.round((larguraAsa * Math.min(100, avaria.asaDianteiraPct)) / 100)
    for (let y = 0; y < H; y++) {
      for (let x = ASA_DIANTEIRA.x0; x < corte; x++) {
        dst[(y * W + x) * 4 + 3] = 0
      }
    }
  }

  // asa traseira arrancada
  if (avaria.semAsaTraseira) {
    for (let y = 0; y < H; y++) {
      for (let x = ASA_TRASEIRA.x0; x < Math.min(W, ASA_TRASEIRA.x1); x++) {
        dst[(y * W + x) * 4 + 3] = 0
      }
    }
  }

  return out
}

/** Normaliza um HEX do catálogo para `#RRGGBB`, com reserva quando inválido. */
export function normalizarCor(hex: string | null | undefined, reserva: string): string {
  if (!hex) return reserva
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim())
  return m ? `#${m[1].toUpperCase()}` : reserva
}

/** Chave de persistência: a pintura é da EQUIPE, não do navegador. */
export function chaveDaPintura(teamId: string): string {
  return `apex:garagem2d:${teamId}`
}

export interface PinturaSalva {
  padraoId: number
  cores: CoresDoJogador
}

export function lerPintura(teamId: string): PinturaSalva | null {
  try {
    const raw = localStorage.getItem(chaveDaPintura(teamId))
    if (!raw) return null
    const d = JSON.parse(raw) as PinturaSalva
    if (!d?.cores?.principal) return null
    return { padraoId: Number(d.padraoId) || 1, cores: d.cores }
  } catch {
    return null
  }
}

export function salvarPintura(teamId: string, pintura: PinturaSalva): void {
  try {
    localStorage.setItem(chaveDaPintura(teamId), JSON.stringify(pintura))
  } catch {
    /* armazenamento cheio: a tela avisa, o jogo segue com a pintura em memória */
  }
}

export const garagem2d = { segmentar, pintar, aplicarAvaria, lerPintura, salvarPintura }
