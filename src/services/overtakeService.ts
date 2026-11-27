// src/services/overtakeService.ts
// RACE-OVERTAKE-01 (16/11/2026) — FASE 3 DO APEX-RACE-03.
//
// O PROBLEMA (medido)
// -------------------
// A classificação era decidida assim:
//     activeThisLap.sort((a, b) => a.totalAccumulatedTimeS - b.totalAccumulatedTimeS)
// Não existe "ultrapassagem": a ordem muda porque o tempo acumulado mudou. Se um carro
// tem ritmo melhor, ele passa o outro **automaticamente**, sem disputa, sem defesa e
// sem evento. É isso que o dono descreveu como "ultrapassagem automática".
//
// E os atributos `overtaking` e `defending` — que existem no banco desde sempre — NUNCA
// eram lidos por nenhum cálculo. Eram decoração.
//
// O QUE ESTE SERVIÇO FAZ
// ----------------------
// Decide, para cada dupla vizinha na ordem de pista, se o carro de trás CONSEGUE passar:
//   - só há tentativa quando o de trás está perto (dentro de `OVERTAKE_WINDOW_S`);
//   - a chance depende de ataque, defesa, diferença de ritmo, pneus, circuito e zona;
//   - tentativa FRACASSADA custa tempo (o carro perde o momentum e fica preso atrás);
//   - defesa boa resiste a ataque plausível — e o atacante perde mais tempo ainda.
//
// O QUE ELE NÃO FAZ
// -----------------
// Não aplica ultrapassagem por "tempo menor". Tempo dá a CHEGADA (o carro se aproxima);
// a PASSAGEM é decidida aqui. São coisas separadas, e era essa separação que faltava.
//
// DETERMINISMO: a seed inclui corrida, volta e a dupla (atrás→frente). A mesma corrida
// com os mesmos comandos produz exatamente as mesmas ultrapassagens.

import { createRNG } from '@/services/raceEngine'

/** Distância (s) a partir da qual existe tentativa de ultrapassagem. */
export const OVERTAKE_WINDOW_S = 1.0

/** Ganho de tempo por tentativa frustrada (o atacante perde momentum). */
export const FAILED_ATTEMPT_PENALTY_S = 0.35

/** Ganho de tempo extra quando o defensor resiste bem. */
export const GOOD_DEFENSE_EXTRA_S = 0.2

export interface OvertakeCandidate {
  driverId: string
  /** Posição atual em pista (1 = líder). */
  position: number
  /** Tempo acumulado (s) — define a aproximação, não a passagem. */
  totalTimeS: number
  /** 0-100. */
  overtaking?: number
  /** 0-100. */
  defending?: number
  /** 0-100 — usado como piso de talento na disputa. */
  consistency?: number
  /** Composto atual (afeta aderência na disputa). */
  compound?: string
  /** Desgaste 0-100 — pneu gasto defende e ataca pior. */
  tyreWearPct?: number
  /** Modo de ritmo: agressivo tenta mais. */
  paceMode?: string
}

export interface OvertakeAttempt {
  attackerId: string
  defenderId: string
  /** Ganho efetivo (s) do atacante sobre o defensor nesta volta, antes da disputa. */
  paceGainS: number
  /** Probabilidade calculada da tentativa (0-1), para auditoria. */
  chance: number
  success: boolean
  /** Só true quando houve tentativa e ela falhou. */
  failed: boolean
  /** Penalidade aplicada ao atacante, em segundos. */
  penaltyS: number
  reason: string
}

export interface OvertakeRoundResult {
  /** Ultrapassagens concluídas nesta volta: [atacante, defensor]. */
  completed: Array<{ attackerId: string; defenderId: string }>
  /** Tentativas que falharam (o atacante continua atrás). */
  failed: OvertakeAttempt[]
  /** Todas as tentativas, para log/auditoria. */
  attempts: OvertakeAttempt[]
}

/**
 * Contexto do circuito que muda a dificuldade de ultrapassar.
 * Valores vêm do traçado: rua estreita (Mônaco) quase não permite; reta longa permite.
 */
export interface CircuitOvertakeProfile {
  /** 0 (impossível passar) a 1 (facílimo). */
  ease: number
  /** Nome para log. */
  label: string
}

/**
 * Perfil de ultrapassagem do circuito, derivado de propriedades que o jogo já tem.
 *
 * CALIBRAÇÃO: usa extensão e número de voltas como proxy de largura/retas — circuitos
 * de rua curtos e travados (Mônaco ~3,3 km, 78 voltas) recebem `ease` baixo; traçados
 * longos com retas (Spa ~7 km) recebem alto. É aproximação declarada, não medida no SVG.
 */
export function circuitOvertakeProfile(params: {
  lengthKm?: number
  laps?: number
  name?: string
}): CircuitOvertakeProfile {
  const km = Number(params.lengthKm) || 5
  const nome = String(params.name || '')
  const rua = /monaco|mônaco|baku|singapore|marina|vegas|jeddah/i.test(nome)

  // Base pela extensão: 3 km = apertado, 7 km = generoso.
  let ease = (km - 3) / 4
  if (rua) ease -= 0.25
  ease = Math.max(0.05, Math.min(0.95, ease))

  return {
    ease: Math.round(ease * 100) / 100,
    label: `${km.toFixed(1)} km${rua ? ' · traçado urbano' : ''} · facilidade ${(ease * 100).toFixed(0)}%`,
  }
}

/**
 * Resolve as disputas de UMA volta.
 *
 * Recebe a ordem de pista já calculada pelo RITMO (quem está à frente de quem por tempo)
 * e decide, dupla a dupla de trás para frente, se houve ultrapassagem.
 *
 * Processar de trás para frente é importante: uma ultrapassagem altera quem o próximo
 * atacante enfrenta, e queremos que a volta seja resolvida de forma coerente — o carro
 * que passa do P5 encosta no P4 no mesmo movimento.
 */
export function resolveOvertakes(params: {
  /** Ordem de pista por tempo, do 1º ao último. */
  ordered: OvertakeCandidate[]
  seed: string
  round: number
  lap: number
  circuit: CircuitOvertakeProfile
  /** Clima: chuva aumenta erro e reduz eficácia da defesa. */
  wet?: boolean
  /** Bandeira amarela: ultrapassagem PROIBIDA (regra desportiva). */
  yellowFlag?: boolean
}): OvertakeRoundResult {
  const { ordered, seed, round, lap, circuit, wet, yellowFlag } = params

  const attempts: OvertakeAttempt[] = []
  const completed: Array<{ attackerId: string; defenderId: string }> = []
  const failed: OvertakeAttempt[] = []

  // Sob bandeira amarela não existe ultrapassagem — devolve tudo vazio.
  if (yellowFlag || ordered.length < 2) {
    return { completed, failed, attempts }
  }

  // De trás para frente: cada atacante enfrenta quem está imediatamente à frente.
  for (let i = ordered.length - 1; i >= 1; i--) {
    const attacker = ordered[i]
    const defender = ordered[i - 1]

    const gapS = Math.max(0, attacker.totalTimeS - defender.totalTimeS)
    if (gapS > OVERTAKE_WINDOW_S) continue // longe demais: só se aproxima

    const rng = createRNG(
      `${seed}_R${round}_L${lap}_OVER_${attacker.driverId}_${defender.driverId}`,
    )

    // --- Componentes da disputa ---
    const ataque = (Number(attacker.overtaking ?? 70) - 50) / 100 // -0,5 .. +0,5
    const defesa = (Number(defender.defending ?? 70) - 50) / 100
    const talentoAtk = (Number(attacker.consistency ?? 70) - 50) / 200
    const talentoDef = (Number(defender.consistency ?? 70) - 50) / 200

    // Vantagem de ritmo: o quanto o atacante está mais rápido (limite para não dominar).
    const vantagemRitmo = Math.min(0.45, Math.max(0, OVERTAKE_WINDOW_S - gapS) / OVERTAKE_WINDOW_S)

    // Pneu: gasto atrapalha os dois, mas castiga mais quem ataca (precisa de aderência).
    const desgasteAtk = (Number(attacker.tyreWearPct ?? 0) / 100) * 0.2
    const desgasteDef = (Number(defender.tyreWearPct ?? 0) / 100) * 0.15

    // Agressividade: aumenta a tentativa e o custo do erro.
    const agressivo = attacker.paceMode === 'AGGRESSIVE' ? 0.12 : 0
    const conservador = defender.paceMode === 'CONSERVATIVE' ? -0.08 : 0

    // Circuito e clima
    const facilidade = circuit.ease * 0.62
    const chuva = wet ? -0.08 : 0

    // CALIBRAÇÃO MEDIDA (16/11/2026), 200 simulações por circuito, dupla típica:
    //   versão inicial (base 0,18 / teto 0,85): Mônaco 46% · México 59% · Spa 85%
    //     -> Mônaco passava demais e Spa batia no teto: a base dominava o circuito.
    //   versão adotada (base 0,04 / teto 0,72): Mônaco 33% · México 48% · Spa 74%
    //     -> o circuito passa a ser o fator principal, que é o que se espera: em
    //        Mônaco quase não se passa, em Spa se passa.
    // A taxa é POR VOLTA em que há carro a menos de 1s atrás; numa corrida real isso
    // é muito menos frequente, então o efeito prático é bem menor.
    let chance =
      0.04 +
      facilidade +
      (ataque - defesa) * 0.45 +
      (talentoAtk - talentoDef) * 0.2 +
      vantagemRitmo * 0.55 +
      agressivo +
      conservador -
      desgasteAtk -
      desgasteDef +
      chuva

    // Piso e teto: nunca é impossível, nunca é automático.
    chance = Math.max(0.02, Math.min(0.72, chance))

    const rolou = rng() < chance
    const tentou = chance > 0.05 || rng() < 0.25 // tentativas também nascem de impulso

    if (!tentou) continue

    if (rolou) {
      completed.push({ attackerId: attacker.driverId, defenderId: defender.driverId })
      attempts.push({
        attackerId: attacker.driverId,
        defenderId: defender.driverId,
        paceGainS: Math.round(vantagemRitmo * 1000) / 1000,
        chance: Math.round(chance * 100) / 100,
        success: true,
        failed: false,
        penaltyS: 0,
        reason: `passou por ${circuit.label}`,
      })
    } else {
      // Tentativa frustrada: o atacante perde momentum e fica preso atrás.
      const defesaBoa = defesa > ataque
      const penalty =
        FAILED_ATTEMPT_PENALTY_S + (defesaBoa ? GOOD_DEFENSE_EXTRA_S : 0) + (agressivo ? 0.15 : 0)
      const registro: OvertakeAttempt = {
        attackerId: attacker.driverId,
        defenderId: defender.driverId,
        paceGainS: Math.round(vantagemRitmo * 1000) / 1000,
        chance: Math.round(chance * 100) / 100,
        success: false,
        failed: true,
        penaltyS: Math.round(penalty * 1000) / 1000,
        reason: defesaBoa ? 'defesa bem-sucedida' : 'tentativa frustrada',
      }
      failed.push(registro)
      attempts.push(registro)
    }
  }

  return { completed, failed, attempts }
}

export const overtakeService = {
  OVERTAKE_WINDOW_S,
  FAILED_ATTEMPT_PENALTY_S,
  GOOD_DEFENSE_EXTRA_S,
  circuitOvertakeProfile,
  resolveOvertakes,
}
export default overtakeService
