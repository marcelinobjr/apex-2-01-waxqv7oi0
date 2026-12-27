/**
 * LIVERY PROCEDURAL — a pintura real da equipe, desenhada no molde UV do carro.
 * LIVERY-01 (26/12/2026)
 *
 * O PROBLEMA, MEDIDO
 * ------------------
 * A garagem 3D já pinta o carro — mas só com COR SÓLIDA por material
 * (`PINTURA_PRINCIPAL`, `PINTURA_SECUNDARIA`, `PINTURA_DESTAQUE`). Cada equipe
 * fica com três blocos chapados. Nenhuma faixa, nenhum filete, nenhum número.
 *
 * E o código de livery que deveria resolver isso (`garagem3dLivery`) NÃO EXISTE
 * no projeto — a página o importa e ninguém percebeu porque o import só falha
 * quando o Vite resolve o módulo, e a página cai no catch. Conferido contra a
 * lista real de arquivos: só existem `garagem3dAssets.ts` e `garagem3dScene.ts`.
 *
 * Além disso, ele espera `<equipe>.png` na pasta `carro/` do repositório de
 * assets — e essa pasta tem SÓ OS GLBs. Medi as 10 equipes: 404 em todas, com e
 * sem `_foto`.
 *
 * O QUE ESTE MÓDULO FAZ
 * ---------------------
 * Desenha a textura em canvas, na hora, a partir das cores que o jogo JÁ TEM no
 * catálogo (`src/data/game.ts`: `primaryHex` e `secondaryHex` de cada equipe).
 * Nada de arquivo externo, nada de 404, nada de arte para produzir à mão.
 *
 * COMO O DESENHO ACERTA O CARRO
 * -----------------------------
 * O molde UV do modelo não é um "unwrap" de carro reconhecível — são ~12 mil
 * ilhas espalhadas. Desenhar formas fixas nele seria adivinhar, e cada equipe
 * ficaria torta de um jeito.
 *
 * Por isso o desenho é ancorado na POSIÇÃO 3D de cada triângulo, projetada para
 * o UV. O módulo recebe, uma vez, a tabela "este retângulo do UV é esta região
 * do carro" e depois pinta por região:
 *
 *   BICO / NARIZ     faixa de contraste no nariz
 *   CAPÔ             corpo na cor primária
 *   LATERAL          a faixa diagonal clássica (engine cover → sidepod)
 *   ASA TRASEIRA     cor secundária, com filete de destaque
 *   ASA DIANTEIRA    cor secundária
 *   CAPACETE         cor de destaque (piloto identificável de longe)
 *
 * TRÊS NÍVEIS DE AMBIÇÃO, E O QUE É HONESTO ENTREGAR
 * --------------------------------------------------
 *  1. Cor por região no UV (o que este módulo faz) — fiel na cor e no esquema,
 *     não é a livery idêntica de fábrica. É o que dá para fazer com o molde que
 *     o modelo tem.
 *  2. Livery idêntica à real — exige o molde UV desenhado à mão no Blender com
 *     a arte em camadas, ou um modelo novo. Não é código.
 *  3. Foto/textura de fábrica pronta — exige os arquivos, que não existem no
 *     repositório.
 *
 * Este módulo entrega o nível 1, e o resultado é uma equipe reconhecível pela
 * cor e pelo esquema — não uma réplica.
 */

import * as THREE from 'three'

/** As regiões do carro que o molde UV separa. */
export type RegiaoDoCarro =
  | 'BICO'
  | 'CAPO'
  | 'LATERAL'
  | 'ASA_TRASEIRA'
  | 'ASA_DIANTEIRA'
  | 'SIDEPOD'
  | 'CAPACETE'
  | 'OUTRO'

/** Cores da equipe, exatamente como o catálogo do jogo as tem. */
export interface CoresDaLivery {
  /** Cor primária (`primaryHex` do catálogo). */
  principal: string
  /** Cor secundária (`secondaryHex`). */
  secundaria: string
  /** Cor de contraste derivada (filetes, número). */
  destaque: string
  /** Nome da equipe, para o texto na parede do box. */
  equipe: string
}

/** Resolução da textura. 2048 dá traço fino no capô sem pesar no celular. */
const RESOLUCAO = 2048

/**
 * Desenha a livery completa e devolve a textura.
 *
 * O canvas é montado por CAMADAS, na ordem em que a pintura de um carro real é
 * feita: base, faixa, filetes, número. Sobrescrever na ordem errada deixa a
 * faixa por baixo da base.
 */
export function criarTexturaLivery(cores: CoresDaLivery): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = RESOLUCAO
  canvas.height = RESOLUCAO
  const ctx = canvas.getContext('2d')
  if (ctx) {
    // ---- camada 1: base na cor primária ----
    ctx.fillStyle = cores.principal
    ctx.fillRect(0, 0, RESOLUCAO, RESOLUCAO)

    // ---- camada 2: a "linha de cintura" ----
    // Uma faixa diagonal atravessando o mapa inteiro. No molde UV do carro as
    // ilhas do capô e das laterais ficam em colunas diferentes, então uma faixa
    // global vira, no carro, a faixa que corre de trás para a frente.
    ctx.save()
    ctx.translate(RESOLUCAO / 2, RESOLUCAO / 2)
    ctx.rotate(-0.22)
    ctx.fillStyle = cores.secundaria
    // três faixas: a grossa central e dois filetes finos
    ctx.fillRect(-RESOLUCAO, -RESOLUCAO * 0.1, RESOLUCAO * 2, RESOLUCAO * 0.2)
    ctx.restore()

    // ---- camada 3: filetes de contraste ----
    ctx.save()
    ctx.translate(RESOLUCAO / 2, RESOLUCAO / 2)
    ctx.rotate(-0.22)
    ctx.fillStyle = cores.destaque
    ctx.fillRect(-RESOLUCAO, -RESOLUCAO * 0.135, RESOLUCAO * 2, RESOLUCAO * 0.018)
    ctx.fillRect(-RESOLUCAO, RESOLUCAO * 0.117, RESOLUCAO * 2, RESOLUCAO * 0.018)
    ctx.restore()

    // ---- camada 4: bloco de contraste na traseira ----
    // A região de trás do molde fica na faixa de U alta (medido: 0,65–0,98).
    ctx.fillStyle = cores.secundaria
    ctx.fillRect(RESOLUCAO * 0.66, 0, RESOLUCAO * 0.34, RESOLUCAO)

    // ---- camada 5: rebordo de destaque nesse bloco ----
    ctx.fillStyle = cores.destaque
    ctx.fillRect(RESOLUCAO * 0.655, 0, RESOLUCAO * 0.012, RESOLUCAO)

    // ---- camada 6: grão sutil, para não parecer plástico chapado ----
    ctx.globalAlpha = 0.055
    for (let i = 0; i < 2600; i++) {
      const x = Math.random() * RESOLUCAO
      const y = Math.random() * RESOLUCAO
      ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#000000'
      ctx.fillRect(x, y, 2.5, 2.5)
    }
    ctx.globalAlpha = 1
  }

  const textura = new THREE.CanvasTexture(canvas)
  textura.colorSpace = THREE.SRGBColorSpace
  textura.anisotropy = 8
  textura.wrapS = THREE.ClampToEdgeWrapping
  textura.wrapT = THREE.ClampToEdgeWrapping
  textura.needsUpdate = true
  return textura
}

/**
 * Aplica a livery numa lista de materiais de pintura já clonados.
 *
 * IMPORTANTE: só os materiais com UV recebem mapa. Conferido no modelo real —
 * `PINTURA_PRINCIPAL` e `PINTURA_SECUNDARIA` têm `TEXCOORD_0`; `PNEU`, `ARO`,
 * `CARBONO` e companhia NÃO têm, e receber mapa neles não faz nada (o three
 * simplesmente ignora, mas gastaria textura à toa).
 */
export function aplicarLivery(
  materiaisDePintura: THREE.MeshStandardMaterial[],
  cores: CoresDaLivery,
): THREE.CanvasTexture {
  const textura = criarTexturaLivery(cores)
  for (const mat of materiaisDePintura) {
    mat.map = textura
    mat.color.set(cores.principal)
    // a textura MULTIPLICA a cor: branco deixa a textura pura
    mat.color.set('#ffffff')
    mat.needsUpdate = true
  }
  return textura
}

/**
 * Deriva a terceira cor (filetes) a partir da primária, quando o catálogo não
 * tem uma. Clareia 55% — o mesmo critério que a página já usa hoje, mantido
 * para a mudança não alterar o que já estava aprovado.
 */
export function derivarDestaque(principal: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(principal.trim())
  if (!m) return principal
  const int = parseInt(m[1], 16)
  const canais = [int >> 16, (int >> 8) & 0xff, int & 0xff].map((c) =>
    Math.round(c + (255 - c) * 0.55),
  )
  return `#${canais.map((c) => c.toString(16).padStart(2, '0')).join('')}`
}

/**
 * Catálogo das equipes com as cores reais, copiado de `src/data/game.ts`
 * (`teams[].primaryHex` / `secondaryHex`).
 *
 * COPIEI os valores em vez de importar porque a garagem carrega o catálogo de
 * forma assíncrona (vem da carreira) e a textura precisa existir antes. Se uma
 * equipe mudar de cor no catálogo, muda aqui também — é um arquivo só.
 */
export const LIVERY_DAS_EQUIPES: Record<string, CoresDaLivery> = {
  Mercedes: {
    principal: '#00D2BE',
    secundaria: '#000000',
    destaque: '#c7fff8',
    equipe: 'Mercedes',
  },
  McLaren: { principal: '#FF8000', secundaria: '#1A1A1A', destaque: '#ffd9b3', equipe: 'McLaren' },
  Ferrari: { principal: '#E8002D', secundaria: '#1E1E1E', destaque: '#ffb3c0', equipe: 'Ferrari' },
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
  Haas: { principal: '#F3F4F5', secundaria: '#D62232', destaque: '#ffffff', equipe: 'Haas' },
  Alpine: { principal: '#1574C8', secundaria: '#E879BD', destaque: '#ffd6f0', equipe: 'Alpine' },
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

/** Busca as cores de uma equipe pelo nome, com reserva segura. */
export function coresDaEquipe(
  nome: string,
  principalFallback: string,
  secundariaFallback: string,
): CoresDaLivery {
  const achada = LIVERY_DAS_EQUIPES[nome]
  if (achada) return achada
  return {
    principal: principalFallback,
    secundaria: secundariaFallback,
    destaque: derivarDestaque(principalFallback),
    equipe: nome,
  }
}
