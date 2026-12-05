/**
 * src/config/economyComponentCosts.ts
 *
 * Configuração centralizada dos custos financeiros de componentes de corrida e unidades de potência (REC-02).
 *
 * REQUISITOS ECON-BALANCE-01-B (REC-02):
 * - floorDiffuserReplacement: Custo por substituição real de assoalho ou difusor (faixa canônica US$ 250.000–400.000).
 * - extraPowerUnit: Custo por Power Unit física adquirida/alocada ALÉM da cota regulamentar (faixa canônica US$ 4.000.000–5.000.000).
 * - Não cobra desgaste normal (0,022%/km assoalho, 0,020%/km difusor).
 * - Centraliza sem números mágicos espalhados.
 */

export interface EconomyComponentCostsConfig {
  /**
   * Custo financeiro unitário por substituição de conjunto/peça de assoalho ou difusor.
   * Faixa canônica: US$ 250.000 a US$ 400.000. Valor adotado: US$ 300.000.
   */
  floorDiffuserReplacement: number

  /**
   * Custo financeiro unitário por Power Unit adquirida além da cota regular de 4 PUs por piloto/temporada (Art. 28.3).
   * Faixa canônica: US$ 4.000.000 a US$ 5.000.000. Valor adotado: US$ 4.500.000.
   */
  extraPowerUnit: number

  /**
   * Cota regulamentar canônica de PUs por carro/piloto por temporada sem cobrança de taxa de unidade extra.
   */
  canonicalEngineAllocationQuota: number
}

export const ECONOMY_COMPONENT_COSTS: EconomyComponentCostsConfig = {
  floorDiffuserReplacement: 300_000,
  extraPowerUnit: 4_500_000,
  canonicalEngineAllocationQuota: 4,
}

/**
 * Categorias canônicas de lançamento no ledger / career_receipts (REC-02).
 */
export const COMPONENT_EXPENSE_ACTION_TYPES = {
  FLOOR_DIFFUSER_REPLACEMENT: 'CAR_COMPONENT_REPLACEMENT',
  EXTRA_POWER_UNIT: 'EXTRA_POWER_UNIT',
} as const

/**
 * APEX 2.01 — Etapa A (prancha 04.03-R): custos de FABRICAÇÃO canônicos e
 * aprovados dos 8 componentes de chassi & transmissão. Valor NOMINAL de
 * referência para a futura fabricação (Etapa E) — NÃO é custo de revisão
 * nem valor contábil, e não aciona nenhum comando operacional. Centralizado
 * aqui para nunca dispersar valores na UI.
 */
export type ChassisComponentCostKey =
  | 'floor'
  | 'diffuser'
  | 'brakes'
  | 'front_wing'
  | 'rear_wing'
  | 'gearbox'
  | 'sidepods'
  | 'suspension'

export const CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS: Record<
  ChassisComponentCostKey,
  number
> = {
  floor: 300_000,
  diffuser: 300_000,
  brakes: 100_000,
  front_wing: 150_000,
  rear_wing: 120_000,
  gearbox: 450_000,
  sidepods: 200_000,
  suspension: 180_000,
}

/**
 * APEX 2.01 — Engenharia V2, Etapa B1 (POLÍTICA CANÔNICA DE ESTOQUE INICIAL):
 * quantidades iniciais e especificação original dos 8 componentes NÃO-PU.
 *
 * Regras canônicas da tabela aprovada:
 * - 2 unidades INSTALADAS por família por equipe (uma por cockpit: Carro 1 / Carro 2).
 * - Reservas pertencem à EQUIPE (não ao piloto) e seguem a quantidade por família.
 * - Custo unitário = custo canônico de FABRICAÇÃO (não confundir com custo de revisão
 *   nem com substituição operacional).
 * - Totais obrigatórios (verificados por teste): 16 instaladas, 11 reservas,
 *   27 unidades físicas e US$ 2.550.000 de custo nominal das reservas.
 * - Power Units (engine) ficam FORA destes totais — regidas pela cota PU (4/carro).
 */
export interface ChassisComponentInitialStockEntry {
  installedPerTeam: number
  reserveTotal: number
  fabricationCost: number
}

export const CHASSIS_COMPONENT_INITIAL_STOCK: Record<
  ChassisComponentCostKey,
  ChassisComponentInitialStockEntry
> = {
  floor: { installedPerTeam: 2, reserveTotal: 2, fabricationCost: 300_000 },
  diffuser: { installedPerTeam: 2, reserveTotal: 2, fabricationCost: 300_000 },
  brakes: { installedPerTeam: 2, reserveTotal: 1, fabricationCost: 100_000 },
  front_wing: { installedPerTeam: 2, reserveTotal: 2, fabricationCost: 150_000 },
  rear_wing: { installedPerTeam: 2, reserveTotal: 1, fabricationCost: 120_000 },
  gearbox: { installedPerTeam: 2, reserveTotal: 1, fabricationCost: 450_000 },
  sidepods: { installedPerTeam: 2, reserveTotal: 1, fabricationCost: 200_000 },
  suspension: { installedPerTeam: 2, reserveTotal: 1, fabricationCost: 180_000 },
}

/** Totais canônicos de referência do estoque inicial das 8 famílias não-PU (por equipe). */
export const CHASSIS_COMPONENT_INITIAL_STOCK_TOTALS = {
  installedTotal: Object.values(CHASSIS_COMPONENT_INITIAL_STOCK).reduce(
    (acc, e) => acc + e.installedPerTeam,
    0,
  ),
  reserveTotal: Object.values(CHASSIS_COMPONENT_INITIAL_STOCK).reduce(
    (acc, e) => acc + e.reserveTotal,
    0,
  ),
  physicalTotal: Object.values(CHASSIS_COMPONENT_INITIAL_STOCK).reduce(
    (acc, e) => acc + e.installedPerTeam + e.reserveTotal,
    0,
  ),
  reserveNominalCost: Object.values(CHASSIS_COMPONENT_INITIAL_STOCK).reduce(
    (acc, e) => acc + e.reserveTotal * e.fabricationCost,
    0,
  ),
} as const
