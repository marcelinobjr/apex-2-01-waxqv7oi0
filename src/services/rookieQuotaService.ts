/**
 * APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
 * Motor e Validador de Elegibilidade e Cotas de Pilotos Novatos em Treinos Livres
 */

import { findCanonicalDriver } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type {
  FreePracticeSessionData,
  WeekendProgressState,
  Tl1ReserveDriverAssignment,
} from '@/services/weekendModel'
import { weekendStateService } from '@/services/weekendStateService'
import { CANONICAL_ROOKIE_CONFIG } from './rookieQuotaConfigService'

export interface RookieEligibilityEvaluation {
  isEligible: boolean
  driverId: string
  driverName: string
  ageOnSession: number | null
  maxAllowedAge: number
  isTitularOnSessionDate: boolean
  hasValidBirthDate: boolean
  reasons: string[]
}

export interface RookieParticipationCredit {
  id: string
  careerId: string
  seasonId: string
  round: number
  sessionCode: 'TL1' | 'TL2' | 'TL3'
  carIndex: 1 | 2
  teamId: string
  driverId: string
  driverName: string
  ageOnSession: number
  isTitular: boolean
  evaluatedAt: string
}

export interface TeamRookieQuotaSummary {
  teamId: string
  teamName?: string
  car1Credits: number // X / 2
  car2Credits: number // Y / 2
  totalCredits: number // Z / 4
  car1Required: 2
  car2Required: 2
  totalRequired: 4
  car1Pending: number // max(0, 2 - car1Credits)
  car2Pending: number // max(0, 2 - car2Credits)
  totalPending: number // car1Pending + car2Pending (sem compensação cruzada!)
  finePerPendingUsd: number
  projectedFineUsd: number // totalPending * finePerPendingUsd
  participations: RookieParticipationCredit[]
}

export interface RookieQuotaFineSettlementResult {
  careerId: string
  seasonYear: number
  seasonId?: string
  teamId: string
  teamName: string
  car1Credits: number
  car2Credits: number
  totalCredits: number
  car1Pending: number
  car2Pending: number
  totalPending: number
  fineUnitUsd: number
  totalFineUsd: number
  idempotencyKey: string
  settled: boolean
  alreadyProcessed: boolean
  receiptId?: string
  newCashBalance?: number
  status?: 'SETTLED' | 'TRANSFERRED_AS_DEBT' | 'BLOCKED_INSUFFICIENT_FUNDS'
  blockedReason?: string
  debtObligation?: import('@/services/career').FinancialDebtObligation
  financialObligation?: {
    obligationStatus: 'SETTLED' | 'TRANSFERRED_AS_DEBT' | 'BLOCKED_PENDING'
    requiredFineUsd: number
    availableCashUsd: number
    shortfallUsd: number
    debtAmountUsd?: number
    paidAmountUsd?: number
    countsAgainstCostCap: boolean
  }
  auditTrail: {
    actionType: 'ROOKIE_QUOTA_FINE' | 'ROOKIE_QUOTA_DEBT_TRANSFERRED'
    team: string
    career: string
    season: number
    pendingCount: number
    unitFineUsd: number
    totalFineUsd: number
    debtConstituidaUsd?: number
    executedAt: string
  }
}

/**
 * Calcula a idade de um piloto na data de referência (data da sessão).
 * Retorna null se data de nascimento ausente ou inválida.
 */
export function calculateDriverAgeAtDate(
  birthDateString: string | undefined | null,
  referenceDate: Date | string = new Date(),
): number | null {
  if (!birthDateString || typeof birthDateString !== 'string') return null
  const trimmed = birthDateString.trim()
  if (!trimmed) return null

  const parts = trimmed.split('-').map(Number)
  if (parts.length !== 3 || parts.some((p) => isNaN(p))) return null

  const birth = new Date(parts[0], parts[1] - 1, parts[2])
  if (isNaN(birth.getTime())) return null

  const target = typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate
  if (isNaN(target.getTime())) return null

  let age = target.getFullYear() - birth.getFullYear()
  const m = target.getMonth() - birth.getMonth()
  if (m < 0 || (m === 0 && target.getDate() < birth.getDate())) {
    age--
  }

  return age >= 0 ? age : null
}

/**
 * Avalia se um piloto é titular de uma equipe na data da sessão.
 * Regras:
 * - Titulares são os pilotos oficiais (Carro 1 e Carro 2) da equipe no contracts_ledger ou teams_config_frozen.
 * - Reservas NÃO são titulares (mesmo tendo contrato ativo de reserva).
 * - Pilotos livres/academia NÃO são titulares.
 */
export function isDriverTitularForTeam(
  driverId: string,
  teamId: string,
  career: CareerRecord,
  careerState?: CareerStateRecord | null,
): boolean {
  if (!driverId || !teamId) return false
  const canonId = findCanonicalDriver(driverId)?.id || driverId

  // 1. Se for a equipe gerenciada e tiver careerState.contracts_ledger
  if (career.managed_team_id === teamId && careerState?.contracts_ledger) {
    let cl = careerState.contracts_ledger as any
    if (typeof cl === 'string') {
      try {
        cl = JSON.parse(cl)
      } catch {
        cl = {}
      }
    }
    const d1 = cl.driver1?.driverId
    const d2 = cl.driver2?.driverId
    const canonD1 = d1 ? findCanonicalDriver(d1)?.id || d1 : ''
    const canonD2 = d2 ? findCanonicalDriver(d2)?.id || d2 : ''
    if (canonId === canonD1 || canonId === canonD2) {
      return true
    }
  }

  // 2. Verificar no snapshot das equipes da carreira (teams_config_frozen)
  const teamCfg = career.teams_config_frozen?.find((t) => t.teamId === teamId)
  if (teamCfg) {
    const canonD1 = teamCfg.driver1Id
      ? findCanonicalDriver(teamCfg.driver1Id)?.id || teamCfg.driver1Id
      : ''
    const canonD2 = teamCfg.driver2Id
      ? findCanonicalDriver(teamCfg.driver2Id)?.id || teamCfg.driver2Id
      : ''
    if (canonId === canonD1 || canonId === canonD2) {
      return true
    }
  }

  return false
}

/**
 * Avalia a elegibilidade de um piloto novato segundo os 3 critérios simultâneos do APEX:
 * 1. Idade <= rookieMaxAge na data da sessão;
 * 2. Não ocupa vaga de piloto titular na data da sessão;
 * 3. Participa efetivamente do treino com um cockpit da equipe (verificado na contabilização de stints).
 *
 * Se faltar informação confiável (ex: data de nascimento ausente), retorna inelegível sem erro.
 */
export function evaluateRookieEligibility(params: {
  driverId: string
  teamId: string
  sessionDate: Date | string
  rookieMaxAge: number
  career: CareerRecord
  careerState?: CareerStateRecord | null
}): RookieEligibilityEvaluation {
  const { driverId, teamId, sessionDate, rookieMaxAge, career, careerState } = params
  const canon = findCanonicalDriver(driverId)
  const driverName = canon?.nome || `Piloto ${driverId}`
  const birthDate = canon?.dataNascimento
  const reasons: string[] = []

  const hasValidBirthDate = Boolean(birthDate)
  const age = calculateDriverAgeAtDate(birthDate, sessionDate)
  const isTitular = isDriverTitularForTeam(driverId, teamId, career, careerState)

  if (!hasValidBirthDate || age === null) {
    reasons.push('Data de nascimento ausente ou não identificada no catálogo canônico.')
  } else if (age > rookieMaxAge) {
    reasons.push(
      `Idade do piloto (${age} anos) excede o limite regulamentar permitido (máximo <= ${rookieMaxAge} anos).`,
    )
  }

  if (isTitular) {
    reasons.push(
      `Piloto é titular ativo do cockpit na data da sessão. Titulares são inelegíveis como novato para cumprimento de cotas.`,
    )
  }

  const isEligible = hasValidBirthDate && age !== null && age <= rookieMaxAge && !isTitular

  return {
    isEligible,
    driverId: canon?.id || driverId,
    driverName,
    ageOnSession: age,
    maxAllowedAge: rookieMaxAge,
    isTitularOnSessionDate: isTitular,
    hasValidBirthDate,
    reasons,
  }
}

/**
 * Extrai os créditos de novatos efetivamente realizados num evento (GP) e em suas sessões de TL.
 * Regras:
 * - Apenas sessões de TL (TL1, TL2, TL3) efetivamente disputadas (com stints reais executados);
 * - Uma mesma etapa (round/GP) não pode gerar dois créditos para o mesmo carro (idempotência por carro por etapa);
 * - Carro 1 e Carro 2 são estritamente independentes.
 */
export function extractRookieParticipationsFromEvent(params: {
  event: SeasonEventRecord
  career: CareerRecord
  careerState?: CareerStateRecord | null
  rookieMaxAge: number
  receipts?: Array<import('@/services/career').CareerReceiptRecord | Record<string, unknown>>
}): RookieParticipationCredit[] {
  const { event, career, careerState, rookieMaxAge } = params
  const results = (event.results || {}) as Record<string, unknown>
  const weekendProgress = results.weekendProgress as WeekendProgressState | undefined

  // Parse resiliente de contracts_ledger (pode estar gravado como JSON string em career_state)
  let contractsLedger: any = careerState?.contracts_ledger
  if (typeof contractsLedger === 'string') {
    try {
      contractsLedger = JSON.parse(contractsLedger)
    } catch {
      contractsLedger = {}
    }
  }

  let rawMileage = contractsLedger?.homologatedMileageLedger
  if (typeof rawMileage === 'string') {
    try {
      rawMileage = JSON.parse(rawMileage)
    } catch {
      rawMileage = []
    }
  }
  const mileageLedgerList: Array<{
    eventId?: string
    idempotencyKey?: string
    sessionCode?: string
    driverId?: string
    completedKm?: number
  }> = Array.isArray(rawMileage) ? rawMileage : []

  // Coleção combinada de recibos
  const allReceipts: any[] = [
    ...(params.receipts || []),
    ...((careerState as any)?.receipts || []),
    ...((careerState as any)?.career_receipts || []),
    ...((career as any)?.receipts || []),
    ...((career as any)?.career_receipts || []),
    ...((contractsLedger as any)?.receipts || []),
    ...((event as any)?.receipts || []),
    ...((results as any)?.receipts || []),
  ]

  // ROOKIE-QUOTA-CREDIT-03: quando event.results.weekendProgress?.freePracticeData estiver ausente,
  // NÃO retornar [] imediatamente — construir as participações a partir do ledger de km homologados
  // (careerState.contracts_ledger.homologatedMileageLedger + recibos DRIVER_LICENCE_KM_RECORDED em career_receipts com payload.eventId === event.id),
  // uma entrada por carreira+evento+sessão+piloto com km > 0.
  if (!weekendProgress || !weekendProgress.freePracticeData) {
    const managedTeamId = career.managed_team_id
    const sessionDate = event.updated || event.created || new Date().toISOString()

    // Resolver titulares (driver1 = Carro 1, driver2 = Carro 2)
    const teamCfg = career.teams_config_frozen?.find((t) => t.teamId === managedTeamId)
    const d1Id = contractsLedger?.driver1?.driverId || teamCfg?.driver1Id
    const d2Id = contractsLedger?.driver2?.driverId || teamCfg?.driver2Id
    const canonD1 = d1Id ? findCanonicalDriver(d1Id)?.id || d1Id : ''
    const canonD2 = d2Id ? findCanonicalDriver(d2Id)?.id || d2Id : ''

    const parseSessionCode = (rawCode?: string, idKey?: string): 'TL1' | 'TL2' | 'TL3' | null => {
      const code = (rawCode || '').toUpperCase()
      if (code === 'TL1' || code === 'FP1') return 'TL1'
      if (code === 'TL2' || code === 'FP2') return 'TL2'
      if (code === 'TL3' || code === 'FP3') return 'TL3'
      if (idKey) {
        if (
          idKey.includes('_TL1_') ||
          idKey.includes('_FP1_') ||
          idKey.endsWith('_TL1') ||
          idKey.endsWith('_FP1')
        )
          return 'TL1'
        if (
          idKey.includes('_TL2_') ||
          idKey.includes('_FP2_') ||
          idKey.endsWith('_TL2') ||
          idKey.endsWith('_FP2')
        )
          return 'TL2'
        if (
          idKey.includes('_TL3_') ||
          idKey.includes('_FP3_') ||
          idKey.endsWith('_TL3') ||
          idKey.endsWith('_FP3')
        )
          return 'TL3'
      }
      return null
    }

    interface MileageEntryItem {
      sessionCode: 'TL1' | 'TL2' | 'TL3'
      driverId: string
      completedKm: number
      carIndex?: 1 | 2
      idempotencyKey?: string
    }

    const sessionEntriesMap = new Map<string, MileageEntryItem>()

    // 1. Entradas do ledger de km homologados
    for (const e of mileageLedgerList) {
      const matchEvent =
        e.eventId === event.id || Boolean(e.idempotencyKey && e.idempotencyKey.includes(event.id))
      if (!matchEvent) continue
      const sCode = parseSessionCode(e.sessionCode, e.idempotencyKey)
      if (!sCode) continue
      const km = Number(e.completedKm || 0)
      if (km <= 0 || !e.driverId) continue

      const canonId = findCanonicalDriver(e.driverId)?.id || e.driverId
      const key = `${sCode}_${canonId}`
      const existing = sessionEntriesMap.get(key)
      if (!existing || km > existing.completedKm) {
        sessionEntriesMap.set(key, {
          sessionCode: sCode,
          driverId: canonId,
          completedKm: km,
          idempotencyKey: e.idempotencyKey,
        })
      }
    }

    // 2. Entradas de recibos DRIVER_LICENCE_KM_RECORDED
    for (const r of allReceipts) {
      const actionType = r.action_type || r.actionType
      if (actionType !== 'DRIVER_LICENCE_KM_RECORDED') continue

      let p = r.payload
      if (typeof p === 'string') {
        try {
          p = JSON.parse(p)
        } catch {
          p = {}
        }
      }
      p = p || {}

      const rEventId =
        p.eventId ||
        r.eventId ||
        (r.idempotency_key?.includes(event.id) || r.idempotencyKey?.includes(event.id)
          ? event.id
          : undefined)
      if (rEventId !== event.id) continue

      const idKey = r.idempotency_key || r.idempotencyKey
      const sCode = parseSessionCode(p.sessionCode || r.sessionCode, idKey)
      if (!sCode) continue

      const rawDriverId = p.driverId || r.driverId
      const km = Number(p.completedKm ?? r.completedKm ?? 0)
      if (km <= 0 || !rawDriverId) continue

      const rawCarIndex = p.carIndex ?? r.carIndex
      const carIndexVal: 1 | 2 | undefined =
        rawCarIndex === 1 || rawCarIndex === '1'
          ? 1
          : rawCarIndex === 2 || rawCarIndex === '2'
            ? 2
            : undefined

      const canonId = findCanonicalDriver(rawDriverId)?.id || rawDriverId
      const key = `${sCode}_${canonId}`
      const existing = sessionEntriesMap.get(key)
      if (!existing || km > existing.completedKm) {
        sessionEntriesMap.set(key, {
          sessionCode: sCode,
          driverId: canonId,
          completedKm: km,
          carIndex: carIndexVal,
          idempotencyKey: idKey,
        })
      } else if (!existing.carIndex && carIndexVal) {
        existing.carIndex = carIndexVal
      }
    }

    const credits: RookieParticipationCredit[] = []
    let car1CreditedInRound = false
    let car2CreditedInRound = false

    const tl1Assign = (results.tl1ReserveAssignment ||
      (weekendProgress as any)?.tl1ReserveAssignment) as Tl1ReserveDriverAssignment | undefined

    const practiceSessions: Array<'TL1' | 'TL2' | 'TL3'> = ['TL1', 'TL2', 'TL3']
    for (const sCode of practiceSessions) {
      const sessionEntries = Array.from(sessionEntriesMap.values()).filter(
        (e) => e.sessionCode === sCode,
      )
      if (sessionEntries.length === 0) continue

      // Titulares com km nesta sessão
      const d1HasKm = Boolean(
        canonD1 && sessionEntries.some((e) => e.driverId === canonD1 && e.completedKm > 0),
      )
      const d2HasKm = Boolean(
        canonD2 && sessionEntries.some((e) => e.driverId === canonD2 && e.completedKm > 0),
      )

      for (const entry of sessionEntries) {
        // Avalia elegibilidade do piloto novato
        const evalResult = evaluateRookieEligibility({
          driverId: entry.driverId,
          teamId: managedTeamId,
          sessionDate,
          rookieMaxAge,
          career,
          careerState,
        })

        if (!evalResult.isEligible || evalResult.ageOnSession === null) {
          continue
        }

        // ROOKIE-QUOTA-CAR-SIDE-01: Resolução rigorosa do carro em 5 etapas:
        // (i) results.tl1ReserveAssignment?.assignedCar quando existir na sessão TL1;
        // (ii) payload.carIndex do recebido de km quando presente;
        // (iii) marcador _C1_ / _C2_ no idempotency_key;
        // (iv) evidência de stint/titulares: o carro cujo titular NÃO tem km e o outro titular TEM km;
        // (v) se tudo ambíguo: NUNCA atribuir Carro 1 por omissão — targetCar fica null/indefinido.
        let targetCar: 1 | 2 | null = null
        const entryKey = entry.idempotencyKey || ''

        if (sCode === 'TL1' && (tl1Assign?.assignedCar === 1 || tl1Assign?.assignedCar === 2)) {
          targetCar = tl1Assign.assignedCar
        } else if (entry.carIndex === 1 || entry.carIndex === 2) {
          targetCar = entry.carIndex
        } else if (entryKey.includes('_C1_')) {
          targetCar = 1
        } else if (entryKey.includes('_C2_')) {
          targetCar = 2
        } else if (d1HasKm !== d2HasKm) {
          // Exatamente um titular rodou: o novato correu no lugar do titular que NÃO rodou
          if (!d1HasKm && d2HasKm) {
            targetCar = 1
          } else if (!d2HasKm && d1HasKm) {
            targetCar = 2
          }
        }

        if (targetCar === 1 && !car1CreditedInRound) {
          credits.push({
            id: `ROOKIE_CREDIT_${career.id}_R${event.round}_C1_${sCode}`,
            careerId: career.id,
            seasonId: event.season_id,
            round: event.round,
            sessionCode: sCode,
            carIndex: 1,
            teamId: managedTeamId,
            driverId: evalResult.driverId,
            driverName: evalResult.driverName,
            ageOnSession: evalResult.ageOnSession,
            isTitular: evalResult.isTitularOnSessionDate,
            evaluatedAt: new Date().toISOString(),
          })
          car1CreditedInRound = true
        } else if (targetCar === 2 && !car2CreditedInRound) {
          credits.push({
            id: `ROOKIE_CREDIT_${career.id}_R${event.round}_C2_${sCode}`,
            careerId: career.id,
            seasonId: event.season_id,
            round: event.round,
            sessionCode: sCode,
            carIndex: 2,
            teamId: managedTeamId,
            driverId: evalResult.driverId,
            driverName: evalResult.driverName,
            ageOnSession: evalResult.ageOnSession,
            isTitular: evalResult.isTitularOnSessionDate,
            evaluatedAt: new Date().toISOString(),
          })
          car2CreditedInRound = true
        }
      }
    }

    return credits
  }

  // ROOKIE-QUOTA-CREDIT-01 / 02 / ROOKIE-QUOTA-CAR-SIDE-01: Quando weekendProgress existir
  const tl1Assign =
    weekendProgress.tl1ReserveAssignment ||
    (results.tl1ReserveAssignment as Tl1ReserveDriverAssignment | undefined)

  // Encontrar recibos de km DRIVER_LICENCE_KM_RECORDED para este evento
  const eventKmReceipts: any[] = allReceipts.filter((r) => {
    const actionType = r.action_type || r.actionType
    if (actionType !== 'DRIVER_LICENCE_KM_RECORDED') return false
    let p = r.payload
    if (typeof p === 'string') {
      try {
        p = JSON.parse(p)
      } catch {
        p = {}
      }
    }
    p = p || {}
    const rEventId =
      p.eventId ||
      r.eventId ||
      (r.idempotency_key?.includes(event.id) || r.idempotencyKey?.includes(event.id)
        ? event.id
        : undefined)
    return rEventId === event.id
  })

  // Ledger de quilometragem homologada em careerState (fallback se sem stints reais)
  const mileageLedger: Array<{
    eventId?: string
    idempotencyKey?: string
    sessionCode?: string
    driverId?: string
    completedKm?: number
    carIndex?: 1 | 2
  }> = mileageLedgerList.map((m) => {
    // Tenta enriquecer com carIndex do recibo correspondente
    const matchingReceipt = eventKmReceipts.find((r) => {
      let p = r.payload
      if (typeof p === 'string') {
        try {
          p = JSON.parse(p)
        } catch {
          p = {}
        }
      }
      p = p || {}
      const idKey = r.idempotency_key || r.idempotencyKey
      return (
        idKey === m.idempotencyKey ||
        (m.driverId &&
          p.driverId === m.driverId &&
          (!m.sessionCode || p.sessionCode === m.sessionCode))
      )
    })
    let p = matchingReceipt?.payload
    if (typeof p === 'string') {
      try {
        p = JSON.parse(p)
      } catch {
        p = {}
      }
    }
    p = p || {}
    const rawCarIndex = p.carIndex ?? matchingReceipt?.carIndex
    const carIndex: 1 | 2 | undefined =
      rawCarIndex === 1 || rawCarIndex === '1'
        ? 1
        : rawCarIndex === 2 || rawCarIndex === '2'
          ? 2
          : undefined
    return {
      ...m,
      carIndex,
    }
  })

  const credits: RookieParticipationCredit[] = []
  const sessionDate = event.updated || event.created || new Date().toISOString()
  const managedTeamId = career.managed_team_id

  // Avaliação do carro 1 e carro 2 da equipe gerenciada
  // Uma mesma etapa (round) NÃO pode creditar duas vezes o mesmo carro: rastreamos se carro 1 ou carro 2 já pontuaram na etapa
  let car1CreditedInRound = false
  let car2CreditedInRound = false

  const practiceSessions: Array<'TL1' | 'TL2' | 'TL3'> = ['TL1', 'TL2', 'TL3']

  for (const sCode of practiceSessions) {
    const session = weekendProgress.freePracticeData[sCode]
    if (!session) continue

    // Helper para verificar se um titular ou entrada do ledger pertence a um carro específico
    // Critérios ROOKIE-QUOTA-CAR-SIDE-01:
    // (i) tl1Assign?.assignedCar
    // (ii) payload.carIndex
    // (iii) marcador _C1_ / _C2_
    // (iv) stints history do carro
    // NUNCA negar C2 para assumir C1!

    // Verifica Carro 1
    if (!car1CreditedInRound) {
      const car1Stints = session.stintsHistory?.car1 || []
      const car1HadRealLaps = car1Stints.some((s) => (s.completedLaps || s.laps?.length || 0) > 0)

      let effectiveDriverId: string | undefined
      const ledgerEntryCar1 = mileageLedger.find((e) => {
        const matchEvent = e.eventId === event.id || e.idempotencyKey?.includes(event.id)
        const matchSession =
          e.sessionCode === sCode ||
          e.idempotencyKey?.includes(`_${sCode}_`) ||
          e.idempotencyKey?.endsWith(`_${sCode}`)
        if (!matchEvent || !matchSession || (e.completedKm || 0) <= 0) return false

        // Resolução para Carro 1
        if (
          sCode === 'TL1' &&
          tl1Assign?.assignedCar === 1 &&
          e.driverId === tl1Assign.reserveDriverId
        ) {
          return true
        }
        if (e.carIndex === 1) {
          return true
        }
        if (e.idempotencyKey?.includes('_C1_')) {
          return true
        }
        return false
      })

      if (
        sCode === 'TL1' &&
        tl1Assign?.selected &&
        tl1Assign.assignedCar === 1 &&
        tl1Assign.reserveDriverId
      ) {
        effectiveDriverId = tl1Assign.reserveDriverId
      } else if (ledgerEntryCar1?.driverId) {
        effectiveDriverId = ledgerEntryCar1.driverId
      } else if (car1HadRealLaps && car1Stints.length > 0 && car1Stints[0].driverId) {
        effectiveDriverId = car1Stints[0].driverId
      }

      if (effectiveDriverId) {
        const evalResult = evaluateRookieEligibility({
          driverId: effectiveDriverId,
          teamId: managedTeamId,
          sessionDate,
          rookieMaxAge,
          career,
          careerState,
        })

        if (evalResult.isEligible && evalResult.ageOnSession !== null) {
          credits.push({
            id: `ROOKIE_CREDIT_${career.id}_R${event.round}_C1_${sCode}`,
            careerId: career.id,
            seasonId: event.season_id,
            round: event.round,
            sessionCode: sCode,
            carIndex: 1,
            teamId: managedTeamId,
            driverId: evalResult.driverId,
            driverName: evalResult.driverName,
            ageOnSession: evalResult.ageOnSession,
            isTitular: evalResult.isTitularOnSessionDate,
            evaluatedAt: new Date().toISOString(),
          })
          car1CreditedInRound = true
        }
      }
    }

    // Verifica Carro 2
    if (!car2CreditedInRound) {
      const car2Stints = session.stintsHistory?.car2 || []
      const car2HadRealLaps = car2Stints.some((s) => (s.completedLaps || s.laps?.length || 0) > 0)

      let effectiveDriverId: string | undefined
      const ledgerEntryCar2 = mileageLedger.find((e) => {
        const matchEvent = e.eventId === event.id || e.idempotencyKey?.includes(event.id)
        const matchSession =
          e.sessionCode === sCode ||
          e.idempotencyKey?.includes(`_${sCode}_`) ||
          e.idempotencyKey?.endsWith(`_${sCode}`)
        if (!matchEvent || !matchSession || (e.completedKm || 0) <= 0) return false

        // Resolução para Carro 2
        if (
          sCode === 'TL1' &&
          tl1Assign?.assignedCar === 2 &&
          e.driverId === tl1Assign.reserveDriverId
        ) {
          return true
        }
        if (e.carIndex === 2) {
          return true
        }
        if (e.idempotencyKey?.includes('_C2_')) {
          return true
        }
        return false
      })

      if (
        sCode === 'TL1' &&
        tl1Assign?.selected &&
        tl1Assign.assignedCar === 2 &&
        tl1Assign.reserveDriverId
      ) {
        effectiveDriverId = tl1Assign.reserveDriverId
      } else if (ledgerEntryCar2?.driverId) {
        effectiveDriverId = ledgerEntryCar2.driverId
      } else if (car2HadRealLaps && car2Stints.length > 0 && car2Stints[0].driverId) {
        effectiveDriverId = car2Stints[0].driverId
      }

      if (effectiveDriverId) {
        const evalResult = evaluateRookieEligibility({
          driverId: effectiveDriverId,
          teamId: managedTeamId,
          sessionDate,
          rookieMaxAge,
          career,
          careerState,
        })

        if (evalResult.isEligible && evalResult.ageOnSession !== null) {
          credits.push({
            id: `ROOKIE_CREDIT_${career.id}_R${event.round}_C2_${sCode}`,
            careerId: career.id,
            seasonId: event.season_id,
            round: event.round,
            sessionCode: sCode,
            carIndex: 2,
            teamId: managedTeamId,
            driverId: evalResult.driverId,
            driverName: evalResult.driverName,
            ageOnSession: evalResult.ageOnSession,
            isTitular: evalResult.isTitularOnSessionDate,
            evaluatedAt: new Date().toISOString(),
          })
          car2CreditedInRound = true
        }
      }
    }
  }

  return credits
}

/**
 * Calcula o resumo consolidado de cotas de novatos para uma equipe na temporada:
 * - Carro 1: X/2;
 * - Carro 2: Y/2;
 * - Total: Z/4;
 * - Pendências: N (sem compensação cruzada: max(0, 2 - X) + max(0, 2 - Y));
 * - Multa projetada: N × rookieFpFineUsd (padrão US$ 100.000).
 */
export function calculateTeamRookieQuotaSummary(params: {
  teamId: string
  teamName?: string
  events: SeasonEventRecord[]
  career: CareerRecord
  careerState?: CareerStateRecord | null
  rookieMaxAge: number
  rookieFpFineUsd?: number
  receipts?: Array<import('@/services/career').CareerReceiptRecord | Record<string, unknown>>
}): TeamRookieQuotaSummary {
  const {
    teamId,
    teamName,
    events,
    career,
    careerState,
    rookieMaxAge,
    rookieFpFineUsd = CANONICAL_ROOKIE_CONFIG.defaultFineUsd,
    receipts,
  } = params

  const allCredits: RookieParticipationCredit[] = []
  const roundCar1Seen = new Set<number>()
  const roundCar2Seen = new Set<number>()

  // Ordena por round
  const sortedEvents = [...events].sort((a, b) => a.round - b.round)

  for (const ev of sortedEvents) {
    const evCredits = extractRookieParticipationsFromEvent({
      event: ev,
      career,
      careerState,
      rookieMaxAge,
      receipts,
    })

    for (const c of evCredits) {
      if (c.teamId !== teamId) continue

      if (c.carIndex === 1 && !roundCar1Seen.has(c.round)) {
        roundCar1Seen.add(c.round)
        allCredits.push(c)
      } else if (c.carIndex === 2 && !roundCar2Seen.has(c.round)) {
        roundCar2Seen.add(c.round)
        allCredits.push(c)
      }
    }
  }

  const car1Credits = allCredits.filter((c) => c.carIndex === 1).length
  const car2Credits = allCredits.filter((c) => c.carIndex === 2).length
  const totalCredits = car1Credits + car2Credits

  const car1Pending = Math.max(
    0,
    CANONICAL_ROOKIE_CONFIG.requiredParticipationsPerCar - car1Credits,
  )
  const car2Pending = Math.max(
    0,
    CANONICAL_ROOKIE_CONFIG.requiredParticipationsPerCar - car2Credits,
  )
  const totalPending = car1Pending + car2Pending
  const projectedFineUsd = totalPending * rookieFpFineUsd

  return {
    teamId,
    teamName,
    car1Credits,
    car2Credits,
    totalCredits,
    car1Required: CANONICAL_ROOKIE_CONFIG.requiredParticipationsPerCar,
    car2Required: CANONICAL_ROOKIE_CONFIG.requiredParticipationsPerCar,
    totalRequired: CANONICAL_ROOKIE_CONFIG.requiredTotalParticipations,
    car1Pending,
    car2Pending,
    totalPending,
    finePerPendingUsd: rookieFpFineUsd,
    projectedFineUsd,
    participations: allCredits,
  }
}

/**
 * ROOKIE-FP-QUOTA-01B: Resolução regulamentar da multa por descumprimento de cota
 * Lê a multa unitária ESTRITAMENTE do snapshot regulamentar congelado da carreira/temporada
 * (rookie_fp_fine_usd ou rules_frozen.rookieFpFineUsd), NUNCA lendo a config atual do ADM
 * para temporadas passadas ou encerradas.
 */
export function resolveSnapshotRookieFineUsd(career: CareerRecord): number {
  const direct = career.rookie_fp_fine_usd
  if (typeof direct === 'number' && direct >= 0) {
    return Math.round(direct)
  }
  const rf = (career.rules_frozen as { rookieFpFineUsd?: number } | undefined)?.rookieFpFineUsd
  if (typeof rf === 'number' && rf >= 0) {
    return Math.round(rf)
  }
  return CANONICAL_ROOKIE_CONFIG.defaultFineUsd
}

/**
 * ROOKIE-FP-QUOTA-01B: Resolução regulamentar da idade limite do novato
 * Lê estritamente do snapshot congelado da carreira/temporada.
 */
export function resolveSnapshotRookieMaxAge(career: CareerRecord): number {
  const direct = career.rookie_max_age
  if (typeof direct === 'number' && direct >= 16 && direct <= 40) {
    return Math.round(direct)
  }
  const rf = (career.rules_frozen as { rookieMaxAge?: number } | undefined)?.rookieMaxAge
  if (typeof rf === 'number' && rf >= 16 && rf <= 40) {
    return Math.round(rf)
  }
  return CANONICAL_ROOKIE_CONFIG.defaultMaxAge
}

/**
 * ROOKIE-FP-QUOTA-01B: Calcula e liquida a multa financeira no fechamento definitivo da temporada.
 *
 * REGRAS CRÍTICAS:
 * 1. Utilizar exclusivamente os créditos canônicos do rookieQuotaService.
 * 2. Calcular separadamente a pendência de cada carro (max(0, 2 - C1) + max(0, 2 - C2)), sem compensação cruzada.
 * 3. Multa = faltas × rookie_fp_fine_usd do snapshot da temporada (não lê config atual do ADM).
 * 4. Padrão: US$ 100.000 por falta.
 * 5. Debitar apenas no encerramento definitivo da temporada via careerService.executeFinancialOperation.
 * 6. Idempotência estrita: se a chave 'ROOKIE_QUOTA_FINE_{careerId}_{seasonYear}' já foi processada,
 *    retorna o recibo anterior sem novo débito financeiro.
 * 7. Lançamento auditável com: equipe, carreira, temporada, faltas, valor unitário e total.
 * 8. Não altera pontuação, classificação ou resultados esportivos.
 * 9. Preserva histórico de temporadas anteriores.
 *
 * DEPENDÊNCIA/DOCUMENTAÇÃO TÉCNICA - EQUIPES DA IA:
 * A regra financeira é universal e rigorosamente igual para todas as equipes da F1.
 * REGISTRO EXPRESSO: A funcionalidade de contratação e escalação autônoma de pilotos novatos
 * em treinos livres pela IA ainda NÃO existe no motor do simulador.
 * Conforme determinação do regulamento APEX, NÃO inventamos participações fictícias para a IA
 * nem concedemos isenções ocultas: caso a IA não tenha escalado novatos elegíveis,
 * ela acumula a pendência integral (4 faltas) e incorre na mesma multa regulamentar (US$ 400.000).
 */
export async function settleSeasonRookieQuotaFine(params: {
  career: CareerRecord
  season: { id?: string; year: number }
  events: SeasonEventRecord[]
  careerState?: CareerStateRecord | null
  teamId?: string
  receipts?: Array<import('@/services/career').CareerReceiptRecord | Record<string, unknown>>
  financialService?: {
    executeOperation?: (op: {
      careerId: string
      idempotencyKey: string
      actionType: string
      cost: number
      income: number
      countsAgainstCostCap?: boolean
      description?: string
      metadata?: Record<string, unknown>
    }) => Promise<{
      state: { cash_balance: number }
      receipt: import('@/services/career').CareerReceiptRecord
      idempotentReplayed: boolean
    }>
    executeFinancialOperation?: (op: {
      careerId: string
      idempotencyKey: string
      actionType: string
      cost?: number
      income?: number
      countsAgainstCostCap?: boolean
      description?: string
      metadata?: Record<string, unknown>
    }) => Promise<{
      state: import('@/services/career').CareerStateRecord
      receipt: import('@/services/career').CareerReceiptRecord
      idempotentReplayed: boolean
    }>
  }
}): Promise<RookieQuotaFineSettlementResult> {
  const { career, season, events, careerState, financialService } = params
  const targetTeamId = params.teamId || career.managed_team_id
  const targetTeamConfig = career.teams_config_frozen?.find((t) => t.teamId === targetTeamId)
  const targetTeamName = targetTeamConfig?.teamName || `Equipe ${targetTeamId}`

  const snapshotFineUsd = resolveSnapshotRookieFineUsd(career)
  const snapshotMaxAge = resolveSnapshotRookieMaxAge(career)

  // 1. Apuração canônica das cotas para a equipe
  const summary = calculateTeamRookieQuotaSummary({
    teamId: targetTeamId,
    teamName: targetTeamName,
    events,
    career,
    careerState,
    rookieMaxAge: snapshotMaxAge,
    rookieFpFineUsd: snapshotFineUsd,
    receipts: params.receipts,
  })

  const totalPending = summary.totalPending
  const totalFineUsd = summary.projectedFineUsd
  const idempotencyKey = `ROOKIE_QUOTA_FINE_${career.id}_${season.year}_${targetTeamId}`
  const nowIso = new Date().toISOString()

  const auditTrail: RookieQuotaFineSettlementResult['auditTrail'] = {
    actionType: 'ROOKIE_QUOTA_FINE',
    team: targetTeamName,
    career: career.name || career.id,
    season: season.year,
    pendingCount: totalPending,
    unitFineUsd: snapshotFineUsd,
    totalFineUsd,
    executedAt: nowIso,
  }

  // 2. Se for a equipe gerenciada pelo jogador, debita via sistema financeiro canônico
  // Para equipes da IA, calculamos e auditamos sem alterar o caixa do jogador
  if (targetTeamId === career.managed_team_id) {
    const currentCash = careerState?.cash_balance ?? 0
    const reservedCash = careerState?.reserved_cash ?? 0
    const effectiveAvailableCash = currentCash - reservedCash

    // ROOKIE-FP-QUOTA-FIN-01B1: Transferência de multas como dívida financeira
    // Quando a equipe não possui caixa disponível suficiente para liquidação integral:
    // - O pagamento imediato é US$ 0 (sem pagamento parcial automático)
    // - A dívida integral (US$ totalFineUsd) é constituída no sistema financeiro canônico (contracts_ledger.debts)
    // - O saldo em caixa é preservado (não fica negativo, não cria dinheiro falso)
    // - A transição anual é PERMITIDA (settled = true, status = 'TRANSFERRED_AS_DEBT')
    // - Idempotente: se já transferida para a mesma chave, reusa a obrigação existente
    if (totalFineUsd > 0 && careerState && effectiveAvailableCash < totalFineUsd) {
      const nextSeasonYear = season.year + 1
      const debtId = `DEBT_${idempotencyKey}`

      const existingDebts = careerState.contracts_ledger?.debts || []
      const existingDebt = existingDebts.find(
        (d) => d.idempotencyKey === idempotencyKey || d.id === debtId,
      )

      const debtObligation: import('@/services/career').FinancialDebtObligation = existingDebt || {
        id: debtId,
        careerId: career.id,
        originSeasonYear: season.year,
        targetSeasonYear: nextSeasonYear,
        teamId: targetTeamId,
        teamName: targetTeamName,
        category: 'ROOKIE_QUOTA_FINE',
        originalAmountUsd: totalFineUsd,
        paidAmountUsd: 0,
        remainingDebtUsd: totalFineUsd,
        status: 'TRANSFERRED',
        countsAgainstCostCap: false,
        idempotencyKey,
        createdAt: nowIso,
        updatedAt: nowIso,
        notes: `Multa de cota de novatos da Temporada ${season.year} transferida como dívida para ${nextSeasonYear} por insuficiência de caixa (Disponível: US$ ${effectiveAvailableCash.toLocaleString('pt-BR')}, Multa: US$ ${totalFineUsd.toLocaleString('pt-BR')}).`,
      }

      // Persistir na carreira canônica se não estava presente
      if (!existingDebt) {
        const updatedDebts = [...existingDebts, debtObligation]
        careerState.contracts_ledger = {
          ...careerState.contracts_ledger,
          debts: updatedDebts,
        }

        // Se o PocketBase estiver acessível no runtime, atualiza career_state
        try {
          const { careerService } = await import('@/services/career')
          await careerService.updateCareerState(career.id, {
            contracts_ledger: careerState.contracts_ledger,
          })
        } catch {
          // Em testes isolados ou sem backend conectado, o careerState já está atualizado em memória
        }
      }

      return {
        careerId: career.id,
        seasonYear: season.year,
        seasonId: season.id,
        teamId: targetTeamId,
        teamName: targetTeamName,
        car1Credits: summary.car1Credits,
        car2Credits: summary.car2Credits,
        totalCredits: summary.totalCredits,
        car1Pending: summary.car1Pending,
        car2Pending: summary.car2Pending,
        totalPending,
        fineUnitUsd: snapshotFineUsd,
        totalFineUsd,
        idempotencyKey,
        settled: true,
        alreadyProcessed: Boolean(existingDebt),
        status: 'TRANSFERRED_AS_DEBT',
        debtObligation,
        financialObligation: {
          obligationStatus: 'TRANSFERRED_AS_DEBT',
          requiredFineUsd: totalFineUsd,
          availableCashUsd: effectiveAvailableCash,
          shortfallUsd: totalFineUsd - effectiveAvailableCash,
          debtAmountUsd: totalFineUsd,
          paidAmountUsd: 0,
          countsAgainstCostCap: false,
        },
        newCashBalance: currentCash,
        auditTrail: {
          actionType: 'ROOKIE_QUOTA_DEBT_TRANSFERRED',
          team: targetTeamName,
          career: career.name || career.id,
          season: season.year,
          pendingCount: totalPending,
          unitFineUsd: snapshotFineUsd,
          totalFineUsd,
          debtConstituidaUsd: totalFineUsd,
          executedAt: nowIso,
        },
      }
    }

    try {
      let finRes: {
        state?: { cash_balance: number }
        receipt?: { id: string }
        idempotentReplayed: boolean
      }

      if (financialService) {
        if (typeof financialService.executeOperation === 'function') {
          finRes = await financialService.executeOperation({
            careerId: career.id,
            idempotencyKey,
            actionType: 'ROOKIE_QUOTA_FINE',
            cost: totalFineUsd,
            income: 0,
            countsAgainstCostCap: false,
            description:
              totalFineUsd > 0
                ? `Multa Regulamentar FIA: Descumprimento de cota de novatos em TL na Temporada ${season.year} (${totalPending} participações faltantes: C1=${summary.car1Pending}, C2=${summary.car2Pending})`
                : `Cota de novatos em TL integralmente cumprida na Temporada ${season.year} (Sem multa)`,
            metadata: {
              teamId: targetTeamId,
              teamName: targetTeamName,
              seasonYear: season.year,
              seasonId: season.id,
              car1Credits: summary.car1Credits,
              car2Credits: summary.car2Credits,
              totalCredits: summary.totalCredits,
              car1Pending: summary.car1Pending,
              car2Pending: summary.car2Pending,
              totalPending,
              fineUnitUsd: snapshotFineUsd,
              totalFineUsd,
              auditTrail,
            },
          })
        } else if (typeof financialService.executeFinancialOperation === 'function') {
          finRes = await financialService.executeFinancialOperation({
            careerId: career.id,
            idempotencyKey,
            actionType: 'ROOKIE_QUOTA_FINE',
            cost: totalFineUsd,
            income: 0,
            countsAgainstCostCap: false,
            description:
              totalFineUsd > 0
                ? `Multa Regulamentar FIA: Descumprimento de cota de novatos em TL na Temporada ${season.year} (${totalPending} participações faltantes: C1=${summary.car1Pending}, C2=${summary.car2Pending})`
                : `Cota de novatos em TL integralmente cumprida na Temporada ${season.year} (Sem multa)`,
            metadata: {
              teamId: targetTeamId,
              teamName: targetTeamName,
              seasonYear: season.year,
              seasonId: season.id,
              car1Credits: summary.car1Credits,
              car2Credits: summary.car2Credits,
              totalCredits: summary.totalCredits,
              car1Pending: summary.car1Pending,
              car2Pending: summary.car2Pending,
              totalPending,
              fineUnitUsd: snapshotFineUsd,
              totalFineUsd,
              auditTrail,
            },
          })
        } else {
          throw new Error('financialService fornecido sem método executeOperation')
        }
      } else {
        const { careerService } = await import('@/services/career')
        finRes = await careerService.executeFinancialOperation({
          careerId: career.id,
          idempotencyKey,
          actionType: 'ROOKIE_QUOTA_FINE',
          cost: totalFineUsd,
          income: 0,
          countsAgainstCostCap: false,
          description:
            totalFineUsd > 0
              ? `Multa Regulamentar FIA: Descumprimento de cota de novatos em TL na Temporada ${season.year} (${totalPending} participações faltantes: C1=${summary.car1Pending}, C2=${summary.car2Pending})`
              : `Cota de novatos em TL integralmente cumprida na Temporada ${season.year} (Sem multa)`,
          metadata: {
            teamId: targetTeamId,
            teamName: targetTeamName,
            seasonYear: season.year,
            seasonId: season.id,
            car1Credits: summary.car1Credits,
            car2Credits: summary.car2Credits,
            totalCredits: summary.totalCredits,
            car1Pending: summary.car1Pending,
            car2Pending: summary.car2Pending,
            totalPending,
            fineUnitUsd: snapshotFineUsd,
            totalFineUsd,
            auditTrail,
          },
        })
      }

      return {
        careerId: career.id,
        seasonYear: season.year,
        seasonId: season.id,
        teamId: targetTeamId,
        teamName: targetTeamName,
        car1Credits: summary.car1Credits,
        car2Credits: summary.car2Credits,
        totalCredits: summary.totalCredits,
        car1Pending: summary.car1Pending,
        car2Pending: summary.car2Pending,
        totalPending,
        fineUnitUsd: snapshotFineUsd,
        totalFineUsd,
        idempotencyKey,
        settled: true,
        alreadyProcessed: finRes.idempotentReplayed,
        receiptId: finRes.receipt?.id,
        newCashBalance: finRes.state?.cash_balance,
        status: 'SETTLED',
        financialObligation: {
          obligationStatus: 'SETTLED',
          requiredFineUsd: totalFineUsd,
          availableCashUsd: finRes.state?.cash_balance ?? currentCash,
          shortfallUsd: 0,
          countsAgainstCostCap: false,
        },
        auditTrail,
      }
    } catch (finErr: unknown) {
      const errMsg = finErr instanceof Error ? finErr.message : String(finErr)
      const isInsufficientCash =
        errMsg.includes('INV-05') ||
        errMsg.includes('insuficiente') ||
        errMsg.includes('insufficient')

      if (isInsufficientCash) {
        return {
          careerId: career.id,
          seasonYear: season.year,
          seasonId: season.id,
          teamId: targetTeamId,
          teamName: targetTeamName,
          car1Credits: summary.car1Credits,
          car2Credits: summary.car2Credits,
          totalCredits: summary.totalCredits,
          car1Pending: summary.car1Pending,
          car2Pending: summary.car2Pending,
          totalPending,
          fineUnitUsd: snapshotFineUsd,
          totalFineUsd,
          idempotencyKey,
          settled: false,
          alreadyProcessed: false,
          status: 'BLOCKED_INSUFFICIENT_FUNDS',
          blockedReason: `Bloqueio financeiro regulamentar (INV-05): ${errMsg}. A obrigação permanece ativa e o encerramento da temporada não pode ser concluído sem fundos suficientes.`,
          financialObligation: {
            obligationStatus: 'BLOCKED_PENDING',
            requiredFineUsd: totalFineUsd,
            availableCashUsd: effectiveAvailableCash,
            shortfallUsd: Math.max(0, totalFineUsd - effectiveAvailableCash),
            countsAgainstCostCap: false,
          },
          newCashBalance: currentCash,
          auditTrail,
        }
      }

      throw finErr
    }
  }

  // Equipes da IA: auditável e idempotente
  return {
    careerId: career.id,
    seasonYear: season.year,
    seasonId: season.id,
    teamId: targetTeamId,
    teamName: targetTeamName,
    car1Credits: summary.car1Credits,
    car2Credits: summary.car2Credits,
    totalCredits: summary.totalCredits,
    car1Pending: summary.car1Pending,
    car2Pending: summary.car2Pending,
    totalPending,
    fineUnitUsd: snapshotFineUsd,
    totalFineUsd,
    idempotencyKey,
    settled: true,
    alreadyProcessed: false,
    status: 'SETTLED',
    financialObligation: {
      obligationStatus: 'SETTLED',
      requiredFineUsd: totalFineUsd,
      availableCashUsd: 0,
      shortfallUsd: 0,
      countsAgainstCostCap: false,
    },
    auditTrail,
  }
}
