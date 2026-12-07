/**
 * src/data/isolatedIndustrialEmergencyTypes.ts
 *
 * APEX 2.01 — E4.3B.2d — TIPOS COMPARTILHADOS DOS CENÁRIOS EMG.
 *
 * Ponto de reexportação único para os tipos usados pelos cenários operacionais
 * da fabricação emergencial (isolatedIndustrialEmergencyOperationalTests.ts).
 * Reexportar (em vez de importar de cada módulo de origem) evita que os
 * cenários importem a suíte principal (isolatedIndustrialEmergencyTests.ts)
 * apenas para obter o tipo de relatório — o que criaria ciclo de import
 * (TS2307 diagnosticado na rodada E4.3B.2d anterior).
 */

/** Resultado canônico de um cenário — MESMO contrato das suítes irmãs (E3-B2-A). */
export type { IndustrialPhysicalScenarioResult as IndustrialEmergencyScenarioResult } from '@/data/isolatedIndustrialPhysicalDeliveryTests'

/**
 * Forma mínima de ordem aceita pelo guard emergencial REAL
 * (isEmergencyUsedInGpFromOrders, emergencyFabricationGuard.ts).
 */
export type { EmergencyGuardOrderLike } from '@/services/emergencyFabricationGuard'
