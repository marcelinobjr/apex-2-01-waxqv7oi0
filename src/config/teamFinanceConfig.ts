/**
 * src/config/teamFinanceConfig.ts
 *
 * TEAM-CASH-BY-SIZE-01 (28/12/2026) — O CAIXA INICIAL PASSA A SEGUIR O TAMANHO DA EQUIPE.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "acho que o caixa esta desproporcional, as equipes nao terão dinheiro para
 *    terminar a temporada. temos que fortalecer o caixa das equipes no início do
 *    jogo, tipo 300M para a maior equipe e 145M para a menor, distribuímos
 *    conforme o tamanho. e ai vemos como fica o caixa e implementamos a sua
 *    proposta."
 * e depois: "podemos fazer para todas as equipes, vamos interpolar".
 *
 * O DEFEITO MEDIDO
 * ----------------
 * `career.ts` dizia, em comentário, "equipes de ponta começam com caixa maior,
 * equipes menores com orçamento desafiador" — e a linha abaixo era
 *
 *     const initialCash = isEmpresario ? 45_000_000 : 35_000_000
 *
 * Ou seja: o caixa dependia do ARQUÉTIPO DO MANAGER, nunca da equipe. Mercedes e
 * Copersucar começavam com os mesmos 35 milhões. O comentário prometia uma coisa
 * e o código fazia outra.
 *
 * O MODELO
 * --------
 * O "tamanho" de uma equipe não é um número digitado à mão: sai do próprio
 * catálogo do jogo. `teams[].carBaseline` traz as oito competências do carro
 * (aero, eficiência, grip mecânico, chassi, frenagem, preservação de pneu,
 * gestão térmica, confiabilidade), cada uma numa escala 0–100. A média das oito
 * é a força da equipe — e é ela que ordena o caixa.
 *
 * Da mais forte para a mais fraca, o caixa é interpolado linearmente entre o teto
 * e o piso. Resultado com o catálogo atual (33 equipes):
 *
 *     McLaren     (91,25) -> 300M        Haas       (73,50) -> 200M
 *     Mercedes    (91,12) -> 299M        Cadillac   (73,88) -> 202M
 *     Ferrari     (88,62) -> 285M        Jordan     (69,62) -> 178M
 *     Aston Martin(83,00) -> 254M        Copersucar (63,75) -> 145M
 *
 * A interpolação — em vez de escalões fixos — preserva os vãos reais do grid: as
 * quatro primeiras ficam separadas por 4–7M, enquanto o pelotão de trás se
 * comprime. Um escalão fecharia esse vão e daria o mesmo dinheiro a carros que
 * não valem o mesmo.
 *
 * POR QUE 300M / 145M
 * -------------------
 * Medido nos recibos reais de uma carreira (R1–R7), separando o que é por corrida
 * do que é por mês:
 *
 *   despesa por temporada (24 GPs): 73,0M
 *     logística de corrida 750k x 24 · operações 2,5M x 10 meses
 *     manutenção de fábrica 1,5M x 10 · P&D 1,5M x 10
 *   receita por temporada:          43,0M
 *     patrocínio 1,5M x 24 · merchandising + hospitality por GP · licensing mensal
 *   resultado recorrente:          -30,0M
 *
 * Somando a manutenção (revisar o conjunto de freios leva o freio de 100% a 40%
 * em ~6,7 GPs, o que dá ~3,6 revisões por temporada), a temporada consome entre
 * 30M e 60M de caixa. O piso de 145M cobre isso com folga de várias temporadas —
 * que é exatamente o que permite a equipe pequena errar uma vez sem quebrar.
 *
 * Isto NÃO é dinheiro mágico: é o capital inicial de uma organização. A regra de
 * caixa protegido (INV-05) continua valendo em todas as despesas seguintes.
 */

import type { Team } from '@/data/game'

/** As oito competências do carro, na mesma ordem do catálogo. */
const CHAVES_CARRO = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
  'tyrePreservation',
  'thermalManagement',
  'chassisReliability',
] as const

/** Força canônica de uma equipe: média das oito competências do carro. */
export function teamStrengthScore(carBaseline: Team['carBaseline'] | undefined): number {
  if (!carBaseline) return 0
  const valores = CHAVES_CARRO.map((k) => Number(carBaseline[k])).filter((v) => Number.isFinite(v))
  if (valores.length === 0) return 0
  return valores.reduce((acc, v) => acc + v, 0) / valores.length
}

export interface TeamCashConfig {
  /** Caixa da equipe mais forte do catálogo. */
  topTeamCashUsd: number
  /** Caixa da equipe mais fraca do catálogo. */
  bottomTeamCashUsd: number
  /** Incremento do arredondamento (1M deixa o número legível na tela). */
  roundingStepUsd: number
}

export const TEAM_CASH_CONFIG: TeamCashConfig = {
  topTeamCashUsd: 300_000_000,
  bottomTeamCashUsd: 145_000_000,
  roundingStepUsd: 1_000_000,
}

function arredondar(valorUsd: number, passo: number): number {
  const p = passo > 0 ? passo : 1
  return Math.round(valorUsd / p) * p
}

/**
 * Tabela de referência do catálogo: força mínima e máxima.
 *
 * Calculada a partir de TODAS as equipes do catálogo (as 33), não do grid da
 * carreira. É o que garante que a McLaren receba 300M tanto numa carreira de 11
 * equipes quanto numa de 33 — o topo do catálogo é o mesmo.
 */
export function strengthBounds(catalogo: Team[]): { menor: number; maior: number } {
  const forcas = catalogo.map((t) => teamStrengthScore(t.carBaseline)).filter((v) => v > 0)
  if (forcas.length === 0) return { menor: 0, maior: 0 }
  return { menor: Math.min(...forcas), maior: Math.max(...forcas) }
}

/**
 * Converte uma força em caixa, interpolando entre o piso e o teto.
 *
 * `bounds` vem de `strengthBounds(catalogo)` — passado explicitamente para que a
 * função seja pura e testável.
 */
export function cashFromStrength(
  forca: number,
  bounds: { menor: number; maior: number },
  config: TeamCashConfig = TEAM_CASH_CONFIG,
): number {
  const amplitude = bounds.maior - bounds.menor
  const segura = Number.isFinite(forca) ? forca : bounds.menor
  // Sem amplitude no catálogo não há hierarquia a preservar: fica no piso, em vez
  // de dividir por zero e inventar um valor.
  const fracao = amplitude > 0 ? Math.max(0, Math.min(1, (segura - bounds.menor) / amplitude)) : 0
  const bruto =
    config.bottomTeamCashUsd + fracao * (config.topTeamCashUsd - config.bottomTeamCashUsd)
  return arredondar(bruto, config.roundingStepUsd)
}

/**
 * Mapa `teamId -> caixa inicial` para um catálogo inteiro.
 *
 * Determinístico: mesma força, mesmo caixa, em qualquer carreira. Não depende de
 * ordem de criação, sorteio ou seed.
 */
export function buildTeamCashMap(
  catalogo: Team[],
  config: TeamCashConfig = TEAM_CASH_CONFIG,
): Record<string, number> {
  const bounds = strengthBounds(catalogo)
  const mapa: Record<string, number> = {}
  for (const t of catalogo) {
    mapa[t.id] = cashFromStrength(teamStrengthScore(t.carBaseline), bounds, config)
  }
  return mapa
}

/**
 * Caixa de uma equipe do grid, a partir do registro congelado da carreira.
 *
 * O snapshot congelado (`teams_config_frozen`) não carrega o `carBaseline`, então
 * a força vem do catálogo pelo id. Se o id não estiver no catálogo, a equipe fica
 * no piso — nunca em zero, porque zero de caixa impede a equipe de correr.
 */
export function initialCashForTeam(
  teamId: string,
  catalogo: Team[],
  config: TeamCashConfig = TEAM_CASH_CONFIG,
): number {
  const equipe = catalogo.find((t) => t.id === teamId)
  if (!equipe) return config.bottomTeamCashUsd
  return buildTeamCashMap(catalogo, config)[teamId] ?? config.bottomTeamCashUsd
}

/**
 * Caixa inicial de todas as equipes do grid de uma carreira.
 * Usado para semear as carteiras na criação e para conferir a distribuição.
 */
export function buildCareerTeamCashMap(
  teamIds: string[],
  catalogo: Team[],
  config: TeamCashConfig = TEAM_CASH_CONFIG,
): Record<string, number> {
  const mapa: Record<string, number> = {}
  const catalogoMapa = buildTeamCashMap(catalogo, config)
  for (const id of teamIds) {
    mapa[id] = catalogoMapa[id] ?? config.bottomTeamCashUsd
  }
  return mapa
}
