// src/services/powerUnitResolver.ts
// APEX 2.01 — MISSÃO 6 / M8: RESOLVEDOR DA PU NO LADO DO JOGO.
//
// O QUE RESOLVE: até esta rodada, o desenvolvimento de PU existia em banco mas
// o motor esportivo continuava lendo `engines[].potencia` do catálogo global.
// Sem consumidor, a tecnologia contratada não tinha consequência na pista.
//
// Este serviço consulta `/rd/v2/pu-config` e devolve, por equipe, a potência e
// confiabilidade NOMINAIS da especificação contratada. `buildCompetitorsList`
// aplica esses valores em `catalogEnginePower` / `catalogEngineReliability`, e
// o efeito da condição física da unidade continua sendo aplicado por cima,
// como já era homologado.
//
// REGRA DE SEGURANÇA: se a rota falhar, devolver `null` — o motor cai no
// catálogo global, exatamente o comportamento legado. Nunca inventa valor.

import pb from '../lib/pocketbase/client'

export interface PowerUnitForTeam {
  power: number
  reliability: number
  version: string
  version_number: number
  manufacturer_key: string
  specification_id: string
  supply_type: string
}

export type PowerUnitMap = Record<string, PowerUnitForTeam>

/**
 * Consulta a PU contratada por equipe para a temporada.
 * Devolve `null` quando o gate está desligado ou a consulta falha — e o motor
 * mantém o catálogo global.
 */
export async function resolvePowerUnits(
  careerId: string,
  seasonYear?: number,
): Promise<PowerUnitMap | null> {
  if (!careerId) return null
  try {
    const baseUrl = pb.baseUrl.replace(/\/$/, '')
    const token = pb.authStore.token
    const q = new URLSearchParams({ career_id: careerId })
    if (seasonYear && Number.isFinite(seasonYear)) q.set('season_year', String(seasonYear))
    const res = await fetch(`${baseUrl}/backend/v1/rd/v2/pu-config?${q.toString()}`, {
      headers: token ? { Authorization: token } : {},
    })
    if (!res.ok) return null
    const dados = (await res.json()) as {
      ok?: boolean
      disabled?: boolean
      by_team?: PowerUnitMap
    }
    if (!dados || dados.disabled === true || !dados.by_team) return null
    const map: PowerUnitMap = {}
    let algum = false
    for (const teamId of Object.keys(dados.by_team)) {
      const v = dados.by_team[teamId]
      if (!v || !Number.isFinite(Number(v.power))) continue
      map[teamId] = {
        power: Number(v.power),
        reliability: Number(v.reliability),
        version: String(v.version || ''),
        version_number: Number(v.version_number || 0),
        manufacturer_key: String(v.manufacturer_key || ''),
        specification_id: String(v.specification_id || ''),
        supply_type: String(v.supply_type || 'CUSTOMER'),
      }
      algum = true
    }
    return algum ? map : null
  } catch {
    return null
  }
}

/**
 * Converte o mapa para o formato que `buildCompetitorsList` consome.
 * Separado para deixar explícito que o motor só precisa de power/reliability.
 */
export function toEngineOverride(
  mapa: PowerUnitMap | null,
): Record<string, { power: number; reliability: number }> | null {
  if (!mapa) return null
  const out: Record<string, { power: number; reliability: number }> = {}
  for (const teamId of Object.keys(mapa)) {
    out[teamId] = { power: mapa[teamId].power, reliability: mapa[teamId].reliability }
  }
  return Object.keys(out).length > 0 ? out : null
}
