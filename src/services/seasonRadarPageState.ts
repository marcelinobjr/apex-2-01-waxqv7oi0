/**
 * APEX-SEASON-RADAR-01 — FASE FA: máquina de estado da página (PURO, offline).
 *
 * A página /radar-temporada consulta o PocketBase (somente leitura) via
 * seasonRadarRealDataService. Os ESTADOS visuais, porém, são derivados aqui —
 * módulo puro, sem import de pb/client — para que a suíte isolada
 * (isolatedSeasonRadarTests.ts) possa provar a transição de cada estado em
 * memória, sem tocar a carreira real.
 *
 * Estados distintos e separados (decisão do usuário, Fase FA):
 *   LOADING    — consulta em andamento
 *   LOGIN      — sem sessão válida (RadarLoginRequiredError)
 *   NO_DATA    — logado, mas sem carreira/temporada/eventos (RadarNoCareerError
 *                ou temporada sem nenhuma rodada oficial pontuável)
 *   ERROR      — falha de consulta (rede/429/500) — a página oferece RETRY
 *   FIXTURE    — fallback claramente marcado (badge "DADOS DE TESTE")
 *   READY_REAL — dados reais da carreira (temporada real no rótulo)
 *
 * FASE C: READY_REAL transporta também `hasFrozenProjections` do serviço
 * (seasonRadarRealDataService) — a flag que indica se a projeção congelada de
 * pré-temporada existe e controla o banner/exibição da Fase C na página.
 *
 * NÃO AVALIÁVEL (dados insuficientes para o semáforo) NÃO é um estado de página:
 * é a condição dos SEMÁFOROS dentro do RadarSeasonView (CINZA, note
 * "nenhuma rodada oficial pontuável") — o contrato RadarSeasonView não muda.
 */

import type { RadarSeasonView } from './seasonRadarProjection'
import {
  RadarLoginRequiredError,
  RadarNoCareerError,
  type RadarDataMode,
  type RealRadarLoadResult,
} from './seasonRadarRealDataService'

export type RadarPageStatus =
  | 'LOADING'
  | 'LOGIN_REQUIRED'
  | 'NO_DATA'
  | 'QUERY_ERROR'
  | 'READY_REAL'
  | 'FIXTURE_FALLBACK'

export interface RadarPageState {
  status: RadarPageStatus
  /** Preenchido em READY_REAL e FIXTURE_FALLBACK (contrato RadarSeasonView intacto). */
  view: RadarSeasonView | null
  /** Rótulo do topo. Em READY_REAL: temporada real; em FIXTURE_FALLBACK: "DADOS DE TESTE". */
  dataMode: RadarDataMode | null
  seasonYear: number | null
  careerName: string | null
  officialRoundsScored: number | null
  /**
   * FASE C: true quando o serviço calculou a projeção congelada de
   * pré-temporada (snapshot da Fase C). Controla a exibição do banner e o
   * "—" nos lugares sem snapshot.
   */
  hasFrozenProjections: boolean
  /** Mensagem técnica curta do erro de consulta (QUERY_ERROR) ou de NO_DATA. */
  message: string | null
}

export const RADAR_PAGE_INITIAL_STATE: RadarPageState = {
  status: 'LOADING',
  view: null,
  dataMode: null,
  seasonYear: null,
  careerName: null,
  officialRoundsScored: null,
  hasFrozenProjections: false,
  message: null,
}

/** Mensagens de estado (uma por estado, sem ambiguidade). */
export const RADAR_PAGE_STATE_TEXT = {
  LOADING: 'Carregando os dados reais da sua carreira…',
  LOGIN_REQUIRED: 'Faça login com a sua conta para ver o Radar da Temporada da sua carreira.',
  NO_DATA:
    'Nenhuma temporada com eventos oficiais pontuáveis foi encontrada na sua carreira — o Radar fica NÃO AVALIÁVEL até a primeira rodada oficial.',
  QUERY_ERROR: 'Falha ao consultar os dados da carreira (somente leitura). Tente novamente.',
} as const

/**
 * Deriva o estado da página a partir do resultado (ou erro) da consulta.
 * `viewOrNull` = RadarSeasonView|null vindo do resultado real.
 */
export function deriveRadarPageStateFromLoad(result: RealRadarLoadResult | null): RadarPageState {
  if (!result) return RADAR_PAGE_INITIAL_STATE
  return {
    status: 'READY_REAL',
    view: result.view,
    dataMode: 'REAL',
    seasonYear: result.seasonYear,
    careerName: result.careerName,
    officialRoundsScored: result.officialRoundsScored,
    hasFrozenProjections: result.hasFrozenProjections === true,
    message: null,
  }
}

/**
 * Deriva o estado da página a partir de um ERRO da consulta.
 * RadarLoginRequiredError ⇒ LOGIN_REQUIRED; RadarNoCareerError ⇒ NO_DATA;
 * qualquer outro ⇒ QUERY_ERROR (retornável com retry).
 */
export function deriveRadarPageStateFromError(err: unknown): RadarPageState {
  if (err instanceof RadarLoginRequiredError) {
    return { ...RADAR_PAGE_INITIAL_STATE, status: 'LOGIN_REQUIRED', message: err.message }
  }
  if (err instanceof RadarNoCareerError) {
    return { ...RADAR_PAGE_INITIAL_STATE, status: 'NO_DATA', message: err.message }
  }
  const msg = err instanceof Error ? err.message : String(err)
  return { ...RADAR_PAGE_INITIAL_STATE, status: 'QUERY_ERROR', message: msg }
}

/**
 * Estado do fallback de fixture (nunca automático/silencioso: só quando a
 * página decide explicitamente usar a fixture 2028 — p.ex. botão "ver com
 * dados de teste"). dataMode FIXTURE ⇒ badge "DADOS DE TESTE".
 */
export function deriveRadarPageStateFixture(view: RadarSeasonView): RadarPageState {
  return {
    status: 'FIXTURE_FALLBACK',
    view,
    dataMode: 'FIXTURE',
    seasonYear: view.meta.seasonYear,
    careerName: null,
    officialRoundsScored: view.meta.officialRoundsScored,
    // Fixture 2028 nunca é projeção congelada de dados reais.
    hasFrozenProjections: false,
    message: null,
  }
}

/**
 * Semáforo "NÃO AVALIÁVEL": true quando a view tem rodadas oficiais pontuáveis
 * (READY real carregado) mas os semáforos individuais vieram CINZA por falta de
 * base de expectativa — condição de dados insuficientes, não estado de página.
 */
export function isRadarViewNotAssessable(view: RadarSeasonView): boolean {
  return view.meta.officialRoundsScored <= 0
}
