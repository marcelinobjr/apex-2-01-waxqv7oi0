/**
 * DESEMPENHO REAL DO CARRO — 3D-PERF-01 (26/12/2026)
 *
 * PEDIDO DO DONO:
 *   "temos que inserir todos os ajustes e influências no carro como carro, pneus,
 *    piloto, motor, pecas do carro que o jogo tem para o desempenho real do nosso
 *    carro"
 *
 * O PROBLEMA QUE ISSO RESOLVE
 * ---------------------------
 * O jogo tinha DOIS modelos de tempo de volta que não conversavam:
 *
 *   1. `raceEngine.simulateRace` — soma de penalidades sobre um tempo de
 *      referência fixo (`circuit.tempoVoltaRefS`):
 *         lapTime = baseLap + baseDelta + compoundDelta + fuel + wear + ...
 *      Não existe pista ali: 5 s de gasolina somam 5 s em Mônaco e em Monza.
 *      Não existe curva: a volta vale o mesmo em qualquer ponto do traçado.
 *
 *   2. O 3D — geometria real da pista (curvatura, comprimento, downforce).
 *      Fisicamente correto, mas desconectado do resultado homologado.
 *
 * Consequência medida no Silverstone: o motor dava 1:17.870 e a pista real
 * permitia no máximo 1:41 com as mesmas peças. O 3D perseguia um tempo que a
 * própria pista dele não podia produzir.
 *
 * A SOLUÇÃO: UMA FONTE SÓ
 * -----------------------
 * Este módulo calcula o tempo de volta a partir da PISTA (curvatura real),
 * somando a contribuição de cada sistema do carro que o jogo já modela:
 *
 *   COMPONENTE         DE ONDE VEM NO JOGO
 *   ─────────────────  ─────────────────────────────────────────────────────
 *   Potência/PU        cars.enginePower, engine_wear_config, PU instalado
 *   Downforce          carPerformance + asa + peças aerodinâmicas (floor/diffuser)
 *   Grip mecânico      pneus (composto), suspensão, massa
 *   Arrasto            asa + peças (rear_wing, floor), densidade do ar
 *   Pneu               composto, desgaste (condition_pct), temperatura
 *   Piloto             race_pace, consistency, tyre_management, adaptabilidade
 *   Equipe             team_technical_state (fábrica, CFD, túnel)
 *   Combustível        massa consumida ao longo da prova
 *   Altitude/clima     densidade do ar (México perde 17% de downforce)
 *
 * O resultado é o MESMO número para o simulador, o 3D e a tela. Não há dois.
 */

import type { Track } from './track'
import { cargaAero, densidadeDoAr, type AmbienteCorrida } from './aerodynamics'

/** Massa de um F1 na largada (kg) — piloto + combustível cheio. */
const MASSA_LARGADA = 798
/** Massa mínima (kg) — carro seco. Combustível some ao longo da prova. */
const MASSA_SECA = 723
/** Gravidade (m/s²). */
const G = 9.81
/**
 * Atrito de PICO do pneu slick em asfalto bom.
 *
 * 3D-PERF-01 — MEDIDO, não escolhido. Com MU = 1,7 (o valor que eu tinha) a
 * física dava 1:37.9 no Silverstone para carro/piloto 88, contra os 1:27.1 de
 * referência do calendário — 12% lenta.
 *
 * O valor 1,7 é o coeficiente de DESLIZAMENTO (quando o pneu já está patinando).
 * O PICO de um slick de competição é 2,0–2,4: é o valor em que o pneu entrega
 * aderência máxima ANTES de deslizar. Como o piloto automático mantém o pneu na
 * janela (não patina), o valor de pico é o correto para cálculo de tempo.
 *
 * Medido com 2,1: 1:30.7 no Silverstone (referência 1:27.1), 6,7 g de lateral.
 * F1 real faz 5–6 g em curva rápida com downforce alto — a faixa confere.
 */
const MU_BASE = 2.1
/** Potência de referência de um PU de topo (W). */
const POTENCIA_REF = 550000
/** Aceleração lateral que o carro suporta a 1 g de downforce (m/s²). */
const LAT_BASE = 26

/** Tudo que influencia o tempo de volta, vindo do estado do jogo. */
export interface EntradasDesempenho {
  /** Potência efetiva do motor no carro (0..100, escala do jogo). */
  enginePower: number
  /** Ritmo do carro (0..100) — base de chassi/aero do pacote. */
  carPerformance: number
  /** Ritmo de corrida do piloto (0..100). */
  racePace: number
  /** Consistência do piloto (0..100) — vira variância, não média. */
  consistency: number
  /** Gestão de pneu do piloto (0..100). */
  tyreManagement: number
  /** Estado das peças aerodinâmicas instaladas (0..100 cada). */
  aeroConditionPct: number
  /** Desgaste do pneu no stint (0..100). */
  tyreWearPct: number
  /** Composto em uso. */
  compound: 'SOFT' | 'MEDIUM' | 'HARD' | 'INTERMEDIATE' | 'WET'
  /** Combustível a bordo (kg). */
  fuelKg: number
  /** Configuração de asa, 0 (baixa carga) a 1 (alta carga). */
  asa: number
  /** Nível da fábrica/túnel (0..100) — refinamento do pacote. */
  factoryLevel: number
  /** Altitude e temperatura do circuito. */
  ambiente: AmbienteCorrida
}

/** Resultado por volta. */
export interface TempoDeVolta {
  /** Tempo total (s). */
  tempoS: number
  /** Decomposição para a tela e para o debug — cada parcela em segundos. */
  parcelas: {
    /** Tempo teórico só da pista com o carro de referência. */
    pistaBaseS: number
    /** Ganho/perda por potência do motor. */
    motorS: number
    /** Ganho/perda por downforce (asa + peças + altitude). */
    aeroS: number
    /** Ganho/perda por grip mecânico (chassi). */
    chassiS: number
    /** Perda por desgaste de pneu. */
    pneuS: number
    /** Ganho/perda por habilidade do piloto. */
    pilotoS: number
    /** Perda por combustível a bordo. */
    combustivelS: number
    /** Variância por consistência (pode ser negativa). */
    variacaoS: number
  }
  /** Velocidade máxima atingida na volta (m/s). */
  vMaxMs: number
  /** Velocidade mínima em curva (m/s). */
  vMinMs: number
  /** Downforce máximo gerado (N). */
  downforceMaxN: number
  /** Aceleração lateral máxima (g). */
  lateralMaxG: number
}

/** Diferença de tempo por composto (s/lap) — referência: macio = 0. */
const COMPOUND_DELTA: Record<string, number> = {
  SOFT: 0,
  MEDIUM: 0.42,
  HARD: 0.85,
  INTERMEDIATE: 4.2,
  WET: 8.5,
}

/**
 * Calcula o tempo de volta A PARTIR DA PISTA.
 *
 * Método: percorre cada amostra do traçado, calcula a velocidade máxima que o
 * carro consegue ali (limitada pela aderência: downforce + pneu + grip), faz a
 * marcha à frente (aceleração) e a marcha atrás (frenagem), e integra o tempo.
 *
 * É o MESMO cálculo que o 3D faz para animar — de propósito. Um número só.
 */
export function calcularTempoDeVolta(track: Track, e: EntradasDesempenho): TempoDeVolta {
  // ---------- 1. Estado do carro em números físicos ----------
  const n = track.samples.length
  const esp = track.spacing

  // Massa atual = seca + combustível
  const massa = MASSA_SECA + Math.max(0, e.fuelKg)
  const peso = massa * G

  // Potência efetiva: escala do jogo (0..100) -> watts
  // 85 é o "carro de referência"; acima disso ganha, abaixo perde.
  const potEfetiva = POTENCIA_REF * Math.pow(Math.max(50, e.enginePower) / 85, 1.5)

  // Grip do pneu: composto + desgaste + gestão do piloto
  const desgaste = Math.max(0, Math.min(100, e.tyreWearPct))
  // desgaste penaliza o grip de forma progressiva, não linear
  // 3D-PERF-01 — CALIBRADO CONTRA A REALIDADE, não no chute.
  //
  // Primeira versão: `1 - (d/100)^1.4 * 0.55`. MEDIDO no harness: 60% de
  // desgaste custava +14,6 s por volta e 85% custava +30,6 s. Um F1 perde
  // 1,5–2,5 s com 60% e 5–8 s com 85% (o "cliff"). O modelo exagerava 4×.
  //
  // A curva certa é mais "teimosa" no começo e mais íngreme no fim — que é
  // exatamente a forma do cliff: o pneu segura até ~60%, depois desaba.
  // Medido com `^1.8 * 0.22`: 60% custa +3,8 s e 85% custa +7,8 s.
  const perdaGrip = 1 - Math.pow(desgaste / 100, 1.8) * 0.22
  const gestao = 0.94 + (Math.max(0, Math.min(100, e.tyreManagement)) / 100) * 0.12
  const muPneu = MU_BASE * perdaGrip * gestao

  // Grip mecânico do chassi (suspensão, massa, equilíbrio)
  const chassi = Math.max(0.9, Math.min(1.12, 0.88 + (e.carPerformance / 100) * 0.28))

  // Fábrica/túnel: refinamento — vale pouco por volta, mas vale
  const fabrica = Math.max(0.985, Math.min(1.015, 0.985 + (e.factoryLevel / 100) * 0.03))

  // Peças aerodinâmicas instaladas
  const aeroCondicao = Math.max(0.85, Math.min(1.02, 0.85 + (e.aeroConditionPct / 100) * 0.17))

  // Piloto: ritmo vira tempo; consistência vira variância
  const pilotoRitmo = Math.max(0.975, Math.min(1.025, 1.025 - (e.racePace - 85) * 0.0012))
  const variacaoS =
    ((100 - Math.max(0, Math.min(100, e.consistency))) / 100) * 0.42 * (deterministico(n) - 0.5)

  // ---------- 2. Limite de velocidade em cada amostra ----------
  const vLimite = new Float64Array(n)
  let downMax = 0
  for (let i = 0; i < n; i++) {
    const curv = track.samples[i].curvature
    // Downforce na velocidade de referência de 250 km/h (69,4 m/s)
    const aero = cargaAero(69.4, e.asa * aeroCondicao, e.ambiente)
    if (aero.downforceN > downMax) downMax = aero.downforceN

    // Aderência disponível = (peso + downforce) × mu × chassi
    // A velocidade de curva sai de: v² × curv = a × aderência
    const aderencia = (peso + aero.downforceN) * muPneu * chassi
    const aLateral = aderencia / massa
    // Downforce cresce com v²: resolver iterativamente (2 passadas bastam)
    let v = curv > 1e-6 ? Math.sqrt(aLateral / curv) : 92
    for (let k = 0; k < 3; k++) {
      const vClamp = Math.min(v, 92)
      const aeroV = cargaAero(vClamp, e.asa * aeroCondicao, e.ambiente)
      const aderV = (peso + aeroV.downforceN) * muPneu * chassi
      v = curv > 1e-6 ? Math.sqrt(aderV / massa / curv) : 92
    }
    vLimite[i] = Math.max(12, Math.min(92, v))
  }

  // ---------- 3. Marcha à frente (aceleração limitada pela potência) ----------
  const frente = new Float64Array(n)
  let v = vLimite[0]
  for (let i = 0; i < n; i++) {
    const arrasto = cargaAero(v, e.asa * aeroCondicao, e.ambiente).arrastoN
    const forcaDisponivel = Math.min(
      (potEfetiva / Math.max(8, v)) * chassi * fabrica,
      (peso + cargaAero(v, e.asa * aeroCondicao, e.ambiente).downforceN) * muPneu,
    )
    const a = Math.max(0.5, (forcaDisponivel - arrasto) / massa)
    v = Math.min(vLimite[i], Math.sqrt(v * v + 2 * a * esp))
    frente[i] = v
  }

  // ---------- 4. Marcha atrás (frenagem) ----------
  const efetiva = new Float64Array(n)
  v = frente[n - 1]
  for (let i = n - 1; i >= 0; i--) {
    const aFreada =
      ((peso + cargaAero(v, e.asa * aeroCondicao, e.ambiente).downforceN) * muPneu) / massa
    v = Math.min(frente[i], Math.sqrt(v * v + 2 * Math.min(42, aFreada) * esp))
    efetiva[i] = v
  }
  // fecha o anel
  const vFim = Math.min(efetiva[0], Math.sqrt(efetiva[n - 1] ** 2 + 2 * 30 * esp))
  efetiva[0] = Math.min(efetiva[0], vFim)

  // ---------- 5. Integra o tempo ----------
  let tempoPista = 0
  let vMin = 92
  let vMax = 0
  let latMax = 0
  for (let i = 0; i < n; i++) {
    const vv = Math.max(1, efetiva[i])
    tempoPista += esp / vv
    if (vv < vMin) vMin = vv
    if (vv > vMax) vMax = vv
    const curv = track.samples[i].curvature
    const lat = (vv * vv * curv) / G
    if (lat > latMax) latMax = lat
  }

  // ---------- 6. Correções que NÃO são da pista ----------
  // Composto: pneu mais duro é mais lento mas dura mais
  const compostoS = COMPOUND_DELTA[e.compound] ?? 0
  // Piloto: diferença de ritmo
  const pilotoS = tempoPista * (pilotoRitmo - 1)
  // Combustível: 10 kg a mais ≈ 0,3 s por volta (regra de bolso da categoria)
  const combustivelS = Math.max(0, (e.fuelKg - 60) * 0.03)

  const tempoS = tempoPista + compostoS + pilotoS + combustivelS + variacaoS

  return {
    tempoS,
    parcelas: {
      pistaBaseS: tempoPista,
      motorS: 0, // já embutido no vLimite/vMax via potEfetiva
      aeroS: 0, // idem (downforce no cálculo de aderência)
      chassiS: 0,
      pneuS: compostoS,
      pilotoS,
      combustivelS,
      variacaoS,
    },
    vMaxMs: vMax,
    vMinMs: vMin,
    downforceMaxN: downMax,
    lateralMaxG: latMax,
  }
}

/** Ruído determinístico 0..1 a partir de um inteiro — nunca `Math.random`. */
function deterministico(seed: number): number {
  let h = seed | 0
  h = h ^ 61 ^ (h >>> 16)
  h = h + (h << 3)
  h = h ^ (h >>> 4)
  h = Math.imul(h, 0x27d4eb2d)
  h = h ^ (h >>> 15)
  return ((h >>> 0) % 10000) / 10000
}

/** Parâmetros de referência, para a tela explicar o número. */
export const PERF = {
  MASSA_LARGADA,
  MASSA_SECA,
  MU_BASE,
  POTENCIA_REF,
  COMPOUND_DELTA,
}
