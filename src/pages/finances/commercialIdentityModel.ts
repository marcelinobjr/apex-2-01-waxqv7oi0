/* ============================================================
   Identidade Comercial — modelo canônico (Fase A, somente leitura)
   Coordenadas recalibradas sobre as imagens reais: vistas LD/LE/Superior
   inspecionadas visualmente (formato panorâmico ~2,8:1, carro ocupando
   toda a largura, rodas em ~y 45–95%). Traseira e Piloto.jpg não puderam
   ser inspecionadas nesta rodada — coordenadas estimadas, a recalibrar
   na conferência do usuário.
   ============================================================ */
import { buildAssetUrl } from '@/services/assetsResolver'
import { annualizeContract } from './financesFormat'

export type CarViewId = 'side-right' | 'side-left' | 'top' | 'rear'
export type DriverViewId = 'front' | 'side-right' | 'side-left' | 'rear'

export interface ViewSpec {
  id: CarViewId
  label: string
  url: string
  width: number
  height: number
}

const ASSET_BASE = 'Vistas para patrocinio'

// Dimensões reais dos assets (panorâmicas — NÃO 16:9; era a causa do
// deslocamento dos pontos na rodada anterior).
export const CAR_VIEWS: ViewSpec[] = [
  {
    id: 'side-right',
    label: 'Lateral direita',
    url: buildAssetUrl(`${ASSET_BASE}/F1-LD.jpg`),
    width: 2000,
    height: 714,
  },
  {
    id: 'side-left',
    label: 'Lateral esquerda',
    url: buildAssetUrl(`${ASSET_BASE}/F1-LE.jpg`),
    width: 2000,
    height: 714,
  },
  {
    id: 'top',
    label: 'Superior',
    url: buildAssetUrl(`${ASSET_BASE}/F1-Sup.jpg`),
    width: 2000,
    height: 714,
  },
  {
    id: 'rear',
    label: 'Traseira',
    url: buildAssetUrl(`${ASSET_BASE}/F1-Tras.jpg`),
    width: 2000,
    height: 714,
  },
]

export const DRIVER_BOARD = {
  url: buildAssetUrl(`${ASSET_BASE}/Piloto.jpg`),
  width: 2560,
  height: 720,
}

export interface SponsorAreaPosition {
  xPct: number
  yPct: number
}

export type SponsorAreaCategory = 'PREMIUM' | 'PRINCIPAL' | 'SECONDARY' | 'SUPPORT'

export interface SponsorAreaRow {
  id: string
  label: string
  description: string
  surface: string
  category: SponsorAreaCategory
  positions: Partial<Record<CarViewId | DriverViewId, SponsorAreaPosition>>
  assignedSponsor?: { name: string; sponsorId?: string }
}

export const SPONSOR_AREA_CATEGORY_LABELS: Record<SponsorAreaCategory, string> = {
  PREMIUM: 'Premium',
  PRINCIPAL: 'Principal',
  SECONDARY: 'Secundária',
  SUPPORT: 'Apoio',
}

/* Recortes da prancha do piloto: 4 vistas lado a lado (25% cada). */
export const DRIVER_VIEWS: { id: DriverViewId; cropPct: { x: number; y: number } }[] = [
  { id: 'front', cropPct: { x: 0, y: 0 } },
  { id: 'side-right', cropPct: { x: 33.333, y: 0 } },
  { id: 'side-left', cropPct: { x: 66.667, y: 0 } },
  { id: 'rear', cropPct: { x: 100, y: 0 } },
]

/*
 * CARRO — posições sobre as imagens reais inspecionadas:
 * LD (lateral direita, bico à direita): asa dianteira x≈93 y≈62; bico
 * x≈86 y≈55; sidepod x≈48 y≈58; cobertura do motor x≈22 y≈38; asa
 * traseira x≈6 y≈30; espelho/halo x≈62 y≈35.
 * LE (lateral esquerda, bico à esquerda): espelhado.
 * Superior (bico à DIREITA na imagem real): asa dianteira x≈90 y≈50;
 * bico x≈80 y≈50; sidepods x≈40/58 y≈30 e 70; cobertura do motor
 * x≈30 y≈50; asa traseira x≈10 y≈50.
 */
export const CAR_AREAS: SponsorAreaRow[] = [
  {
    id: 'car-front-wing',
    label: 'Asa dianteira',
    description: 'Plano principal e flap superior da asa dianteira.',
    surface: 'Plano principal + flap',
    category: 'PRINCIPAL',
    positions: {
      'side-right': { xPct: 93, yPct: 62 },
      'side-left': { xPct: 7, yPct: 62 },
      top: { xPct: 90, yPct: 50 },
    },
  },
  {
    id: 'car-nose',
    label: 'Bico',
    description: 'Seção central do bico dianteiro.',
    surface: 'Capô do bico',
    category: 'SECONDARY',
    positions: {
      'side-right': { xPct: 85, yPct: 52 },
      'side-left': { xPct: 15, yPct: 52 },
      top: { xPct: 78, yPct: 50 },
    },
  },
  {
    id: 'car-sidepod-right',
    label: 'Sidepod direito',
    description: 'Superfície lateral do sidepod direito.',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    positions: {
      'side-right': { xPct: 48, yPct: 58 },
      top: { xPct: 58, yPct: 28 },
    },
  },
  {
    id: 'car-sidepod-left',
    label: 'Sidepod esquerdo',
    description: 'Superfície lateral do sidepod esquerdo.',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    positions: {
      'side-left': { xPct: 48, yPct: 58 },
      top: { xPct: 58, yPct: 72 },
    },
  },
  {
    id: 'car-engine-cover',
    label: 'Cobertura do motor',
    description: 'Cresta central e aleta da cobertura do motor.',
    surface: 'Cresta + aleta',
    category: 'SECONDARY',
    positions: {
      'side-right': { xPct: 20, yPct: 36 },
      'side-left': { xPct: 80, yPct: 36 },
      top: { xPct: 30, yPct: 50 },
    },
  },
  {
    id: 'car-rear-wing',
    label: 'Asa traseira',
    description: 'Plano principal da asa traseira.',
    surface: 'Plano principal',
    category: 'PRINCIPAL',
    positions: {
      'side-right': { xPct: 6, yPct: 32 },
      'side-left': { xPct: 94, yPct: 32 },
      top: { xPct: 10, yPct: 50 },
    },
  },
  {
    id: 'car-halo-mirror',
    label: 'Halo e espelhos',
    description: 'Envolvedor do halo e carcaça dos espelhos.',
    surface: 'Halo + espelhos',
    category: 'SUPPORT',
    positions: {
      'side-right': { xPct: 64, yPct: 34 },
      'side-left': { xPct: 36, yPct: 34 },
    },
  },
]

/*
 * PILOTO — prancha Piloto.jpg (4 vistas de 25% cada). Os pontos são
 * posicionados DENTRO de cada fatia (o contêiner do recorte), então as
 * porcentagens são relativas à vista individual: peito/ombros no topo
 * (y 18–30%), mangas nas laterais (x 18/82%), costados (x 45/55%),
 * coxas (y 62%), costas na vista traseira inteira. Piloto.jpg não pôde
 * ser inspecionado visualmente nesta rodada — conferir na prévia.
 */
export const DRIVER_AREAS: SponsorAreaRow[] = [
  {
    id: 'driver-chest',
    label: 'Peito',
    description: 'Região central do peitoral do macacão.',
    surface: 'Peitoral',
    category: 'PREMIUM',
    positions: {
      front: { xPct: 50, yPct: 26 },
    },
  },
  {
    id: 'driver-shoulders',
    label: 'Ombros',
    description: 'Ombreira direita e esquerda do macacão.',
    surface: 'Ombreiras',
    category: 'SECONDARY',
    positions: {
      front: { xPct: 30, yPct: 20 },
      rear: { xPct: 70, yPct: 20 },
    },
  },
  {
    id: 'driver-sleeve-right',
    label: 'Manga direita',
    description: 'Manga e punho do braço direito.',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    positions: {
      front: { xPct: 18, yPct: 38 },
    },
  },
  {
    id: 'driver-sleeve-left',
    label: 'Manga esquerda',
    description: 'Manga e punho do braço esquerdo.',
    surface: 'Manga + punho',
    category: 'SECONDARY',
    positions: {
      front: { xPct: 82, yPct: 38 },
    },
  },
  {
    id: 'driver-side-right',
    label: 'Lateral direita do tronco',
    description: 'Costado direito do tronco e cintura.',
    surface: 'Costado',
    category: 'SUPPORT',
    positions: {
      'side-right': { xPct: 45, yPct: 34 },
    },
  },
  {
    id: 'driver-side-left',
    label: 'Lateral esquerda do tronco',
    description: 'Costado esquerdo do tronco e cintura.',
    surface: 'Costado',
    category: 'SUPPORT',
    positions: {
      'side-left': { xPct: 55, yPct: 34 },
    },
  },
  {
    id: 'driver-thighs',
    label: 'Coxas',
    description: 'Face frontal das coxas.',
    surface: 'Coxas',
    category: 'SUPPORT',
    positions: {
      front: { xPct: 50, yPct: 62 },
    },
  },
  {
    id: 'driver-back',
    label: 'Costas',
    description: 'Região dorsal do macacão (vista traseira).',
    surface: 'Dorsal',
    category: 'PRINCIPAL',
    positions: {
      rear: { xPct: 50, yPct: 30 },
    },
  },
]

/* ============================================================
   Snapshot da aba — somente leitura, nada é gravado (Fase A).
   Patrocinadores: só contratos ACTIVE (a página já filtra);
   propostas abertas NUNCA entram.
   ============================================================ */
export interface CommercialIdentitySponsor {
  id: string
  name: string
  kind: 'title' | 'main' | 'secondary'
  annualValue: number
}

export interface CommercialIdentitySnapshot {
  sponsors: CommercialIdentitySponsor[]
  carAreas: SponsorAreaRow[]
  driver1Areas: SponsorAreaRow[]
  driver2Areas: SponsorAreaRow[]
}

type ActiveContractInfo = {
  id: string
  sponsorName: string
  type: 'MAIN' | 'SECONDARY'
  fixedPaymentUsd: number
  paymentFrequency?: string
}

/**
 * Associação demonstrativa (Fase A): o patrocinador principal recebe a
 * área PREMIUM (peito do piloto / asa dianteira... conforme entidade) e
 * os demais secundários entram em ordem nas áreas seguintes. Nada é
 * persistido; a associação definitiva vem na Fase B.
 */
export function buildCommercialIdentitySnapshot(
  activeContracts: ActiveContractInfo[],
  totalRounds: number | null,
): CommercialIdentitySnapshot {
  const ordered = [...activeContracts].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'MAIN' ? -1 : 1
    return b.fixedPaymentUsd - a.fixedPaymentUsd
  })

  // Valor anual do contrato: anualiza o fixo respeitando frequência e
  // janela de vigência (mesma conta da aba Contratos — nunca valor fixo
  // mensal rotulado de anual).
  const sponsors: CommercialIdentitySponsor[] = ordered.map((c) => ({
    id: c.id,
    name: c.sponsorName,
    kind: c.type === 'MAIN' ? 'main' : 'secondary',
    annualValue: annualizeContract(
      {
        id: c.id,
        sponsorName: c.sponsorName,
        type: c.type,
        fixedPaymentUsd: c.fixedPaymentUsd,
        paymentFrequency: c.paymentFrequency,
      },
      totalRounds,
    ),
  }))

  const assign = (areas: SponsorAreaRow[]): SponsorAreaRow[] => {
    let sponsorIndex = 0
    return areas.map((area) => {
      if (area.category === 'SUPPORT' || sponsorIndex >= ordered.length) {
        return { ...area, assignedSponsor: undefined }
      }
      const sponsor = ordered[sponsorIndex++]
      return {
        ...area,
        assignedSponsor: { name: sponsor.sponsorName, sponsorId: sponsor.id },
      }
    })
  }

  return {
    sponsors,
    carAreas: assign(CAR_AREAS),
    driver1Areas: assign(DRIVER_AREAS),
    driver2Areas: assign(DRIVER_AREAS),
  }
}
