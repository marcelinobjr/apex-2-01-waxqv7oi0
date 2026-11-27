// src/services/injuryService.ts
// APEX GP Manager 2.0 — INJURY-SYSTEM-01 (14/11/2026)
//
// DECISÕES DO DONO (14/11/2026, via formulário):
//  1. Onde a lesão é decidida: NA HOMOLOGAÇÃO DO GP, pelo `dnfReason` do
//     resultado homologado. (Não no acidente ao vivo: `incidentsHistory` NÃO é
//     persistido no evento — medido em 14/11, 0 de 48 eventos. O dnfReason
//     sobrevive, é determinístico e vale igual para o jogador e para a IA.)
//  2. Tempo de recuperação: leve = 1 etapa; moderada = 2 a 4; grave = fim da
//     temporada.
//  3. Equipe sem reserva apto: piloto da Academia assume com penalidade.
//
// REGRAS:
//  - SEM RETROATIVIDADE: só a etapa homologada a partir de agora é avaliada.
//    Incidente já gravado permanece `injured: false`.
//  - CURA só na transição de etapa, determinística e idempotente, com recibo.
//  - Paridade com a IA: qualquer piloto do grid se lesiona e usa o próprio reserva.
//  - A lesão NÃO altera pontos, desgaste nem o evento em andamento.
//
// CLASSIFICAÇÃO DO MOTIVO (medido nos dados reais da carreira do dono, 14/11):
//   dos 60 abandonos homologados, 26 são acidente
//   (18 "saída de pista em alta velocidade e impacto no setor",
//     8 "colisão na disputa de posição", 1 "aquaplanagem violenta e choque
//     contra a barreira") e 33 são falha mecânica — mecânica NÃO lesiona.

import pb from '@/lib/pocketbase/client'
import { type CareerRecord, type CareerStateRecord } from '@/services/career'

/** Gravidade da lesão decidida na homologação. */
export type InjurySeverity = 'LEVE' | 'MODERADA' | 'GRAVE'

export interface InjuryRecord {
  driverId: string
  driverName: string
  teamId: string
  teamName: string
  severity: InjurySeverity
  /** Etapa (round) em que a lesão aconteceu. */
  injuredAtRound: number
  injuredAtSeason: number
  /** Primeira etapa em que o piloto volta a estar apto. */
  returnsAtRound: number
  returnsAtSeason: number
  reason: string
  /** true quando a lesão é da própria equipe do jogador (para aviso na UI). */
  isPlayerTeam: boolean
  decidedAt: string
}

export interface InjuryLedger {
  /** driverId -> lesão vigente */
  active: Record<string, InjuryRecord>
  /** Histórico, mais recente por último. */
  history: InjuryRecord[]
}

/** Chave do recibo: garante idempotência da decisão por etapa. */
export function injuryDecisionKey(careerId: string, seasonYear: number, round: number): string {
  return `INJURY_DECISION_${careerId}_${seasonYear}_R${round}`
}

/** Chave do recibo de cura. */
export function injuryHealKey(careerId: string, seasonYear: number, round: number): string {
  return `INJURY_HEAL_${careerId}_${seasonYear}_R${round}`
}

// ============================================================
// Classificação do abandono
// ============================================================

/**
 * Diz se o motivo do abandono é ACIDENTE (pode lesionar) ou falha mecânica
 * (não lesiona). Baseado no texto real gravado em `dnfReason`.
 */
export function isAccidentReason(reason: string): boolean {
  const r = String(reason || '').toLowerCase()
  if (!r) return false
  // Quebra mecânica nunca lesiona, mesmo com palavra ambígua no texto.
  const mechanical =
    /(falha|pane|quebra|problema)\s+(no|na|de|da|do|el[eé]tric|hidr[aá]ulic|c[aâ]mbio|unidade|sistema|motor|turbo|mgu)/.test(
      r,
    ) ||
    /quebra de c[aâ]mbio/.test(r) ||
    /pane el[eé]trica/.test(r) ||
    /press[aã]o hidr[aá]ulica/.test(r) ||
    /unidade de pot[eê]ncia/.test(r)
  if (mechanical) return false

  return /impacto|colis[aã]o|batida|choque|barreira|aquaplanagem|sa[ií]da de pista|capot|tocou/.test(
    r,
  )
}

/**
 * Gravidade a partir do texto do abandono. O texto real distingue impacto
 * violento (aquaplanagem/alta velocidade) de colisão de disputa.
 */
export function classifyAccidentSeverity(reason: string): 'LEVE' | 'MODERADA' | 'GRAVE' {
  const r = String(reason || '').toLowerCase()
  if (/aquaplanagem violenta|choque violento|violento|alta velocidade.*barreira/.test(r)) {
    return 'GRAVE'
  }
  if (/alta velocidade|impacto no setor|barreira de prote/.test(r)) return 'MODERADA'
  return 'LEVE'
}

/**
 * Sorteio determinístico: mesma semente ⇒ mesmo resultado. A semente usa
 * carreira+temporada+etapa+piloto, então reexecutar a homologação não muda
 * a decisão (o recibo também impede).
 */
function rollChance(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h % 1000) / 1000
}

/** Chance de lesão por gravidade do acidente. */
const INJURY_CHANCE: Record<'LEVE' | 'MODERADA' | 'GRAVE', number> = {
  LEVE: 0.05,
  MODERADA: 0.12,
  GRAVE: 0.3,
}

/** Distribuição da gravidade da LESÃO uma vez que ela acontece. */
function pickInjurySeverity(accident: 'LEVE' | 'MODERADA' | 'GRAVE', r: number): InjurySeverity {
  if (accident === 'GRAVE') return r < 0.35 ? 'GRAVE' : r < 0.8 ? 'MODERADA' : 'LEVE'
  if (accident === 'MODERADA') return r < 0.1 ? 'GRAVE' : r < 0.55 ? 'MODERADA' : 'LEVE'
  return r < 0.03 ? 'MODERADA' : 'LEVE'
}

/** Etapas perdidas por gravidade — decisão do dono (14/11/2026). */
export function recoveryRounds(
  severity: InjurySeverity,
  injuredAtRound: number,
  totalRounds: number,
  r: number,
): number {
  if (severity === 'LEVE') return 1
  if (severity === 'MODERADA') return 2 + Math.floor(r * 3) // 2, 3 ou 4
  // GRAVE: fim da temporada (mínimo 1 etapa de fora)
  return Math.max(1, totalRounds - injuredAtRound)
}

// ============================================================
// Ledger
// ============================================================

const LEDGER_KEY = 'injuryLedger'

function readLedger(careerState: CareerStateRecord | null | undefined): InjuryLedger {
  const raw = (careerState?.contracts_ledger as unknown as Record<string, unknown>)?.[LEDGER_KEY]
  if (!raw || typeof raw !== 'object') return { active: {}, history: [] }
  const l = raw as Partial<InjuryLedger>
  return { active: l.active || {}, history: Array.isArray(l.history) ? l.history : [] }
}

/** Lesão vigente de um piloto, se houver. */
export function getActiveInjury(
  careerState: CareerStateRecord | null | undefined,
  driverId: string,
): InjuryRecord | null {
  const led = readLedger(careerState)
  return led.active?.[driverId] || null
}

/** Um piloto está apto para a etapa informada? */
export function isDriverAvailable(
  careerState: CareerStateRecord | null | undefined,
  driverId: string,
  seasonYear: number,
  round: number,
): boolean {
  const inj = getActiveInjury(careerState, driverId)
  if (!inj) return true
  // Apto a partir de returnsAtRound da mesma temporada; em temporada seguinte, apto.
  if (seasonYear > inj.returnsAtSeason) return true
  if (seasonYear < inj.returnsAtSeason) return false
  return round >= inj.returnsAtRound
}

/** Todas as lesões vigentes (para a UI de escalação). */
export function listActiveInjuries(
  careerState: CareerStateRecord | null | undefined,
): InjuryRecord[] {
  const led = readLedger(careerState)
  return Object.values(led.active || {}).sort(
    (a, b) => a.returnsAtSeason - b.returnsAtSeason || a.returnsAtRound - b.returnsAtRound,
  )
}

// ============================================================
// Decisão na homologação
// ============================================================

export interface DecideInjuriesParams {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasonYear: number
  round: number
  totalRounds: number
  /** classification do homologatedResult (com dnfReason / classificationStatus). */
  classification: Array<{
    driverId?: string
    driverName?: string
    teamId?: string
    teamName?: string
    classificationStatus?: string
    classified?: boolean
    dnfReason?: string
    isPlayerTeam?: boolean
  }>
  /** true quando a etapa já tinha sido decidida (idempotência pelo recibo). */
  alreadyDecided?: boolean
}

export interface DecideInjuriesResult {
  ledger: InjuryLedger
  newInjuries: InjuryRecord[]
  /** Recibos que devem ser gravados pelo chamador (na mesma transação). */
  receipts: Array<{ key: string; payload: Record<string, unknown> }>
}

/**
 * Avalia os abandonos por acidente de UMA etapa homologada e devolve o ledger
 * novo. NÃO grava no banco: quem chama decide a transação (mesma do fechamento,
 * para não existir lesão sem resultado homologado).
 */
export function decideInjuriesForRound(params: DecideInjuriesParams): DecideInjuriesResult {
  const { career, careerState, seasonYear, round, totalRounds, classification, alreadyDecided } =
    params
  const ledger = readLedger(careerState)
  const newInjuries: InjuryRecord[] = []
  const receipts: Array<{ key: string; payload: Record<string, unknown> }> = []

  if (alreadyDecided) {
    return { ledger, newInjuries, receipts }
  }

  const now = new Date().toISOString()

  for (const item of classification || []) {
    const driverId = item?.driverId
    if (!driverId) continue
    const isNC =
      String(item.classificationStatus || '').toUpperCase() === 'NC' || item.classified === false
    if (!isNC) continue
    const reason = String(item.dnfReason || '')
    if (!isAccidentReason(reason)) continue
    // Já lesionado por outra etapa: a lesão vigente é mantida (não empilha).
    if (ledger.active?.[driverId]) continue

    const accident = classifyAccidentSeverity(reason)
    const chance = INJURY_CHANCE[accident]
    const seed = `${career.id}_${seasonYear}_${round}_${driverId}`
    const roll = rollChance(seed)
    if (roll >= chance) {
      receipts.push({
        key: `INJURY_ROLL_${career.id}_${seasonYear}_R${round}_${driverId}`,
        payload: { driverId, accident, chance, roll, injured: false, reason, seasonYear, round },
      })
      continue
    }

    const sevRoll = rollChance(seed + '_sev')
    const severity = pickInjurySeverity(accident, sevRoll)
    const lostRounds = recoveryRounds(
      severity,
      round,
      Math.max(totalRounds || round + 1, round + 1),
      rollChance(seed + '_dur'),
    )
    const returnsAtRound = round + lostRounds
    const returnsAtSeason = seasonYear

    const record: InjuryRecord = {
      driverId,
      driverName: item.driverName || driverId,
      teamId: item.teamId || '',
      teamName: item.teamName || '',
      severity,
      injuredAtRound: round,
      injuredAtSeason: seasonYear,
      returnsAtRound,
      returnsAtSeason,
      reason,
      isPlayerTeam: Boolean(item.isPlayerTeam),
      decidedAt: now,
    }
    newInjuries.push(record)
    ledger.active[driverId] = record
    // INJURY-NEWS-01: recibo POR PILOTO também no caso de lesão. Antes só o
    // caso ileso gravava INJURY_ROLL, então a notícia de acidente com lesão
    // não tinha de onde sair — ela nasceria só pela notícia genérica de lesão.
    receipts.push({
      key: `INJURY_ROLL_${career.id}_${seasonYear}_R${round}_${driverId}`,
      payload: {
        driverId,
        accident,
        chance,
        roll,
        injured: true,
        reason,
        seasonYear,
        round,
        severity,
        returnsAtRound,
        returnsAtSeason,
      },
    })
  }

  if (newInjuries.length > 0) {
    ledger.history = [...(ledger.history || []), ...newInjuries]
    receipts.push({
      key: injuryDecisionKey(career.id, seasonYear, round),
      payload: {
        round,
        seasonYear,
        injuries: newInjuries,
      },
    })
  } else {
    // Recibo vazio também: prova que a etapa foi avaliada e ninguém se lesionou.
    receipts.push({
      key: injuryDecisionKey(career.id, seasonYear, round),
      payload: { round, seasonYear, injuries: [] },
    })
  }

  return { ledger, newInjuries, receipts }
}

// ============================================================
// Cura na transição de etapa
// ============================================================

export interface HealResult {
  ledger: InjuryLedger
  healed: InjuryRecord[]
  receipts: Array<{ key: string; payload: Record<string, unknown> }>
}

/**
 * Libera os pilotos cuja janela de recuperação terminou antes da etapa que vai
 * começar. Determinístico e idempotente (recibo por etapa).
 */
export function healInjuriesAtRound(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  seasonYear: number
  round: number
  alreadyHealed?: boolean
}): HealResult {
  const { career, careerState, seasonYear, round, alreadyHealed } = params
  const ledger = readLedger(careerState)
  const healed: InjuryRecord[] = []
  const receipts: Array<{ key: string; payload: Record<string, unknown> }> = []

  if (alreadyHealed) return { ledger, healed, receipts }

  for (const driverId of Object.keys(ledger.active || {})) {
    const inj = ledger.active[driverId]
    if (!inj) continue
    const done =
      seasonYear > inj.returnsAtSeason ||
      (seasonYear === inj.returnsAtSeason && round >= inj.returnsAtRound)
    if (!done) continue
    healed.push(inj)
    delete ledger.active[driverId]
  }

  receipts.push({
    key: injuryHealKey(career.id, seasonYear, round),
    payload: { round, seasonYear, healed: healed.map((h) => h.driverId) },
  })

  return { ledger, healed, receipts }
}

// ============================================================
// Substituição na escalação
// ============================================================

export interface ReplacementPlan {
  driverId: string
  replacedDriverId: string
  role: 'PRIMARY_1' | 'PRIMARY_2'
  source: 'RESERVE' | 'ACADEMY' | 'NONE'
  /** Piloto da Academia assume com penalidade de ritmo. */
  penaltyS: number
  note: string
}

/**
 * Plano de substituição para os titulares lesionados da equipe.
 * Ordem: reserva contratado (sem penalidade) → piloto da Academia
 * (com penalidade) → nada (equipe corre com um carro, se não houver academia).
 */
export function planReplacements(params: {
  teamId: string
  careerState: CareerStateRecord | null
  seasonYear: number
  round: number
  driver1Id: string
  driver2Id: string
  reserveDriverId?: string
  contracts?: Array<{
    team_id: string
    driver_id: string
    role: string
    contract_status: string
  }> | null
}): ReplacementPlan[] {
  const {
    teamId,
    careerState,
    seasonYear,
    round,
    driver1Id,
    driver2Id,
    reserveDriverId,
    contracts,
  } = params
  const plans: ReplacementPlan[] = []
  const ledger = (careerState?.contracts_ledger || {}) as Record<string, unknown>

  const academyList = (Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []) as Array<{
    driverId?: string
    id?: string
    teamId?: string
    status?: string
  }>
  const academyCandidates = academyList
    .filter(
      (a) =>
        a.teamId === teamId &&
        (a.status === undefined || a.status === 'ACTIVE') &&
        (a.driverId || a.id),
    )
    .map((a) => String(a.driverId || a.id))

  const used = new Set<string>()
  const tryReserve = (replaced: string, role: 'PRIMARY_1' | 'PRIMARY_2') => {
    const cand = reserveDriverId
    if (cand && !used.has(cand) && isDriverAvailable(careerState, cand, seasonYear, round)) {
      used.add(cand)
      plans.push({
        driverId: cand,
        replacedDriverId: replaced,
        role,
        source: 'RESERVE',
        penaltyS: 0,
        note: 'Reserva contratado assume o cockpit.',
      })
      return true
    }
    // Reserva indisponível/lesado: Academia assume com penalidade.
    for (const acad of academyCandidates) {
      if (used.has(acad)) continue
      if (acad === driver1Id || acad === driver2Id) continue
      if (!isDriverAvailable(careerState, acad, seasonYear, round)) continue
      used.add(acad)
      plans.push({
        driverId: acad,
        replacedDriverId: replaced,
        role,
        source: 'ACADEMY',
        penaltyS: 0.35,
        note: 'Sem reserva apto: piloto da Academia assume com penalidade de ritmo (+0,35s/volta).',
      })
      return true
    }
    return false
  }

  if (!isDriverAvailable(careerState, driver1Id, seasonYear, round)) {
    const contract = contracts?.find(
      (c) => c.driver_id === driver1Id && c.team_id === teamId && c.role === 'RESERVE',
    )
    if (!tryReserve(driver1Id, 'PRIMARY_1')) {
      plans.push({
        driverId: '',
        replacedDriverId: driver1Id,
        role: 'PRIMARY_1',
        source: 'NONE',
        penaltyS: 0,
        note: contract
          ? 'Sem substituto apto: o cockpit fica vazio nesta etapa.'
          : 'Sem reserva nem piloto de Academia apto: cockpit vazio nesta etapa.',
      })
    }
  }
  if (!isDriverAvailable(careerState, driver2Id, seasonYear, round)) {
    if (!tryReserve(driver2Id, 'PRIMARY_2')) {
      plans.push({
        driverId: '',
        replacedDriverId: driver2Id,
        role: 'PRIMARY_2',
        source: 'NONE',
        penaltyS: 0,
        note: 'Sem substituto apto: o cockpit fica vazio nesta etapa.',
      })
    }
  }

  return plans
}

/** Texto curto para rádio e notícia: "lesionado · retorna na etapa X". */
export function describeInjury(inj: InjuryRecord): string {
  const grav =
    inj.severity === 'GRAVE' ? 'grave' : inj.severity === 'MODERADA' ? 'moderada' : 'leve'
  return `Lesão ${grav}: ${inj.driverName} fica fora e retorna na etapa ${inj.returnsAtRound} de ${inj.returnsAtSeason}.`
}

export const injuryService = {
  isAccidentReason,
  classifyAccidentSeverity,
  decideInjuriesForRound,
  healInjuriesAtRound,
  getActiveInjury,
  isDriverAvailable,
  listActiveInjuries,
  planReplacements,
  describeInjury,
  injuryDecisionKey,
  injuryHealKey,
}
