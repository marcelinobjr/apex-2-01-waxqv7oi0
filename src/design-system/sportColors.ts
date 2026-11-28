/**
 * sportColors.ts — Cores esportivas do APEX GP Manager 2.0.
 *
 * APEX-REDESIGN-00, Etapa B (decisão registrada na auditoria da Etapa A):
 * as cores de EQUIPES, PNEUS, BANDEIRAS, SETORES e ESTADOS DE CORRIDA ficam
 * FORA da paleta geral do Design System (--ds-*). Elas são identidade
 * esportiva, não identidade de produto — e são consolidadas AQUI, com valores
 * IDÊNTICOS aos que já renderizam hoje (nenhum componente mudou nesta etapa).
 *
 * Esta centralização é uma FONTE DE REFERÊNCIA para as próximas etapas (C–F):
 * quando uma tela for reformulada, os literais espalhados serão substituídos
 * por importações daqui. NADA foi religado nesta etapa (zero risco visual).
 *
 * Diretriz APEX-ASSET-CANON-01: estes valores são o retrato do código hoje;
 * a identidade gráfica oficial (logos, emblemas, carros) vem do repositório
 * https://github.com/marcelinobjr/apex-gp-manager-2-0-skuogw348 — nunca de
 * imagens de IA, PPTs ou fontes externas.
 */

// ===== 1. Pneus — compostos =====

/** Cores sólidas de barra/canvas (idênticas a COMPOUND_BAR_COLOR de
 * src/components/RaceStrategyConfigurator.tsx). */
export const TYRE_HEX: Record<TyreCompound, string> = {
  SOFT: '#ef4444',
  MEDIUM: '#facc15',
  HARD: '#f4f4f5',
  INTERMEDIATE: '#22c55e',
  WET: '#3b82f6',
}

/** Badges em classes Tailwind (idênticas a COMPOUND_ACCENT do mesmo arquivo). */
export const TYRE_BADGE_CLASS: Record<TyreCompound, string> = {
  SOFT: 'text-red-400 border-red-500/50 bg-red-500/10',
  MEDIUM: 'text-amber-400 border-amber-500/50 bg-amber-500/10',
  HARD: 'text-zinc-200 border-zinc-400/50 bg-zinc-400/10',
  INTERMEDIATE: 'text-emerald-400 border-emerald-500/50 bg-emerald-500/10',
  WET: 'text-blue-400 border-blue-500/50 bg-blue-500/10',
}

/** Barras de estratégia em classes Tailwind (idênticas a COMPOUND_BAR_COLOR de
 * src/services/strategyEditorService.ts). */
export const TYRE_BAR_CLASS: Record<TyreCompound, string> = {
  SOFT: 'bg-red-500',
  MEDIUM: 'bg-yellow-400',
  HARD: 'bg-slate-400',
  INTERMEDIATE: 'bg-emerald-500',
  WET: 'bg-blue-600',
}

/** Badges do grid de corrida (idênticas a getCompoundBadgeData de
 * src/components/weekend/RaceGridView.tsx). */
export const TYRE_GRID_BADGE_CLASS: Record<TyreCompound, string> = {
  SOFT: 'bg-red-500/20 text-red-300 border-red-500/50',
  MEDIUM: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
  HARD: 'bg-slate-200/20 text-slate-100 border-slate-300/50',
  INTERMEDIATE: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
  WET: 'bg-blue-500/20 text-blue-300 border-blue-500/50',
}

export const TYRE_SHORT: Record<TyreCompound, string> = {
  SOFT: 'S',
  MEDIUM: 'M',
  HARD: 'H',
  INTERMEDIATE: 'I',
  WET: 'W',
}

export const TYRE_LABEL: Record<TyreCompound, string> = {
  SOFT: 'Macio',
  MEDIUM: 'Médio',
  HARD: 'Duro',
  INTERMEDIATE: 'Intermediário',
  WET: 'Chuva',
}

// ===== 2. Bandeiras e estados de corrida =====

/** Valores idênticos aos strokes/fills do SVG em
 * src/components/CircuitLiveMap.tsx (linha de trâmite). */
export const RACE_STATE_HEX = {
  redFlag: '#dc2626',
  safetyCar: '#f97316',
  vsc: '#eab308',
  yellowFlag: '#eab308',
  green: '#0284c7',
  pitLane: '#10b981',
} as const

/** Semáforo do Radar de Temporada (idênticas a LIGHT_STYLES de
 * src/pages/SeasonRadarPage.tsx). */
export const RADAR_LIGHT_CLASS: Record<RadarLight, string> = {
  VERDE: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40',
  AMARELO: 'bg-amber-500/15 text-amber-400 border-amber-500/40',
  VERMELHO: 'bg-red-500/15 text-red-400 border-red-500/40',
  CINZA: 'bg-zinc-500/15 text-zinc-400 border-zinc-500/40',
}

// ===== 3. Equipes =====

/** Equipes da grade principal — os hex de cor primária vivem em
 * `TEAM_TEMPLATES` (src/data/game.ts, campo primaryHex) e são a fonte dos
 * dados de corrida (teamColor). Este módulo NÃO duplica o catálogo: apenas
 * registra os FALLBACKS usados quando um item da grade vem sem cor, para que
 * a migração das próximas etapas encontre todos os literais num só lugar. */
export const TEAM_COLOR_FALLBACK_HEX = {
  defaultEngine: '#3b82f6', // src/services/raceEngine.ts:406
  defaultGrid: '#4f46e5', // raceEngine.ts / raceInteractiveEngine.ts
  defaultMap: '#6366f1', // src/components/CircuitLiveMap.tsx:246
} as const

export type TyreCompound = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'
export type RadarLight = 'VERDE' | 'AMARELO' | 'VERMELHO' | 'CINZA'
