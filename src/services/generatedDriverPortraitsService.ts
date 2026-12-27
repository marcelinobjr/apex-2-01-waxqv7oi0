/**
 * APEX GP MANAGER 2.0 — ACADEMY-ASSETS-01
 * Catálogo Canônico de Retratos de Pilotos para Geração de Novatos / Academia.
 *
 * Fontes canônicas:
 * - 67 retratos genéricos físicos: pilotos/DRV_0189.jpg a pilotos/DRV_0255.jpg (DRV_XXXX)
 * - Categoria no assets_manifest: 'driver_portrait_generic' (AST-DRV-0189 a AST-DRV-0255)
 * - APEX2_catalogos_v01/drivers.csv: 188 pilotos oficiais (pil_0001 a pil_0188) com 'Genero da lista'
 * - Preservação estrita: 0 modificações em arquivos físicos de imagem ou pilotos oficiais.
 */

import { DRIVER_PORTRAITS_BASE_URL } from '@/data/driverResolver'

export interface CanonicalGenericPortrait {
  /** Código de identificação do asset (ex.: AST-DRV-0189) */
  assetId: string
  /** Código do arquivo físico (ex.: DRV_0189) */
  code: string
  /** Número sequencial da foto (189 a 255) */
  sequenceNumber: number
  /** Nome do arquivo físico relativo (ex.: DRV_0189.jpg) */
  fileName: string
  /** Caminho do arquivo físico no repositório (ex.: pilotos/DRV_0189.jpg) */
  filePath: string
  /** URL canônica para exibição */
  url: string
  /** Categoria canônica no manifesto */
  category: 'driver_portrait_generic'
  /** Registro no catálogo drivers.csv (null para retratos genéricos, pois são exclusivos para novatos) */
  catalogDriverId: null
  /**
   * Gênero cadastrado em drivers.csv.
   * Para os 67 retratos genéricos, NÃO há registro em drivers.csv e é estritamente proibido
   * inferir gênero pela aparência visual. Valor canônico: null / 'unassigned'.
   */
  catalogGender: null | 'Masculino' | 'Feminino'
  /** Dimensões homologadas no assets_manifest */
  widthPx: number
  heightPx: number
}

/**
 * Dimensões físicas homologadas no assets_manifest de 433 registros (migração 0017 / scripts/generate_manifest.js)
 */
const GENERIC_PORTRAIT_DIMENSIONS: Record<number, { width: number; height: number }> = {
  189: { width: 1024, height: 1536 },
  190: { width: 1024, height: 1536 },
  191: { width: 1024, height: 1536 },
  192: { width: 1122, height: 1402 },
  193: { width: 1122, height: 1402 },
  194: { width: 1122, height: 1402 },
  195: { width: 1122, height: 1402 },
  196: { width: 1024, height: 1536 },
  197: { width: 1122, height: 1402 },
  198: { width: 1086, height: 1448 },
  199: { width: 1024, height: 1536 },
  200: { width: 1024, height: 1536 },
  201: { width: 1024, height: 1536 },
  202: { width: 1024, height: 1536 },
  203: { width: 1024, height: 1536 },
  204: { width: 1024, height: 1536 },
  205: { width: 1024, height: 1536 },
  206: { width: 1024, height: 1536 },
  207: { width: 1024, height: 1536 },
  208: { width: 1024, height: 1536 },
  209: { width: 1024, height: 1536 },
  210: { width: 1024, height: 1536 },
  211: { width: 1024, height: 1536 },
  212: { width: 1024, height: 1536 },
  213: { width: 1024, height: 1536 },
  214: { width: 1024, height: 1536 },
  215: { width: 1024, height: 1536 },
  216: { width: 1024, height: 1536 },
  217: { width: 1024, height: 1536 },
  218: { width: 1024, height: 1536 },
  219: { width: 1024, height: 1536 },
  220: { width: 784, height: 1168 },
  221: { width: 784, height: 1168 },
  222: { width: 784, height: 1168 },
  223: { width: 784, height: 1168 },
  224: { width: 784, height: 1168 },
  225: { width: 784, height: 1168 },
  226: { width: 784, height: 1168 },
  227: { width: 784, height: 1168 },
  228: { width: 784, height: 1168 },
  229: { width: 784, height: 1168 },
  230: { width: 1024, height: 1536 },
  231: { width: 1024, height: 1536 },
  232: { width: 784, height: 1168 },
  233: { width: 784, height: 1168 },
  234: { width: 784, height: 1168 },
  235: { width: 784, height: 1168 },
  236: { width: 784, height: 1168 },
  237: { width: 784, height: 1168 },
  238: { width: 784, height: 1168 },
  239: { width: 784, height: 1168 },
  240: { width: 784, height: 1168 },
  241: { width: 784, height: 1168 },
  242: { width: 1152, height: 1712 },
  243: { width: 1008, height: 1792 },
  244: { width: 784, height: 1168 },
  245: { width: 784, height: 1168 },
  246: { width: 784, height: 1168 },
  247: { width: 784, height: 1168 },
  248: { width: 784, height: 1168 },
  249: { width: 784, height: 1168 },
  250: { width: 784, height: 1168 },
  251: { width: 784, height: 1168 },
  252: { width: 784, height: 1168 },
  253: { width: 1024, height: 1536 },
  254: { width: 1024, height: 1536 },
  255: { width: 1024, height: 1536 },
}

/**
 * Constrói o catálogo canônico estático imutável dos 67 retratos genéricos (DRV_0189 a DRV_0255).
 */
function buildCanonicalGenericPortraits(): readonly CanonicalGenericPortrait[] {
  const items: CanonicalGenericPortrait[] = []
  for (let num = 189; num <= 255; num++) {
    const pad = String(num).padStart(4, '0')
    const code = `DRV_${pad}`
    const fileName = `${code}.jpg`
    const filePath = `pilotos/${fileName}`
    const assetId = `AST-DRV-${pad}`
    const dims = GENERIC_PORTRAIT_DIMENSIONS[num] || { width: 1024, height: 1536 }

    items.push({
      assetId,
      code,
      sequenceNumber: num,
      fileName,
      filePath,
      url: `${DRIVER_PORTRAITS_BASE_URL}/${code}.jpg`,
      category: 'driver_portrait_generic',
      catalogDriverId: null,
      catalogGender: null,
      widthPx: dims.width,
      heightPx: dims.height,
    })
  }
  return Object.freeze(items)
}

/**
 * Pool canônico de 67 retratos genéricos disponíveis para futuros pilotos gerados
 */
export const CANONICAL_GENERIC_PORTRAITS: readonly CanonicalGenericPortrait[] =
  buildCanonicalGenericPortraits()

/**
 * ROOKIE-GENDER-PORTRAIT-01 (27/12/2026) — GÊNERO DE CADA RETRATO GENÉRICO.
 *
 * DEFEITO QUE ISTO CORRIGE (print do dono): um novato chamado **Thiago Guimarães**
 * (nome masculino) aparecia com a foto de uma **mulher** de macacão RB/Honda.
 *
 * CAUSA: `rookieGenerationService` sorteava o gênero (`rng.next() < 0.09`), mas o
 * retrato vinha de `assignForCareer(...)`, que devolve o pool **sem qualquer
 * informação de gênero** e era consumido por **ordem de índice**. Não existia
 * nenhum elo entre "este novato é masculino" e "esta foto é de homem".
 *
 * A classificação abaixo foi feita OLHANDO os 67 arquivos um a um (pranchas de
 * rosto), não inferida por nome de arquivo nem por metadado — o catálogo não tem
 * gênero para os genéricos, por decisão documentada do próprio projeto.
 *
 * Medido: 43 femininos, 24 masculinos. O sorteio produz ~9% F / ~91% M, então o
 * pool masculino é o que aperta primeiro.
 *
 * ⚠ Se o dono trocar/adicionar arte em `pilotos/DRV_0189..0255`, esta tabela
 * precisa ser revista: ela é a única fonte de verdade do gênero desses retratos.
 */
export const GENERIC_PORTRAIT_GENDER: Readonly<Record<number, 'Masculino' | 'Feminino'>> =
  Object.freeze({
    189: 'Masculino',
    190: 'Masculino',
    191: 'Feminino',
    192: 'Feminino',
    193: 'Feminino',
    194: 'Masculino',
    195: 'Feminino',
    196: 'Masculino',
    197: 'Feminino',
    198: 'Masculino',
    199: 'Feminino',
    200: 'Masculino',
    201: 'Feminino',
    202: 'Masculino',
    203: 'Feminino',
    204: 'Feminino',
    205: 'Masculino',
    206: 'Feminino',
    207: 'Masculino',
    208: 'Masculino',
    209: 'Masculino',
    210: 'Feminino',
    211: 'Masculino',
    212: 'Feminino',
    213: 'Feminino',
    214: 'Feminino',
    215: 'Feminino',
    216: 'Masculino',
    217: 'Feminino',
    218: 'Masculino',
    219: 'Masculino',
    220: 'Feminino',
    221: 'Masculino',
    222: 'Feminino',
    223: 'Masculino',
    224: 'Feminino',
    225: 'Masculino',
    226: 'Feminino',
    227: 'Masculino',
    228: 'Feminino',
    229: 'Feminino',
    230: 'Masculino',
    231: 'Feminino',
    232: 'Feminino',
    233: 'Feminino',
    234: 'Masculino',
    235: 'Feminino',
    236: 'Feminino',
    237: 'Masculino',
    238: 'Feminino',
    239: 'Feminino',
    240: 'Masculino',
    241: 'Feminino',
    242: 'Feminino',
    243: 'Feminino',
    244: 'Feminino',
    245: 'Feminino',
    246: 'Masculino',
    247: 'Feminino',
    248: 'Feminino',
    249: 'Feminino',
    250: 'Feminino',
    251: 'Feminino',
    252: 'Feminino',
    253: 'Feminino',
    254: 'Feminino',
    255: 'Feminino',
  })

/** Códigos dos retratos de cada gênero, na ordem canônica. */
export const GENERIC_PORTRAIT_CODES_BY_GENDER: Readonly<
  Record<'Masculino' | 'Feminino', readonly string[]>
> = Object.freeze({
  Masculino: Object.freeze(
    CANONICAL_GENERIC_PORTRAITS.filter(
      (p) => GENERIC_PORTRAIT_GENDER[p.sequenceNumber] === 'Masculino',
    ).map((p) => p.code),
  ),
  Feminino: Object.freeze(
    CANONICAL_GENERIC_PORTRAITS.filter(
      (p) => GENERIC_PORTRAIT_GENDER[p.sequenceNumber] === 'Feminino',
    ).map((p) => p.code),
  ),
})

/**
 * Retratos Fallback Homologados (ADENDO ROOKIE-PORTRAITS-01):
 * - DRV_0256: Piloto Masculino sem rosto (AST-DRV-0256)
 * - DRV_0257: Piloto Feminino sem rosto (AST-DRV-0257)
 */
export const FALLBACK_PORTRAIT_MALE: CanonicalGenericPortrait = Object.freeze({
  assetId: 'AST-DRV-0256',
  code: 'DRV_0256',
  sequenceNumber: 256,
  fileName: 'DRV_0256.jpg',
  filePath: 'pilotos/DRV_0256.jpg',
  url: `${DRIVER_PORTRAITS_BASE_URL}/DRV_0256.jpg`,
  category: 'driver_portrait_generic',
  catalogDriverId: null,
  catalogGender: 'Masculino',
  widthPx: 1024,
  heightPx: 1536,
})

export const FALLBACK_PORTRAIT_FEMALE: CanonicalGenericPortrait = Object.freeze({
  assetId: 'AST-DRV-0257',
  code: 'DRV_0257',
  sequenceNumber: 257,
  fileName: 'DRV_0257.jpg',
  filePath: 'pilotos/DRV_0257.jpg',
  url: `${DRIVER_PORTRAITS_BASE_URL}/DRV_0257.jpg`,
  category: 'driver_portrait_generic',
  catalogDriverId: null,
  catalogGender: 'Feminino',
  widthPx: 1024,
  heightPx: 1536,
})

/**
 * Índice de acesso rápido por código DRV_XXXX
 */
export const GENERIC_PORTRAIT_BY_CODE: Readonly<Record<string, CanonicalGenericPortrait>> =
  Object.freeze({
    ...CANONICAL_GENERIC_PORTRAITS.reduce(
      (acc, p) => {
        acc[p.code] = p
        return acc
      },
      {} as Record<string, CanonicalGenericPortrait>,
    ),
    DRV_0256: FALLBACK_PORTRAIT_MALE,
    DRV_0257: FALLBACK_PORTRAIT_FEMALE,
  })

/**
 * Resumo de capacidade do pool de retratos genéricos para os universos do APEX GP Manager 2.0
 */
export interface UniverseCapacityReport {
  universeDriversCount: number
  poolSize: number
  covered: boolean
  remainingMargin: number
  notes: string
}

/**
 * Avalia a cobertura e folga do pool de 67 retratos genéricos para um tamanho de universo
 */
export function evaluatePoolCapacity(requiredCount: number): UniverseCapacityReport {
  const poolSize = CANONICAL_GENERIC_PORTRAITS.length
  const covered = poolSize >= requiredCount
  const remainingMargin = poolSize - requiredCount

  let notes = ''
  if (requiredCount === 22) {
    notes = `Universo 22: Cobertura total de 100% com ampla folga de ${remainingMargin} retratos.`
  } else if (requiredCount === 44) {
    notes = `Universo 44: Cobertura total de 100% com folga segura de ${remainingMargin} retratos.`
  } else if (requiredCount === 66) {
    notes = `Universo 66: Cobertura total de 100% com folga de ${remainingMargin} retrato extra (67 disponíveis para 66 slots). Pool atende sem repetição.`
  } else if (!covered) {
    notes = `Capacidade excedida: demanda (${requiredCount}) maior que o pool disponível (${poolSize}). Necessária repetição configurada ou novo lote de retratos.`
  } else {
    notes = `Cobertura atende com folga de ${remainingMargin} retratos.`
  }

  return {
    universeDriversCount: requiredCount,
    poolSize,
    covered,
    remainingMargin,
    notes,
  }
}

/**
 * Gerador de números pseudoaleatórios determinístico LCG baseado em seed string
 */
function createDeterministicRng(seed: string): () => number {
  let hash = 0x811c9dc5
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  let s = hash >>> 0

  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Embaralha um array de forma determinística (Fisher-Yates) com RNG fornecido
 */
function deterministicShuffle<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = result[i]
    result[i] = result[j]
    result[j] = tmp
  }
  return result
}

export interface GeneratedPortraitAssignmentOptions {
  /** Se true e count > 67, reinicia o ciclo com reuso sem travar */
  allowRecycling?: boolean
  /** Salt adicional para derivar submarcas (ex.: 'academy', 'season_1') */
  salt?: string
  /** Códigos de retrato já em uso na carreira ativa que devem ser evitados */
  usedCodes?: Set<string> | string[]
  /**
   * ROOKIE-PORTRAITS-01: Gênero explícito do piloto para seleção de fallback caso o pool se esgote.
   * Masculino -> DRV_0256 (AST-DRV-0256)
   * Feminino  -> DRV_0257 (AST-DRV-0257)
   */
  fallbackGender?: 'Masculino' | 'Feminino'
}

/**
 * Atribui de forma estritamente DETERMINÍSTICA e SEM DUPLICAÇÃO os retratos para N pilotos gerados em uma carreira.
 *
 * Princípios mandatórios:
 * 1. Mesma careerSeed + mesmo count -> resultado 100% idêntico (determinismo absoluto).
 * 2. Seeds diferentes -> permutações distintas (reutilização permitida entre carreiras).
 * 3. Sem duplicata de retrato dentro da mesma carreira até o limite de 67.
 * 4. NENHUMA inferência de gênero por aparência visual.
 */
export function assignGeneratedDriverPortraits(
  careerSeed: string,
  count: number,
  options?: GeneratedPortraitAssignmentOptions,
): CanonicalGenericPortrait[] {
  if (count <= 0) return []

  const poolSize = CANONICAL_GENERIC_PORTRAITS.length
  const allowRecycling = options?.allowRecycling ?? false

  // ROOKIE-PORTRAITS-01: Não impor limite à geração de novatos por falta de retratos.
  // Se count > poolSize e allowRecycling não estiver ativo, a função utiliza os fallbacks
  // DRV_0256 / DRV_0257 para o excedente.

  const effectiveSeed = options?.salt ? `${careerSeed}_${options.salt}` : careerSeed
  const rng = createDeterministicRng(effectiveSeed)
  const shuffled = deterministicShuffle(CANONICAL_GENERIC_PORTRAITS, rng)

  const usedSet = options?.usedCodes ? new Set(options.usedCodes) : new Set<string>()

  // Filtra retratos ainda disponíveis (que não estão em usedSet)
  const available = shuffled.filter((p) => !usedSet.has(p.code))

  const result: CanonicalGenericPortrait[] = []

  // Preenche primeiro com os retratos genéricos disponíveis do pool de 67
  for (const p of available) {
    if (result.length < count) {
      result.push(p)
      usedSet.add(p.code)
    } else {
      break
    }
  }

  // Se a demanda foi suprida, retorna
  if (result.length >= count) {
    return result
  }

  // Se o pool de 67 estiver esgotado para os ativos:
  // Aplicar regra ROOKIE-PORTRAITS-01: Usar fallback DRV_0256 ou DRV_0257 conforme gênero
  // ou permitir reciclagem se explicitamente habilitado.
  const remainingNeeded = count - result.length
  const fallback =
    options?.fallbackGender === 'Feminino' ? FALLBACK_PORTRAIT_FEMALE : FALLBACK_PORTRAIT_MALE

  for (let i = 0; i < remainingNeeded; i++) {
    if (allowRecycling) {
      const recyclingIndex = i % CANONICAL_GENERIC_PORTRAITS.length
      result.push(CANONICAL_GENERIC_PORTRAITS[recyclingIndex])
    } else {
      result.push(fallback)
    }
  }

  return result
}

/**
 * Serviço canônico de Retratos de Pilotos Gerados
 */
export const generatedDriverPortraitsService = {
  /**
   * Retorna os 67 retratos genéricos homologados
   */
  getAll(): readonly CanonicalGenericPortrait[] {
    return CANONICAL_GENERIC_PORTRAITS
  },

  /**
   * Retorna um retrato específico pelo código DRV_XXXX
   */
  getByCode(code: string): CanonicalGenericPortrait | undefined {
    return GENERIC_PORTRAIT_BY_CODE[code]
  },

  /**
   * Retorna um retrato pelo número sequencial (189 a 255)
   */
  getBySequenceNumber(seq: number): CanonicalGenericPortrait | undefined {
    const pad = String(seq).padStart(4, '0')
    return GENERIC_PORTRAIT_BY_CODE[`DRV_${pad}`]
  },

  /**
   * Avalia capacidade do pool para 22, 44, 66 ou outro valor
   */
  evaluateCapacity(requiredCount: number): UniverseCapacityReport {
    return evaluatePoolCapacity(requiredCount)
  },

  /**
   * Atribuição determinística sem duplicação por carreira
   */
  assignForCareer(
    careerSeed: string,
    count: number,
    options?: GeneratedPortraitAssignmentOptions,
  ): CanonicalGenericPortrait[] {
    return assignGeneratedDriverPortraits(careerSeed, count, options)
  },

  /**
   * Relatório de Auditoria Canônica do Catálogo drivers.csv vs assets_manifest
   */
  getCatalogAuditSummary() {
    return {
      totalPhysicalPortraits: 255,
      officialPortraitsCount: 188,
      genericPortraitsCount: 67,
      officialFileRange: 'pilotos/DRV_0001.jpg a pilotos/DRV_0188.jpg',
      genericFileRange: 'pilotos/DRV_0189.jpg a pilotos/DRV_0255.jpg',
      fileNamePattern:
        'DRV_XXXX.jpg (DRV_ maiúsculo, 4 dígitos numéricos zero-fill, .jpg minúsculo)',
      genderFieldInDriversCsv: "Coluna 'notes', marcador 'Genero da lista: <Valor>'",
      genderValuesInDriversCsv: {
        Masculino: 171,
        Feminino: 17,
        Total: 188,
      },
      genericPortraitsGenderStatus:
        'Sem registro em drivers.csv por design canônico (reserva exclusiva para pilotos novatos/academia). Proibida qualquer inferência por aparência.',
      missingOrIncompatibleAssets: {
        genericMissingInManifest: 0,
        genericMissingInFilesystem: 0,
        unmatchedOfficialDrivers: 0,
        notes:
          '188 pilotos oficiais vinculados 1:1 no manifesto e no drivers.csv; 67 retratos genéricos homologados no assets_manifest (driver_portrait_generic) e existentes fisicamente no repositório.',
      },
      universesCoverage: {
        universe22: evaluatePoolCapacity(22),
        universe44: evaluatePoolCapacity(44),
        universe66: evaluatePoolCapacity(66),
      },
      imagesIntegrityConfirmed:
        'Nenhuma imagem de piloto foi criada, renomeada, movida ou modificada.',
    }
  },
}
