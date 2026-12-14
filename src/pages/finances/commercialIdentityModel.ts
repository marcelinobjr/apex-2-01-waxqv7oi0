/* ============================================================
   Identidade Comercial — config canônica das áreas de patrocínio
   (Fase A: interface somente — NÃO persiste, NÃO cria receita)
   Fontes de dados: contratos ATIVOS da carreira via snapshot;
   nenhuma área, valor ou patrocinador fixado aqui além de
   geometria/copy de apresentação das áreas de exposição.
   ============================================================ */
import { buildAssetUrl } from '@/services/assetsResolver'

/** Categorias de área (cores diferenciadas na UI). */
export const SPONSOR_AREA_CATEGORY_LABELS = {
  PREMIUM: 'Premium',
  PRINCIPAL: 'Principal',
  SECONDARY: 'Secundária',
  SUPPORT: 'Apoio',
} as const

export type SponsorAreaCategory = keyof typeof SPONSOR_AREA_CATEGORY_LABELS

/** Vistas do carro (arquivos reais do repositório aprovado, 1600×900). */
export const CAR_VIEWS = [
  {
    id: 'side-right',
    label: 'Lateral direita',
    file: 'F1-LD.jpg',
    url: buildAssetUrl('Vistas para patrocinio/F1-LD.jpg'),
    width: 1600,
    height: 900,
  },
  {
    id: 'side-left',
    label: 'Lateral esquerda',
    file: 'F1-LE.jpg',
    url: buildAssetUrl('Vistas para patrocinio/F1-LE.jpg'),
    width: 1600,
    height: 900,
  },
  {
    id: 'top',
    label: 'Superior',
    file: 'F1-Sup.jpg',
    url: buildAssetUrl('Vistas para patrocinio/F1-Sup.jpg'),
    width: 1600,
    height: 900,
  },
  {
    id: 'rear',
    label: 'Traseira',
    file: 'F1-Tras.jpg',
    url: buildAssetUrl('Vistas para patrocinio/F1-Tras.jpg'),
    width: 1600,
    height: 900,
  },
] as const

export type CarViewId = (typeof CAR_VIEWS)[number]['id']

/**
 * Vistas do piloto: a prancha real Piloto.jpg (2560×720) traz as 4 vistas
 * lado a lado — frontal, lateral direita, lateral esquerda, costas.
 * Cada vista tem 640px de largura; cropPct corta a fatia correspondente
 * (x = início da fatia em % da largura da prancha, w = largura da fatia em %).
 * LIMITAÇÃO REGISTRADA: a resolução por vista (640×720) NÃO permite ampliar
 * o capacete com qualidade; a Fase A mantém a estrutura pronta para receber
 * imagens dedicadas do capacete depois (ver seção Piloto da aba).
 */
export const DRIVER_BOARD = {
  file: 'Piloto.jpg',
  url: buildAssetUrl('Vistas para patrocinio/Piloto.jpg'),
  width: 2560,
  height: 720,
} as const

export const DRIVER_VIEWS = [
  { id: 'front', label: 'Frontal', cropPct: { x: 0, w: 25 } },
  { id: 'side-right', label: 'Lateral direita', cropPct: { x: 25, w: 25 } },
  { id: 'side-left', label: 'Lateral esquerda', cropPct: { x: 50, w: 25 } },
  { id: 'rear', label: 'Costas', cropPct: { x: 75, w: 25 } },
] as const

export type DriverViewId = (typeof DRIVER_VIEWS)[number]['id']

export interface SponsorSpotConfig {
  /** Identificador estável da área física. */
  id: string
  /** Número exibido no ponto (ordem na prancha). */
  order: number
  label: string
  category: SponsorAreaCategory
  description: string
  /**
   * Área física canônica compartilhada entre vistas: a mesma superfície
   * NÃO gera dois espaços independentes (seleção consistente entre vistas).
   */
  surface: string
  /** Posição RELATIVA (%) do ponto por vista — nunca pixel absoluto. */
  positions: Partial<Record<string, { xPct: number; yPct: number }>>
}

/* ------------------------------------------------------------------
   ÁREAS DO CARRO — uma entrada por superfície física única.
   ------------------------------------------------------------------ */
export const CAR_SPONSOR_AREAS: SponsorSpotConfig[] = [
  {
    id: 'car-sidepods',
    order: 1,
    label: 'Sidepods (laterais)',
    category: 'PREMIUM',
    description:
      'Área de maior visibilidade do carro, com alto valor comercial e, em geral, reservada ao patrocinador principal.',
    surface: 'sidepods',
    positions: {
      'side-right': { xPct: 55, yPct: 58 },
      'side-left': { xPct: 45, yPct: 58 },
      top: { xPct: 40, yPct: 28 },
    },
  },
  {
    id: 'car-engine-cover',
    order: 2,
    label: 'Cobertura do motor',
    category: 'PRINCIPAL',
    description:
      'Superfície elevada atrás do piloto, visível em tomadas aéreas e de frente, associada à identidade da equipe.',
    surface: 'engine-cover',
    positions: {
      'side-right': { xPct: 43, yPct: 30 },
      'side-left': { xPct: 57, yPct: 30 },
      top: { xPct: 36, yPct: 50 },
    },
  },
  {
    id: 'car-front-wing',
    order: 3,
    label: 'Asa dianteira',
    category: 'SECONDARY',
    description:
      'Primeiro ponto de contato visual nas transmissões, visível em praticamente todas as tomadas frontais.',
    surface: 'front-wing',
    positions: {
      'side-right': { xPct: 93, yPct: 72 },
      'side-left': { xPct: 7, yPct: 72 },
      top: { xPct: 92, yPct: 50 },
    },
  },
  {
    id: 'car-rear-wing',
    order: 4,
    label: 'Asa traseira',
    category: 'PRINCIPAL',
    description:
      'Destaque em ultrapassagens e tomadas traseiras, com forte presença em replays de corrida.',
    surface: 'rear-wing',
    positions: {
      'side-right': { xPct: 9, yPct: 26 },
      'side-left': { xPct: 91, yPct: 26 },
      rear: { xPct: 50, yPct: 32 },
      top: { xPct: 6, yPct: 50 },
    },
  },
  {
    id: 'car-nose',
    order: 5,
    label: 'Assoalho / bico',
    category: 'SUPPORT',
    description: 'Área de apoio com exposição constante em close-ups de box e alinhamento no grid.',
    surface: 'nose-floor',
    positions: {
      'side-right': { xPct: 78, yPct: 76 },
      'side-left': { xPct: 22, yPct: 76 },
      top: { xPct: 60, yPct: 50 },
    },
  },
]

/* ------------------------------------------------------------------
   ÁREAS DO PILOTO — uma entrada por superfície física única
   (compartilhadas entre os dois pilotos: cada seção instancia
   com o seu próprio patrocinador aplicado).
   ------------------------------------------------------------------ */
export const DRIVER_SPONSOR_AREAS: SponsorSpotConfig[] = [
  {
    id: 'driver-chest',
    order: 1,
    label: 'Peito (principal)',
    category: 'PREMIUM',
    description:
      'Área de maior destaque no macacão do piloto, com alta valorização comercial e, em geral, reservada ao patrocinador principal.',
    surface: 'chest',
    positions: {
      front: { xPct: 50, yPct: 42 },
    },
  },
  {
    id: 'driver-shoulders',
    order: 2,
    label: 'Ombros (E/D)',
    category: 'SECONDARY',
    description:
      'Visível em close-ups de entrevistas e no pódio, com boa exposição em plano médio.',
    surface: 'shoulders',
    positions: {
      front: { xPct: 50, yPct: 22 },
    },
  },
  {
    id: 'driver-sleeves',
    order: 3,
    label: 'Mangas (E/D)',
    category: 'SECONDARY',
    description: 'Exposição constante durante o pilotagem e acenos para a arquibancada.',
    surface: 'sleeves',
    positions: {
      front: { xPct: 18, yPct: 55 },
      'side-right': { xPct: 42, yPct: 55 },
      'side-left': { xPct: 58, yPct: 55 },
    },
  },
  {
    id: 'driver-sides',
    order: 4,
    label: 'Laterais do macacão',
    category: 'SUPPORT',
    description:
      'Área de apoio nas laterais do traje, visível em tomadas laterais e caminhadas no paddock.',
    surface: 'suit-sides',
    positions: {
      'side-right': { xPct: 52, yPct: 48 },
      'side-left': { xPct: 48, yPct: 48 },
    },
  },
  {
    id: 'driver-back',
    order: 5,
    label: 'Costas',
    category: 'PRINCIPAL',
    description: 'Superfície nobre das costas do macacão, destaque em tomadas traseiras e no grid.',
    surface: 'back',
    positions: {
      rear: { xPct: 50, yPct: 45 },
    },
  },
]

/* ------------------------------------------------------------------
   Vistas em que cada área aparece — derivado das posições.
   ------------------------------------------------------------------ */
export function areasForView(
  areas: SponsorSpotConfig[],
  viewId: string,
): (SponsorSpotConfig & { position: { xPct: number; yPct: number } })[] {
  return areas
    .map((a) => {
      const position = a.positions[viewId]
      return position ? { ...a, position } : null
    })
    .filter(
      (a): a is SponsorSpotConfig & { position: { xPct: number; yPct: number } } => a !== null,
    )
}

/** Todas as vistas em que uma área física aparece (para seleção cruzada). */
export function viewsForArea(area: SponsorSpotConfig): string[] {
  return Object.keys(area.positions)
}

/* ------------------------------------------------------------------
   Snapshot da aba: linhas de áreas + patrocinadores ATIVOS.
   Nada é persistido nem calculado aqui além da leitura de apresentação.
   ------------------------------------------------------------------ */
export interface SponsorAreaSponsorRef {
  id: string
  name: string
  annualValue: number
  isMain: boolean
}

export interface SponsorAreaRow {
  id: string
  label: string
  category: SponsorAreaCategory
  description: string
  surface: string
  positions: Partial<Record<string, { xPct: number; yPct: number }>>
  /** Patrocinador associado DEMONSTRATIVAMENTE (Fase A — não persiste). */
  assignedSponsor: SponsorAreaSponsorRef | null
}

export interface CommercialIdentitySponsor {
  id: string
  name: string
  kind: 'title' | 'main' | 'secondary'
  annualValue: number
  years: number
}

export interface CommercialIdentitySnapshot {
  sponsors: CommercialIdentitySponsor[]
  carAreas: SponsorAreaRow[]
  driver1Areas: SponsorAreaRow[]
  driver2Areas: SponsorAreaRow[]
}

/**
 * Linhas de áreas com o patrocinador associado de forma DEMONSTRATIVA:
 * a área PREMIUM recebe o patrocinador principal, as demais recebem
 * secundários em ordem de contrato. Nada é gravado na carreira.
 */
function buildAreaRows(
  areas: SponsorSpotConfig[],
  sponsors: CommercialIdentitySponsor[],
): SponsorAreaRow[] {
  const main = sponsors.find((s) => s.kind === 'main' || s.kind === 'title') ?? null
  const secondaries = sponsors.filter((s) => s.kind === 'secondary')
  let secondaryIndex = 0
  return areas.map((area) => {
    let assigned: SponsorAreaSponsorRef | null = null
    if (area.category === 'PREMIUM' && main) {
      assigned = {
        id: main.id,
        name: main.name,
        annualValue: main.annualValue,
        isMain: true,
      }
    } else if (
      (area.category === 'PRINCIPAL' || area.category === 'SECONDARY') &&
      secondaries.length > 0
    ) {
      const s = secondaries[secondaryIndex % secondaries.length]
      secondaryIndex += 1
      assigned = { id: s.id, name: s.name, annualValue: s.annualValue, isMain: false }
    }
    return {
      id: area.id,
      label: area.label,
      category: area.category,
      description: area.description,
      surface: area.surface,
      positions: area.positions,
      assignedSponsor: assigned,
    }
  })
}

/**
 * Snapshot completo da aba a partir dos contratos ATIVOS da carreira real.
 * Propostas abertas NÃO entram (apenas contratos com status ACTIVE).
 */
export function buildCommercialIdentitySnapshot(
  activeContracts: Array<{
    id: string
    sponsorName: string
    type: 'MAIN' | 'SECONDARY'
    fixedPaymentUsd: number
    paymentFrequency: string
  }>,
): CommercialIdentitySnapshot {
  const sponsors: CommercialIdentitySponsor[] = activeContracts.map((c) => ({
    id: c.id,
    name: c.sponsorName,
    kind: c.type === 'MAIN' ? 'main' : 'secondary',
    annualValue: Number(c.fixedPaymentUsd) || 0,
    years: 1,
  }))

  return {
    sponsors,
    carAreas: buildAreaRows(CAR_SPONSOR_AREAS, sponsors),
    driver1Areas: buildAreaRows(DRIVER_SPONSOR_AREAS, sponsors),
    driver2Areas: buildAreaRows(DRIVER_SPONSOR_AREAS, sponsors),
  }
}
