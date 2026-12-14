/* ============================================================
   Identidade Comercial — config canônica das áreas de patrocínio
   (Fase A: interface somente — NÃO persiste, NÃO cria receita)
   Fontes de dados: contratos ATIVOS da carreira via snapshot;
   nenhuma área, valor ou patrocinador fixado aqui além de
   geometria/copy de apresentação das áreas de exposição.
   ============================================================ */

/** Categorias de área (cores diferenciadas na UI). */
export const SPONSOR_AREA_CATEGORY_LABELS = {
  PREMIUM: 'Premium',
  PRINCIPAL: 'Principal',
  SECONDARY: 'Secundária',
  SUPPORT: 'Apoio',
} as const

export type SponsorAreaCategory = keyof typeof SPONSOR_AREA_CATEGORY_LABELS

/** Vistas do carro (arquivos reais do repositório aprovado). */
export const CAR_VIEWS = [
  { id: 'side-right', label: 'Lateral direita', file: 'F1-LD.jpg' },
  { id: 'side-left', label: 'Lateral esquerda', file: 'F1-LE.jpg' },
  { id: 'top', label: 'Superior', file: 'F1-Sup.jpg' },
  { id: 'rear', label: 'Traseira', file: 'F1-Tras.jpg' },
] as const

export type CarViewId = (typeof CAR_VIEWS)[number]['id']

/** Vistas do piloto (recortes do Piloto.jpg — 4 vistas lado a lado). */
export const DRIVER_VIEWS = [
  { id: 'front', label: 'Frontal', cropPct: { x: 0, w: 25 } },
  { id: 'side-right', label: 'Lateral direita', cropPct: { x: 25, w: 25 } },
  { id: 'side-left', label: 'Lateral esquerda', cropPct: { x: 50, w: 25 } },
  { id: 'rear', label: 'Traseira', cropPct: { x: 75, w: 25 } },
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
      'side-right': { xPct: 54, yPct: 58 },
      'side-left': { xPct: 46, yPct: 58 },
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
      'side-right': { xPct: 52, yPct: 32 },
      'side-left': { xPct: 48, yPct: 32 },
      top: { xPct: 50, yPct: 30 },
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
      'side-right': { xPct: 82, yPct: 62 },
      'side-left': { xPct: 18, yPct: 62 },
      top: { xPct: 78, yPct: 50 },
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
      'side-right': { xPct: 22, yPct: 38 },
      'side-left': { xPct: 78, yPct: 38 },
      rear: { xPct: 50, yPct: 30 },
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
      'side-right': { xPct: 68, yPct: 70 },
      'side-left': { xPct: 32, yPct: 70 },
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
      front: { xPct: 50, yPct: 38 },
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
      front: { xPct: 36, yPct: 22 },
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
      front: { xPct: 30, yPct: 52 },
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
      'side-right': { xPct: 50, yPct: 45 },
      'side-left': { xPct: 50, yPct: 45 },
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
      rear: { xPct: 50, yPct: 40 },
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
