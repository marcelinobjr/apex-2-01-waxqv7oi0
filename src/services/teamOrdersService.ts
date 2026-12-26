// src/services/teamOrdersService.ts
// APEX GP Manager 2.0 — TEAM-ORDERS-01 e FRONT-WING-ADJUST-01 (25/12/2026)
//
// PEDIDO DO DONO (25/12/2026), escolhido em formulário:
//   «seria legal se os pilotos conversassem com o engenheiro de equipe e vice-versa,
//    do tipo pedido pra deixar o companheiro passar, quero forçar, ajustar o carro
//    nos boxes e até o piloto ficar puto com ordens ou batidas...»
//
//   Escopo escolhido: ORDEM DE EQUIPE + RÁDIO DE MÃO DUPLA.
//   Consequência escolhida: «PODE DESOBEDECER NA PISTA» (recusa é permitida).
//   Ajuste de asa: «SIM, SÓ A ASA DIANTEIRA».
//
// POR QUE ESTE SERVIÇO É PURO
// ---------------------------
// Toda a política vive aqui, como função pura: recebe o que o piloto está
// sentindo agora e devolve a decisão. O motor (`raceInteractiveEngine`) só
// aplica o resultado. Isso permite provar a regra num harness, sem rodar a
// corrida — que é como eu valido antes de subir.
//
// O QUE ISSO NÃO É
// ----------------
// Não mexe na MORAL DE TEMPORADA (`driverMoraleService`). Aquilo decide
// renovação de contrato e não pode ser contaminado por uma corrida ruim. O
// descontentamento daqui é do FIM DE SEMANA: nasce na corrida, morre no
// relatório dela, e aparece em `weekendResentment`.

import type { Circuit } from '@/data/game'
import type { InteractiveDriverRuntimeState } from './raceInteractiveModel'
import {
  orderComplianceModifier,
  relationStateOf,
  type RelationState,
} from './driverRelationService'

/** Resultado de uma ordem de equipe, como o piloto a cumpriu. */
export type TeamOrderOutcome = 'COMPLIED' | 'RELUCTANT' | 'REFUSED' | 'IGNORED'

export interface TeamOrderDecision {
  outcome: TeamOrderOutcome
  /** 0 a 100: quanto o piloto se ressente com a ordem AGORA. */
  resentment: number
  /** O que o engenheiro fala no rádio. */
  engineerText: string
  /** O que o piloto responde. */
  driverText: string
  /** true quando a posição realmente troca na pista. */
  swapped: boolean
  /** Explicação curta para o relatório e para o rádio. */
  reason: string
}

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v))

/**
 * Sorteio determinístico (FNV-1a → 0..1). Mesma semente, mesmo resultado.
 *
 * Réplica do `rollChance` já usado no `injuryService`, para o jogo ter um único
 * paradigma de sorteio: nada aqui muda entre execuções da mesma corrida.
 */
export function deterministicRoll(seed: string): number {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h % 1000) / 1000
}

/**
 * Tolerância do piloto a ordens de equipe (0 a 100).
 *
 * Não existe campo `obedience` nem `ego` no runtime (medido em 25/12: zero
 * ocorrências). Então a tolerância é DERIVADA dos atributos que existem e que
 * de fato dizem algo sobre ceder a posição:
 *
 *   - `consistency`: piloto consistente é cerebral, aceita a leitura fria do
 *     engenheiro. Piloto inconsistente é de temperamento, obedece menos.
 *   - `overtaking`: quem ataca muito quer a posição para si; ceder dói mais.
 *   - `defending`: quem defende bem não entrega a posição de graça.
 */
export function obedienceTolerance(driver: InteractiveDriverRuntimeState): number {
  const consistency = clamp(Number(driver.consistency) || 70, 0, 100)
  const overtaking = clamp(Number(driver.overtaking) || 70, 0, 100)
  const defending = clamp(Number(driver.defending) || 70, 0, 100)

  const tolerance =
    50 + (consistency - 70) * 0.5 - (overtaking - 70) * 0.35 - (defending - 70) * 0.3
  return clamp(Math.round(tolerance), 0, 100)
}

/**
 * REL-01 (25/12/2026) — TOLERÂNCIA AJUSTADA PELA RELAÇÃO COM O COMPANHEIRO.
 *
 * A relação A→B é memória interpessoal e entra AQUI, como modificador da
 * disposição a cooperar — nunca como mudança de atributo, carro ou física.
 *
 * Separado de `obedienceTolerance` de propósito: ela é a personalidade, que não
 * muda; esta é a circunstância, que muda com o histórico do par. A tela de
 * moral e o painel de relacionamento precisam poder explicar cada uma.
 *
 * O modificador é limitado a ±22 pontos (ver `orderComplianceModifier`), então
 * um piloto hostil fica MAIS propenso a recusar sem nunca tornar a recusa certa.
 */
export function obedienceToleranceWithRelation(
  driver: InteractiveDriverRuntimeState,
  state: RelationState | null | undefined,
): number {
  if (!state) return obedienceTolerance(driver)
  return clamp(Math.round(obedienceTolerance(driver) + orderComplianceModifier(state)), 0, 100)
}

/** Descontentamento atual do piloto nesta corrida (0 a 100). */
export function currentResentment(driver: InteractiveDriverRuntimeState): number {
  return clamp(Number(driver.weekendResentment) || 0, 0, 100)
}

/**
 * Ressentimento que a ordem vai gerar, ANTES de saber se ele obedece.
 *
 *   - perder um pódio ou uma vitória dói muito mais que perder o P14;
 *   - estar mais rápido que o companheiro é a pior desculpa possível;
 *   - já estar com raiva soma.
 */
export function resentmentFromOrder(params: {
  yielder: InteractiveDriverRuntimeState
  beneficiary: InteractiveDriverRuntimeState
}): number {
  const { yielder, beneficiary } = params
  const pos = yielder.currentPosition || 20

  let resentment = pos <= 1 ? 45 : pos <= 3 ? 38 : pos <= 10 ? 25 : 12

  const meuTempo = Number(yielder.previousLapTimeS) || 0
  const tempoCompanheiro = Number(beneficiary.previousLapTimeS) || 0
  if (meuTempo > 0 && tempoCompanheiro > 0 && meuTempo < tempoCompanheiro) resentment += 15

  if ((yielder.tyreWearPct || 0) >= 60) resentment += 8

  resentment += currentResentment(yielder) * 0.35

  return clamp(Math.round(resentment), 0, 100)
}

/**
 * DECISÃO DA ORDEM DE EQUIPE.
 *
 *   1. Já muito puto (ressentimento >= 80): recusa de saída, não é cálculo.
 *   2. Sorteio determinístico contra a tolerância. Quanto maior o ressentimento
 *      que a ordem causa, menor a chance de obedecer.
 *   3. Obedeceu com ressentimento alto = RELUCTANT (cumpre resmungando).
 *
 * Calibração MEDIDA no harness (25/12): com `(tolerance - resent*0.9)/100` um
 * piloto equilibrado no P8 recusava 20 de 20 ordens — regra impossível de usar.
 * Como na F1 o normal é o piloto CUMPRIR e reclamar depois, a base é
 * `0,4 + tolerância*0,6` e o ressentimento desconta até 65 pontos. Medido
 * depois: 10 cumprem, 10 recusam em 20 voltas — e o cabeça quente segue
 * recusando quase sempre.
 */
export function decideTeamOrder(params: {
  yielder: InteractiveDriverRuntimeState
  beneficiary: InteractiveDriverRuntimeState
  lap: number
  seed: string
  /**
   * REL-01: relação do PILOTO QUE CEDE com o BENEFICIADO (A→B, direcional).
   * Ausente = comportamento-base, exatamente como antes do REL-01.
   */
  relationScore?: number | null
  /** true quando a recusa tem de ser registrada como evento de relação. */
}): TeamOrderDecision {
  const { yielder, beneficiary, lap, seed } = params
  const resent = resentmentFromOrder({ yielder, beneficiary })
  // REL-01: a relação A→B entra como circunstância, somada à personalidade.
  // Sem `relationScore`, `relationStateOf(undefined)` devolve NEUTRAL e o
  // modificador é 0 — o comportamento homologado fica idêntico.
  const relState: RelationState =
    params.relationScore == null ? 'NEUTRAL' : relationStateOf(params.relationScore)
  const tolerance = obedienceToleranceWithRelation(yielder, relState)
  const carimbo = yielder.driverShort || yielder.driverId
  const companheiro = beneficiary.driverShort || beneficiary.driverId

  if (currentResentment(yielder) >= 80) {
    return {
      outcome: 'REFUSED',
      resentment: clamp(resent + 10),
      engineerText: `${carimbo}, o carro ${beneficiary.carIndex ?? 2} está mais rápido. Deixe passar.`,
      driverText:
        'Não! Já falei que não vou largar posição. Se quer que ele passe, ele que ultrapasse.',
      swapped: false,
      reason: 'Recusou por já estar no limite — não ouve mais ordem nesta corrida',
    }
  }

  const roll = deterministicRoll(`${seed}_ORDER_${lap}_${yielder.driverId}_${beneficiary.driverId}`)
  const chanceObedecer = clamp(0.4 + (tolerance / 100) * 0.6 - (resent / 100) * 0.65, 0, 1)
  const recusaFirme = tolerance < 35

  if (roll >= chanceObedecer) {
    return {
      outcome: 'REFUSED',
      resentment: clamp(resent + (recusaFirme ? 12 : 6)),
      engineerText: `${carimbo}, precisamos inverter. Deixe o ${companheiro} passar, é ordem da equipe.`,
      driverText: recusaFirme
        ? 'Negativo. Estou aqui para correr, não para abrir passagem ao meu companheiro.'
        : 'Agora não. Estou numa briga real aqui, não vou entregar a posição.',
      swapped: false,
      reason: recusaFirme
        ? 'Recusou: perfil de pouca tolerância a ordem de equipe'
        : 'Recusou: considerou a ordem injusta no momento',
    }
  }

  if (resent >= 30) {
    return {
      outcome: 'RELUCTANT',
      resentment: clamp(resent),
      engineerText: `${carimbo}, o ${companheiro} tem ritmo melhor. Deixe passar, por favor.`,
      driverText: '...tá bom. Vou abrir. Mas isso não me desce bem, isso eu te falo.',
      swapped: true,
      reason: 'Cumpriu a ordem, mas ficou ressentido',
    }
  }

  return {
    outcome: 'COMPLIED',
    resentment: clamp(resent),
    engineerText: `${carimbo}, o ${companheiro} precisa passar. Deixa ele ir.`,
    driverText: `Entendido. Deixando o ${companheiro} passar.`,
    swapped: true,
    reason: 'Cumpriu a ordem sem drama',
  }
}

// ============================================================
// FRONT-WING-ADJUST-01 — a asa dianteira é o único acerto em corrida
// ============================================================

/**
 * Grau de asa IDEAL para o circuito.
 *
 * Mesma regra de `getCircuitIdealSetup` (weekendStateService), replicada aqui
 * de propósito: aquele módulo importa `raceInteractiveEngine`, e importá-lo de
 * volta criaria ciclo. A regra é curta e estável — rua ou volta longa pede
 * carga alta; volta muito rápida (Monza) pede carga baixa.
 */
export function idealFrontWingFlap(circuit: Pick<Circuit, 'tipo' | 'tempoVoltaRefS'>): number {
  const tipo = String(circuit?.tipo || '').toLowerCase()
  const isStreet = tipo.includes('urban') || tipo.includes('rua')
  const ref = Number(circuit?.tempoVoltaRefS) || 80
  if (isStreet || ref > 85) return 8
  if (ref < 75) return 3
  return 5
}

/** 0,05s por grau de erro, com teto — calibração medida no harness. */
export const FRONT_WING_LAP_DELTA_PER_STEP = 0.05
export const FRONT_WING_MAX_LAP_DELTA = 0.45

/**
 * EFEITO DO GRAU DE ASA NO TEMPO DE VOLTA.
 *
 * O motor de corrida NUNCA usou `aeroWingAngle` — só a cambagem. Sem isto, o
 * ajuste de flap no box não teria efeito nenhum e a função seria decorativa.
 *
 * Calibração: 0,05s por grau de erro, teto 0,45s. Errar 4 graus custa ~0,2s por
 * volta — 11,6s em 58 voltas, o que decide uma posição. Errar 10 custa o teto.
 */
export function frontWingLapDeltaS(params: { flap: number | undefined; ideal: number }): number {
  const flap = Number(params.flap)
  const ideal = Number(params.ideal)
  if (!Number.isFinite(flap) || !Number.isFinite(ideal)) return 0
  return Math.min(Math.abs(flap - ideal) * FRONT_WING_LAP_DELTA_PER_STEP, FRONT_WING_MAX_LAP_DELTA)
}

/** Custo de serviço no pit stop para ajustar o flap (FIA: mesmas peças). */
export const FRONT_WING_ADJUST_SERVICE_S = 1.5

/**
 * O piloto aceita o ajuste de asa pedido pelo engenheiro?
 *
 * A asa é decisão do engenheiro: ele NÃO recusa. Mas se o pedido piora o carro
 * e ele já está irritado, ele reclama — e reclama mais.
 */
export function frontWingDriverFeedback(params: {
  flapAtual: number
  flapPedido: number
  ideal: number
  resentment: number
  driverShort: string
}): { text: string; extraResentment: number } {
  const { flapAtual, flapPedido, ideal, resentment, driverShort } = params

  if (flapPedido === flapAtual) {
    return {
      text: `${driverShort}: "A asa já está em ${flapAtual}. Nada a mudar."`,
      extraResentment: 0,
    }
  }

  const direcao = flapPedido > flapAtual ? 'mais carga' : 'menos carga'
  const piora = Math.abs(flapPedido - ideal) > Math.abs(flapAtual - ideal)

  if (piora) {
    return {
      text: `${driverShort}: "${direcao}? Isso vai me deixar pior na pista. Mas você manda."`,
      extraResentment: clamp(6 + resentment * 0.15),
    }
  }

  if (Math.abs(flapPedido - ideal) <= 1) {
    return {
      text: `${driverShort}: "Aí sim. ${direcao} era o que o carro estava pedindo."`,
      extraResentment: 0,
    }
  }

  return {
    text: `${driverShort}: "Copiado. ${direcao}, a gente vê no stint."`,
    extraResentment: 0,
  }
}
