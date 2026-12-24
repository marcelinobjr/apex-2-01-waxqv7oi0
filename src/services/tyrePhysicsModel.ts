/**
 * APEX-PNEUS-01 / P1 — NÚCLEO FÍSICO DE PNEUS (puro, sem estado, sem I/O)
 *
 * Uma única lei de pneu, usada por todos os caminhos (treino, quali, Sprint,
 * GP, interativo, offline/batch, previsor). Adaptadores podem diferir em
 * entradas, nunca em leis.
 *
 * Convenções desta versão (a missão exige uma convenção explícita — era o
 * defeito D04):
 *
 *   - O passo é aplicado AO FIM da exposição: primeiro evoluem temperatura e
 *     dano térmico, depois o desgaste material, e TODOS os consumidores
 *     (ritmo, risco, persistência) leem o MESMO estado final do passo.
 *   - `wearPct` é a borracha gasta (0..100). `thermalDamagePct` é dano
 *     permanente, separado. `tyreTempC` é estado térmico corrente, reversível.
 *   - Desgaste material e dano térmico NUNCA diminuem (N08).
 *
 * Nada aqui importa React, PocketBase ou serviços: este arquivo é a fonte da
 * verdade e os testes importam exatamente estas funções.
 */

import {
  COMPOUND_BASE_PACE_DELTA_S,
  COMPOUND_WEAR_PROFILE,
  DRY_ON_WET_TYRE,
  INPUT_DOMAIN,
  PACE_MODE_WEAR_MULTIPLIER,
  THERMAL_MODEL,
  TYRE_LIFE,
  TYRE_MANAGEMENT_EFFECT,
  WATER_MODEL,
  WEAR_PACE_PENALTY,
  type DomainRange,
  type PaceMode,
  type TyreCompoundId,
} from './tyrePhysicsConfig'

/** Estado físico agregado de UM jogo (não quatro rodas — fora do escopo). */
export interface TyrePhysicalState {
  /** Desgaste material acumulado, 0..100 pp. Nunca diminui. */
  wearPct: number
  /** Dano térmico permanente, 0..100 pp. Nunca diminui. */
  thermalDamagePct: number
  /** Temperatura atual do pneu, °C. Reversível. */
  tyreTempC: number
  /** Distância acumulada pelo jogo, km. */
  distanceKm: number
}

/** Entradas de uma exposição (um passo de simulação). */
export interface TyreStepInput {
  compound: TyreCompoundId
  state: TyrePhysicalState
  /** Distância do passo, km. Zero é legítimo (pneu parado no box). */
  distanceKm: number
  /** Duração do passo em minutos de SIMULAÇÃO (nunca tempo de parede). */
  durationMin: number
  trackWaterLevel: number
  rainIntensityPct: number
  dryLineFraction: number
  trackTempC: number
  airTempC: number
  abrasiveness: number
  lateralDemand: number
  brakingTractionDemand: number
  tyreManagement: number
  wetSkill: number
  camber: number
  paceMode: PaceMode
  /** Verdadeiro em volta de SC/VSC/formação: carro lento, pneu esfria. */
  underSafetyCar?: boolean
}

export interface TyreStepOutput {
  state: TyrePhysicalState
  /** Penalidade de ritmo do composto, s. */
  compoundDeltaS: number
  /** Penalidade de ritmo por desgaste, s. Contínua (corrige D01). */
  wearPenaltyS: number
  /** Penalidade por estar fora da janela térmica, s. */
  thermalPenaltyS: number
  /** Penalidade por inadequação à água, s. Aplicada UMA vez. */
  waterPenaltyS: number
  /** Índice de aquaplanagem 0..1. Índice do modelo, NÃO probabilidade. */
  aquaplaningRisk: number
  /** Multiplicador de risco de incidente (≥0, aplicado uma vez). */
  incidentRiskMultiplier: number
  /** Penalidade total de ritmo do pneu, s. */
  totalPacePenaltyS: number
  /** Grip relativo 0..1 (só pneu; não é grip do carro). */
  gripMultiplier: number
  /** Verdadeiro quando o jogo passou do fim da vida competitiva. */
  beyondCompetitiveLife: boolean
  /** Diagnóstico legível, para a leitura do engenheiro. */
  notes: string[]
}

export class TyrePhysicsDomainError extends Error {
  constructor(field: string, value: number, domain: DomainRange, extra?: string) {
    super(
      `[tyrePhysics] ${field} fora do domínio: ${value} (esperado ${domain.min}..${domain.max} ${domain.unit})` +
        (extra ? ` — ${extra}` : ''),
    )
    this.name = 'TyrePhysicsDomainError'
  }
}

function assertDomain(field: keyof typeof INPUT_DOMAIN, value: number): void {
  const domain = INPUT_DOMAIN[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TyrePhysicsDomainError(field, value, domain, 'não é número finito')
  }
  if (value < domain.min || value > domain.max) {
    throw new TyrePhysicsDomainError(field, value, domain)
  }
}

/**
 * Valida TODAS as entradas antes de qualquer física. A missão proíbe corrigir
 * na saída (clamp cosmético) o que entrou errado — por isso isto é chamado
 * antes e falha alto.
 */
export function validateTyreStepInput(input: TyreStepInput): void {
  assertDomain('wearPct', input.state.wearPct)
  assertDomain('thermalDamagePct', input.state.thermalDamagePct)
  assertDomain('tyreTempC', input.state.tyreTempC)
  assertDomain('trackWaterLevel', input.trackWaterLevel)
  assertDomain('rainIntensityPct', input.rainIntensityPct)
  assertDomain('dryLineFraction', input.dryLineFraction)
  assertDomain('trackTempC', input.trackTempC)
  assertDomain('airTempC', input.airTempC)
  assertDomain('abrasiveness', input.abrasiveness)
  assertDomain('lateralDemand', input.lateralDemand)
  assertDomain('brakingTractionDemand', input.brakingTractionDemand)
  assertDomain('tyreManagement', input.tyreManagement)
  assertDomain('wetSkill', input.wetSkill)
  assertDomain('camber', input.camber)
  assertDomain('distanceKm', input.distanceKm)
  if (!Number.isFinite(input.durationMin) || input.durationMin < 0) {
    throw new Error(`[tyrePhysics] durationMin inválido: ${input.durationMin}`)
  }
}

/** Interpolação linear suave entre dois pontos, sem saltos. */
function rampUp(value: number, start: number, end: number): number {
  if (end <= start) return value >= end ? 1 : 0
  const t = (value - start) / (end - start)
  return t < 0 ? 0 : t > 1 ? 1 : t
}

/** Queda suave (1 em start, 0 em end). */
function rampDown(value: number, start: number, end: number): number {
  return 1 - rampUp(value, start, end)
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value
}

/**
 * Penalidade de ritmo por desgaste — CONTÍNUA E MONÓTONA (corrige D01).
 * A penalidade nunca cai quando o desgaste sobe; é o teste N01.
 */
export function wearPacePenaltyS(wearPct: number): number {
  const w = Math.max(0, Math.min(100, wearPct))
  const excess = Math.max(0, w - WEAR_PACE_PENALTY.cliffStartPct)
  return WEAR_PACE_PENALTY.linearS * w + WEAR_PACE_PENALTY.quadraticS * excess * excess
}

/**
 * Fator de gestão do piloto no desgaste.
 * Limitado a ±maxAmplitude (a missão manda reavaliar a razão ≈3,67 do modelo
 * antigo em vez de reaproveitá-la). Gestão 100 → 1 - 0.22; gestão 0 → 1 + 0.22.
 */
export function tyreManagementWearFactor(tyreManagement: number): number {
  const m = Math.max(0, Math.min(100, tyreManagement))
  const normalized = (50 - m) / 50
  return 1 + normalized * TYRE_MANAGEMENT_EFFECT.maxAmplitude
}

/**
 * Temperatura de equilíbrio do pneu para a condição dada.
 * Aquecimento por carga e por pista seca; resfriamento por água.
 */
export function equilibriumTyreTempC(input: {
  compound: TyreCompoundId
  trackTempC: number
  trackWaterLevel: number
  lateralDemand: number
  brakingTractionDemand: number
  dryLineFraction: number
  underSafetyCar: boolean
}): number {
  const profile = COMPOUND_WEAR_PROFILE[input.compound]
  const w = clamp01(input.trackWaterLevel)
  const dry = 1 - w

  let eq = profile.equilibriumTempC + (input.trackTempC - 30) * 0.55

  const load =
    input.lateralDemand * profile.lateralSensitivity * 1.6 +
    input.brakingTractionDemand * profile.tractionSensitivity * 1.2
  eq += load * THERMAL_MODEL.loadHeatingC * dry

  eq -= w * THERMAL_MODEL.waterCoolingC * (1 - clamp01(input.dryLineFraction) * 0.55)

  const isWetCompound = input.compound === 'INTERMEDIATE' || input.compound === 'WET'
  if (isWetCompound) {
    eq += dry * DRY_ON_WET_TYRE.dryHeatingC
  }

  if (input.underSafetyCar) eq -= THERMAL_MODEL.safetyCarCoolingC

  return eq
}

/**
 * Passo térmico por relaxação de primeira ordem:
 *   T(t+dt) = T_eq + (T(t) - T_eq) * exp(-dt / tau)
 * Estável para qualquer dt, preserva memória, converge para T_eq.
 */
export function thermalStepC(input: {
  currentTempC: number
  equilibriumTempC: number
  tauMin: number
  durationMin: number
}): number {
  if (input.durationMin <= 0) return input.currentTempC
  const tau = Math.max(0.05, input.tauMin)
  const decay = Math.exp(-input.durationMin / tau)
  return input.equilibriumTempC + (input.currentTempC - input.equilibriumTempC) * decay
}

/**
 * Índice de aquaplanagem 0..1 por composto — CONTÍNUO (corrige D02).
 * Sem `if` que derruba a penalidade ao cruzar limiar; a curva é monotônica em
 * água e a saturação é assintótica, jamais 1.11 ou negativa.
 */
export function aquaplaningIndex(input: {
  compound: TyreCompoundId
  trackWaterLevel: number
  tyreTempC: number
}): number {
  const w = clamp01(input.trackWaterLevel)
  if (input.compound === 'WET') {
    return clamp01(rampUp(w, WATER_MODEL.wetAquaStart, WATER_MODEL.wetAquaSaturation) * 0.55)
  }
  if (input.compound === 'INTERMEDIATE') {
    return clamp01(rampUp(w, WATER_MODEL.interAquaStart, WATER_MODEL.interAquaSaturation) * 0.8)
  }
  const tempRelief = 1 - clamp01((input.tyreTempC - 60) / 120) * 0.25
  return clamp01(
    rampUp(w, WATER_MODEL.slickContactLossStart, WATER_MODEL.slickContactLossEnd) * tempRelief,
  )
}

/**
 * Penalidade de ritmo por inadequação à água, em segundos — CONTÍNUA.
 * Uma aplicação por passo. Substitui os ramos descontínuos.
 */
export function waterPacePenaltyS(input: {
  compound: TyreCompoundId
  trackWaterLevel: number
  rainIntensityPct: number
  dryLineFraction: number
  wetSkill: number
  tyreTempC: number
}): number {
  const w = clamp01(input.trackWaterLevel)
  const dryLine = clamp01(input.dryLineFraction)
  const skillFactor = 1 - (Math.max(0, Math.min(100, input.wetSkill)) / 100) * 0.3

  if (input.compound === 'WET') {
    const wetBonus = rampUp(w, 0.45, 1.0)
    const dryPenalty = rampDown(w, 0.05, 0.45) * 6.2
    return (dryPenalty + (1 - wetBonus) * 1.4) * skillFactor
  }
  if (input.compound === 'INTERMEDIATE') {
    const dryPenalty = rampDown(w, 0.02, 0.35) * 3.5
    const tooWet = rampUp(w, 0.6, 1.0) * 2.6
    return (dryPenalty + tooWet) * skillFactor
  }
  const aqua = aquaplaningIndex({
    compound: input.compound,
    trackWaterLevel: w,
    tyreTempC: input.tyreTempC,
  })
  const rainCost = clamp01(input.rainIntensityPct / 100) * 1.2 * (1 - dryLine * 0.6)
  return (aqua * 12.0 + rainCost) * skillFactor
}

/** Penetração do efeito adverso que a gestão não remove (C01). */
function irreducible(paceMode: PaceMode): number {
  if (paceMode === 'CONSERVATIVE') return DRY_ON_WET_TYRE.irreducibleFraction
  if (paceMode === 'AGGRESSIVE') return 1.0
  return (1 + DRY_ON_WET_TYRE.irreducibleFraction) / 2
}

/**
 * Computa UM passo físico. Determinístico, sem sorteio: a missão separa a
 * atualização física do consumo de RNG.
 */
export function computeTyreStep(rawInput: TyreStepInput): TyreStepOutput {
  validateTyreStepInput(rawInput)
  const input = rawInput
  const profile = COMPOUND_WEAR_PROFILE[input.compound]
  const notes: string[] = []

  // 1. temperatura e dano térmico evoluem PRIMEIRO
  const eq = equilibriumTyreTempC({
    compound: input.compound,
    trackTempC: input.trackTempC,
    trackWaterLevel: input.trackWaterLevel,
    lateralDemand: input.lateralDemand,
    brakingTractionDemand: input.brakingTractionDemand,
    dryLineFraction: input.dryLineFraction,
    underSafetyCar: input.underSafetyCar === true,
  })
  const nextTemp = thermalStepC({
    currentTempC: input.state.tyreTempC,
    equilibriumTempC: eq,
    tauMin: profile.thermalTauMin,
    durationMin: input.durationMin,
  })

  let nextDamage = input.state.thermalDamagePct
  const overheat = Math.max(0, nextTemp - profile.damageOnsetTempC)
  if (overheat > 0 && input.durationMin > 0) {
    nextDamage = Math.min(
      100,
      nextDamage + profile.damagePctPerMin * (overheat / 20) * input.durationMin,
    )
    notes.push('dano térmico permanente acumulando')
  }

  // 2. desgaste material por DISTÂNCIA, modulado por severidade
  const severityBase =
    1 +
    input.abrasiveness * profile.abrasivenessSensitivity +
    input.lateralDemand * profile.lateralSensitivity +
    input.brakingTractionDemand * profile.tractionSensitivity
  const managementFactor = tyreManagementWearFactor(input.tyreManagement)
  const paceFactor =
    (input.paceMode === 'CONSERVATIVE'
      ? PACE_MODE_WEAR_MULTIPLIER.CONSERVATIVE
      : input.paceMode === 'AGGRESSIVE'
        ? PACE_MODE_WEAR_MULTIPLIER.AGGRESSIVE
        : PACE_MODE_WEAR_MULTIPLIER.BALANCED) *
    (input.paceMode === 'CONSERVATIVE' ? 1 - (input.tyreManagement / 100) * 0.12 : 1)

  // cambagem: ganho limitado, e cobra desgaste — sem bonificação infinita
  const camberWear = 1 + Math.max(0, input.camber) * 0.28
  // ganho de ritmo da cambagem em segundos (aplicado UMA vez, nunca no delta do
  // composto — com MEDIUM esse delta é 0 e o ganho sumiria)
  const camberGainS = input.camber > 0 ? input.camber * 0.055 : input.camber * 0.09

  const tempExcess = Math.max(0, nextTemp - profile.workingWindowMaxC)
  const tempWear = 1 + (tempExcess / 30) * 0.5 + nextDamage / 100

  const wearDelta =
    profile.wearPctPerKm *
    input.distanceKm *
    severityBase *
    managementFactor *
    paceFactor *
    camberWear *
    tempWear *
    // D03: o multiplicador de água (inclusive ABAIXO de 1) entra UMA única vez
    waterWearMultiplier(input.compound, input.trackWaterLevel)
  const nextWear = Math.min(100, input.state.wearPct + wearDelta)

  const nextState: TyrePhysicalState = {
    wearPct: nextWear,
    thermalDamagePct: nextDamage,
    tyreTempC: nextTemp,
    distanceKm: input.state.distanceKm + input.distanceKm,
  }

  // 3. TODOS os consumidores leem o MESMO estado final (corrige D04)
  const wearPenalty = wearPacePenaltyS(nextWear)

  let thermalPenalty = 0
  if (nextTemp < profile.workingWindowMinC) {
    thermalPenalty = ((profile.workingWindowMinC - nextTemp) / 40) * 1.6
    notes.push('pneu abaixo da janela de trabalho')
  } else if (nextTemp > profile.workingWindowMaxC) {
    thermalPenalty = ((nextTemp - profile.workingWindowMaxC) / 40) * 3.2
    notes.push('pneu acima da janela de trabalho')
  }

  const wetPenalty = waterPacePenaltyS({
    compound: input.compound,
    trackWaterLevel: input.trackWaterLevel,
    rainIntensityPct: input.rainIntensityPct,
    dryLineFraction: input.dryLineFraction,
    wetSkill: input.wetSkill,
    tyreTempC: nextTemp,
  })

  const aqua = aquaplaningIndex({
    compound: input.compound,
    trackWaterLevel: input.trackWaterLevel,
    tyreTempC: nextTemp,
  })

  const isWetCompound = input.compound === 'INTERMEDIATE' || input.compound === 'WET'
  const dryness = clamp01(1 - input.trackWaterLevel)
  const dryMisuse =
    isWetCompound && input.trackTempC > 25
      ? dryness * ((input.trackTempC - 25) / 25) * 3.0 * irreducible(input.paceMode)
      : 0
  if (dryMisuse > 0) notes.push('pneu de chuva em pista seca: aquecendo e perdendo competitividade')

  const compoundDelta = COMPOUND_BASE_PACE_DELTA_S[input.compound]

  // 4. risco: um multiplicador, aplicado uma única vez
  let risk = 1 + aqua * 3.0
  if (nextWear >= TYRE_LIFE.criticalWearPct) {
    risk *= TYRE_LIFE.criticalRiskMultiplier
    notes.push('pneu no fim da vida competitiva')
  }
  risk *= 1 + nextDamage / 150

  const beyondLife = nextWear >= 100

  return {
    state: nextState,
    compoundDeltaS: compoundDelta,
    wearPenaltyS: wearPenalty,
    thermalPenaltyS: thermalPenalty,
    waterPenaltyS: wetPenalty,
    aquaplaningRisk: aqua,
    incidentRiskMultiplier: risk,
    totalPacePenaltyS:
      compoundDelta + wearPenalty + thermalPenalty + wetPenalty + dryMisuse - camberGainS,
    gripMultiplier: clamp01(1 - nextWear / 150 - aqua * 0.4 - nextDamage / 200),
    beyondCompetitiveLife: beyondLife,
    notes,
  }
}

/**
 * MULTIPLICADOR DE DESGASTE POR ÁGUA — corrige o D03 no núcleo.
 *
 * O avaliador antigo devolvia 0,8 para WET em água elevada, mas o motor
 * descartava qualquer multiplicador abaixo de 1 (aplicava só o excedente acima
 * de 1). Aqui o desconto existe e é aplicado UMA vez na taxa material.
 *
 *   slick na água → desgasta MAIS;
 *   intermediário molhado → ligeiramente menos que no seco;
 *   full wet no molhado → desgasta menos (é a condição dele).
 */
export function waterWearMultiplier(compound: TyreCompoundId, trackWaterLevel: number): number {
  const w = trackWaterLevel < 0 ? 0 : trackWaterLevel > 1 ? 1 : trackWaterLevel
  if (compound === 'WET') return 1.0 - 0.2 * w
  if (compound === 'INTERMEDIATE') return 1.0 - 0.08 * w
  return 1.0 + 0.22 * w
}

/** Estado inicial de um jogo novo. */
export function freshTyreState(trackTempC: number): TyrePhysicalState {
  return {
    wearPct: 0,
    thermalDamagePct: 0,
    // pneu sai da manta/fábrica na temperatura da pista, não "pronto"
    tyreTempC: Math.max(INPUT_DOMAIN.tyreTempC.min, Math.min(trackTempC, 60)),
    distanceKm: 0,
  }
}

/** Um jogo pode ser instalado? (N09: esgotado é inelegível) */
export function isTyreEligibleForInstallation(state: TyrePhysicalState): boolean {
  return state.wearPct < 100 && state.thermalDamagePct < 100
}

/** Voltas restantes estimadas a partir do desgaste, dado o consumo por volta. */
export function estimateRemainingLaps(state: TyrePhysicalState, wearPctPerLap: number): number {
  if (wearPctPerLap <= 0) return Number.POSITIVE_INFINITY
  return Math.max(0, Math.floor((100 - state.wearPct) / wearPctPerLap))
}
