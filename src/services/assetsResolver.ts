/**
 * Resolvedor central de assets e imagens do APEX GP Manager 2.0.
 *
 * Princípios mandatórios:
 * 1. Dado entidade + contexto, resolve o asset_id canônico ou consulta PocketBase / assets_manifest.
 * 2. Cache em memória para consultas repetidas.
 * 3. Fallback estrito para placeholders canônicos caso o asset não exista ou esteja inativo.
 * 4. NUNCA exibir imagem de outra entidade por fallback ou filtro indevido (ex.: fotos de carros em pilotos).
 * 5. Registra aviso no console quando recorrer ao placeholder.
 */

import pb from '@/lib/pocketbase/client'
import { BRAND_ASSETS } from '@/data/brandAssets'
import {
  DRIVER_PORTRAIT_BY_ID,
  DRIVER_PORTRAIT_PLACEHOLDER,
  DRIVER_PORTRAITS_BASE_URL,
  getDriverPortraitCode,
} from '@/data/driverResolver'
import { getRegisteredProceduralDriver } from '@/services/rookieRegistry'
export {
  DRIVER_PORTRAITS_BASE_URL,
  DRIVER_PORTRAIT_PLACEHOLDER,
  DRIVER_PORTRAIT_BY_ID,
  getDriverPortraitCode,
}

export {
  CANONICAL_GENERIC_PORTRAITS,
  GENERIC_PORTRAIT_BY_CODE,
  generatedDriverPortraitsService,
  assignGeneratedDriverPortraits,
  evaluatePoolCapacity,
} from '@/services/generatedDriverPortraitsService'
export type {
  CanonicalGenericPortrait,
  UniverseCapacityReport,
  GeneratedPortraitAssignmentOptions,
} from '@/services/generatedDriverPortraitsService'

// APEX-PERF-06 (06/11/2026) — assets servidos pelo próprio backend.
//
// ANTES: tudo vinha do raw.githubusercontent.com — sem CDN, sem cache de borda,
// sem compressão. A landing baixava ~10,7 MB; a lista de pilotos, ~91 MB de
// pôsteres em JPG de ~500 KB cada.
//
// AGORA: WebP otimizado na coleção brand_assets, servido em /api/files/...
//   marca-hero    1280px  151 KB  (era Capa.jpg 2,29 MB)
//   marca-fundo    960px   58 KB  (era fundo01.jpg 1,95 MB)
//   marca-logo     720px   16 KB  (era 586 KB)
//   sprite-pilotos        992 KB  (255 retratos; era ~91 MB)
//   sprite-equipes        122 KB  (era ~16 MB)
//   sprite-emblemas       139 KB  (era ~22 MB)
//   placeholder             1 KB  (era Capa.jpg 2,29 MB em cada fallback)
//
// Fase 2 (identidade ficcional) substitui a ARTE. Esta mudança é só de entrega.

// Base do repositório antigo — mantida APENAS como fallback de transição,
// para telas cujo asset ainda não tenha sido migrado para brand_assets.
const REPO_ASSETS_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main'

// Mapa slug -> id do registro na coleção brand_assets (URL final = base + '/' + id + '/' + arquivo)
const BRAND_ASSET_IDS: Readonly<Record<string, string>> = Object.freeze({
  'sprite-pilotos': '',
  'sprite-equipes': '',
  'sprite-emblemas': '',
  'marca-hero': '',
  'marca-fundo': '',
  'marca-logo': '',
  'marca-logo-solido': '',
  'marca-fabrica': '',
  placeholder: '',
})

/**
 * URL de um asset de marca pelo slug. Cai para o repositório antigo se o asset
 * ainda não estiver indexado (transição segura).
 * O índice real vem de GET /backend/v1/brand-assets/index e é memorizado aqui.
 */
let brandIndex: Record<string, { url: string; kind: string }> | null = null

export function setBrandAssetIndex(mapa: Record<string, { url: string; kind: string }>): void {
  brandIndex = mapa
}

export function brandAsset(slug: string, fallbackPath: string): string {
  const hit = brandIndex?.[slug]
  if (hit?.url) return hit.url
  return REPO_ASSETS_BASE_URL + '/' + fallbackPath
}

// APEX-PERF-06: placeholders leves.
// O TEAM_PLACEHOLDER usava Capa.jpg (2,29 MB) — cada imagem faltante baixava o hero
// inteiro. Agora é um WebP de 1 KB.
export const TEAM_PLACEHOLDER = BRAND_ASSETS.placeholder

export const FACILITY_PLACEHOLDER = BRAND_ASSETS['marca-fabrica']

/**
 * Mapeamento canônico das 9 instalações para seus assets e fotos
 */
export const FACILITY_PHOTO_MAP: Record<string, { assetId: string; filePath: string }> = {
  STR_001: { assetId: 'AST-FAC-0005', filePath: 'estruturas/Centro_de_Design.jpg' },
  'STR-001': { assetId: 'AST-FAC-0005', filePath: 'estruturas/Centro_de_Design.jpg' },
  design_center: { assetId: 'AST-FAC-0005', filePath: 'estruturas/Centro_de_Design.jpg' },

  STR_002: { assetId: 'AST-FAC-0008', filePath: 'estruturas/Cluster_CFD.jpg' },
  'STR-002': { assetId: 'AST-FAC-0008', filePath: 'estruturas/Cluster_CFD.jpg' },
  cfd_cluster: { assetId: 'AST-FAC-0008', filePath: 'estruturas/Cluster_CFD.jpg' },

  STR_003: { assetId: 'AST-FAC-0014', filePath: 'estruturas/Túnel_de_vento.jpg' },
  'STR-003': { assetId: 'AST-FAC-0014', filePath: 'estruturas/Túnel_de_vento.jpg' },
  wind_tunnel: { assetId: 'AST-FAC-0014', filePath: 'estruturas/Túnel_de_vento.jpg' },

  STR_004: { assetId: 'AST-FAC-0009', filePath: 'estruturas/Estrutura_industrial.jpg' },
  'STR-004': { assetId: 'AST-FAC-0009', filePath: 'estruturas/Estrutura_industrial.jpg' },
  industrial_structure: {
    assetId: 'AST-FAC-0009',
    filePath: 'estruturas/Estrutura_industrial.jpg',
  },

  STR_005: { assetId: 'AST-FAC-0010', filePath: 'estruturas/Fabrica.jpg' },
  'STR-005': { assetId: 'AST-FAC-0010', filePath: 'estruturas/Fabrica.jpg' },
  factory: { assetId: 'AST-FAC-0010', filePath: 'estruturas/Fabrica.jpg' },

  STR_006: { assetId: 'AST-FAC-0007', filePath: 'estruturas/Centro_de_operações.jpg' },
  'STR-006': { assetId: 'AST-FAC-0007', filePath: 'estruturas/Centro_de_operações.jpg' },
  operations_center: { assetId: 'AST-FAC-0007', filePath: 'estruturas/Centro_de_operações.jpg' },

  STR_007: { assetId: 'AST-FAC-0006', filePath: 'estruturas/Centro_de_Pit_stop.jpg' },
  'STR-007': { assetId: 'AST-FAC-0006', filePath: 'estruturas/Centro_de_Pit_stop.jpg' },
  pit_stop_center: { assetId: 'AST-FAC-0006', filePath: 'estruturas/Centro_de_Pit_stop.jpg' },

  STR_008: { assetId: 'AST-FAC-0013', filePath: 'estruturas/Simulador.jpg' },
  'STR-008': { assetId: 'AST-FAC-0013', filePath: 'estruturas/Simulador.jpg' },
  simulator: { assetId: 'AST-FAC-0013', filePath: 'estruturas/Simulador.jpg' },

  STR_009: { assetId: 'AST-FAC-0001', filePath: 'estruturas/Academia_de_pilotos.jpg' },
  'STR-009': { assetId: 'AST-FAC-0001', filePath: 'estruturas/Academia_de_pilotos.jpg' },
  driver_academy: { assetId: 'AST-FAC-0001', filePath: 'estruturas/Academia_de_pilotos.jpg' },
}

// Cache em memória de URLs resolvidas
const urlCache = new Map<string, string>()
const loggedWarnings = new Set<string>()

function warnFallback(entityType: string, id: string | null | undefined, reason: string) {
  const key = `${entityType}:${id}:${reason}`
  if (!loggedWarnings.has(key)) {
    loggedWarnings.add(key)
    console.warn(`[assetsResolver] Fallback para ${entityType} (id="${id}"): ${reason}`)
  }
}

/**
 * Constrói URL direta para asset no repositório canônico
 */
// F1A-VIS-05-R2 / F1A-VIS-06B-R2 — override pontual de origem: arquivos que
// existem apenas no repositório atual da carreira (apex-2-01-waxqv7oi0, branch
// main). Demais assets continuam servidos do repositório canônico antigo, sem
// alteração. Nesta pasta, a grafia real do arquivo da suspensão é
// "suspensão.jpg" (minúscula, com acento) — confirmada via API do GitHub.
const CURRENT_REPO_ASSETS_BASE_URL =
  'https://raw.githubusercontent.com/marcelinobjr/apex-2-01-waxqv7oi0/main'

const CURRENT_REPO_ASSET_OVERRIDES: ReadonlySet<string> = new Set([
  'estruturas/PU.jpg',
  'estruturas/suspensão.jpg',
  // Identidade Comercial (Fase A) — vistas reais de patrocínio da carreira
  // (mesma origem, pasta "Vistas para patrocinio", grafia sem acento).
  'Vistas para patrocinio/F1-LD.jpg',
  'Vistas para patrocinio/F1-LE.jpg',
  'Vistas para patrocinio/F1-Sup.jpg',
  'Vistas para patrocinio/F1-Tras.jpg',
  'Vistas para patrocinio/Piloto.jpg',
])

export function buildAssetUrl(relativePath: string): string {
  const encoded = relativePath.split('/').map(encodeURIComponent).join('/')
  const base = CURRENT_REPO_ASSET_OVERRIDES.has(relativePath)
    ? CURRENT_REPO_ASSETS_BASE_URL
    : REPO_ASSETS_BASE_URL
  return `${base}/${encoded}`
}

/**
 * Resolvedor central de retratos de pilotos.
 * 1. Se receber driverId no formato pil_XXXX, resolve via DRIVER_PORTRAIT_BY_ID -> DRV_XXXX.jpg.
 * 2. Se receber AST-DRV-XXXX, busca o arquivo correspondente.
 * 3. Se for string vazia ou inválida, recorre ao DRIVER_PORTRAIT_PLACEHOLDER.
 * NUNCA recorre a imagem de equipe ou carro.
 */
export function resolveDriverPortrait(
  driverIdOrAssetId: string | null | undefined,
  fallbackImage?: string,
): string {
  if (!driverIdOrAssetId) {
    warnFallback('driver_portrait', driverIdOrAssetId, 'identificador ausente')
    return fallbackImage || DRIVER_PORTRAIT_PLACEHOLDER
  }

  const cacheKey = `drv:${driverIdOrAssetId}`
  if (urlCache.has(cacheKey)) {
    return urlCache.get(cacheKey)!
  }

  // 1. Caso de ID de piloto canônico pil_XXXX ou driver_XXXX
  if (driverIdOrAssetId.startsWith('pil_') || driverIdOrAssetId.startsWith('driver_')) {
    const normalizedId = driverIdOrAssetId.startsWith('driver_')
      ? driverIdOrAssetId.replace('driver_', 'pil_')
      : driverIdOrAssetId
    const code = getDriverPortraitCode(normalizedId)
    if (code) {
      const url = `${DRIVER_PORTRAITS_BASE_URL}/${code}.jpg`
      urlCache.set(cacheKey, url)
      return url
    }
  }

  // 1b. Caso de piloto gerado procedural gen_... (ROOKIE-GEN-01B)
  if (driverIdOrAssetId.startsWith('gen_')) {
    const proceduralDriver = getRegisteredProceduralDriver(driverIdOrAssetId)
    if (proceduralDriver?.imagem) {
      urlCache.set(cacheKey, proceduralDriver.imagem)
      return proceduralDriver.imagem
    }
    if (fallbackImage && !fallbackImage.includes('equipes/')) {
      return fallbackImage
    }
  }

  // 2. Caso de código direto DRV_XXXX (inclui DRV_0189..DRV_0255 e fallbacks DRV_0256/DRV_0257)
  if (driverIdOrAssetId.startsWith('DRV_')) {
    const url = `${DRIVER_PORTRAITS_BASE_URL}/${driverIdOrAssetId}.jpg`
    urlCache.set(cacheKey, url)
    return url
  }

  // 3. Caso seja AST-DRV-XXXX (asset_id direto do manifesto)
  if (driverIdOrAssetId.startsWith('AST-DRV-')) {
    const numStr = driverIdOrAssetId.replace(/\D/g, '')
    if (numStr) {
      const url = `${DRIVER_PORTRAITS_BASE_URL}/DRV_${numStr.padStart(4, '0')}.jpg`
      urlCache.set(cacheKey, url)
      return url
    }
  }

  // Se fallbackImage for fornecido e for um retrato válido
  if (fallbackImage && !fallbackImage.includes('equipes/')) {
    return fallbackImage
  }

  warnFallback('driver_portrait', driverIdOrAssetId, 'não encontrado no catálogo canônico')
  const placeholder = DRIVER_PORTRAIT_PLACEHOLDER
  urlCache.set(cacheKey, placeholder)
  return placeholder
}

/**
 * Resolvedor de emblemas de equipe
 */
// Mapeamento canônico das 33 equipes para carro (car_photo) comprovado na origem
const CANONICAL_TEAM_CAR_NUMBERS: Record<string, string> = {
  team_0001: '0019', // Mercedes -> equipes/equipe_0019.jpg
  team_0002: '0018', // McLaren -> equipes/equipe_0018.jpg
  team_0003: '0011', // Ferrari -> equipes/equipe_0011.jpg
  team_0004: '0023', // Red Bull -> equipes/equipe_0023.jpg
  team_0005: '0005', // Aston Martin -> equipes/equipe_0005.jpg
  team_0006: '0006', // Audi -> equipes/equipe_0006.jpg
  team_0007: '0028', // Williams -> equipes/equipe_0028.jpg
  team_0008: '0022', // Racing Bulls -> equipes/equipe_0022.jpg
  team_0009: '0013', // Haas -> equipes/equipe_0013.jpg
  team_0010: '0003', // Alpine -> equipes/equipe_0003.jpg
  team_0011: '0009', // Cadillac -> equipes/equipe_0009.jpg
  team_0012: '0021', // Porsche -> equipes/equipe_0021.jpg
  team_0013: '0014', // Honda -> equipes/equipe_0014.jpg
  team_0014: '0016', // Lamborghini -> equipes/equipe_0016.jpg
  team_0015: '0004', // Andretti -> equipes/equipe_0004.jpg
  team_0016: '0008', // BYD -> equipes/equipe_0008.jpg
  team_0017: '0020', // Penske -> equipes/equipe_0020.jpg
  team_0018: '0017', // Lotus -> equipes/equipe_0017.jpg
  team_0019: '0027', // Toyota -> equipes/equipe_0027.jpg
  team_0020: '0007', // Benetton -> equipes/equipe_0007.jpg
  team_0021: '0010', // Copersucar -> equipes/equipe_0010.jpg
  team_0022: '0001', // Alfa Romeo -> equipes/equipe_0001.jpg
  team_0023: '0002', // AlphaTauri -> equipes/equipe_0002.jpg
  team_0024: '0012', // Fittipaldi -> equipes/equipe_0012.jpg
  team_0025: '0015', // Jordan -> equipes/equipe_0015.jpg
  team_0026: '0024', // Renault -> equipes/equipe_0024.jpg
  team_0027: '0025', // Sauber -> equipes/equipe_0025.jpg
  team_0028: '0026', // Toleman -> equipes/equipe_0026.jpg
  team_0029: '0029', // Gurgel -> equipes/equipe_0029.jpg
  team_0030: '0030', // Hotwells -> equipes/equipe_0030.jpg
  team_0031: '0031', // De Tomaso -> equipes/equipe_0031.jpg
  team_0032: '0032', // Lotec -> equipes/equipe_0032.jpg
  team_0033: '0033', // Venturi -> equipes/equipe_0033.jpg
}

/**
 * Resolvedor de emblemas de equipe (emblemas/emblema_*.jpg)
 */
export function resolveTeamEmblem(
  teamIdOrAssetIdOrIndex: string | number | null | undefined,
): string {
  if (!teamIdOrAssetIdOrIndex) {
    return TEAM_PLACEHOLDER
  }

  const str = String(teamIdOrAssetIdOrIndex)
  const cacheKey = `team_emblem:${str}`
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey)!

  // Caso team_XXXX (mapeamento canônico comprovado do CATALOG-REPAIR-02)
  const normTeamId = str.startsWith('team_')
    ? str
    : CANONICAL_TEAM_CAR_NUMBERS[`team_${str.replace(/\D/g, '').padStart(4, '0')}`]
      ? `team_${str.replace(/\D/g, '').padStart(4, '0')}`
      : null
  if (normTeamId && CANONICAL_TEAM_CAR_NUMBERS[normTeamId]) {
    const canonicalNum = CANONICAL_TEAM_CAR_NUMBERS[normTeamId]
    const url = buildAssetUrl(`emblemas/emblema_${canonicalNum}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  // Caso AST-EMB-XXXX
  if (str.startsWith('AST-EMB-')) {
    const num = str.replace(/\D/g, '').padStart(4, '0')
    const url = buildAssetUrl(`emblemas/emblema_${num}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  const num = str.replace(/\D/g, '')
  if (num) {
    const pad = num.padStart(4, '0')
    const url = buildAssetUrl(`emblemas/emblema_${pad}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  warnFallback('team_emblem', str, 'não resolvido')
  return TEAM_PLACEHOLDER
}

/**
 * Resolvedor de logo reduzida de equipe (logo_reduzida/lr_*.jpg)
 */
export function resolveTeamSmallLogo(
  teamIdOrAssetIdOrIndex: string | number | null | undefined,
): string {
  if (!teamIdOrAssetIdOrIndex) {
    return TEAM_PLACEHOLDER
  }

  const str = String(teamIdOrAssetIdOrIndex)
  const cacheKey = `team_small_logo:${str}`
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey)!

  // Caso team_XXXX (mapeamento canônico comprovado do CATALOG-REPAIR-02)
  const normTeamId = str.startsWith('team_')
    ? str
    : CANONICAL_TEAM_CAR_NUMBERS[`team_${str.replace(/\D/g, '').padStart(4, '0')}`]
      ? `team_${str.replace(/\D/g, '').padStart(4, '0')}`
      : null
  if (normTeamId && CANONICAL_TEAM_CAR_NUMBERS[normTeamId]) {
    const canonicalNum = CANONICAL_TEAM_CAR_NUMBERS[normTeamId]
    const url = buildAssetUrl(`logo_reduzida/lr_${canonicalNum}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  if (str.startsWith('AST-LGR-')) {
    const num = str.replace(/\D/g, '').padStart(4, '0')
    const url = buildAssetUrl(`logo_reduzida/lr_${num}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  const num = str.replace(/\D/g, '')
  if (num) {
    const pad = num.padStart(4, '0')
    const url = buildAssetUrl(`logo_reduzida/lr_${pad}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  return TEAM_PLACEHOLDER
}

/**
 * Resolvedor de foto oficial do carro da equipe (equipes/equipe_*.jpg)
 * NUNCA associa por índice arbitrário ou ordem alfabética.
 * Usa o mapeamento canônico comprovado na origem pelo CSV de teams.
 */
/**
 * Extensão real das vistas superiores.
 *
 * LIV-01A (26/12/2026) — O DEFEITO QUE QUEBRAVA AS 33 EQUIPES.
 *
 * Este resolvedor montava `vista_superior/VS_XXXX.jpg` em QUATRO caminhos
 * diferentes. Medido no repositório de assets: a pasta `vista_superior/` tem
 * **33 arquivos e todos são `.png`** — nenhum `.jpg`. Resultado: as 33 vistas
 * superiores davam 404 e o grid caía no placeholder.
 *
 * Confirmado por consulta direta: `VS_0019.png` responde 200, `VS_0019.jpg`
 * responde 404.
 *
 * A extensão fica numa constante porque é um dado do repositório de assets, não
 * do código: se um dia os arquivos virarem `.webp`, muda aqui e em nenhum outro
 * lugar.
 */
const EXTENSAO_VISTA_SUPERIOR = 'png'

/**
 * Resolvedor de imagem do carro em vista superior (pasta vista_superior/VS_*.png)
 * Mantém os vínculos canônicos das 33 equipes conforme o mapeamento comprovado.
 */
export function resolveTeamTopView(
  teamIdOrAssetIdOrIndex: string | number | null | undefined,
): string {
  if (!teamIdOrAssetIdOrIndex) {
    return TEAM_PLACEHOLDER
  }

  const str = String(teamIdOrAssetIdOrIndex)
  const cacheKey = `team_top_view:${str}`
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey)!

  // 1. Caso direto AST-VST-XXXX ou VS_XXXX
  if (str.startsWith('AST-VST-') || str.startsWith('AST-VS-')) {
    const num = str.replace(/\D/g, '').padStart(4, '0')
    const url = buildAssetUrl(`vista_superior/VS_${num}.${EXTENSAO_VISTA_SUPERIOR}`)
    urlCache.set(cacheKey, url)
    return url
  }

  if (str.startsWith('VS_')) {
    const num = str.replace(/\D/g, '').padStart(4, '0')
    const url = buildAssetUrl(`vista_superior/VS_${num}.${EXTENSAO_VISTA_SUPERIOR}`)
    urlCache.set(cacheKey, url)
    return url
  }

  // 2. Caso team_XXXX (mapeamento canônico comprovado)
  const normTeamId = str.startsWith('team_')
    ? str
    : `team_${str.replace(/\D/g, '').padStart(4, '0')}`
  const canonicalFileNum = CANONICAL_TEAM_CAR_NUMBERS[normTeamId]
  if (canonicalFileNum) {
    const url = buildAssetUrl(`vista_superior/VS_${canonicalFileNum}.${EXTENSAO_VISTA_SUPERIOR}`)
    urlCache.set(cacheKey, url)
    return url
  }

  // 3. Fallback numérico
  //
  // LIV-01A: o prompt pede falha EXPLÍCITA para ID desconhecido, em vez de
  // escolher a imagem de outra equipe por dígito solto. Aqui só aceito um
  // número puro que caia na faixa real do acervo (1..33). Fora dela, placeholder
  // — nunca a imagem de outra equipe. `team_9999` antes virava `VS_9999.png`
  // (404 silencioso); agora cai no placeholder neutro, identificável.
  const num = /^\d+$/.test(str) ? str : ''
  if (num) {
    const n = Number(num)
    if (n >= 1 && n <= 33) {
      const pad = num.padStart(4, '0')
      const url = buildAssetUrl(`vista_superior/VS_${pad}.${EXTENSAO_VISTA_SUPERIOR}`)
      urlCache.set(cacheKey, url)
      return url
    }
  }

  warnFallback('team_top_view', str, 'não resolvido')
  return TEAM_PLACEHOLDER
}

export function resolveTeamCar(teamIdOrAssetIdOrIndex: string | number | null | undefined): string {
  if (!teamIdOrAssetIdOrIndex) {
    return TEAM_PLACEHOLDER
  }

  const str = String(teamIdOrAssetIdOrIndex)
  const cacheKey = `team_car:${str}`
  if (urlCache.has(cacheKey)) return urlCache.get(cacheKey)!

  // 1. Caso direto AST-CAR-XXXX
  if (str.startsWith('AST-CAR-')) {
    const num = str.replace(/\D/g, '').padStart(4, '0')
    const url = buildAssetUrl(`equipes/equipe_${num}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  // 2. Caso team_XXXX (mapeamento canônico comprovado)
  const normTeamId = str.startsWith('team_')
    ? str
    : `team_${str.replace(/\D/g, '').padStart(4, '0')}`
  const canonicalFileNum = CANONICAL_TEAM_CAR_NUMBERS[normTeamId]
  if (canonicalFileNum) {
    const url = buildAssetUrl(`equipes/equipe_${canonicalFileNum}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  // 3. Fallback numérico se não mapeado
  const num = str.replace(/\D/g, '')
  if (num) {
    const pad = num.padStart(4, '0')
    const url = buildAssetUrl(`equipes/equipe_${pad}.jpg`)
    urlCache.set(cacheKey, url)
    return url
  }

  warnFallback('team_car', str, 'não resolvido')
  return TEAM_PLACEHOLDER
}

/**
 * Resolvedor de foto de instalação da equipe (9 instalações canônicas)
 */
export function resolveFacilityPhoto(facilityCodeOrId: string | number | null | undefined): string {
  if (!facilityCodeOrId) {
    warnFallback('facility_photo', String(facilityCodeOrId ?? ''), 'código ausente')
    return FACILITY_PLACEHOLDER
  }

  const key = String(facilityCodeOrId)
  const mapped = FACILITY_PHOTO_MAP[key] || FACILITY_PHOTO_MAP[key.toLowerCase()]
  if (mapped) {
    return buildAssetUrl(mapped.filePath)
  }

  // Tenta por número de 1 a 9
  const num = key.replace(/\D/g, '')
  if (num) {
    const padKey = `STR-${num.padStart(3, '0')}`
    if (FACILITY_PHOTO_MAP[padKey]) {
      return buildAssetUrl(FACILITY_PHOTO_MAP[padKey].filePath)
    }
  }

  warnFallback('facility_photo', key, 'instalação desconhecida')
  return FACILITY_PLACEHOLDER
}

/**
 * Resolvedor de motor
 */
export function resolveEngineLogo(engineIdOrIndex: string | number | null | undefined): string {
  if (!engineIdOrIndex) return TEAM_PLACEHOLDER
  const num = String(engineIdOrIndex).replace(/\D/g, '')
  if (num) {
    return buildAssetUrl(`motores/motor_${num.padStart(3, '0')}.jpg`)
  }
  return TEAM_PLACEHOLDER
}

/**
 * Resolvedor de circuito (SVG ou imagem)
 */
export function resolveCircuitSvg(circuitIdOrIndex: string | number | null | undefined): string {
  if (!circuitIdOrIndex) return TEAM_PLACEHOLDER
  const num =
    typeof circuitIdOrIndex === 'string'
      ? parseInt(circuitIdOrIndex.replace(/\D/g, ''), 10)
      : Number(circuitIdOrIndex)

  const files: Record<number, string> = {
    1: '01-Australia.svg',
    2: '02-China.svg',
    3: '03-Japao.svg',
    4: '04-Bahrein.svg',
    5: '05-Arabia_Saudita.svg',
    6: '06-Miami.svg',
    7: '07-Canada.svg',
    8: '08-Monaco.svg',
    9: '09-Barcelona.svg',
    10: '10-Madrid.svg',
    11: '11-Austria.svg',
    12: '12-Silverstone.svg',
    13: '13-Belgica.svg',
    14: '14-Hungria.svg',
    15: '15-Holanda.svg',
    16: '16-Monza.svg',
    17: '17-Azerbaijao.svg',
    18: '18-Singapura.svg',
    19: '19-USA.svg',
    20: '20-Mexico.svg',
    21: '21-Brasil.svg',
    22: '22-Las_Vegas.svg',
    23: '23-Qatar.svg',
    24: '24-Abu_Dhabi.svg',
    25: '25-Imola.svg',
    26: '26-Portimao.svg',
    27: '27-Istambul.svg',
    28: '28-Sepang.svg',
    29: '29-Nurburgring.svg',
    30: '30-Hockenheim.svg',
    31: '31-Paul_Ricard.svg',
    32: '32-Magny_Cours.svg',
    33: '33-Adelaide.svg',
    34: '34-Estoril.svg',
    35: '35-Kyalami.svg',
    36: '36-Jerez.svg',
    37: '37-Mugello.svg',
    38: '38-Indianapolis.svg',
    39: '39-Fuji.svg',
    40: '40-Jacarepagua.svg',
    41: '41-Brasilia.svg',
    42: '42-Goiania.svg',
    43: '43-Sochi.svg',
  }

  const fileName = files[num] || `${String(num).padStart(2, '0')}.svg`
  return buildAssetUrl(`APEX2_circuitos_43/circuitos/svg/${fileName}`)
}

/**
 * Objeto central exportado com a API do resolvedor
 */
export const assetsResolver = {
  driver: resolveDriverPortrait,
  teamEmblem: resolveTeamEmblem,
  teamSmallLogo: resolveTeamSmallLogo,
  teamCar: resolveTeamCar,
  teamTopView: resolveTeamTopView,
  facility: resolveFacilityPhoto,
  engine: resolveEngineLogo,
  circuitSvg: resolveCircuitSvg,
}
