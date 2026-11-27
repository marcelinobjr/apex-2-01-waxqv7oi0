// src/services/driverNegotiationEngine.ts
// APEX GP Manager 2.0 — DRIVER-NEGOTIATION-01A
// Motor canônico de negociação contratual com política determinística,
// estados explícitos (DRAFT -> OFFER_SENT -> COUNTERED -> ACCEPTED / REJECTED / WITHDRAWN)
// e garantia de que toda 1ª proposta válida recebe ao menos uma contraproposta.

import { findCanonicalDriver, Driver } from '@/data/game'

export type ContractRole = 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE' | 'ACADEMY'

export type NegotiationLifecycleStatus =
  | 'DRAFT'
  | 'OFFER_SENT'
  | 'COUNTERED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'WITHDRAWN'

export interface NegotiationRoundHistory {
  round: number
  offeredSalary: number
  offeredBonus: number
  targetDurationYears: number
  targetRole: ContractRole
  counterSalary?: number
  counterBonus?: number
  counterDurationYears?: number
  counterRole?: ContractRole
  status: NegotiationLifecycleStatus
  message: string
  timestamp: string
}

import {
  resolveTeamSalaryTier,
  calculateTeamModulatedSalary,
  calculateDriverMarketSalaryFloor,
  type TeamSalaryTierId,
} from '@/config/teamSalaryMarketConfig'

export interface NegotiationEvaluationInput {
  careerId: string
  driverId: string
  teamId: string
  targetRole: ContractRole
  targetStartSeason: number
  targetDurationYears: number
  offeredSalary: number
  offeredBonus: number
  currentRound: number
  previousRounds?: NegotiationRoundHistory[]
  isPlayerTeam?: boolean
  currentSeasonYear: number
  // Contexto opcional de equipe/reputação e solvência (ECON-BALANCE-01-E)
  teamReputationPowerFactor?: number
  teamSalaryTierId?: TeamSalaryTierId
  teamFinancialStatus?: string
  teamUnderAdministration?: boolean
  annualBudget?: number
  championshipPosition?: number
}

export interface NegotiationEvaluationResult {
  valid: boolean
  invalidReason?: string
  status: NegotiationLifecycleStatus
  roundNumber: number
  responseMessage: string
  counterSalary?: number
  counterBonus?: number
  counterDurationYears?: number
  counterRole?: ContractRole
  historyItem: NegotiationRoundHistory
}

export const MAX_NEGOTIATION_ROUNDS = 4

/**
 * Calcula a expectativa salarial base canônica com base nos atributos do piloto.
 * Piloto reserva tem expectativa moderada (~40% do titular).
 */
export function calculateDriverMarketExpectation(
  driver: Driver | undefined,
  role: ContractRole,
  options?: {
    teamTierId?: TeamSalaryTierId
    teamFinancialStatus?: string
    teamUnderAdministration?: boolean
    annualBudget?: number
    championshipPosition?: number
  },
): {
  expectedSalary: number
  expectedBonus: number
  preferredDuration: number
  baseUnmodulatedSalary: number
  salaryFloor: number
  appliedSalaryFactor: number
  tierId: TeamSalaryTierId
} {
  if (!driver) {
    return {
      expectedSalary: 1_000_000,
      expectedBonus: 0,
      preferredDuration: 1,
      baseUnmodulatedSalary: 1_000_000,
      salaryFloor: 500_000,
      appliedSalaryFactor: 1.0,
      tierId: 'MIDFIELD',
    }
  }

  const roleSalaryFactor = role === 'RESERVE' ? 0.4 : 1.0
  const baseSalary = Math.round(driver.overall * 160_000 * roleSalaryFactor)

  // Modificadores de personalidade e idade quando disponíveis
  const personality = driver.atributos?.personality || 'equilibrado'
  let personalityFactor = 1.0
  if (personality === 'competitivo') personalityFactor = 1.05
  else if (personality === 'analitico') personalityFactor = 0.98
  else if (personality === 'agressivo') personalityFactor = 1.08
  else if (personality === 'disciplinado') personalityFactor = 0.95

  const birthYear = driver.dataNascimento ? parseInt(driver.dataNascimento.split('-')[0], 10) : 2000
  const age = Math.max(16, 2026 - (isNaN(birthYear) ? 2000 : birthYear))

  // Pilotos jovens com alto potencial/ritmo aceitam salários ligeiramente mais flexíveis se houver oportunidade
  let ageBonusFactor = 0
  if (age < 21) {
    ageBonusFactor = Math.round(baseSalary * 0.1)
  } else if (age > 33) {
    ageBonusFactor = Math.round(baseSalary * 0.05)
  }

  const baseUnmodulatedSalary = Math.round(baseSalary * personalityFactor)
  const preferredDuration = age > 34 ? 1 : age < 23 ? 2 : 2

  // ECON-BALANCE-01-E: Modulação por equipe e solvência
  const tierId =
    options?.teamTierId ||
    resolveTeamSalaryTier({
      position: options?.championshipPosition,
      annualBudget: options?.annualBudget,
      financialStatus: options?.teamFinancialStatus,
      underAdministration: options?.teamUnderAdministration,
    })

  const modulated = calculateTeamModulatedSalary({
    baseExpectedSalary: baseUnmodulatedSalary,
    overall: driver.overall,
    role,
    teamTierId: tierId,
    age,
  })

  return {
    expectedSalary: modulated.modulatedSalary,
    expectedBonus: ageBonusFactor,
    preferredDuration,
    baseUnmodulatedSalary,
    salaryFloor: modulated.salaryFloor,
    appliedSalaryFactor: modulated.appliedFactor,
    tierId,
  }
}

/**
 * Validação estrutural/regulamentar de uma proposta
 */
export function validateProposalStructure(input: NegotiationEvaluationInput): {
  valid: boolean
  errorReason?: string
} {
  if (!input.careerId || !input.teamId || !input.driverId) {
    return { valid: false, errorReason: 'Identificadores obrigatórios ausentes.' }
  }
  if (input.offeredSalary <= 0) {
    return {
      valid: false,
      errorReason: 'O salário anual deve ser um valor monetário positivo.',
    }
  }
  if (input.offeredBonus < 0) {
    return {
      valid: false,
      errorReason: 'O bônus de assinatura não pode ser negativo.',
    }
  }
  if (input.targetDurationYears < 1 || input.targetDurationYears > 5) {
    return {
      valid: false,
      errorReason: 'Duração contratual inválida. O regulamento permite contratos de 1 a 5 anos.',
    }
  }
  if (input.targetStartSeason < input.currentSeasonYear) {
    return {
      valid: false,
      errorReason: `A temporada inicial (${input.targetStartSeason}) não pode ser anterior à temporada corrente (${input.currentSeasonYear}).`,
    }
  }
  if (input.targetStartSeason > input.currentSeasonYear + 2) {
    return {
      valid: false,
      errorReason: 'Não é permitido firmar contratos com antecedência superior a duas temporadas.',
    }
  }

  return { valid: true }
}

/**
 * Motor determinístico de avaliação da proposta e formulação da contraproposta.
 *
 * REGRA OBRIGATÓRIA:
 * Toda primeira proposta válida (round 1) DEVE gerar contraproposta (COUNTERED)
 * antes de qualquer aceitação ou rejeição definitiva.
 */
export function evaluateNegotiationRound(
  input: NegotiationEvaluationInput,
): NegotiationEvaluationResult {
  const validation = validateProposalStructure(input)
  if (!validation.valid) {
    const errorMsg = validation.errorReason || 'Proposta inválida.'
    return {
      valid: false,
      invalidReason: errorMsg,
      status: 'REJECTED',
      roundNumber: input.currentRound,
      responseMessage: errorMsg,
      historyItem: {
        round: input.currentRound,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        status: 'REJECTED',
        message: errorMsg,
        timestamp: new Date().toISOString(),
      },
    }
  }

  const driver = findCanonicalDriver(input.driverId)
  const driverName = driver?.nome || 'O piloto'
  const expectations = calculateDriverMarketExpectation(driver, input.targetRole, {
    teamTierId: input.teamSalaryTierId,
    teamFinancialStatus: input.teamFinancialStatus,
    teamUnderAdministration: input.teamUnderAdministration,
    annualBudget: input.annualBudget,
    championshipPosition: input.championshipPosition,
  })
  const expectedSalary = expectations.expectedSalary
  const round = Math.max(1, input.currentRound)

  // Checagem de limite de rodadas (máximo 4)
  if (round > MAX_NEGOTIATION_ROUNDS) {
    const endMsg = `${driverName} encerrou as negociações após atingir o limite de ${MAX_NEGOTIATION_ROUNDS} rodadas sem consenso mútuo.`
    return {
      valid: true,
      status: 'REJECTED',
      roundNumber: round,
      responseMessage: endMsg,
      historyItem: {
        round,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        status: 'REJECTED',
        message: endMsg,
        timestamp: new Date().toISOString(),
      },
    }
  }

  const ratio = input.offeredSalary / Math.max(1, expectedSalary)
  const prevRounds = input.previousRounds || []

  // Análise de histórico: piloto percebe se jogador está insistindo em valor idêntico ou regredindo
  const lastRound = prevRounds[prevRounds.length - 1]
  const isInsistingOnLowOffer =
    lastRound && lastRound.offeredSalary >= input.offeredSalary && ratio < 0.75

  // =========================================================================
  // RODADA 1: Obrigatoriamente contraproposta (COUNTERED) para proposta válida
  // =========================================================================
  if (round === 1) {
    let counterSalary = expectedSalary
    let counterBonus = input.offeredBonus
    let counterDuration = input.targetDurationYears
    let responseMessage = ''

    if (ratio < 0.65) {
      // Oferta substancialmente abaixo da expectativa (ex: Emma $500k vs $900k)
      // Piloto pede um valor intermediário realista para demonstrar flexibilidade,
      // geralmente entre 90% e 95% de sua expectativa, e bônus compensatório moderado
      counterSalary = Math.round(expectedSalary * 0.94)
      counterBonus = input.offeredBonus > 0 ? input.offeredBonus : Math.round(expectedSalary * 0.08)
      counterDuration = input.targetDurationYears
      responseMessage = `Tenho interesse em conversar, mas o valor de $${(input.offeredSalary / 1_000_000).toFixed(2)}M/ano está abaixo das minhas expectativas. Posso considerar um contrato de ${counterDuration} ano(s) como ${formatRoleName(input.targetRole)} por $${(counterSalary / 1_000_000).toFixed(2)}M anuais${counterBonus > 0 ? ` com bônus de assinatura de $${(counterBonus / 1_000_000).toFixed(2)}M` : ''}.`
    } else if (ratio < 0.95) {
      // Oferta próxima ao mercado (entre 65% e 95%)
      counterSalary = Math.round(expectedSalary * 1.02)
      counterBonus = Math.max(input.offeredBonus, Math.round(expectedSalary * 0.05))
      counterDuration = input.targetDurationYears
      responseMessage = `A oportunidade é promissora e condizente com a equipe, mas acredito que meu desempenho vale um ajuste nos termos para $${(counterSalary / 1_000_000).toFixed(2)}M anuais.`
    } else if (ratio <= 1.2) {
      // Oferta atende à expectativa do piloto (entre 95% e 120%)
      // Regra obrigatória: ainda deve existir a primeira contraproposta, ajustando detalhes como bônus ou estabilidade
      counterSalary = input.offeredSalary
      counterBonus =
        input.offeredBonus > 0 ? input.offeredBonus : Math.round(input.offeredSalary * 0.05)
      counterDuration = Math.max(input.targetDurationYears, expectations.preferredDuration)
      responseMessage = `Os termos financeiros de $${(input.offeredSalary / 1_000_000).toFixed(2)}M anuais são bastante satisfatórios. Para fecharmos o acordo, solicito a confirmação de estabilidade por ${counterDuration} ano(s)${counterBonus > 0 ? ` e bônus de $${(counterBonus / 1_000_000).toFixed(2)}M` : ''}.`
    } else {
      // Oferta muito acima da expectativa (> 120%)
      // Primeira contraproposta acolhe o valor salarial, ajustando cláusula de fidelidade/duração ou bônus mínimo simbólico
      counterSalary = input.offeredSalary
      counterBonus = input.offeredBonus
      counterDuration = Math.max(input.targetDurationYears, 2)
      responseMessage = `A proposta salarial de $${(input.offeredSalary / 1_000_000).toFixed(2)}M anuais é excelente! Tenho total entusiasmo em assinar, propondo apenas formalizar o compromisso por ${counterDuration} anos.`
    }

    return {
      valid: true,
      status: 'COUNTERED',
      roundNumber: 1,
      responseMessage,
      counterSalary,
      counterBonus,
      counterDurationYears: counterDuration,
      counterRole: input.targetRole,
      historyItem: {
        round: 1,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        counterSalary,
        counterBonus,
        counterDurationYears: counterDuration,
        counterRole: input.targetRole,
        status: 'COUNTERED',
        message: responseMessage,
        timestamp: new Date().toISOString(),
      },
    }
  }

  // =========================================================================
  // RODADAS 2, 3 e 4: Considera histórico e convergência
  // =========================================================================
  // Se o jogador aceitou ou cobriu exatamente a contraproposta anterior:
  if (lastRound && lastRound.counterSalary && input.offeredSalary >= lastRound.counterSalary) {
    const successMsg = `${driverName} aceitou integralmente a nova proposta de $${(input.offeredSalary / 1_000_000).toFixed(2)}M/ano! Os termos estão prontos para assinatura.`
    return {
      valid: true,
      status: 'ACCEPTED',
      roundNumber: round,
      responseMessage: successMsg,
      historyItem: {
        round,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        status: 'ACCEPTED',
        message: successMsg,
        timestamp: new Date().toISOString(),
      },
    }
  }

  // Se o jogador estiver insistindo em valor baixo na rodada 3 ou 4
  if (isInsistingOnLowOffer && round >= 3) {
    const rejectMsg = `${driverName} considera que a negociação não evoluiu satisfatoriamente e encerrou as conversas por falta de avanço financeiro.`
    return {
      valid: true,
      status: 'REJECTED',
      roundNumber: round,
      responseMessage: rejectMsg,
      historyItem: {
        round,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        status: 'REJECTED',
        message: rejectMsg,
        timestamp: new Date().toISOString(),
      },
    }
  }

  // Se a nova oferta do jogador melhorou significativamente (convergência)
  if (lastRound && input.offeredSalary > lastRound.offeredSalary) {
    // Se a nova oferta atingiu pelo menos 93% da expectativa ou 96% da contraproposta anterior: aceita
    const prevCounter = lastRound.counterSalary || expectedSalary
    if (input.offeredSalary >= prevCounter * 0.96 || input.offeredSalary >= expectedSalary * 0.95) {
      const acceptedMsg = `Reconheço o esforço da equipe em valorizar meu trabalho. Aceito a proposta de $${(input.offeredSalary / 1_000_000).toFixed(2)}M/ano!`
      return {
        valid: true,
        status: 'ACCEPTED',
        roundNumber: round,
        responseMessage: acceptedMsg,
        historyItem: {
          round,
          offeredSalary: input.offeredSalary,
          offeredBonus: input.offeredBonus,
          targetDurationYears: input.targetDurationYears,
          targetRole: input.targetRole,
          status: 'ACCEPTED',
          message: acceptedMsg,
          timestamp: new Date().toISOString(),
        },
      }
    }

    // Se houve avanço mas ainda está aquém, piloto cede um pouco (passo determinístico de convergência)
    if (round < MAX_NEGOTIATION_ROUNDS) {
      const gap = prevCounter - input.offeredSalary
      const newCounterSalary = Math.round(input.offeredSalary + gap * 0.5)
      const msg = `Houve um avanço nas conversas. Estou disposto a reduzir minha exigência anterior para $${(newCounterSalary / 1_000_000).toFixed(2)}M anuais para viabilizar o acordo.`
      return {
        valid: true,
        status: 'COUNTERED',
        roundNumber: round,
        responseMessage: msg,
        counterSalary: newCounterSalary,
        counterBonus: input.offeredBonus,
        counterDurationYears: input.targetDurationYears,
        counterRole: input.targetRole,
        historyItem: {
          round,
          offeredSalary: input.offeredSalary,
          offeredBonus: input.offeredBonus,
          targetDurationYears: input.targetDurationYears,
          targetRole: input.targetRole,
          counterSalary: newCounterSalary,
          counterBonus: input.offeredBonus,
          counterDurationYears: input.targetDurationYears,
          counterRole: input.targetRole,
          status: 'COUNTERED',
          message: msg,
          timestamp: new Date().toISOString(),
        },
      }
    } else {
      // Rodada 4 é a última chance
      if (input.offeredSalary >= expectedSalary * 0.88) {
        const lastChanceAccept = `Considerando a seriedade do projeto, aceito fechar nesta rodada final por $${(input.offeredSalary / 1_000_000).toFixed(2)}M/ano.`
        return {
          valid: true,
          status: 'ACCEPTED',
          roundNumber: round,
          responseMessage: lastChanceAccept,
          historyItem: {
            round,
            offeredSalary: input.offeredSalary,
            offeredBonus: input.offeredBonus,
            targetDurationYears: input.targetDurationYears,
            targetRole: input.targetRole,
            status: 'ACCEPTED',
            message: lastChanceAccept,
            timestamp: new Date().toISOString(),
          },
        }
      } else {
        const lastChanceReject = `${driverName} encerrou as negociações após a 4ª rodada sem atingir os parâmetros mínimos aceitáveis.`
        return {
          valid: true,
          status: 'REJECTED',
          roundNumber: round,
          responseMessage: lastChanceReject,
          historyItem: {
            round,
            offeredSalary: input.offeredSalary,
            offeredBonus: input.offeredBonus,
            targetDurationYears: input.targetDurationYears,
            targetRole: input.targetRole,
            status: 'REJECTED',
            message: lastChanceReject,
            timestamp: new Date().toISOString(),
          },
        }
      }
    }
  }

  // Caso padrão para rodadas intermediárias sem melhoria: nova contraproposta mantendo posição
  if (round < MAX_NEGOTIATION_ROUNDS) {
    const keepCounterSalary = lastRound?.counterSalary || Math.round(expectedSalary * 0.95)
    const holdMsg = `Minha posição permanece em $${(keepCounterSalary / 1_000_000).toFixed(2)}M/ano. Aguardo uma proposta mais condizente.`
    return {
      valid: true,
      status: 'COUNTERED',
      roundNumber: round,
      responseMessage: holdMsg,
      counterSalary: keepCounterSalary,
      counterBonus: input.offeredBonus,
      counterDurationYears: input.targetDurationYears,
      counterRole: input.targetRole,
      historyItem: {
        round,
        offeredSalary: input.offeredSalary,
        offeredBonus: input.offeredBonus,
        targetDurationYears: input.targetDurationYears,
        targetRole: input.targetRole,
        counterSalary: keepCounterSalary,
        counterBonus: input.offeredBonus,
        counterDurationYears: input.targetDurationYears,
        counterRole: input.targetRole,
        status: 'COUNTERED',
        message: holdMsg,
        timestamp: new Date().toISOString(),
      },
    }
  }

  const finalRejectMsg = `${driverName} encerrou a negociação na rodada limite sem acordo.`
  return {
    valid: true,
    status: 'REJECTED',
    roundNumber: round,
    responseMessage: finalRejectMsg,
    historyItem: {
      round,
      offeredSalary: input.offeredSalary,
      offeredBonus: input.offeredBonus,
      targetDurationYears: input.targetDurationYears,
      targetRole: input.targetRole,
      status: 'REJECTED',
      message: finalRejectMsg,
      timestamp: new Date().toISOString(),
    },
  }
}

function formatRoleName(role: ContractRole): string {
  switch (role) {
    case 'PRIMARY_1':
      return 'primeiro titular (Cockpit #1)'
    case 'PRIMARY_2':
      return 'segundo titular (Cockpit #2)'
    case 'RESERVE':
      return 'piloto de reserva'
    case 'ACADEMY':
      return 'piloto da academia'
    default:
      return 'piloto'
  }
}
