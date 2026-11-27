/**
 * src/config/feederSeriesConfig.ts
 * APEX GP Manager 2.0 — CATEGORIAS-BASE-01
 * Configuração canônica das Categorias de Base (Feeder Series: F3 e F2).
 * Sem números mágicos espalhados.
 */

export type FeederTier = 'F3' | 'F2'
export type FeederDriverStatus = 'NONE' | 'F3' | 'F2' | 'GRADUATED'

export interface FeederSeriesTierConfig {
  tier: FeederTier
  name: string
  gridSize: number
  roundsCount: number
  f1RoundsSchedule: number[] // Rodadas da F1 em que esta categoria corre (ex: F3 = 10 etapas, F2 = 12 etapas)
  ageRange: {
    min: number
    max: number
  }
  pointsTable: number[] // Pontuação por posição [P1, P2, P3, ...]
  targetOvrRange: {
    min: number
    max: number
  }
  maxSeasonsInTier: number // Número máximo de anos antes de estagnação/saída forçada
  promotionQuota: number // Quantidade máxima de pilotos a promover ao fim do ano
}

export interface FeederSeriesConfig {
  tiers: {
    F3: FeederSeriesTierConfig
    F2: FeederSeriesTierConfig
  }
  maxAttributeCap: number
  pointsSystem: {
    winBonus: number
    podiumBonus: number
  }
  development: {
    baseGain: number
    potentialMultiplier: number
    ageFactorDiscount: number // penalidade para pilotos mais velhos
    diminishingReturnsThreshold: number
    diminishingReturnsFactor: number
  }
  promotionCriteria: {
    minStandingForPromotion: number
    minOvrForF2: number
    minOvrForGraduation: number
  }
}

export const FEEDER_SERIES_CONFIG: FeederSeriesConfig = {
  tiers: {
    F3: {
      tier: 'F3',
      name: 'Fórmula 3 Internacional',
      gridSize: 20,
      roundsCount: 10,
      // Distribuído pelas 24 etapas da F1: 10 eventos (ex: R1, R3, R5, R7, R9, R11, R13, R15, R17, R19)
      f1RoundsSchedule: [1, 3, 5, 7, 9, 11, 13, 15, 17, 19],
      ageRange: { min: 16, max: 21 },
      // Tabela canônica de 10 posições pontuadas (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)
      pointsTable: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
      targetOvrRange: { min: 55, max: 70 },
      maxSeasonsInTier: 3,
      promotionQuota: 4,
    },
    F2: {
      tier: 'F2',
      name: 'Fórmula 2 Internacional',
      gridSize: 20,
      roundsCount: 12,
      // Distribuído pelas 24 etapas da F1: 12 eventos (ex: R2, R4, R6, R8, R10, R12, R14, R16, R18, R20, R22, R24)
      f1RoundsSchedule: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24],
      ageRange: { min: 17, max: 24 },
      // Tabela canônica de 10 posições pontuadas (25, 18, 15, 12, 10, 8, 6, 4, 2, 1)
      pointsTable: [25, 18, 15, 12, 10, 8, 6, 4, 2, 1],
      targetOvrRange: { min: 66, max: 80 },
      maxSeasonsInTier: 3,
      promotionQuota: 3,
    },
  },
  maxAttributeCap: 99,
  pointsSystem: {
    winBonus: 0,
    podiumBonus: 0,
  },
  development: {
    baseGain: 1.0,
    potentialMultiplier: 0.05,
    ageFactorDiscount: 0.15,
    diminishingReturnsThreshold: 75,
    diminishingReturnsFactor: 0.4,
  },
  promotionCriteria: {
    minStandingForPromotion: 6,
    minOvrForF2: 63,
    minOvrForGraduation: 72,
  },
}
