/* ============================================================
   Identidade Comercial — modelo canônico (Fase A, somente leitura)
   Coordenadas sobre as imagens reais aprovadas (repo
   marcelinobjr/apex-2-01-waxqv7oi0, pasta "Vistas para patrocinio"):
   laterais e superior panorâmicas (~2.55:1) e traseira ~3:2 (quadro
   completo com pneus e difusor); prancha do piloto 2560×720 (4 fatias
   de 640×720). Os campos width/height são a proporção aproximada para
   a primeira pintura — o palco corrige com as dimensões naturais da
   imagem no onLoad (identityParts), então os marcadores acompanham o
   retângulo real renderizado em qualquer redimensionamento.
   OBS ASSET: os JPGs têm fundo branco incorporado; não remover via CSS
   — o palco usa moldura azul-petróleo. Asset futuro com transparência
   verdadeira eliminaria a moldura clara.
   ============================================================ */
import { buildAssetUrl } from '@/services/assetsResolver'
import type { PaymentFrequency } from '@/services/sponsorRevenueService'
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

// Proporções aproximadas de primeira pintura (corrigidas no onLoad):
// laterais ~2.65:1, superior ~2.55:1, traseira ~3:2 (quadro completo).
export const CAR_VIEWS: ViewSpec[] = [
  {
    id: 'side-right',
    label: 'Lateral direita',
    url: buildAssetUrl(`${ASSET_BASE}/F1-LD.jpg`),
    width: 2000,
    height: 755,
  },
  {
    id: 'side-left',
    label: 'Lateral esquerda',
    url: buildAssetUrl(`${ASSET_BASE}/F1-LE.jpg`),
    width: 2000,
    height: 755,
  },
  {
    id: 'top',
    label: 'Superior',
    url: buildAssetUrl(`${ASSET_BASE}/F1-Sup.jpg`),
    width: 2000,
    height: 785,
  },
  {
    id: 'rear',
    label: 'Traseira',
    url: buildAssetUrl(`${ASSET_BASE}/F1-Tras.jpg`),
    width: 1200,
    height: 800,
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

/*
 * Recortes da prancha do piloto: 4 vistas lado a lado (25% cada).
 * Prancha 2560×720 — cada fatia é exatamente 640×720.
 */
export const DRIVER_VIEWS: { id: DriverViewId; cropPct: { x: number; y: number } }[] = [
  // Com background-size: 400% 100%, a posição em % divide o excesso (3× a
  // largura do contêiner) — logo as 4 fatias caem em 0 / 33.33 / 66.67 / 100.
  { id: 'front', cropPct: { x: 0, y: 0 } },
  { id: 'side-right', cropPct: { x: 33.333, y: 0 } },
  { id: 'side-left', cropPct: { x: 66.667, y: 0 } },
  { id: 'rear', cropPct: { x: 100, y: 0 } },
]

/*
 * CARRO — posições calibradas sobre as imagens reais (proporção da
 * própria imagem; o palco casa o aspect-ratio com a imagem no onLoad,
 * então % nunca desloca):
 * LD/LE (bico à direita / à esquerda, espelhadas): asa dianteira na
 * ponta (x 94/6, y 70), bico (x 84/16, y 52), sidepod (x 46, y 58),
 * cobertura do motor/aleta (x 30/70, y 28), asa traseira (x 8/92,
 * y 22), halo (x 67/33, y 33).
 * Superior: bico à direita — asa dianteira (x 88), bico (x 72),
 * sidepods acima/abaixo do eixo (x 56, y 26/74), cobertura (x 30),
 * asa traseira (x 8).
 * Traseira: asa no topo (x 50, y 26) e difusor abaixo (x 50, y 72).
 */
export const CAR_AREAS: SponsorAreaRow[] = [
  {
    id: 'car-front-wing',
    label: 'Asa dianteira',
    description: 'Plano principal e flap superior da asa dianteira.',
    surface: 'Plano principal + flap',
    category: 'PRINCIPAL',
    positions: {
      'side-right': { xPct: 94, yPct: 70 },
      'side-left': { xPct: 6, yPct: 70 },
      top: { xPct: 88, yPct: 50 },
    },
  },
  {
    id: 'car-nose',
    label: 'Bico',
    description: 'Seção central do bico dianteiro.',
    surface: 'Capô do bico',
    category: 'SECONDARY',
    positions: {
      'side-right': { xPct: 84, yPct: 52 },
      'side-left': { xPct: 16, yPct: 52 },
      top: { xPct: 72, yPct: 50 },
    },
  },
  {
    id: 'car-sidepod-right',
    label: 'Sidepod direito',
    description: 'Superfície lateral do sidepod direito.',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    positions: {
      'side-right': { xPct: 46, yPct: 58 },
      top: { xPct: 52, yPct: 58 },
    },
  },
  {
    id: 'car-sidepod-left',
    label: 'Sidepod esquerdo',
    description: 'Superfície lateral do sidepod esquerdo.',
    surface: 'Flanco do sidepod',
    category: 'PRINCIPAL',
    positions: {
      'side-left': { xPct: 46, yPct: 58 },
      top: { xPct: 60, yPct: 58 },
    },
  },
  {
    id: 'car-engine-cover',
    label: 'Cobertura do motor',
    description: 'Cresta central e aleta da cobertura do motor.',
    surface: 'Cresta + aleta',
    category: 'SECONDARY',
    positions: {
      'side-right': { xPct: 30, yPct: 28 },
      'side-left': { xPct: 70, yPct: 28 },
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
      'side-right': { xPct: 8, yPct: 22 },
      'side-left': { xPct: 92, yPct: 22 },
      top: { xPct: 8, yPct: 50 },
      rear: { xPct: 50, yPct: 26 },
    },
  },
  {
    id: 'car-diffuser',
    label: 'Difusor',
    description: 'Difusor traseiro e light box central.',
    surface: 'Difusor + light box',
    category: 'SECONDARY',
    positions: {
      rear: { xPct: 50, yPct: 72 },
    },
  },
  {
    id: 'car-halo-mirror',
    label: 'Halo e espelhos',
    description: 'Envolvedor do halo e carcaça dos espelhos.',
    surface: 'Halo + espelhos',
    category: 'SUPPORT',
    positions: {
      'side-right': { xPct: 67, yPct: 33 },
      'side-left': { xPct: 33, yPct: 33 },
    },
  },
]

/*
 * PILOTO — prancha Piloto.jpg (4 fatias de 640×720). Os pontos são
 * posicionados DENTRO de cada fatia (contêiner do recorte), então as
 * porcentagens são relativas à vista individual: peito/ombros no topo
 * (y 18–30%), mangas nas laterais (x 18/82%), costados (x 45/55%),
 * coxas (y 62%), costas na vista traseira. Estimativas — conferir na
 * prévia.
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
  paymentFrequency?: PaymentFrequency
  /** Janela de vigência por etapas (quando o contrato define). */
  startRound?: number | null
  endRound?: number | null
}

/**
 * Anualização local: mesma conta de annualizeContract (financesFormat) —
 * frequência e janela de vigência — sem exigir o registro completo de
 * SponsorContract (a aba Identidade recebe só o resumo dos ativos).
 */
function annualizeActiveContract(c: ActiveContractInfo, totalRounds: number | null): number | null {
  const fixed = Number(c.fixedPaymentUsd || 0)
  switch (c.paymentFrequency) {
    case 'PER_RACE': {
      let races: number | null = null
      if (c.startRound && c.endRound) races = c.endRound - c.startRound + 1
      else if (totalRounds && totalRounds > 0) races = totalRounds
      return races == null ? null : fixed * races
    }
    case 'MONTHLY':
      return fixed * 12
    case 'PER_SEASON':
      return fixed
    default:
      return null
  }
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

  const sponsors: CommercialIdentitySponsor[] = ordered.map((c) => ({
    id: c.id,
    name: c.sponsorName,
    kind: c.type === 'MAIN' ? 'main' : 'secondary',
    annualValue: annualizeActiveContract(c, totalRounds),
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
