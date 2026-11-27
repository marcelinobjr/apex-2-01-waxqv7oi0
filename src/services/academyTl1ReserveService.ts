/**
 * src/services/academyTl1ReserveService.ts
 *
 * APEX GP MANAGER 2.0 — Ticket ACADEMY-TL1-RESERVE-01
 * Serviço canônico de elegibilidade e escalação de pilotas da F1 Academy
 * e pilotos de formação para o Treino Livre 1 (TL1) da F1.
 *
 * REGRAS OBRIGATÓRIAS:
 * 1. Reuso integral do sistema RESERVE-TL1 (weekendStateService, lineupResolver, telemetria, recibos).
 * 2. Vínculo contratual estrito: apenas pilotas/pilotos com vínculo na equipe gerenciada são elegíveis.
 * 3. Distinção entre autorização de TL1 (DRIVER-LICENCE-02A: idade >= 17) e Superlicença completa.
 * 4. Cota de novatos (ROOKIE-FP-QUOTA): idade <= 22 credita cota; > 22 roda no TL1 para km mas NÃO credita.
 * 5. Hidratação mandatória de procedural drivers (C7) antes da montagem de listas.
 */

import { type Driver, findCanonicalDriver } from '@/data/game'
import { type CareerRecord, type CareerStateRecord } from '@/services/career'
import { type DriverContractRecord } from '@/services/driverMarketService'
import { registerProceduralDrivers } from '@/services/rookieRegistry'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { ROOKIE_FP_QUOTA_REGULATORY_CONFIG } from '@/services/rookieQuotaConfigService'

export interface Tl1CandidateEvaluation {
  driverId: string
  driverName: string
  age: number | null
  sourceType: 'RESERVE_CONTRACT' | 'ACADEMY_FORMATION' | 'FEEDER_AFFILIATE' | 'OTHER'
  isLinkedToTeam: boolean
  isEligibleForTl1: boolean
  restrictionReason?: string
  creditsRookieQuota: boolean
  rookieQuotaNote: string
  rawDriver?: Driver | null
}

export interface Tl1CandidatesSummary {
  eligibleCandidates: Tl1CandidateEvaluation[]
  ineligibleCandidates: Tl1CandidateEvaluation[]
  selectedReserveId?: string
}

/**
 * Garante que pilotos procedurais registrados no contracts_ledger estejam
 * devidamente hidratados na memória para que findCanonicalDriver consiga resolvê-los.
 * (Lacuna C7 da verificação prévia)
 */
export function ensureProceduralDriversHydrated(careerState?: CareerStateRecord | null): void {
  if (!careerState?.contracts_ledger) return
  const ledger = careerState.contracts_ledger as any
  const generatedRookies = ledger.generatedRookies || ledger.rookieRegistry || []
  if (Array.isArray(generatedRookies) && generatedRookies.length > 0) {
    registerProceduralDrivers(generatedRookies)
  }
}

/**
 * Avalia a elegibilidade de um piloto/pilota para pilotar no TL1 pela equipe gerenciada.
 */
export function evaluateTl1Candidate(params: {
  driverId: string
  career: CareerRecord
  careerState: CareerStateRecord | null
  contracts?: DriverContractRecord[] | null
  sourceType?: 'RESERVE_CONTRACT' | 'ACADEMY_FORMATION' | 'FEEDER_AFFILIATE' | 'OTHER'
}): Tl1CandidateEvaluation {
  const { driverId, career, careerState, contracts, sourceType = 'OTHER' } = params

  ensureProceduralDriversHydrated(careerState)

  const canon = findCanonicalDriver(driverId)
  const canonId = canon?.id || driverId
  const driverName = canon?.nome || `Piloto ${driverId}`

  const ledger = (careerState?.contracts_ledger || {}) as any
  const managedTeamId = career.managed_team_id

  // 1. Verificar vínculo com a equipe gerenciada
  let isLinkedToTeam = false

  // A. É o reserva contratado oficial do ledger
  if (ledger.reserveDriver?.driverId) {
    const resId =
      findCanonicalDriver(ledger.reserveDriver.driverId)?.id || ledger.reserveDriver.driverId
    if (resId === canonId) {
      isLinkedToTeam = true
    }
  }

  // B. Possui contrato formal com a equipe (role = 'RESERVE' ou 'ACADEMY')
  if (!isLinkedToTeam && contracts && contracts.length > 0) {
    const hasContract = contracts.some(
      (c) =>
        c.team_id === managedTeamId &&
        (c.driver_id === canonId || c.driver_id === driverId) &&
        c.contract_status === 'ACTIVE' &&
        (c.role === 'RESERVE' || (c as any).role === 'ACADEMY'),
    )
    if (hasContract) isLinkedToTeam = true
  }

  // C. É pilota/piloto da academia da própria equipe (formation contract)
  // TL1-POOL-FIX-01 (12/11/2026): o vínculo exige (1) a entrada ser da equipe
  // gerenciada e (2) o vínculo estar ATIVO. Medido no banco: `academyDrivers`
  // guarda também entradas RELEASED (dispensadas) — sem o filtro de status o
  // piloto dispensado continuava "Elegível" no TL1 (caso Kimi Antonelli
  // pil_0003 RELEASED em team_0006). `!ad.teamId` também não pode contar como
  // vínculo com a equipe: entrada sem dono não é da sua equipe.
  if (!isLinkedToTeam && Array.isArray(ledger.academyDrivers)) {
    const hasAcademyLink = ledger.academyDrivers.some((ad: any) => {
      const adId = ad.driverId || ad.id
      const adCanon = findCanonicalDriver(adId || '')?.id || adId
      const sameDriver = adCanon === canonId || adId === canonId || adId === driverId
      const belongToTeam = ad.teamId === managedTeamId
      const isActiveLink = ad.status === undefined || ad.status === 'ACTIVE'
      return sameDriver && belongToTeam && isActiveLink
    })
    if (hasAcademyLink) isLinkedToTeam = true
  }

  // 2. Verificar se já é titular ativo da equipe (titular não é "reserva" substituto)
  const d1Id = ledger.driver1?.driverId
    ? findCanonicalDriver(ledger.driver1.driverId)?.id || ledger.driver1.driverId
    : null
  const d2Id = ledger.driver2?.driverId
    ? findCanonicalDriver(ledger.driver2.driverId)?.id || ledger.driver2.driverId
    : null
  const isTitular = canonId === d1Id || canonId === d2Id

  // 3. Avaliação esportiva de superlicença / autorização TL1 da FIA
  const licEval = evaluateDriverSuperlicenceEligibility({
    driverId: canonId,
    career,
    careerState,
  })

  // 4. Barreira de aposentadoria (RETIRED)
  const lifecycles = ledger.driverLifecycles
  const lc = lifecycles?.[canonId] || lifecycles?.[driverId]
  const isRetired = lc?.status === 'RETIRED'

  // Determinar elegibilidade e motivo de restrição
  let isEligible = true
  let restrictionReason: string | undefined = undefined

  if (!isLinkedToTeam) {
    isEligible = false
    restrictionReason = 'Sem vínculo contratual ou de formação com a equipe.'
  } else if (isTitular) {
    isEligible = false
    restrictionReason = 'Piloto já é titular ativo da equipe no fim de semana.'
  } else if (isRetired) {
    isEligible = false
    restrictionReason = 'Piloto aposentado (RETIRED) do automobilismo profissional.'
  } else if (!licEval.allowedSessions.freePractice1) {
    isEligible = false
    restrictionReason =
      licEval.missingRequirementsFp.join(' ') ||
      'Não cumpre os requisitos regulamentares da FIA para Treinos Livres.'
  }

  // 5. Cota de Novatos (ROOKIE-FP-QUOTA-01A):
  // Idade máxima regulamentar para novatos (padrão 22 anos)
  const maxAge = ROOKIE_FP_QUOTA_REGULATORY_CONFIG.maxRookieAge || 22
  const age = licEval.age
  const creditsRookieQuota = isEligible && age !== null && age <= maxAge

  let rookieQuotaNote: string
  if (!isEligible) {
    rookieQuotaNote = 'Inelegível para participação no TL1.'
  } else if (creditsRookieQuota) {
    rookieQuotaNote = `Idade regulamentar (${age} anos <= ${maxAge}): CREDITA cota oficial de novatos FIA.`
  } else {
    rookieQuotaNote = `Idade (${age ?? 'N/D'} anos > ${maxAge}): ACUMULA km de licença, mas NÃO credita cota de novatos.`
  }

  return {
    driverId: canonId,
    driverName,
    age,
    sourceType,
    isLinkedToTeam,
    isEligibleForTl1: isEligible,
    restrictionReason,
    creditsRookieQuota,
    rookieQuotaNote,
    rawDriver: canon || null,
  }
}

/**
 * Compila a lista de todos os candidatos potenciais da equipe e da pirâmide (Academy, Reserva, etc.),
 * separando em elegíveis e inelegíveis com os respectivos motivos regulamentares.
 */
export function getTl1CandidatesPool(params: {
  career: CareerRecord
  careerState: CareerStateRecord | null
  contracts?: DriverContractRecord[] | null
}): Tl1CandidatesSummary {
  const { career, careerState, contracts } = params

  ensureProceduralDriversHydrated(careerState)

  const ledger = (careerState?.contracts_ledger || {}) as any
  const seenIds = new Set<string>()
  const candidates: Tl1CandidateEvaluation[] = []

  // 1. Piloto Reserva contratado oficial da equipe
  if (ledger.reserveDriver?.driverId) {
    const rawId = ledger.reserveDriver.driverId
    const canonId = findCanonicalDriver(rawId)?.id || rawId
    if (!seenIds.has(canonId)) {
      seenIds.add(canonId)
      candidates.push(
        evaluateTl1Candidate({
          driverId: canonId,
          career,
          careerState,
          contracts,
          sourceType: 'RESERVE_CONTRACT',
        }),
      )
    }
  }

  // 2. Contratos de reserva nos contratos vigentes
  if (contracts && contracts.length > 0) {
    for (const c of contracts) {
      if (
        c.team_id === career.managed_team_id &&
        c.contract_status === 'ACTIVE' &&
        (c.role === 'RESERVE' || (c as any).role === 'ACADEMY')
      ) {
        const canonId = findCanonicalDriver(c.driver_id)?.id || c.driver_id
        if (!seenIds.has(canonId)) {
          seenIds.add(canonId)
          candidates.push(
            evaluateTl1Candidate({
              driverId: canonId,
              career,
              careerState,
              contracts,
              sourceType: c.role === 'RESERVE' ? 'RESERVE_CONTRACT' : 'ACADEMY_FORMATION',
            }),
          )
        }
      }
    }
  }

  // 3. Pilotas e pilotos da Academia de formação da própria equipe
  // TL1-POOL-FIX-01: só entram vínculos ATIVOS da equipe gerenciada. Entradas
  // RELEASED e vínculos de outra equipe ficam fora do pool — é o que fazia a
  // lista mostrar 6 "elegíveis" quando a Academia tem 3 pilotos ativos.
  if (Array.isArray(ledger.academyDrivers)) {
    for (const ad of ledger.academyDrivers) {
      const rawId = ad.driverId || ad.id
      const belongsToManagedTeam = ad.teamId === career.managed_team_id
      const isActiveLink = ad.status === undefined || ad.status === 'ACTIVE'
      if (rawId && belongsToManagedTeam && isActiveLink) {
        const canonId = findCanonicalDriver(rawId)?.id || rawId
        if (!seenIds.has(canonId)) {
          seenIds.add(canonId)
          candidates.push(
            evaluateTl1Candidate({
              driverId: canonId,
              career,
              careerState,
              contracts,
              sourceType: 'ACADEMY_FORMATION',
            }),
          )
        }
      }
    }
  }

  // 4. Pilotas da F1 Academy (série de base) - apenas as da própria equipe
  // TL1-POOL-FIX-01: a versão anterior varria TODAS as equipes da série e
  // despejava as pilotas de terceiros no pool. Sem vínculo elas viravam
  // "Inelegíveis" por engano e poluíam a tela. Agora só a equipe gerenciada
  // (quando ela própria tem vaga na F1 Academy) entra na lista.
  const academySeriesTeams =
    (ledger.academySeriesState?.teams as any[]) ||
    (ledger.academyState?.seasons?.[String(career.current_year || 2026)]?.teams as any[]) ||
    []
  if (Array.isArray(academySeriesTeams)) {
    for (const teamEntry of academySeriesTeams) {
      if (teamEntry?.teamId !== career.managed_team_id) continue
      const dIds = [teamEntry.driver1Id, teamEntry.driver2Id, teamEntry.reserveDriverId].filter(
        Boolean,
      )
      for (const dId of dIds) {
        const canonId = findCanonicalDriver(dId)?.id || dId
        if (!seenIds.has(canonId)) {
          seenIds.add(canonId)
          candidates.push(
            evaluateTl1Candidate({
              driverId: canonId,
              career,
              careerState,
              contracts,
              sourceType: 'FEEDER_AFFILIATE',
            }),
          )
        }
      }
    }
  }

  const eligibleCandidates = candidates.filter((c) => c.isEligibleForTl1)
  const ineligibleCandidates = candidates.filter((c) => !c.isEligibleForTl1)

  return {
    eligibleCandidates,
    ineligibleCandidates,
  }
}
