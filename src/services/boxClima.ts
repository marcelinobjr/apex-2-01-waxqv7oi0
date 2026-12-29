/**
 * BOX E CLIMA (29/12/2026) — a corrida passa a ter parada, troca de asa e chuva.
 *
 * PEDIDO DO DONO: "temos que pensar no box com troca de pneus, troca de bico (asa
 * dianteira) se necessário e chuvas (leve e forte), alterando a aderência da
 * pista".
 *
 * O QUE JÁ EXISTE NO JOGO E NÃO FOI REINVENTADO:
 *   - `weatherState`: `condition` (SECO / CHUVA_LEVE / CHUVA_MODERADA /
 *     CHUVA_FORTE), `rainIntensityPct`, `trackWaterDepthMm`, `sectorGrip`.
 *   - `resolveCircuitTyreProfile` — exigência de cada circuito.
 *   - `WATER_MODEL` — aquaplanagem por composto.
 *   - `raceIncidentModel` — dano de asa dianteira (`frontWingPct`,
 *     `needsWingReplacement`).
 *
 * O QUE ESTE MÓDULO ACRESCENTA: a DECISÃO de ir ao box e a execução da parada,
 * com o custo de tempo que ela tem. É aqui que entra a estratégia.
 */

import type { Composto } from '@/services/fisicaCarro'
import {
  aderenciaDoComposto,
  CHUVA_DO_JOGO,
  COMPOSTO_DO_JOGO,
  type CondicaoDeChuva,
  type AtributosDoPiloto,
} from '@/services/parametrosDoJogo'

/** Tempo de uma parada no box, em segundos. */
export const TEMPO_PARADA = {
  /** Travessia do pit lane a 60 km/h numa via de ~300 m. */
  pitLaneS: 18.5,
  /** Tempo de troca. Escala com o nível do centro de pit stop (1..5). */
  trocaBaseS: 2.4,
  /** Troca do bico (asa dianteira) — mais que o pneu. */
  trocaBicoS: 4.6,
  /** Penalidade por parada sob safety car (fila). */
  scExtraS: 1.2,
}

export interface EstadoDoBox {
  noBox: boolean
  /** Progresso da parada 0..1 (para desenhar). */
  progresso: number
  duracaoS: number
  acao: 'TROCAR_PNEU' | 'TROCAR_BICO' | 'TROCAR_AMBOS' | 'NENHUMA'
  decorridoS: number
}

/**
 * Quando um piloto DEVE ir ao box por causa do pneu.
 *
 * Regra objetiva, não opinião: quando a penalidade de ritmo do desgaste já custa
 * mais que a parada amortizada no restante da corrida.
 *   custaParar = pitLane + troca
 *   custaFicar = penalidade(desgaste) × voltasRestantes
 */
export function deveIrAoBoxPorPneu(params: {
  desgastePct: number
  voltasRestantes: number
  penalidadeAgoraS: number
  nivelCentroPit?: number
}): boolean {
  const nivel = Math.max(1, Math.min(5, params.nivelCentroPit ?? 3))
  const custoParada = TEMPO_PARADA.pitLaneS + TEMPO_PARADA.trocaBaseS * (1.35 - nivel * 0.07)
  const custoFicar = params.penalidadeAgoraS * Math.max(1, params.voltasRestantes)
  return custoFicar > custoParada
}

/** Escolha de composto pela chuva. Quem manda é a LÂMINA de água. */
export function compostoParaChuva(aguaNormalizada: number): Composto {
  if (aguaNormalizada <= 0.06) return 'SOFT'
  if (aguaNormalizada <= 0.2) return 'MEDIUM'
  if (aguaNormalizada < 0.55) return 'INTERMEDIATE'
  return 'WET'
}

/** Aderência da pista na condição de chuva do jogo. */
export function aderenciaDaCondicao(condicao: CondicaoDeChuva): number {
  return CHUVA_DO_JOGO[condicao].aderenciaPista
}

/**
 * Avança uma parada no box.
 *
 * A parada tem TRÊS efeitos na corrida, e todos são reais:
 *   1. o carro perde o tempo do pit lane (e cai na classificação);
 *   2. o pneu novo volta a 0% de desgaste;
 *   3. se trocou o bico, a asa danificada volta a 100%.
 */
export function avancarParada(params: {
  box: EstadoDoBox
  dt: number
  trocarBico: boolean
  nivelCentroPit?: number
  sobSafetyCar?: boolean
}): EstadoDoBox {
  if (!params.box.noBox) return params.box
  const nivel = Math.max(1, Math.min(5, params.nivelCentroPit ?? 3))
  const troca = TEMPO_PARADA.trocaBaseS * (1.35 - nivel * 0.07) * (params.trocarBico ? 2.4 : 1)
  const duracao = TEMPO_PARADA.pitLaneS + troca + (params.sobSafetyCar ? TEMPO_PARADA.scExtraS : 0)
  const decorrido = params.box.decorridoS + params.dt
  return {
    ...params.box,
    duracaoS: duracao,
    decorridoS: decorrido,
    progresso: Math.min(1, decorrido / duracao),
    noBox: decorrido < duracao,
    acao: params.trocarBico ? 'TROCAR_AMBOS' : 'TROCAR_PNEU',
  }
}

/** Efeito de um composto novo nas condições atuais — o que o piloto sente. */
export function aderenciaAoColocar(params: {
  composto: Composto
  agua: number
  temperaturaPneuC: number
}): number {
  return aderenciaDoComposto({
    composto: params.composto,
    desgastePct: 0,
    agua: params.agua,
    temperaturaPneuC: params.temperaturaPneuC,
  }).mu
}

/** Delta de ritmo esperado de um composto contra o MEDIUM, em s/volta. */
export function deltaDeComposto(composto: Composto): number {
  return COMPOSTO_DO_JOGO[composto].deltaS
}

/**
 * Atributos do piloto normalizados, para a cena usar.
 * `tyreManagement` reduz o desgaste; `wetWeather` recupera aderência na chuva;
 * `consistency` reduz o erro de linha e de freada.
 */
export function perfilDoPiloto(atributos: AtributosDoPiloto) {
  const n = (v: number | undefined, padrao: number) => Math.max(0, Math.min(1, (v ?? padrao) / 100))
  return {
    gestaoPneu: atributos.tyreManagement ?? 70,
    chuva: n(atributos.wetWeather, 65),
    consistencia: n(atributos.consistency, 70),
    ritmo: n(atributos.racePace, 75),
    /** O erro do piloto é o INVERSO da consistência. */
    erro: 0.42 * (1 - n(atributos.consistency, 70)),
    agressividade: 0.55 + n(atributos.racePace, 75) * 0.45,
  }
}
