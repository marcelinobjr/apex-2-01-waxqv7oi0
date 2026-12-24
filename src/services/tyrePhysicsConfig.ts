/**
 * APEX-PNEUS-01 / P1 — CONFIGURAÇÃO DO NÚCLEO DE PNEUS
 *
 * Todo parâmetro aqui é CALIBRAÇÃO DO JOGO, não medição de Pirelli, salvo onde
 * a origem diz "evidência". A missão proíbe apresentar coeficiente de jogo como
 * engenharia real, e proíbe vidas fixas universais ("macio = 20 voltas").
 *
 * Unidades explícitas. Versão própria para que um resultado salvo possa ser
 * reproduzido e para que uma mudança de coeficiente seja detectável.
 */

export const TYRE_PHYSICS_CONFIG_VERSION = 'tyre-physics-1.0.0'

export type TyreCompoundId = 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'

export type PaceMode = 'CONSERVATIVE' | 'BALANCED' | 'AGGRESSIVE'

/** Faixa de domínio de cada entrada física. Fora dela o núcleo recusa (N02). */
export interface DomainRange {
  readonly min: number
  readonly max: number
  readonly unit: string
}

export const INPUT_DOMAIN = {
  /** Desgaste material, em pontos percentuais da vida do jogo. */
  wearPct: { min: 0, max: 100, unit: 'pp' } as DomainRange,
  /** Dano térmico permanente, em pontos percentuais. Não volta atrás. */
  thermalDamagePct: { min: 0, max: 100, unit: 'pp' } as DomainRange,
  /** Água na pista, NORMALIZADA. 0 = seca, 1 = limite do modelo (≈5 mm). */
  trackWaterLevel: { min: 0, max: 1, unit: 'fraco' } as DomainRange,
  /** Precipitação instantânea, em %. */
  rainIntensityPct: { min: 0, max: 100, unit: '%' } as DomainRange,
  /** Fração do trilho já seca. 0 = todo molhado, 1 = trilho seco. */
  dryLineFraction: { min: 0, max: 1, unit: 'fraco' } as DomainRange,
  /** Temperatura do pneu. */
  tyreTempC: { min: -20, max: 300, unit: '°C' } as DomainRange,
  /** Temperatura da pista. */
  trackTempC: { min: -20, max: 80, unit: '°C' } as DomainRange,
  /** Temperatura do ar. */
  airTempC: { min: -20, max: 60, unit: '°C' } as DomainRange,
  /** Abrasividade relativa do asfalto. 0 = liso, 1 = muito abrasivo. */
  abrasiveness: { min: 0, max: 1, unit: 'fraco' } as DomainRange,
  /** Demanda lateral relativa. 0 = retas, 1 = carga máxima. */
  lateralDemand: { min: 0, max: 1, unit: 'fraco' } as DomainRange,
  /** Demanda de frenagem e tração relativa. */
  brakingTractionDemand: { min: 0, max: 1, unit: 'fraco' } as DomainRange,
  /** Gestão de pneus do piloto (atributo canônico). */
  tyreManagement: { min: 0, max: 100, unit: 'atributo' } as DomainRange,
  /** Habilidade no molhado do piloto (wetWeather). */
  wetSkill: { min: 0, max: 100, unit: 'atributo' } as DomainRange,
  /** Cambagem relativa do acerto. -1 = neutra, +1 = máxima. */
  camber: { min: -1, max: 1, unit: 'fraco' } as DomainRange,
  /** Distância percorrida na etapa de cálculo. */
  distanceKm: { min: 0, max: 1000, unit: 'km' },
} as const

/**
 * Relação entre água normalizada e lâmina em milímetros.
 * A missão exige conversão EXPLÍCITA e proíbe confundir os dois.
 * Este é um vínculo de jogo: 1.0 normalizado = 5.0 mm.
 */
export const WATER_MM_PER_LEVEL = 5.0

/**
 * DESGASTE MATERIAL — ponto de partida do modelo (calibração do jogo).
 *
 * `wearPctPerKm` NÃO é pp/volta: o desgaste passa a depender de DISTÂNCIA, para
 * que circuitos de extensões diferentes não sejam artificialmente iguais.
 * Um circuito de 5 km com ppPorVolta 2.8 equivale a 0.56 pp/km.
 * A missão exige que a extensão não seja contada duas vezes — por isso o
 * cálculo usa distância, e o nº de voltas é apenas informativo.
 */
export interface CompoundWearProfile {
  /** Desgaste material por quilômetro rodado, com pista e piloto neutros. */
  readonly wearPctPerKm: number
  /** Sensibilidade do composto à abrasividade do asfalto. */
  readonly abrasivenessSensitivity: number
  /** Sensibilidade à carga lateral. */
  readonly lateralSensitivity: number
  /** Sensibilidade a frenagem/tração. */
  readonly tractionSensitivity: number
  /** Temperatura de equilíbrio em pista seca e carga neutra. */
  readonly equilibriumTempC: number
  /** Constante de tempo térmica, em minutos de simulação. */
  readonly thermalTauMin: number
  /** Faixa de trabalho: abaixo dela o pneu está frio. */
  readonly workingWindowMinC: number
  /** Faixa de trabalho: acima dela começa o superaquecimento. */
  readonly workingWindowMaxC: number
  /** Acima desta temperatura o dano térmico permanente começa a acumular. */
  readonly damageOnsetTempC: number
  /** Percentual de dano térmico acumulado por minuto no limite do dano. */
  readonly damagePctPerMin: number
}

export const COMPOUND_WEAR_PROFILE: Readonly<Record<TyreCompoundId, CompoundWearProfile>> = {
  SOFT: {
    wearPctPerKm: 0.56, // ≈ 2.8 pp/volta num traçado de 5 km — mesma ordem do modelo antigo
    abrasivenessSensitivity: 0.45,
    lateralSensitivity: 0.4,
    tractionSensitivity: 0.3,
    equilibriumTempC: 92,
    thermalTauMin: 4.0,
    workingWindowMinC: 78,
    workingWindowMaxC: 108,
    damageOnsetTempC: 118,
    damagePctPerMin: 3.2,
  },
  MEDIUM: {
    wearPctPerKm: 0.36,
    abrasivenessSensitivity: 0.35,
    lateralSensitivity: 0.32,
    tractionSensitivity: 0.26,
    equilibriumTempC: 100,
    thermalTauMin: 4.8,
    workingWindowMinC: 84,
    workingWindowMaxC: 118,
    damageOnsetTempC: 126,
    damagePctPerMin: 2.6,
  },
  HARD: {
    wearPctPerKm: 0.23,
    abrasivenessSensitivity: 0.26,
    lateralSensitivity: 0.25,
    tractionSensitivity: 0.2,
    equilibriumTempC: 108,
    thermalTauMin: 5.6,
    workingWindowMinC: 90,
    workingWindowMaxC: 128,
    damageOnsetTempC: 134,
    damagePctPerMin: 2.1,
  },
  INTERMEDIATE: {
    wearPctPerKm: 0.42,
    abrasivenessSensitivity: 0.3,
    lateralSensitivity: 0.28,
    tractionSensitivity: 0.22,
    equilibriumTempC: 72,
    thermalTauMin: 3.4,
    workingWindowMinC: 55,
    workingWindowMaxC: 92,
    damageOnsetTempC: 105,
    damagePctPerMin: 3.6,
  },
  WET: {
    wearPctPerKm: 0.34,
    abrasivenessSensitivity: 0.22,
    lateralSensitivity: 0.22,
    tractionSensitivity: 0.18,
    equilibriumTempC: 62,
    thermalTauMin: 3.0,
    workingWindowMinC: 45,
    workingWindowMaxC: 82,
    damageOnsetTempC: 98,
    damagePctPerMin: 3.0,
  },
}

/**
 * RITMO BASE — diferença em segundos por volta contra MEDIUM.
 * Continua sendo delta de jogo por composto; a missão proíbe apresentá-lo como
 * valor universal de F1. A dependência real de circuito/temperatura entra pelo
 * estado térmico e pela adequação à água, não por um delta fixo por pista.
 */
export const COMPOUND_BASE_PACE_DELTA_S: Readonly<Record<TyreCompoundId, number>> = {
  SOFT: -0.75,
  MEDIUM: 0.0,
  HARD: 0.65,
  INTERMEDIATE: 1.2,
  WET: 2.8,
}

/**
 * PENALIDADE DE RITMO POR DESGASTE — corrige o defeito D01.
 *
 * O modelo antigo tinha dois ramos que se descolavam em 70%: o termo de cima
 * reiniciava a conta e o pneu "melhorava" ao desgastar mais. Aqui a função é
 * contínua e estritamente crescente em todo o domínio:
 *
 *   pena(w) = A*w + B*max(0, w - W0)^2
 *
 * Com A=0.015, B=0.0005 e W0=70 em 69.99/70/70.01 as saídas são 1.04985 /
 * 1.05000 / 1.05015 — sem salto. A curvatura a partir de 70% mantém o efeito
 * de "cliff" sem premiar o desgaste adicional.
 */
export const WEAR_PACE_PENALTY = {
  linearS: 0.015,
  quadraticS: 0.0005,
  cliffStartPct: 70,
} as const

/**
 * LIMITE DE VIDA — corrige o defeito N09.
 * 100% de desgaste é o fim da VIDA COMPETITIVA, não um furo determinístico.
 * A partir de `criticalWearPct` a perda cresce contínua e o risco sobe.
 */
export const TYRE_LIFE = {
  criticalWearPct: 88,
  /** Multiplicador de risco no fim de vida (aplicado uma única vez). */
  criticalRiskMultiplier: 2.4,
} as const

/** Multiplicador de desgaste por postura de ritmo (calibração do jogo). */
export const PACE_MODE_WEAR_MULTIPLIER: Readonly<Record<PaceMode, number>> = {
  CONSERVATIVE: 0.75,
  BALANCED: 1.0,
  AGGRESSIVE: 1.35,
}

/**
 * Influência da gestão do piloto no desgaste.
 * A missão manda reavaliar a antiga razão ≈3,67 entre gestão 60 e 100 e proíbe
 * transportá-la por hábito. Aqui o efeito é limitado a ±22% no extremo.
 */
export const TYRE_MANAGEMENT_EFFECT = {
  /** Amplitude máxima de variação do desgaste por gestão (0.22 = ±22%). */
  maxAmplitude: 0.22,
} as const

/**
 * TEMPERATURA — relaxação de primeira ordem.
 *   T(t+dt) = T_eq + (T(t) - T_eq) * exp(-dt / tau)
 * Estável para qualquer dt e preserva memória; nunca "teleporta" a temperatura.
 */
export const THERMAL_MODEL = {
  /** Teto de aquecimento em pista seca, acima da temperatura de equilíbrio neutra. */
  loadHeatingC: 26,
  /** Quanto a água resfria o pneu, no máximo, em água total. */
  waterCoolingC: 34,
  /** Quanto o carro lento (SC/VSC) resfria o pneu, no máximo. */
  safetyCarCoolingC: 22,
}

/**
 * ÁGUA — índices contínuos, sem `if/else` que salta ao cruzar limiar.
 * `aquaplaningRisk` é um ÍNDICE 0..1 do modelo, não probabilidade de acidente.
 */
export const WATER_MODEL = {
  /** Água normalizada em que o slick já perde contato de forma perceptível. */
  slickContactLossStart: 0.02,
  /** Água normalizada em que o slick perde contato por completo. */
  slickContactLossEnd: 0.55,
  /** Água em que o intermediário começa a aquaplanar. */
  interAquaStart: 0.55,
  /** Água em que o intermediário satura. */
  interAquaSaturation: 1.0,
  /** Água em que o full wet começa a aquaplanar. */
  wetAquaStart: 0.82,
  /** Água em que o full wet satura. */
  wetAquaSaturation: 1.0,
} as const

/**
 * SECO PARA PNEU DE CHUVA — o efeito que a missão exige que EXISTA e PESE.
 * Um intermediário/full wet em pista seca quente aquece acima da faixa, perde
 * competitividade e sofre desgaste/dano material. O efeito NÃO é anulado pela
 * gestão do piloto.
 */
export const DRY_ON_WET_TYRE = {
  /** Acréscimo de temperatura de equilíbrio por grau de secura da pista. */
  dryHeatingC: 46,
  /** Fração mínima do efeito adverso que a gestão máxima não remove. */
  irreducibleFraction: 0.55,
} as const

/** Proporção do efeito de dano térmico que sobrevive ao resfriamento. */
export const THERMAL_DAMAGE_PERSISTENCE = 1.0

/**
 * PERFIL DE EXIGÊNCIA DO CIRCUITO — calibração do jogo.
 *
 * A missão exige separar dado conhecido do circuito, parâmetro de calibração e
 * estimativa de fallback; e proíbe deduzir severidade do tipo de traçado.
 * Estes valores são CALIBRAÇÃO DE JOGO, não medição de abrasividade real:
 * cada circuito pode ser sobrescrito em `CIRCUIT_TYRE_PROFILE_OVERRIDES`.
 */
export interface CircuitTyreProfile {
  readonly abrasiveness: number
  readonly lateralDemand: number
  readonly brakingTractionDemand: number
  /** 'medido' quando houver fonte; 'calibracao' quando for escolha do jogo. */
  readonly source: 'medido' | 'calibracao' | 'fallback'
  readonly note?: string
}

/** Fallback conservador para circuito sem perfil cadastrado. */
export const CIRCUIT_TYRE_PROFILE_FALLBACK: CircuitTyreProfile = {
  abrasiveness: 0.45,
  lateralDemand: 0.5,
  brakingTractionDemand: 0.5,
  source: 'fallback',
  note: 'Circuito sem perfil próprio: usando o perfil neutro conservador.',
}

/**
 * Perfis por ID canônico de circuito. `calibracao` = escolha do jogo a partir da
 * leitura do traçado; nenhum destes números é medição publicada de abrasividade.
 */
export const CIRCUIT_TYRE_PROFILE_OVERRIDES: Readonly<Record<string, CircuitTyreProfile>> = {
  'CIR-0001': {
    abrasiveness: 0.42,
    lateralDemand: 0.62,
    brakingTractionDemand: 0.48,
    source: 'calibracao',
    note: 'Albert Park: traçado rápido de parque, carga lateral média-alta.',
  },
  'CIR-0013': {
    abrasiveness: 0.4,
    lateralDemand: 0.82,
    brakingTractionDemand: 0.55,
    source: 'calibracao',
    note: 'Spa: curvas de alta carga e sequência rápida.',
  },
  'CIR-0016': {
    abrasiveness: 0.36,
    lateralDemand: 0.34,
    brakingTractionDemand: 0.86,
    source: 'calibracao',
    note: 'Monza: retas longas, frenagens fortes e pouca curva.',
  },
  'CIR-0018': {
    abrasiveness: 0.55,
    lateralDemand: 0.72,
    brakingTractionDemand: 0.62,
    source: 'calibracao',
    note: 'Marina Bay: urbano, quente, tração forte na saída de curva.',
  },
  'CIR-0021': {
    abrasiveness: 0.6,
    lateralDemand: 0.68,
    brakingTractionDemand: 0.58,
    source: 'calibracao',
    note: 'Interlagos: asfalto agressivo e traçado anti-horário.',
  },
}

export function resolveCircuitTyreProfile(
  circuitId: string | null | undefined,
): CircuitTyreProfile {
  if (!circuitId) return CIRCUIT_TYRE_PROFILE_FALLBACK
  return CIRCUIT_TYRE_PROFILE_OVERRIDES[circuitId] ?? CIRCUIT_TYRE_PROFILE_FALLBACK
}

/** Nome apresentável da exigência, para a leitura do engenheiro. */
export function demandLabel(value: number): 'Baixa' | 'Média' | 'Alta' {
  if (value < 0.35) return 'Baixa'
  if (value < 0.65) return 'Média'
  return 'Alta'
}
