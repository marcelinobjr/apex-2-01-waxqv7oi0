// src/services/injuryLineupService.ts
// APEX GP Manager 2.0 — INJURY-LINEUP-01 (14/11/2026)
//
// DECISÃO DO DONO (14/11/2026):
//   "tem que colocar o reserva no caso da IA e no caso do usuário ele escolhe
//    o substituto a um custo se não tiver reserva contratado."
//
// Regras implementadas:
//   IA      -> usa o próprio reserva automaticamente. Sem reserva apto, um
//              piloto da Academia dela assume com penalidade (sem perguntar).
//   JOGADOR -> ESCOLHE o substituto. O reserva contratado é gratuito. Qualquer
//              outro piloto custa: taxa de contratação de emergência, debitada
//              na hora, com recibo. Sem escolha, o titular lesionado NÃO corre
//              (o cockpit fica vazio) — decisão dele, não do sistema.
//
// Onde isto age: `applyInjuryLineupToField()` recebe o array de pilotos que o
// motor de corrida monta (um por cockpit) e troca quem está lesionado. É o
// único ponto de entrada, então vale para corrida ao vivo e headless.

import pb from '@/lib/pocketbase/client'
import { findCanonicalDriver } from '@/data/game'
import { type CareerRecord, type CareerStateRecord } from '@/services/career'
import { isDriverAvailable, getActiveInjury, type InjuryRecord } from '@/services/injuryService'

/** Taxa de contratação de emergência por categoria do substituto. */
export const EMERGENCY_SIGNING_FEE = {
  RESERVE: 0,
  ACADEMY: 150_000,
  FREE_AGENT: 400_000,
} as const

export type SubstituteSource = 'RESERVE' | 'ACADEMY' | 'FREE_AGENT' | 'NONE'

export interface SubstituteOption {
  driverId: string
  driverName: string
  source: SubstituteSource
  /** Custo a debitar agora (0 para o reserva contratado). */
  feeUsd: number
  /** Penalidade de ritmo em segundos por volta. */
  penaltyS: number
  eligible: boolean
  note: string
}

export interface LineupResolution {
  replacedDriverId: string
  substituteDriverId: string | null
  source: SubstituteSource
  feeUsd: number
  penaltyS: number
  note: string
}

/** Interface mínima de um piloto no grid do motor — só o que trocamos. */
export interface EngineDriverEntry {
  driverId: string
  driverName: string
  driverShort: string
  driverNumber?: number
  teamId: string
  teamName: string
  carIndex: number
  isPlayerTeam?: boolean
  [k: string]: unknown
}

/** Um piloto já escalado está lesionado e fora desta etapa? */
export function isEntryUnavailable(
  careerState: CareerStateRecord | null | undefined,
  driverId: string,
  seasonYear: number,
  round: number,
): boolean {
  return !isDriverAvailable(careerState, driverId, seasonYear, round)
}

/**
 * Opções de substituto para um cockpit, na ordem de preferência do jogador.
 * Reserva primeiro e de graça; Academia depois; mercado livre por último.
 */
export function listSubstituteOptions(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  teamId: string
  seasonYear: number
  round: number
  /** Piloto que está deixando o cockpit (não pode ser escolhido de novo). */
  replacedDriverId: string
  /** Quem já está ocupando outro cockpit nesta prova. */
  occupiedDriverIds: string[]
  /** Pilotos livres disponíveis (do mercado). Opcional. */
  freeAgents?: Array<{ driverId: string; driverName: string }> | null
  /**
   * Reserva por equipe, lido de `driver_contracts` (role RESERVE, ACTIVE).
   * OBRIGATÓRIO para as equipes da IA: elas não têm `reserveDriver` no ledger
   * do jogador — o vínculo delas vive na coleção de contratos. Sem este mapa a
   * IA ficaria sem reserva e cairia no cockpit vazio.
   */
  reserveByTeam?: Record<string, string> | null
}): SubstituteOption[] {
  const {
    career,
    careerState,
    teamId,
    seasonYear,
    round,
    replacedDriverId,
    occupiedDriverIds,
    freeAgents,
    reserveByTeam,
  } = params
  const options: SubstituteOption[] = []
  const ledger = (careerState?.contracts_ledger || {}) as Record<string, unknown>
  const taken = new Set(occupiedDriverIds)

  // 1. Reserva contratado da equipe (gratuito)
  const reserveId =
    teamId === career.managed_team_id
      ? String((ledger.reserveDriver as { driverId?: string } | undefined)?.driverId || '')
      : ''
  const academyList = (Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []) as Array<{
    driverId?: string
    id?: string
    teamId?: string
    status?: string
    driverSnapshot?: { nome?: string }
  }>
  const acad = academyList.filter(
    (a) => a.teamId === teamId && (a.status === undefined || a.status === 'ACTIVE'),
  )

  // O reserva pode vir do contrato do time também (equipes da IA).
  // A fonte é o PARÂMETRO `reserveByTeam` (lido de driver_contracts pelo motor):
  // as equipes da IA não têm `reserveDriver` no ledger do jogador. Ler de
  // `ledger.reserveByTeam` deixaria a IA sem reserva e com o cockpit vazio.
  const reserveFromContracts =
    (reserveByTeam as Record<string, string> | null | undefined)?.[teamId] ||
    ((ledger.reserveByTeam as Record<string, string> | undefined)?.[teamId] ?? '')
  const reserveCandidate = reserveId || reserveFromContracts || ''

  if (reserveCandidate && !taken.has(reserveCandidate)) {
    const inj = getActiveInjury(careerState, reserveCandidate)
    const available = isDriverAvailable(careerState, reserveCandidate, seasonYear, round)
    options.push({
      driverId: reserveCandidate,
      driverName: inj?.driverName || reserveCandidate,
      source: 'RESERVE',
      feeUsd: EMERGENCY_SIGNING_FEE.RESERVE,
      penaltyS: 0,
      eligible: available,
      note: available
        ? 'Reserva contratado assume o cockpit. Sem custo.'
        : 'O reserva também está lesionado nesta etapa.',
    })
  }

  // 2. Pilotos da Academia (custo + penalidade)
  for (const a of acad) {
    const id = String(a.driverId || a.id || '')
    if (!id || taken.has(id) || id === replacedDriverId) continue
    const available = isDriverAvailable(careerState, id, seasonYear, round)
    options.push({
      driverId: id,
      driverName: a.driverSnapshot?.nome || id,
      source: 'ACADEMY',
      feeUsd: EMERGENCY_SIGNING_FEE.ACADEMY,
      penaltyS: 0.35,
      eligible: available,
      note: available
        ? 'Piloto da Academia assume com penalidade de ritmo (+0,35s/volta).'
        : 'Piloto da Academia também está lesionado.',
    })
  }

  // 3. Mercado livre (mais caro)
  for (const fa of freeAgents || []) {
    if (!fa?.driverId || taken.has(fa.driverId) || fa.driverId === replacedDriverId) continue
    const available = isDriverAvailable(careerState, fa.driverId, seasonYear, round)
    if (!available) continue
    options.push({
      driverId: fa.driverId,
      driverName: fa.driverName || fa.driverId,
      source: 'FREE_AGENT',
      feeUsd: EMERGENCY_SIGNING_FEE.FREE_AGENT,
      penaltyS: 0.6,
      eligible: true,
      note: 'Contratação de emergência no mercado livre: taxa alta e pior adaptação (+0,6s/volta).',
    })
  }

  return options
}

/**
 * Escolha da IA: reserva apto, senão Academia apta, senão cockpit vazio.
 * Determinístico e sem custo para a IA (o dono pediu: "a IA coloca o reserva").
 */
export function resolveAiSubstitute(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  teamId: string
  seasonYear: number
  round: number
  replacedDriverId: string
  occupiedDriverIds: string[]
  reserveByTeam?: Record<string, string> | null
}): LineupResolution {
  const options = listSubstituteOptions(params)
  const reserve = options.find((o) => o.source === 'RESERVE' && o.eligible)
  if (reserve) {
    return {
      replacedDriverId: params.replacedDriverId,
      substituteDriverId: reserve.driverId,
      source: 'RESERVE',
      feeUsd: 0,
      penaltyS: 0,
      note: 'IA escalou o próprio reserva.',
    }
  }
  const academia = options.find((o) => o.source === 'ACADEMY' && o.eligible)
  if (academia) {
    return {
      replacedDriverId: params.replacedDriverId,
      substituteDriverId: academia.driverId,
      source: 'ACADEMY',
      feeUsd: 0,
      penaltyS: academia.penaltyS,
      note: 'IA sem reserva apto: piloto da Academia assume com penalidade.',
    }
  }
  return {
    replacedDriverId: params.replacedDriverId,
    substituteDriverId: null,
    source: 'NONE',
    feeUsd: 0,
    penaltyS: 0,
    note: 'IA sem substituto apto: equipe corre com um carro nesta etapa.',
  }
}

/**
 * Reconstrói o campo de pilotos do motor trocando quem está lesionado.
 *
 * IA: resolve sozinha. Jogador: usa `playerChoice` (driverId) quando informado;
 * sem escolha, o cockpit fica vazio (não corre). A taxa da escolha é devolvida
 * em `fees` para o chamador debitar com recibo — este serviço NÃO escreve no
 * banco, para poder ser usado no caminho da corrida sem transação implícita.
 */
export function applyInjuryLineupToField(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasonYear: number
  round: number
  field: EngineDriverEntry[]
  /** escolha do jogador por cockpit: { 'PRIMARY_1'|'PRIMARY_2'|driverId: substitutoId } */
  playerChoiceByReplacedDriver?: Record<string, string>
  /** reserva por equipe (de driver_contracts) — necessário para a IA. */
  reserveByTeam?: Record<string, string> | null
}): {
  field: EngineDriverEntry[]
  resolutions: LineupResolution[]
  fees: Array<{ teamId: string; driverId: string; feeUsd: number; replacedDriverId: string }>
} {
  const {
    career,
    careerState,
    seasonYear,
    round,
    field,
    playerChoiceByReplacedDriver,
    reserveByTeam,
  } = params
  const occupied = field.map((d) => d.driverId)
  const out: EngineDriverEntry[] = []
  const resolutions: LineupResolution[] = []
  const fees: Array<{
    teamId: string
    driverId: string
    feeUsd: number
    replacedDriverId: string
  }> = []

  for (const entry of field) {
    const injured = isEntryUnavailable(careerState, entry.driverId, seasonYear, round)
    if (!injured) {
      out.push(entry)
      continue
    }

    const isPlayer = entry.teamId === career.managed_team_id
    const occupiedNow = occupied.filter((id) => id !== entry.driverId)

    let resolution: LineupResolution
    if (isPlayer) {
      const chosen = playerChoiceByReplacedDriver?.[entry.driverId]
      if (chosen) {
        const opts = listSubstituteOptions({
          career,
          careerState,
          teamId: entry.teamId,
          seasonYear,
          round,
          replacedDriverId: entry.driverId,
          occupiedDriverIds: occupiedNow,
          reserveByTeam,
        })
        const opt = opts.find((o) => o.driverId === chosen && o.eligible)
        resolution = opt
          ? {
              replacedDriverId: entry.driverId,
              substituteDriverId: opt.driverId,
              source: opt.source,
              feeUsd: opt.feeUsd,
              penaltyS: opt.penaltyS,
              note: opt.note,
            }
          : {
              replacedDriverId: entry.driverId,
              substituteDriverId: null,
              source: 'NONE',
              feeUsd: 0,
              penaltyS: 0,
              note: 'Escolha inválida ou substituto indisponível: cockpit vazio.',
            }
      } else {
        // Sem escolha do jogador: não inventa. O cockpit fica vazio.
        resolution = {
          replacedDriverId: entry.driverId,
          substituteDriverId: null,
          source: 'NONE',
          feeUsd: 0,
          penaltyS: 0,
          note: 'Titular lesionado e nenhum substituto escolhido: o cockpit não corre.',
        }
      }
    } else {
      resolution = resolveAiSubstitute({
        career,
        careerState,
        teamId: entry.teamId,
        seasonYear,
        round,
        replacedDriverId: entry.driverId,
        occupiedDriverIds: occupiedNow,
        reserveByTeam,
      })
    }

    resolutions.push(resolution)
    if (!resolution.substituteDriverId) continue

    if (resolution.feeUsd > 0) {
      fees.push({
        teamId: entry.teamId,
        driverId: resolution.substituteDriverId,
        feeUsd: resolution.feeUsd,
        replacedDriverId: entry.driverId,
      })
    }

    // O substituto herda o cockpit e o carro.
    //
    // A penalidade tem de entrar no RITMO, não só num campo: o motor calcula
    // volta a partir de `racePace` (rating) e NUNCA lê `substitutePenaltyS`
    // (verificado no bundle: 1 ocorrência, só a escrita). Por isso aplicamos
    // a conversão aqui. Escala adotada: 1 ponto de `racePace` ≈ 0,33s/volta —
    // é aproximação declarada, não medida no motor; por isso o valor original
    // fica em `racePaceBase` para auditoria e para acertar depois.
    const racePaceBase = Number((entry as unknown as { racePace?: number }).racePace) || 78
    const pontosPerdidos = resolution.penaltyS * 3

    // INJURY-LINEUP-07 (15/11/2026) — O NOME DO SUBSTITUTO NÃO PODE SER O ID.
    //
    // DEFEITO MEDIDO: a classificação homologada da R14/2027 gravou
    //   driverId:   "pil_0003"
    //   driverName: "pil_0003"     <- aqui
    //   driverShort:"003"          <- e aqui
    // A tela de resultado exibiu "pil_0003 (IT)" no lugar de "Kimi Antonelli".
    // A causa era esta linha: `driverName` recebia o ID do substituto.
    //
    // Correção: resolve o nome pelo catálogo canônico — a MESMA fonte que o resto
    // do jogo usa (`findCanonicalDriver`). Se o catálogo não conhecer o piloto
    // (ex.: gerado pela Academia, `gen_*`), cai no nome que veio na resolução e,
    // em último caso, no nome do próprio competidor original — nunca no ID.
    const canonSub = findCanonicalDriver(resolution.substituteDriverId)
    const opcao = listSubstituteOptions({
      career,
      careerState,
      teamId: entry.teamId,
      seasonYear,
      round,
      replacedDriverId: entry.driverId,
      occupiedDriverIds: occupiedNow,
      reserveByTeam,
    }).find((o) => o.driverId === resolution.substituteDriverId)

    const nomeSubstituto =
      canonSub?.nome ||
      (opcao?.driverName && !opcao.driverName.startsWith('pil_') ? opcao.driverName : '') ||
      (entry as unknown as { driverName?: string }).driverName ||
      resolution.substituteDriverId

    const siglaSubstituto =
      canonSub?.sigla ||
      (nomeSubstituto && !nomeSubstituto.startsWith('pil_')
        ? nomeSubstituto.slice(0, 3).toUpperCase()
        : '')

    const substitute: EngineDriverEntry = {
      ...entry,
      driverId: resolution.substituteDriverId,
      driverName: nomeSubstituto,
      driverShort: siglaSubstituto,
      isSubstitute: true,
      replacedDriverId: entry.driverId,
      substitutePenaltyS: resolution.penaltyS,
      racePaceBase,
      racePace: Math.max(40, racePaceBase - pontosPerdidos),
    } as EngineDriverEntry
    out.push(substitute)
  }

  return { field: out, resolutions, fees }
}

/**
 * Grava a escolha do jogador para um titular lesionado.
 *
 * Persistimos em `career_state.contracts_ledger.injurySubstitutes` (mapa
 * lesionado -> substituto) porque a escolha é feita na página de pilotos, que
 * não tem o estado do fim de semana em mãos. O motor lê os dois lugares.
 */
export async function savePlayerSubstituteChoice(params: {
  careerStateId: string
  contractsLedger: Record<string, unknown> | null | undefined
  replacedDriverId: string
  substituteDriverId: string | null
}): Promise<void> {
  const { careerStateId, contractsLedger, replacedDriverId, substituteDriverId } = params
  const atual = {
    ...((contractsLedger?.injurySubstitutes as Record<string, string>) || {}),
  }
  if (substituteDriverId) atual[replacedDriverId] = substituteDriverId
  else delete atual[replacedDriverId]
  await pb.collection('career_state').update(careerStateId, {
    contracts_ledger: {
      ...(contractsLedger || {}),
      injurySubstitutes: atual,
    },
  })
}

/** Texto para rádio/notícia/box de pausa. */
export function describeLineupResolution(
  r: LineupResolution,
  injury?: InjuryRecord | null,
): string {
  if (!r.substituteDriverId) {
    return `Cockpit de ${r.replacedDriverId} vazio nesta etapa. ${r.note}`
  }
  const retorno = injury
    ? ` · titular retorna na etapa ${injury.returnsAtRound} de ${injury.returnsAtSeason}`
    : ''
  const custo = r.feeUsd > 0 ? ` · custo de US$ ${r.feeUsd.toLocaleString('pt-BR')}` : ''
  return `Lesionado: ${r.replacedDriverId} → ${r.substituteDriverId} (${r.source.toLowerCase()})${custo}${retorno}.`
}

export const injuryLineupService = {
  EMERGENCY_SIGNING_FEE,
  listSubstituteOptions,
  resolveAiSubstitute,
  applyInjuryLineupToField,
  describeLineupResolution,
  savePlayerSubstituteChoice,
  isEntryUnavailable,
}
