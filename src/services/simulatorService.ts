/**
 * APEX GP Manager 2.0 — SIMULATOR-INTEGRATION-01 (fase 1: Preparação para GP)
 *
 * Decisões do dono em 11/11/2026:
 *  - Um treino primeiro (Preparação para GP), para provar o encanamento inteiro.
 *  - Custo por GP escalado ~10x, para o dinheiro voltar a ser restrição real.
 *  - "Fidelidade à pista" = melhora a QUALIDADE DO FEEDBACK DO PILOTO no treino livre.
 *
 * Por que a fidelidade age no feedback e não no pace:
 *  - O Race Engine já tem `preparationBonus.carXQualiPaceDeltaS` derivado do acerto do setup.
 *    Se o simulador somasse pace por conta própria, o piloto ganharia duas vezes pelo mesmo
 *    motivo e ninguém veria até quebrar o balanço.
 *  - `generateDriverSetupProposal` já calcula uma precisão efetiva
 *    `(skill*0.6 + exp*0.4)/100`. A fidelidade do simulador entra ALI: o piloto sugere um
 *    acerto mais próximo do ideal. O ganho de pace continua vindo de um único lugar.
 *
 * Ciclo de vida: as horas alocadas valem para UM GP e morrem com ele. Nada de estado
 * permanente — é por isso que a alocação vive no `weekendProgress` do evento, e não em
 * `career_state` (que já tem 684 KB e travou migração antes).
 */

export type SimulatorTrainingCode =
  | 'GP_PREP' // Preparação para GP — única implementada na fase 1
  | 'QUALIFYING'
  | 'RACE_PACE'
  | 'TYRE_MANAGEMENT'
  | 'WET'
  | 'RESERVE_ADAPTATION'
  | 'ACADEMY_DEVELOPMENT'

export interface SimulatorLevelSpec {
  level: number
  label: string
  hoursPerGp: number
  costPerGpUsd: number
  /** Correlação declarada entre simulação e pista (0..1). */
  fidelity: number
  /** Bônus somado à precisão efetiva do feedback do piloto no treino livre. */
  feedbackAccuracyBonus: number
}

/**
 * Capacidade e custo por nível. O custo é ~10x o proposto originalmente, por decisão do
 * dono: no nível 5 antigo (US$ 105 mil/GP) o simulador custava 1,9% do teto anual e não
 * limitava decisão nenhuma.
 */
export const SIMULATOR_LEVELS: Record<number, SimulatorLevelSpec> = {
  1: {
    level: 1,
    label: 'Básico',
    hoursPerGp: 8,
    costPerGpUsd: 150_000,
    fidelity: 0.6,
    feedbackAccuracyBonus: 0,
  },
  2: {
    level: 2,
    label: 'Intermediário',
    hoursPerGp: 16,
    costPerGpUsd: 300_000,
    fidelity: 0.7,
    feedbackAccuracyBonus: 0.03,
  },
  3: {
    level: 3,
    label: 'Profissional',
    hoursPerGp: 24,
    costPerGpUsd: 500_000,
    fidelity: 0.8,
    feedbackAccuracyBonus: 0.06,
  },
  4: {
    level: 4,
    label: 'Avançado',
    hoursPerGp: 32,
    costPerGpUsd: 750_000,
    fidelity: 0.9,
    feedbackAccuracyBonus: 0.1,
  },
  5: {
    level: 5,
    label: 'Elite',
    hoursPerGp: 40,
    costPerGpUsd: 1_050_000,
    fidelity: 0.95,
    feedbackAccuracyBonus: 0.15,
  },
}

/** Cada sessão de treino consome 4 horas. Já consumido e reservado, como decidido. */
export const HOURS_PER_SESSION = 4

/** Teto de horas por piloto por GP: evita concentrar tudo num único profissional. */
export const MAX_HOURS_PER_DRIVER = 12

/** Ganho indireto máximo de "Preparação para GP", em segundos por volta. */
export const GP_PREP_MAX_GAIN_S = 0.05

export interface SimulatorAllocation {
  driverId: string
  training: SimulatorTrainingCode
  hours: number
}

export interface SimulatorSession {
  /** Chave estável do treino aplicado, para idempotência. */
  id: string
  driverId: string
  training: SimulatorTrainingCode
  hours: number
  fidelityPct: number
  /** Ganho de pace aplicado em segundos por volta (só Preparação para GP). */
  paceGainS: number
  appliedAt: string
}

export interface SimulatorAllocationResult {
  valid: boolean
  errors: string[]
  level: SimulatorLevelSpec
  hoursBudget: number
  hoursUsed: number
  hoursRemaining: number
  costUsd: number
  sessions: SimulatorSession[]
  /** Bônus de precisão a somar em `generateDriverSetupProposal`, por piloto. */
  feedbackAccuracyByDriver: Record<string, number>
  /** Ganho de pace por piloto (somente Preparação para GP). */
  paceGainByDriver: Record<string, number>
}

export function getSimulatorLevelSpec(level: number): SimulatorLevelSpec {
  const lv = Math.max(1, Math.min(5, Math.round(Number(level) || 3)))
  return SIMULATOR_LEVELS[lv]
}

/**
 * Valida e calcula uma alocação de horas.
 * Regras: bloco de 4h por sessão, respeita o orçamento de horas do nível, teto de 12h por
 * piloto e um único objetivo por sessão. Erros não silenciam: a lista `errors` é devolvida.
 */
export function computeSimulatorAllocation(params: {
  level: number
  allocations: SimulatorAllocation[]
  /** Data de referência para o id da sessão (normalmente o id do evento/GP). */
  eventKey: string
}): SimulatorAllocationResult {
  const spec = getSimulatorLevelSpec(params.level)
  const errors: string[] = []

  const hoursByDriver: Record<string, number> = {}
  let hoursUsed = 0

  for (const alloc of params.allocations) {
    if (!alloc.driverId) {
      errors.push('Alocação sem piloto.')
      continue
    }
    if (alloc.hours <= 0 || alloc.hours % HOURS_PER_SESSION !== 0) {
      errors.push(
        `${alloc.driverId}: cada sessão consome ${HOURS_PER_SESSION}h; ${alloc.hours}h não é múltiplo de ${HOURS_PER_SESSION}.`,
      )
      continue
    }
    hoursUsed += alloc.hours
    hoursByDriver[alloc.driverId] = (hoursByDriver[alloc.driverId] || 0) + alloc.hours
  }

  if (hoursUsed > spec.hoursPerGp) {
    errors.push(
      `Capacidade excedida: ${hoursUsed}h alocadas para ${spec.hoursPerGp}h disponíveis no nível ${spec.level}.`,
    )
  }
  for (const [driverId, hours] of Object.entries(hoursByDriver)) {
    if (hours > MAX_HOURS_PER_DRIVER) {
      errors.push(
        `${driverId}: ${hours}h excede o teto de ${MAX_HOURS_PER_DRIVER}h por piloto por GP.`,
      )
    }
  }

  const sessions: SimulatorSession[] = []
  const feedbackAccuracyByDriver: Record<string, number> = {}
  const paceGainByDriver: Record<string, number> = {}
  const appliedAt = new Date().toISOString()

  if (errors.length === 0) {
    const sessionCountByDriver: Record<string, number> = {}
    for (const alloc of params.allocations) {
      const sessionsOfDriver = alloc.hours / HOURS_PER_SESSION
      for (let i = 0; i < sessionsOfDriver; i++) {
        const idx = (sessionCountByDriver[alloc.driverId] =
          (sessionCountByDriver[alloc.driverId] || 0) + 1)
        sessions.push({
          id: `sim_${params.eventKey}_${alloc.driverId}_${alloc.training}_${idx}`,
          driverId: alloc.driverId,
          training: alloc.training,
          hours: HOURS_PER_SESSION,
          fidelityPct: Math.round(spec.fidelity * 100),
          paceGainS: 0, // recalculado abaixo, agregado por piloto
          appliedAt,
        })
      }

      // A fidelidade melhora o feedback do piloto independentemente do objetivo treinado:
      // ele conhece melhor o carro e a pista. Não acumula por sessão — é o nível que manda.
      feedbackAccuracyByDriver[alloc.driverId] = spec.feedbackAccuracyBonus

      // Preparação para GP é o único objetivo com ganho indireto de pace (fase 1).
      if (alloc.training === 'GP_PREP') {
        // Ganho proporcional às horas dedicadas, com teto absoluto de GP_PREP_MAX_GAIN_S
        // e multiplicado pela fidelidade: simulador ruim ensina menos que o teto.
        const hoursRatio = Math.min(1, alloc.hours / MAX_HOURS_PER_DRIVER)
        const gain = Math.round(GP_PREP_MAX_GAIN_S * hoursRatio * spec.fidelity * 1000) / 1000
        paceGainByDriver[alloc.driverId] = gain
      }
    }
    // Reflete o ganho agregado em cada sessão registrada (rastreabilidade).
    for (const s of sessions) {
      if (s.training === 'GP_PREP') s.paceGainS = paceGainByDriver[s.driverId] || 0
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    level: spec,
    hoursBudget: spec.hoursPerGp,
    hoursUsed,
    hoursRemaining: Math.max(0, spec.hoursPerGp - hoursUsed),
    costUsd: spec.costPerGpUsd,
    sessions,
    feedbackAccuracyByDriver,
    paceGainByDriver,
  }
}

/** Limita a precisão efetiva do feedback do piloto ao intervalo do motor (0.36..0.99). */
export function applyFeedbackBonus(baseAccuracy: number, bonus: number): number {
  return Math.max(0.36, Math.min(0.99, baseAccuracy + (bonus || 0)))
}

/**
 * SIMULATOR-INTEGRATION-01 / unificação (decisão do dono, 11/11/2026):
 * havia DOIS sistemas de simulador — o treino `SIMULATOR` da Academia (evolui atributo,
 * US$ 150 mil, 2 rodadas) e a instalação de fábrica (horas por GP, custo, fidelidade).
 * O jogador podia pagar duas vezes pela mesma coisa.
 *
 * Agora a instalação é a ÚNICA fonte de verdade e o treino da Academia passa a depender
 * dela: um simulador melhor desenvolve mais (eficiência) e custa menos por sessão
 * (você é dono do equipamento, não aluga).
 */
export interface SimulatorCapabilities {
  level: number
  hoursPerGp: number
  costPerGpUsd: number
  fidelity: number
  feedbackAccuracyBonus: number
  /** Multiplicador aplicado sobre o ganho de atributos do treino SIMULATOR da Academia. */
  trainingEfficiencyMultiplier: number
  /** Fator aplicado sobre o custo de sessão do treino SIMULATOR da Academia. */
  trainingCostMultiplier: number
}

/** Eficiência de treino por nível: nível 1 = 1,00x … nível 5 = 1,40x. */
export function simulatorTrainingEfficiency(level: number): number {
  const lv = Math.max(1, Math.min(5, Math.round(Number(level) || 3)))
  return Math.round((1 + (lv - 1) * 0.1) * 100) / 100
}

/**
 * Custo de sessão do treino SIMULATOR conforme a instalação.
 * Nível 1 = 100% (você quase aluga o tempo de outro), nível 5 = 40%.
 * Nunca zero: equipamento bom ainda tem equipe, consumíveis e energia.
 */
export function simulatorTrainingCostMultiplier(level: number): number {
  const lv = Math.max(1, Math.min(5, Math.round(Number(level) || 3)))
  return Math.round((1 - (lv - 1) * 0.15) * 100) / 100
}

export function resolveSimulatorCapabilities(level: number): SimulatorCapabilities {
  const spec = getSimulatorLevelSpec(level)
  return {
    level: spec.level,
    hoursPerGp: spec.hoursPerGp,
    costPerGpUsd: spec.costPerGpUsd,
    fidelity: spec.fidelity,
    feedbackAccuracyBonus: spec.feedbackAccuracyBonus,
    trainingEfficiencyMultiplier: simulatorTrainingEfficiency(spec.level),
    trainingCostMultiplier: simulatorTrainingCostMultiplier(spec.level),
  }
}

/**
 * SEM TELA: a alocação de horas é automática e determinística.
 *
 * Regra canônica (fim de semana de GP):
 *  1. Cada titular recebe Preparação para GP até o teto de 12h por piloto.
 *  2. Se sobrarem horas, o reserva recebe adaptação com o restante (múltiplo de 4h).
 *  3. Se ainda sobrarem, os titulares completam até consumir o orçamento do nível.
 *
 * Determinística por construção: mesma ordem de entrada = mesma alocação. Nada de
 * sorteio, para o fim de semana continuar reproduzível por seed.
 */
export function autoAllocateSimulatorHours(params: {
  level: number
  driver1Id?: string | null
  driver2Id?: string | null
  reserveDriverId?: string | null
  /** Jovem da Academia: recebe as horas que sobram depois dos três assentos. */
  academyDriverId?: string | null
}): SimulatorAllocation[] {
  const spec = getSimulatorLevelSpec(params.level)
  let remaining = spec.hoursPerGp
  const out: SimulatorAllocation[] = []

  const give = (
    driverId: string | null | undefined,
    training: SimulatorTrainingCode,
    wants: number,
  ) => {
    if (!driverId) return
    const hours = Math.min(wants, remaining)
    const blocks = Math.floor(hours / HOURS_PER_SESSION) * HOURS_PER_SESSION
    const capped = Math.min(blocks, MAX_HOURS_PER_DRIVER)
    if (capped <= 0) return
    const existing = out.find((a) => a.driverId === driverId && a.training === training)
    if (existing) {
      existing.hours += capped
    } else {
      out.push({ driverId, training, hours: capped })
    }
    remaining -= capped
  }

  // 1) Titulares com Preparação para GP até o teto individual
  const preparoPorTitular = Math.min(MAX_HOURS_PER_DRIVER, spec.hoursPerGp / 2)
  give(params.driver1Id, 'GP_PREP', preparoPorTitular)
  give(params.driver2Id, 'GP_PREP', preparoPorTitular)
  // 2) Reserva com adaptação, se houver horas
  give(params.reserveDriverId, 'RESERVE_ADAPTATION', Math.min(MAX_HOURS_PER_DRIVER, remaining))
  // 3) Sobras (níveis 4 e 5 passam dos três assentos): o jovem da Academia usa o resto.
  //    É o que a especificação do dono já previa — titulares, reserva e jovens disputam
  //    a mesma capacidade. Sem isto, horas ficariam paradas no nível 5.
  give(params.academyDriverId, 'ACADEMY_DEVELOPMENT', Math.min(MAX_HOURS_PER_DRIVER, remaining))
  // 4) Se ainda sobrar (nenhum jovem vinculado), o titular do carro 1 completa.
  if (remaining >= HOURS_PER_SESSION && params.driver1Id) {
    const jaTem = out.find((a) => a.driverId === params.driver1Id)?.hours || 0
    give(params.driver1Id, 'GP_PREP', Math.max(0, MAX_HOURS_PER_DRIVER - jaTem))
  }
  return out
}

/**
 * Quantas horas do orçamento NÃO conseguem ser alocadas com o elenco disponível.
 * Serve para a UI avisar "3 pilotos comportam 36h de 40h" em vez de esconder a sobra.
 */
export function unallocatableSimulatorHours(level: number, driversAvailable: number): number {
  const spec = getSimulatorLevelSpec(level)
  const capacidadeReal = Math.min(spec.hoursPerGp, driversAvailable * MAX_HOURS_PER_DRIVER)
  return Math.max(0, spec.hoursPerGp - capacidadeReal)
}
