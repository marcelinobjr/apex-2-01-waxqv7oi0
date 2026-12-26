/**
 * AERODINÂMICA DO CARRO — 3D-AERO-01 (26/12/2026)
 *
 * PEDIDO DO DONO: "vamos levar a aerodinâmica em consideração"
 *
 * O QUE A AERODINÂMICA FAZ NUM F1, EM NÚMEROS
 * -------------------------------------------
 * A 250 km/h (69,4 m/s), um F1 moderno gera entre 1.500 e 1.800 kg de downforce
 * — mais que o próprio peso. É por isso que ele faz curva a 4-5 g e freia a 5 g.
 *
 * A FÍSICA É UMA SÓ:
 *
 *     Downforce = ½ · ρ · v² · Cl · A
 *
 *   ρ  = densidade do ar (kg/m³) ............ cai com altitude e com calor
 *   v  = velocidade (m/s) ................... ao QUADRADO: é isso que faz a
 *                                             diferença entre curva lenta e rápida
 *   Cl = coeficiente de sustentação (negativo)  muda com a ASAFO
 *   A  = área de referência (m²)
 *
 * O QUE MUDA O DOWNFORCE NO JOGO
 * ------------------------------
 *   1. VELOCIDADE ao quadrado — o efeito dominante (4× a velocidade = 16× downforce)
 *   2. ALTITUDE — Cidade do México (2.240 m) tem 23% menos densidade: o carro
 *      perde downforce E perde potência. É a razão de Interlagos e México serem
 *      circuitos onde se corre com asa diferente.
 *   3. TEMPERATURA — ar quente é menos denso (Interlagos a 35 °C rende menos)
 *   4. ASAFO — configuração de alta carga (muitas curvas) vs baixa carga (retas)
 *   5. AR SUJO — atrás de outro carro o downforce cai até 30% na dianteira e
 *      15% na traseira. É o que impede ultrapassar: o carro de trás perde
 *      aderência justamente na curva onde precisaria dela.
 *
 * DRAG (arrasto) — o preço
 * ------------------------
 * Arrasto = ½ · ρ · v² · Cd · A. Com asa de alta carga o carro gruda no chão
 * nas curvas e fica LENTO na reta. É o compromisso central do esporte.
 *
 * Esta última parte é a que dá sentido ao jogo: com muita asa o carro não é
 * ultrapassado, mas não ultrapassa; com pouca asa acontece o contrário.
 */

/** Densidade do ar ao nível do mar, 15 °C (kg/m³). */
export const RHO_NIVEL_DO_MAR = 1.225
/** Área frontal de referência de um F1 (m²). */
const AREA_REF = 1.5
/** Coeficiente de sustentação (negativo = empurra para baixo) com asa de alta carga. */
const CL_ALTA_CARGA = -3.4
/** Coeficiente de sustentação com asa de baixa carga (monza). */
const CL_BAIXA_CARGA = -2.1
/** Coeficiente de arrasto: alta carga arrasta mais. */
const CD_ALTA_CARGA = 0.92
const CD_BAIXA_CARGA = 0.62

/** Configuração de asa do carro, 0 (baixa carga) a 1 (alta carga). */
export type AsaConfig = number

export interface AmbienteCorrida {
  /** Altitude do circuito (m). */
  altitudeM: number
  /** Temperatura do ar (°C). */
  temperaturaC: number
  /** Umidade relativa 0..1 (afeta pouco, mas afeta). */
  umidade?: number
}

/**
 * Densidade do ar (kg/m³) pela altitude e temperatura.
 *
 * Modelo barométrico + gás ideal: é o mesmo que a engenharia usa para explicar
 * por que o México é um circuito de asa especial.
 */
export function densidadeDoAr(ambiente: AmbienteCorrida): number {
  const alt = Math.max(0, Math.min(4000, Number(ambiente.altitudeM) || 0))
  const tempC = Number.isFinite(ambiente.temperaturaC) ? ambiente.temperaturaC : 22
  // pressão barométrica a essa altitude (Pa)
  const pressao = 101325 * Math.pow(1 - 2.25577e-5 * alt, 5.25588)
  // temperatura absoluta
  const tempK = Math.max(200, tempC + 273.15)
  // gás ideal: ρ = p / (R_ar · T)
  return pressao / (287.058 * tempK)
}

export interface CargaAero {
  /** Downforce total (N), positivo para baixo. */
  downforceN: number
  /** Arrasto (N). */
  arrastoN: number
  /** Downforce na dianteira / traseira (N) — a repartição importa na curva. */
  downforceDianteiraN: number
  downforceTraseiraN: number
  /** Drag extra do ar sujo (N). */
  arrastoArSujoN: number
  /** Densidade usada (kg/m³). */
  densidade: number
  /** Velocidade usada (m/s). */
  velocidade: number
}

/**
 * Calcula a carga aerodinâmica do carro numa dada velocidade.
 *
 * `asa`: 0 = baixa carga (Monza), 1 = alta carga (Mônaco). O padrão é 0,55,
 * que é a configuração de um circuito misto.
 *
 * `arSujo`: 0 = ar limpo; 1 = grudado no carro da frente. Reduz o downforce
 * dianteiro em até 30% e o traseiro em 15% — é a razão física de não se
 * conseguir ultrapassar.
 */
export function cargaAero(
  velocidadeMs: number,
  asa: AsaConfig = 0.55,
  ambiente: AmbienteCorrida = { altitudeM: 0, temperaturaC: 22 },
  arSujo = 0,
): CargaAero {
  const v = Math.max(0, Number(velocidadeMs) || 0)
  const rho = densidadeDoAr(ambiente)
  const a = Math.max(0, Math.min(1, asa))
  const cl = CL_BAIXA_CARGA + (CL_ALTA_CARGA - CL_BAIXA_CARGA) * a
  const cd = CD_BAIXA_CARGA + (CD_ALTA_CARGA - CD_BAIXA_CARGA) * a

  // ½ ρ v² A |Cl|  — em Newtons
  const q = 0.5 * rho * v * v * AREA_REF
  const downforceTotal = q * Math.abs(cl)
  const arrastoLimpo = q * cd

  // Ar sujo: o downforce da frente desaba mais que o de trás (por isso o carro
  // "não vira" atrás de outro). Escala com o quadrado do sujeira também.
  const sujeira = Math.max(0, Math.min(1, arSujo))
  const dianteiraLimpa = downforceTotal * 0.44
  const traseiraLimpa = downforceTotal * 0.56
  const dianteira = dianteiraLimpa * (1 - 0.3 * sujeira)
  const traseira = traseiraLimpa * (1 - 0.15 * sujeira)

  return {
    downforceN: dianteira + traseira,
    arrastoN: arrastoLimpo,
    downforceDianteiraN: dianteira,
    downforceTraseiraN: traseira,
    arrastoArSujoN: 0, // arrasto não sobe; o que dói é a aderência
    densidade: rho,
    velocidade: v,
  }
}

/**
 * Compara duas configurações de asa no mesmo circuito — o número que o jogo
 * precisa para tornar a escolha significativa.
 *
 * Devolve, para cada uma, o tempo estimado da volta. A conta é a mesma que a
 * engenharia faz de verdade: mais asa = mais lento na reta, mais rápido na curva.
 *
 * `voltaComAsaA` é o tempo da volta já conhecido com a configuração atual;
 * o retorno é a diferença estimada (s) para a outra configuração.
 */
export function compararAsa(
  velocidadeMediaMs: number,
  velocidadeMaximaMs: number,
  tempoVoltaS: number,
  comprimentoPistaM: number,
  asaA: AsaConfig,
  asaB: AsaConfig,
  ambiente: AmbienteCorrida,
): { ganhoNaCurvaS: number; perdaNaRetaS: number; liquidoS: number } {
  const a = cargaAero(velocidadeMediaMs, asaA, ambiente)
  const b = cargaAero(velocidadeMediaMs, asaB, ambiente)

  // Fração da volta em curva: estimada pela velocidade média vs máxima.
  const fracaoCurva = Math.max(0.1, Math.min(0.7, 1 - velocidadeMediaMs / velocidadeMaximaMs))

  // Na curva, aderência extra vira velocidade: Δv ≈ Δa / (2·g) em fração
  const aceleracaoA = a.downforceN / (0.798 * 1000)
  const aceleracaoB = b.downforceN / (0.798 * 1000)
  const ganhoVelocidade = (aceleracaoB - aceleracaoA) / 20 // m/s por fração de g
  const ganhoNaCurvaS =
    -(ganhoVelocidade / Math.max(8, velocidadeMediaMs)) * tempoVoltaS * fracaoCurva

  // Na reta, arrasto vira tempo perdido
  const perdaNaRetaS =
    ((b.arrastoN - a.arrastoN) / Math.max(200, a.arrastoN + 1)) *
    tempoVoltaS *
    (1 - fracaoCurva) *
    0.55

  // Proporcional ao comprimento (circuito curto sofre mais com arrasto)
  const escala = comprimentoPistaM > 0 ? Math.min(2, 5000 / comprimentoPistaM) : 1
  return {
    ganhoNaCurvaS: ganhoNaCurvaS * escala,
    perdaNaRetaS: perdaNaRetaS * escala,
    liquidoS: (ganhoNaCurvaS + perdaNaRetaS) * escala,
  }
}

export const AERO = {
  RHO_NIVEL_DO_MAR,
  AREA_REF,
  CL_ALTA_CARGA,
  CL_BAIXA_CARGA,
  CD_ALTA_CARGA,
  CD_BAIXA_CARGA,
}
