/**
 * src/config/commercialRevenueConfig.ts
 *
 * Configuração centralizada da receita comercial diversificada (REC-05).
 * Define faixas anuais, categorias canônicas e distribuição por frequência.
 *
 * Ranges de referência anual combinada por tier:
 * - Top (TOP_TEAM): US$ 12M–18M (baseline: 17,0M)
 * - Mid (MIDFIELD_TEAM): US$ 6M–10M (baseline: 8,0M)
 * - Small (SMALL_TEAM): US$ 3M–6M (baseline: 4,5M)
 * - Crisis/Backmarker (CRISIS_TEAM): US$ 1M–3M (baseline: 1,8M)
 *
 * Categorias canônicas (compatíveis com OtherRevenueCategory):
 * - MERCHANDISING
 * - HOSPITALITY
 * - LICENSING
 * - COMMERCIAL_EVENTS
 * - TECHNICAL_REVENUE
 */

export type CommercialTierId = 'TOP_TEAM' | 'MIDFIELD_TEAM' | 'SMALL_TEAM' | 'CRISIS_TEAM'

export type CommercialRevenueCategory =
  | 'MERCHANDISING'
  | 'HOSPITALITY'
  | 'LICENSING'
  | 'COMMERCIAL_EVENTS'
  | 'TECHNICAL_REVENUE'

export interface CommercialCategoryAllocation {
  category: CommercialRevenueCategory
  label: string
  annualAmountUsd: number
  frequency: 'PER_RACE' | 'MONTHLY' | 'MID_SEASON'
  description: string
}

export interface CommercialTierConfig {
  tierId: CommercialTierId
  label: string
  totalAnnualRange: {
    min: number
    max: number
    baseline: number
  }
  allocations: CommercialCategoryAllocation[]
}

export const COMMERCIAL_REVENUE_CONFIG: Record<CommercialTierId, CommercialTierConfig> = {
  TOP_TEAM: {
    tierId: 'TOP_TEAM',
    label: 'Equipe de Ponta (Top)',
    totalAnnualRange: {
      min: 12_000_000,
      max: 18_000_000,
      baseline: 17_000_000,
    },
    allocations: [
      {
        category: 'MERCHANDISING',
        label: 'Merchandising Oficial Global',
        annualAmountUsd: 8_000_000,
        frequency: 'PER_RACE',
        description: 'Venda de produtos e vestuário oficial nos circuitos e lojas virtuais',
      },
      {
        category: 'HOSPITALITY',
        label: 'Hospitality & Paddock VIP',
        annualAmountUsd: 5_000_000,
        frequency: 'PER_RACE',
        description: 'Acesso VIP corporativo, camarotes e ativações em Grandes Prêmios',
      },
      {
        category: 'LICENSING',
        label: 'Licenciamento de Marca e Jogos',
        annualAmountUsd: 3_000_000,
        frequency: 'MONTHLY',
        description: 'Royalties de imagem da marca, miniaturas, simuladores e vestuário',
      },
      {
        category: 'COMMERCIAL_EVENTS',
        label: 'Eventos Comerciais & Feiras',
        annualAmountUsd: 1_000_000,
        frequency: 'MID_SEASON',
        description: 'Apresentações corporativas, exibições promocionais e conferências técnicas',
      },
    ],
  },
  MIDFIELD_TEAM: {
    tierId: 'MIDFIELD_TEAM',
    label: 'Pelotão Intermediário (Mid)',
    totalAnnualRange: {
      min: 6_000_000,
      max: 10_000_000,
      baseline: 8_000_000,
    },
    allocations: [
      {
        category: 'MERCHANDISING',
        label: 'Merchandising Oficial',
        annualAmountUsd: 3_500_000,
        frequency: 'PER_RACE',
        description: 'Venda de bonés, camisetas e colecionáveis da equipe',
      },
      {
        category: 'HOSPITALITY',
        label: 'Hospitality nos Circuitos',
        annualAmountUsd: 2_500_000,
        frequency: 'PER_RACE',
        description: 'Recepção de parceiros locais e convidados de patrocinadores',
      },
      {
        category: 'LICENSING',
        label: 'Licenciamento de Marca',
        annualAmountUsd: 1_200_000,
        frequency: 'MONTHLY',
        description: 'Contratos regionais de uso de marca e merchandising licenciado',
      },
      {
        category: 'COMMERCIAL_EVENTS',
        label: 'Ativações Promocionais',
        annualAmountUsd: 800_000,
        frequency: 'MID_SEASON',
        description: 'Demonstrações de carro antigo e workshops com patrocinadores',
      },
    ],
  },
  SMALL_TEAM: {
    tierId: 'SMALL_TEAM',
    label: 'Equipe Pequena (Small)',
    totalAnnualRange: {
      min: 3_000_000,
      max: 6_000_000,
      baseline: 4_500_000,
    },
    allocations: [
      {
        category: 'MERCHANDISING',
        label: 'Merchandising Básico',
        annualAmountUsd: 1_800_000,
        frequency: 'PER_RACE',
        description: 'Comércio de vestuário online e estandes nos autódromos',
      },
      {
        category: 'HOSPITALITY',
        label: 'Hospitality Regional',
        annualAmountUsd: 1_400_000,
        frequency: 'PER_RACE',
        description: 'Cotas de hospitalidade em etapas estratégicas',
      },
      {
        category: 'LICENSING',
        label: 'Licenciamento Modesto',
        annualAmountUsd: 800_000,
        frequency: 'MONTHLY',
        description: 'Direitos limitados de imagem e réplicas em miniatura',
      },
      {
        category: 'COMMERCIAL_EVENTS',
        label: 'Eventos de Patrocinadores',
        annualAmountUsd: 500_000,
        frequency: 'MID_SEASON',
        description: 'Participação em feiras automotivas e ativações pontuais',
      },
    ],
  },
  CRISIS_TEAM: {
    tierId: 'CRISIS_TEAM',
    label: 'Fundo de Grid / Crise (Crisis)',
    totalAnnualRange: {
      min: 1_000_000,
      max: 3_000_000,
      baseline: 1_800_000,
    },
    allocations: [
      {
        category: 'MERCHANDISING',
        label: 'Merchandising Essencial',
        annualAmountUsd: 800_000,
        frequency: 'PER_RACE',
        description: 'Venda restrita de produtos da equipe e suporte de fãs',
      },
      {
        category: 'HOSPITALITY',
        label: 'Hospitality Mínimo',
        annualAmountUsd: 500_000,
        frequency: 'PER_RACE',
        description: 'Pacotes básicos de hospitalidade de paddock',
      },
      {
        category: 'LICENSING',
        label: 'Licenciamento Restrito',
        annualAmountUsd: 300_000,
        frequency: 'MONTHLY',
        description: 'Royalties de imagem de arquivo e modelos em escala',
      },
      {
        category: 'COMMERCIAL_EVENTS',
        label: 'Apresentações Pontuais',
        annualAmountUsd: 200_000,
        frequency: 'MID_SEASON',
        description: 'Eventos fechados de relações públicas e captação',
      },
    ],
  },
}

/**
 * Resolução do tier comercial a partir de posição, orçamento ou id
 */
export function resolveCommercialTier(params: {
  teamId?: string
  position?: number
  annualBudget?: number
  profileId?: CommercialTierId
}): CommercialTierId {
  if (params.profileId) return params.profileId

  if (params.position !== undefined && params.position > 0) {
    if (params.position <= 3) return 'TOP_TEAM'
    if (params.position <= 6) return 'MIDFIELD_TEAM'
    if (params.position <= 8) return 'SMALL_TEAM'
    return 'CRISIS_TEAM'
  }

  if (params.annualBudget !== undefined) {
    if (params.annualBudget >= 80_000_000) return 'TOP_TEAM'
    if (params.annualBudget >= 45_000_000) return 'MIDFIELD_TEAM'
    if (params.annualBudget >= 25_000_000) return 'SMALL_TEAM'
    return 'CRISIS_TEAM'
  }

  return 'MIDFIELD_TEAM'
}

/**
 * Retorna a configuração comercial de um tier específico
 */
export function getCommercialTierConfig(tierId: CommercialTierId): CommercialTierConfig {
  return COMMERCIAL_REVENUE_CONFIG[tierId] ?? COMMERCIAL_REVENUE_CONFIG.MIDFIELD_TEAM
}
