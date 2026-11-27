/**
 * APEX GP MANAGER 2.0 — DRIVER-ANNUAL-PROGRESSION-01
 *
 * Serviço canônico de evolução e declínio anual determinístico de atributos de pilotos.
 * Integrado na transição de temporada (closeAndTransitionSeason).
 *
 * Invariantes rígidos:
 * - Determinístico: seed baseada em "careerId + year + driverId"
 * - Idempotente: receipt "DRIVER_ANNUAL_PROGRESSION_{careerId}_{year}"
 * - Potencial oculto: nenhum atributo ultrapassa potentialMax; potentialMax e developmentRate NUNCA expostos na UI
 * - Curva de idade progressiva (não degraus rígidos)
 * - Veteranos perdem ritmo/físico mas mantêm ou ganham consistência/technicalFeedback
 * - Anti-double-count para Academy (considera accumulatedDevelopment)
 * - Fator de uso real (titular x reserva x TPC x TL)
 */

import type { Driver, DriverAttributes } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import { registerProceduralDriver } from '@/services/rookieRegistry'

export type DriverProgressionReasonCode =
  | 'YOUNG_DEVELOPMENT'
  | 'PEAK_DEVELOPMENT'
  | 'STABLE'
  | 'VETERAN_DECLINE'
  | 'ACADEMY_DEVELOPMENT'
  | 'LIMITED_USAGE'
  | 'HIGH_USAGE'

export const CANONICAL_PROGRESSION_ATTRIBUTES: Array<
  keyof Omit<DriverAttributes, 'potentialMax' | 'developmentRate' | 'personality'>
> = [
  'qualifyingPace',
  'racePace',
  'consistency',
  'starts',
  'overtaking',
  'defending',
  'wetWeather',
  'tyreManagement',
  'adaptability',
  'technicalFeedback',
  'pressureControl',
  'teamwork',
]

// Grupos conceituais (lógica interna, não persistir como tipo isolado)
export const ATTRIBUTE_GROUPS = {
  performance: ['qualifyingPace', 'racePace', 'starts', 'overtaking', 'defending'] as const,
  technical: ['tyreManagement', 'adaptability', 'wetWeather'] as const,
  experience: ['consistency', 'technicalFeedback', 'pressureControl', 'teamwork'] as const,
}

export interface DriverProgressionSnapshot {
  driverId: string
  seasonYear: number
  age: number
  beforeAttributes: Record<string, number>
  afterAttributes: Record<string, number>
  deltas: Record<string, number>
  overallBefore: number
  overallAfter: number
  developmentRate: number
  usageFactor: number
  reasons: DriverProgressionReasonCode[]
  reasonSummary: string
  appliedAt: string
}

export interface DriverUsageStats {
  gpsDisputed: number
  sprintsDisputed: number
  practiceSessions: number
  tpcSessions: number
  isTitular: boolean
  isReserve: boolean
  isAcademy: boolean
  academyAccumulatedDevelopment?: number
  isAcademySeriesRaceDriver?: boolean
  isAcademySeriesReserve?: boolean
  academySeriesRacesCount?: number
}

/**
 * PRNG determinístico mulberry32
 */
function createSeededRandom(seedStr: string): () => number {
  let h = 0
  for (let i = 0; i < seedStr.length; i++) {
    h = (Math.imul(31, h) + seedStr.charCodeAt(i)) | 0
  }
  let a = h >>> 0
  return function () {
    let t = (a += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Calcula a média simples (overall) dos 12 atributos canônicos
 */
export function calculateDriverOverall(attrs: Partial<DriverAttributes>): number {
  let sum = 0
  let count = 0
  for (const key of CANONICAL_PROGRESSION_ATTRIBUTES) {
    const val = attrs[key]
    if (typeof val === 'number') {
      sum += val
      count++
    }
  }
  return count > 0 ? Math.round(sum / count) : 70
}

/**
 * Calcula o fator de utilização esportiva real (0.2 a 1.25)
 */
export function calculateDriverUsageFactor(stats: DriverUsageStats): number {
  if (stats.isTitular) {
    // Titular ativo com GPs disputados
    const gpWeight = Math.min(1.0, (stats.gpsDisputed || 0) / 20)
    const practiceWeight = Math.min(0.15, (stats.practiceSessions || 0) * 0.01)
    const tpcBonus = Math.min(0.1, (stats.tpcSessions || 0) * 0.05)
    return Math.min(1.25, Math.max(0.7, 0.75 + gpWeight * 0.35 + practiceWeight + tpcBonus))
  }

  if (stats.isReserve) {
    // Reserva: não fica congelado, ganho pequeno por treinamento/simulador/atividades técnicas
    const baseReserve = 0.35
    const practiceWeight = Math.min(0.25, (stats.practiceSessions || 0) * 0.05)
    const gpWeight = Math.min(0.3, (stats.gpsDisputed || 0) * 0.1)
    const tpcBonus = Math.min(0.15, (stats.tpcSessions || 0) * 0.05)
    return Math.min(0.85, Math.max(0.3, baseReserve + practiceWeight + gpWeight + tpcBonus))
  }

  if (stats.isAcademySeriesRaceDriver) {
    // ACADEMY-SERIES-01: Piloto titular da Fórmula Academy simulada
    // Temporada competitiva real (maior que reserva parado ~0.35, menor ou equivalente a F1 ~0.75-1.10)
    // Janela balanceada: 0.65 a 0.85
    const racesWeight = Math.min(0.2, ((stats.academySeriesRacesCount ?? 12) / 12) * 0.2)
    return Math.min(0.85, Math.max(0.65, 0.65 + racesWeight))
  }

  if (stats.isAcademySeriesReserve) {
    // Reserva da Academy
    return 0.35
  }

  if (stats.isAcademy) {
    // Piloto da academia (vínculo de formação da equipe do jogador)
    const tpcBonus = Math.min(0.25, (stats.tpcSessions || 0) * 0.06)
    const practiceBonus = Math.min(0.2, (stats.practiceSessions || 0) * 0.05)
    return Math.min(0.8, Math.max(0.35, 0.4 + tpcBonus + practiceBonus))
  }

  // Piloto sem vínculo ativo ou livre
  const tpcBonus = Math.min(0.1, (stats.tpcSessions || 0) * 0.05)
  return Math.min(0.5, Math.max(0.2, 0.25 + tpcBonus))
}

/**
 * Obtém os atributos canônicos atuais do piloto considerando overrides persistidos no contracts_ledger
 */
export function getDriverCurrentAttributes(
  driver: Driver,
  careerState?: CareerStateRecord | null,
): DriverAttributes {
  const overrides = (careerState?.contracts_ledger as any)?.driverAttributesOverride?.[driver.id]
  if (overrides) {
    return {
      ...driver.atributos,
      ...overrides,
    }
  }
  return { ...driver.atributos }
}

/**
 * Calcula a progressão anual determinística de um piloto específico
 */
export function computeDriverAnnualProgression(params: {
  driver: Driver
  careerId: string
  seasonYear: number
  careerState?: CareerStateRecord | null
  usageStats?: DriverUsageStats
  referenceDate?: string
}): {
  snapshot: DriverProgressionSnapshot
  updatedAttributes: DriverAttributes
  hasChanges: boolean
} {
  const { driver, careerId, seasonYear, careerState, referenceDate } = params
  const refDate = referenceDate || `${seasonYear}-12-31`
  const age =
    (driver.dataNascimento ? calculateDriverAgeAtDate(driver.dataNascimento, refDate) : null) ?? 26

  const currentAttrs = getDriverCurrentAttributes(driver, careerState)
  const potentialMax = currentAttrs.potentialMax ?? 85
  // developmentRate: normalizado (se > 10, está em escala 0-100 ex: 80 -> ~1.0; se < 5, já é multiplicador ex: 1.2)
  const rawDevRate = currentAttrs.developmentRate ?? 75
  const devRateMultiplier = rawDevRate > 10 ? rawDevRate / 75 : rawDevRate

  const usageStats: DriverUsageStats = params.usageStats || {
    gpsDisputed: 24,
    sprintsDisputed: 6,
    practiceSessions: 24,
    tpcSessions: 0,
    isTitular: true,
    isReserve: false,
    isAcademy: false,
  }

  const usageFactor = calculateDriverUsageFactor(usageStats)
  const rand = createSeededRandom(`${careerId}_${seasonYear}_${driver.id}`)

  const reasons: DriverProgressionReasonCode[] = []
  const deltas: Record<string, number> = {}
  const beforeAttrs: Record<string, number> = {}
  const afterAttrs: Record<string, number> = {}

  if (usageStats.isAcademy) {
    reasons.push('ACADEMY_DEVELOPMENT')
  }
  if (usageFactor >= 1.0) {
    reasons.push('HIGH_USAGE')
  } else if (usageFactor < 0.45) {
    reasons.push('LIMITED_USAGE')
  }

  // Classificação etária e limites
  const isYoung = age <= 21
  const isDeveloping = age >= 22 && age <= 25
  const isPeak = age >= 26 && age <= 29
  const isStable = age >= 30 && age <= 32
  const isEarlyVeteran = age >= 33 && age <= 35
  const isLateVeteran = age >= 36

  if (isYoung || isDeveloping) {
    reasons.push('YOUNG_DEVELOPMENT')
  } else if (isPeak) {
    reasons.push('PEAK_DEVELOPMENT')
  } else if (isStable) {
    reasons.push('STABLE')
  } else if (isEarlyVeteran || isLateVeteran) {
    reasons.push('VETERAN_DECLINE')
  }

  // Academy anti-double-count: se a academia já deu progresso (accumulatedDevelopment), desconta
  const academyAlreadyGained = usageStats.isAcademy
    ? usageStats.academyAccumulatedDevelopment || 0
    : 0

  // Aplicar cálculo atributo por atributo
  for (const attrKey of CANONICAL_PROGRESSION_ATTRIBUTES) {
    const currentVal = currentAttrs[attrKey] ?? 70
    beforeAttrs[attrKey] = currentVal

    const headroom = Math.max(0, potentialMax - currentVal)
    const isPerformance = ATTRIBUTE_GROUPS.performance.includes(attrKey as any)
    const isTechnical = ATTRIBUTE_GROUPS.technical.includes(attrKey as any)
    const isExperience = ATTRIBUTE_GROUPS.experience.includes(attrKey as any)

    let delta = 0
    const roll = rand()

    if (isYoung) {
      // 17-21: alta capacidade de evolução, max +3 por atributo
      if (headroom > 0) {
        // Probabilidade de subida baseada em headroom, devRate e usage
        const gainChance =
          Math.min(0.85, 0.4 + (headroom / 30) * 0.3) *
          (devRateMultiplier * 0.8 + 0.2) *
          usageFactor
        if (roll < gainChance) {
          // Maior headroom permite +2 ou +3
          if (headroom >= 8 && roll < gainChance * 0.45 && devRateMultiplier >= 0.95) {
            delta = Math.min(3, Math.min(headroom, 2 + (rand() > 0.6 ? 1 : 0)))
          } else {
            delta = Math.min(2, Math.min(headroom, 1 + (rand() > 0.65 ? 1 : 0)))
          }
        }
      }
    } else if (isDeveloping) {
      // 22-25: forte evolução, menor que fase inicial, max +2
      if (headroom > 0) {
        const gainChance =
          Math.min(0.75, 0.35 + (headroom / 35) * 0.25) * devRateMultiplier * usageFactor
        if (roll < gainChance) {
          if (headroom >= 5 && roll < gainChance * 0.4 && devRateMultiplier >= 1.0) {
            delta = Math.min(2, Math.min(headroom, 2))
          } else {
            delta = Math.min(1, headroom)
          }
        }
      }
    } else if (isPeak) {
      // 26-29: pico, evolução menor (+1 ou 0), estagnação comum
      if (headroom > 0) {
        const gainChance =
          Math.min(0.45, 0.15 + (headroom / 40) * 0.2) * devRateMultiplier * usageFactor
        if (roll < gainChance && roll < 0.35) {
          delta = Math.min(1, headroom)
        }
      }
    } else if (isStable) {
      // 30-32: estabilidade predominante (delta 0), leve ajuste em experiência ou pequena queda ocasional em performance
      if (isExperience && headroom > 0 && roll < 0.25) {
        delta = Math.min(1, headroom)
      } else if (isPerformance && roll > 0.88) {
        delta = -1
      } else {
        delta = 0
      }
    } else if (isEarlyVeteran) {
      // 33-35: início de declínio físico/performance (-1 a -2); experiência estável ou leve ganho
      if (isPerformance) {
        // declínio priorizado em qualifyingPace, racePace, starts, overtaking
        if (['qualifyingPace', 'racePace'].includes(attrKey)) {
          delta = roll < 0.75 ? (roll < 0.25 ? -2 : -1) : 0
        } else if (['starts', 'overtaking'].includes(attrKey)) {
          delta = roll < 0.6 ? -1 : 0
        } else {
          delta = roll < 0.4 ? -1 : 0
        }
      } else if (isTechnical) {
        // menor declínio em pneus, chuva, adaptação
        delta = roll < 0.3 ? -1 : 0
      } else if (isExperience) {
        // estabilidade ou até leve ganho em technicalFeedback/consistency
        if (attrKey === 'technicalFeedback' && headroom > 0 && roll < 0.35) {
          delta = 1
        } else if (attrKey === 'consistency' && roll < 0.2) {
          delta = 0
        } else {
          delta = 0
        }
      }
    } else if (isLateVeteran) {
      // 36+: declínio mais perceptível em velocidade/performance (até -2/-3); consistência/feedback preservados
      if (isPerformance) {
        if (['qualifyingPace', 'racePace'].includes(attrKey)) {
          delta = roll < 0.35 ? -3 : roll < 0.8 ? -2 : -1
        } else if (['starts', 'overtaking'].includes(attrKey)) {
          delta = roll < 0.5 ? -2 : -1
        } else {
          delta = roll < 0.6 ? -1 : 0
        }
      } else if (isTechnical) {
        delta = roll < 0.45 ? -1 : 0
      } else if (isExperience) {
        // Pouco/nenhum declínio; technicalFeedback pode até se manter ou ter +1
        if (attrKey === 'technicalFeedback' && headroom > 0 && roll < 0.4) {
          delta = 1
        } else if (['pressureControl', 'teamwork'].includes(attrKey)) {
          delta = roll < 0.2 ? -1 : 0
        } else {
          delta = 0
        }
      }
    }

    // Anti-double-count para academia: se academia já subiu atributos esse ano, ameniza delta positivo
    if (usageStats.isAcademy && delta > 0 && academyAlreadyGained > 0) {
      if (academyAlreadyGained >= 2) {
        delta = 0
      } else {
        delta = Math.max(0, delta - 1)
      }
    }

    // Limites regulamentares absolutos
    // Jovens max +3; veteranos até -3
    if (delta > 3) delta = 3
    if (delta < -3) delta = -3

    // Garantir teto do potentialMax (INV-03)
    let finalVal = currentVal + delta
    if (finalVal > potentialMax) {
      finalVal = potentialMax
      delta = finalVal - currentVal
    }
    // Mínimo de 30 para atributos de F1
    if (finalVal < 30) {
      finalVal = 30
      delta = finalVal - currentVal
    }

    deltas[attrKey] = delta
    afterAttrs[attrKey] = finalVal
  }

  // Invariante de variabilidade: nem todos os 12 atributos mudam no mesmo ano
  // Se por algum motivo todos os 12 tiverem delta != 0, zera 2 atributos técnicos/experiência para manter realismo
  const nonZeroKeys = CANONICAL_PROGRESSION_ATTRIBUTES.filter((k) => deltas[k] !== 0)
  if (nonZeroKeys.length === CANONICAL_PROGRESSION_ATTRIBUTES.length) {
    deltas.wetWeather = 0
    afterAttrs.wetWeather = beforeAttrs.wetWeather
    deltas.adaptability = 0
    afterAttrs.adaptability = beforeAttrs.adaptability
  }

  const updatedAttributes: DriverAttributes = {
    ...currentAttrs,
    ...(afterAttrs as unknown as DriverAttributes),
  }

  const overallBefore = calculateDriverOverall(beforeAttrs as any)
  const overallAfter = calculateDriverOverall(afterAttrs as any)

  const hasChanges = Object.values(deltas).some((d) => d !== 0)

  let reasonSummary = 'Atributos mantidos estáveis no ciclo.'
  if (isYoung && hasChanges) {
    reasonSummary = 'Desenvolvimento acelerado de jovem promessa.'
  } else if (isDeveloping && hasChanges) {
    reasonSummary = 'Evolução consistente rumo à maturidade técnica.'
  } else if (isPeak) {
    reasonSummary = hasChanges
      ? 'Ajustes finos no pico de rendimento.'
      : 'Pico de carreira consolidado.'
  } else if (isStable) {
    reasonSummary = 'Fase de estabilidade e consistência na F1.'
  } else if (isEarlyVeteran && hasChanges) {
    reasonSummary = 'Transição para veterano: ritmo adaptado com ganho de maturidade.'
  } else if (isLateVeteran && hasChanges) {
    reasonSummary = 'Declínio físico natural com sabedoria técnica e consistência preservadas.'
  }

  const snapshot: DriverProgressionSnapshot = {
    driverId: driver.id,
    seasonYear,
    age,
    beforeAttributes: beforeAttrs,
    afterAttributes: afterAttrs,
    deltas,
    overallBefore,
    overallAfter,
    developmentRate: rawDevRate,
    usageFactor: Number(usageFactor.toFixed(2)),
    reasons,
    reasonSummary,
    appliedAt: new Date().toISOString(),
  }

  return {
    snapshot,
    updatedAttributes,
    hasChanges,
  }
}

/**
 * Processa a progressão anual de todos os pilotos ativos na virada de temporada
 */
export async function processAnnualDriversProgression(params: {
  career: CareerRecord
  seasonYear: number
  careerState: CareerStateRecord | null
  adapter: {
    findReceiptByIdempotencyKey: (key: string) => Promise<any>
    createReceipt: (receipt: any) => Promise<any>
    updateCareerState: (id: string, changes: Partial<CareerStateRecord>) => Promise<any>
    listSeasonEvents?: (seasonId: string) => Promise<any[]>
  }
}): Promise<{
  alreadyProcessed: boolean
  processedCount: number
  snapshots: DriverProgressionSnapshot[]
  updatedCareerState: CareerStateRecord | null
}> {
  const { career, seasonYear, careerState, adapter } = params
  const idempotencyKey = `DRIVER_ANNUAL_PROGRESSION_${career.id}_${seasonYear}`

  // 1. Verificação de idempotência no ledger de recibos canônicos
  const existingReceipt = await adapter.findReceiptByIdempotencyKey(idempotencyKey)
  if (existingReceipt) {
    return {
      alreadyProcessed: true,
      processedCount: 0,
      snapshots: [],
      updatedCareerState: careerState,
    }
  }

  if (!careerState) {
    return {
      alreadyProcessed: false,
      processedCount: 0,
      snapshots: [],
      updatedCareerState: null,
    }
  }

  const workingLedger: ContractsLedger = {
    ...(careerState.contracts_ledger || {}),
  } as ContractsLedger

  if (!(workingLedger as any).driverProgressions) {
    ;(workingLedger as any).driverProgressions = {}
  }
  if (!(workingLedger as any).driverAttributesOverride) {
    ;(workingLedger as any).driverAttributesOverride = {}
  }

  const lifecycles = workingLedger.driverLifecycles || {}
  const academyList = workingLedger.academyDrivers || []
  const generatedRookies = workingLedger.generatedRookies || []
  const tpcSessions = workingLedger.tpcSessions || []

  // Mapear pilotos elegíveis:
  // Titulares de todas as equipes congeladas
  const eligibleDriverIds = new Set<string>()

  // Titulares da equipe gerenciada
  if (workingLedger.driver1?.driverId) eligibleDriverIds.add(workingLedger.driver1.driverId)
  if (workingLedger.driver2?.driverId) eligibleDriverIds.add(workingLedger.driver2.driverId)
  if (workingLedger.reserveDriver?.driverId)
    eligibleDriverIds.add(workingLedger.reserveDriver.driverId)

  // Titulares das outras equipes via teams_config_frozen
  if (Array.isArray(career.teams_config_frozen)) {
    for (const team of career.teams_config_frozen) {
      if (team.driver1Id) eligibleDriverIds.add(team.driver1Id)
      if (team.driver2Id) eligibleDriverIds.add(team.driver2Id)
    }
  }

  // Pilotos de academia
  for (const ac of academyList) {
    const acId = ac.driverId || ac.id
    if (acId) eligibleDriverIds.add(acId)
  }

  // Pilotos procedurais gerados ativos
  for (const r of generatedRookies) {
    if (r.id) eligibleDriverIds.add(r.id)
  }

  const snapshots: DriverProgressionSnapshot[] = []
  let processedCount = 0

  for (const rawDriverId of eligibleDriverIds) {
    const canon = findCanonicalDriver(rawDriverId)
    if (!canon) continue

    const driverId = canon.id
    const lifecycle = lifecycles[driverId] || lifecycles[rawDriverId]

    // NÃO aplicar a pilotos RETIRED (já aposentados antes do fechamento)
    if (lifecycle?.status === 'RETIRED') {
      continue
    }

    // Avaliar status de uso esportivo real
    const isTitularD1 = workingLedger.driver1?.driverId === driverId
    const isTitularD2 = workingLedger.driver2?.driverId === driverId
    const isManagedReserve = workingLedger.reserveDriver?.driverId === driverId
    const isFrozenTitular =
      Array.isArray(career.teams_config_frozen) &&
      career.teams_config_frozen.some((t) => t.driver1Id === driverId || t.driver2Id === driverId)

    const isTitular = isTitularD1 || isTitularD2 || isFrozenTitular
    const isReserve = isManagedReserve && !isTitular
    const academyEntry = academyList.find((a) => (a.driverId || a.id) === driverId)
    const isAcademy = Boolean(academyEntry)

    // ACADEMY-SERIES-01: Checar participação na temporada simulada da Academy
    const academySeriesSeason = workingLedger.academyState?.seasons?.[String(seasonYear)]
    let isAcademySeriesRaceDriver = false
    let isAcademySeriesReserve = false
    let academySeriesRacesCount = 0

    if (academySeriesSeason && !isTitular) {
      for (const t of academySeriesSeason.teams) {
        if (t.driver1Id === driverId || t.driver2Id === driverId) {
          isAcademySeriesRaceDriver = true
          const st = academySeriesSeason.driverStandings.find((s) => s.driverId === driverId)
          academySeriesRacesCount = st?.racesCount ?? 12
          break
        }
        if (t.reserveDriverId === driverId) {
          isAcademySeriesReserve = true
          break
        }
      }
    }

    const driverTpcCount = tpcSessions.filter(
      (s) => s.driverId === driverId && s.status === 'COMPLETED',
    ).length

    const usageStats: DriverUsageStats = {
      gpsDisputed: isTitular ? 24 : isReserve ? 1 : 0,
      sprintsDisputed: isTitular ? 6 : 0,
      practiceSessions: isTitular ? 24 : isReserve ? 2 : 0,
      tpcSessions: driverTpcCount,
      isTitular,
      isReserve,
      isAcademy,
      academyAccumulatedDevelopment: academyEntry?.accumulatedDevelopment || 0,
      isAcademySeriesRaceDriver,
      isAcademySeriesReserve,
      academySeriesRacesCount,
    }

    const { snapshot, updatedAttributes, hasChanges } = computeDriverAnnualProgression({
      driver: canon,
      careerId: career.id,
      seasonYear,
      careerState,
      usageStats,
      referenceDate: `${seasonYear}-12-31`,
    })

    snapshots.push(snapshot)
    processedCount++

    // Persistir histórico de progressão no contracts_ledger
    if (!(workingLedger as any).driverProgressions[driverId]) {
      ;(workingLedger as any).driverProgressions[driverId] = []
    }
    ;(workingLedger as any).driverProgressions[driverId].push(snapshot)

    // Se houve alterações de atributos, salvar override
    if (hasChanges) {
      ;(workingLedger as any).driverAttributesOverride[driverId] = updatedAttributes

      // Se for piloto procedural em generatedRookies, atualizar o registro diretamente
      const procIdx = generatedRookies.findIndex((r) => r.id === driverId)
      if (procIdx >= 0) {
        generatedRookies[procIdx] = {
          ...generatedRookies[procIdx],
          overall: snapshot.overallAfter,
          atributos: updatedAttributes,
        }
        registerProceduralDriver(generatedRookies[procIdx])
      }
    }
  }

  // Atualizar careerState com o ledger modificado
  const updatedCareerState: CareerStateRecord = {
    ...careerState,
    contracts_ledger: workingLedger,
  }

  await adapter.updateCareerState(careerState.id, {
    contracts_ledger: workingLedger,
  })

  // Criar recibo canônico imutável de progressão anual
  await adapter.createReceipt({
    career_id: career.id,
    user_id: career.user_id,
    action_type: 'DRIVER_ANNUAL_PROGRESSION',
    idempotency_key: idempotencyKey,
    payload: {
      seasonYear,
      processedCount,
      appliedAt: new Date().toISOString(),
      summaryCount: snapshots.length,
    },
    status: 'EXECUTED',
  })

  return {
    alreadyProcessed: false,
    processedCount,
    snapshots,
    updatedCareerState,
  }
}

export const driverProgressionService = {
  calculateDriverOverall,
  calculateDriverUsageFactor,
  getDriverCurrentAttributes,
  computeDriverAnnualProgression,
  processAnnualDriversProgression,
}
