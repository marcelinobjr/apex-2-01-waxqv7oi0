/**
 * APEX GP MANAGER 2.0 — ROOKIE-GEN-01A
 * Tipos canônicos para candidatos a pilotos gerados procedurais.
 *
 * Princípios:
 * - 100% compatível com a interface `Driver` de src/data/game.ts
 * - Identidade permanente com namespace exclusivo (ex: `gen_<careerSeed>_<season>_<index>`)
 * - Metadados de rastreabilidade (careerSeed, seasonYear, generationAlgorithmVersion, etc.)
 * - Atributos esportivos compatíveis com o modelo canônico de 17 atributos dos 188 pilotos
 * - potentialMax e developmentRate ocultos da UI direta, acessíveis a serviços
 */

import type { Driver, DriverAttributes } from '@/data/game'

export type RookieArchetypeTier =
  | 'GENERATIONAL_TALENT' // Raro prodígio (~3-5%): overall inicial 70-76, potential 92-98, dev 88-96
  | 'HIGH_POTENTIAL' // Jovem muito promissor (~20-25%): overall 62-70, potential 84-91, dev 78-88
  | 'SOLID_PROSPECT' // Mediano / regular (~50-55%): overall 54-63, potential 74-83, dev 65-78
  | 'LIMITED_CEILING' // Teto limitado (~15-20%): overall 48-56, potential 64-73, dev 45-65

export interface AnnualRookieBatchRecord {
  careerId: string
  targetSeasonYear: number
  algorithmVersion: string
  requestedCount: number
  generatedDriverIds: string[]
  completedAt: string
  status: 'COMPLETED' | 'IN_PROGRESS'
}

export interface InitialRookieV0BatchRecord {
  careerId: string
  operationId: string
  algorithmVersion: string
  requestedCount: 6
  generatedDriverIds: string[]
  completedAt?: string
  status: 'COMPLETED' | 'IN_PROGRESS'
}

export interface GeneratedDriverCandidate extends Driver {
  /** Flag indicando origem procedural */
  isProceduralRookie: true
  /** Versão do algoritmo que gerou o piloto */
  generationAlgorithmVersion: string
  /** Semente da carreira utilizada na geração */
  careerSeed: string
  /** Ano da temporada de entrada/geração */
  generationSeasonYear: number
  /** Índice posicional na classe de novatos do ano */
  classIndex: number
  /** Arquétipo do perfil de talento */
  archetypeTier: RookieArchetypeTier
  /** Código do asset de retrato atribuído do pool de 67 (ex: 'DRV_0195') */
  portraitCode: string
  /** ID do asset correspondente (ex: 'AST-DRV-0195') */
  portraitAssetId: string
  /** Data exata de nascimento no formato ISO (YYYY-MM-DD) */
  dataNascimento: string
  /** Idade calculada na data de referência da temporada de geração */
  ageAtGeneration: number
  /** Estado inicial de mercado: sempre agente livre e sem contrato */
  initialMarketStatus: 'FREE_AGENT'
  /**
   * ROOKIE-PORTRAITS-01: Gênero explicitamente registrado de forma estável.
   * Não inferido por nome visual; atribuído deterministicamente na geração
   * e persistido no save da carreira. Compatível com o catálogo (171 M / 17 F).
   */
  genero: 'Masculino' | 'Feminino'
  /** Indica se o piloto utilizou retrato fallback (DRV_0256 ou DRV_0257) por esgotamento do pool */
  isFallbackPortrait?: boolean
}

export interface RookieClassGenerationParams {
  /** Semente única da carreira */
  careerSeed: string
  /** Ano da temporada (ex: 2026, 2027) */
  seasonYear: number
  /** Quantidade solicitada de novatos (padrão: 10 a 22) */
  requestedCount: number
  /** Versão opcional do algoritmo (padrão: ROOKIE_GEN_ALGORITHM_VERSION) */
  generationVersion?: string
  /** Data de referência para cálculo da idade (padrão: `${seasonYear}-01-01`) */
  referenceDate?: string
  /** Lista opcional de códigos de retrato (DRV_XXXX) já em uso por pilotos ativos no save */
  usedPortraitCodes?: string[] | Set<string>
  /**
   * ROOKIE-SEED-COLLISION-01: distingue uma chamada da outra.
   *
   * Sem salt, a semente é só `careerSeed + season + versão`. Quem preenche grid chama
   * `generateClass({requestedCount: 1})` várias vezes com o MESMO careerSeed, e portanto
   * recebia sempre o mesmo piloto (mesmo nome, mesmos atributos, mesmo id) — foi assim que
   * o grid do F3 ficou com 9 cópias idênticas. Quem quer novatos distintos passa um salt
   * (por exemplo, a posição na fila).
   */
  seedSalt?: string
}

export interface RookieClassGenerationResult {
  version: string
  careerSeed: string
  seasonYear: number
  generatedCount: number
  candidates: GeneratedDriverCandidate[]
  archetypeDistribution: Record<RookieArchetypeTier, number>
  averageOverall: number
  averagePotential: number
  generatedAt: string
}
