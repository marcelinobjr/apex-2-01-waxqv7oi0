/**
 * APEX 2.01 — E4.1 — Camada de rótulos e tipos de apresentação da interface
 * industrial. Traduz os estados canônicos da migração 0128 para pt-BR e define
 * a forma de apresentação dos indicadores, da fila e do painel de fabricação.
 *
 * Regras: sem dados fictícios, sem lógica nova de negócio — os números vêm dos
 * serviços canônicos (industrialPolicy, industrialPersistence,
 * componentSpecificationPersistence, facilityLevelService).
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { INDUSTRIAL_ORDER_STATES, type IndustrialOrderState } from '@/services/industrialStates'

/** Reexportação canônica do tipo de estado (definição única em industrialStates). */
export type { IndustrialOrderState }

/** Rótulos pt-BR dos estados operacionais canônicos da ordem industrial. */
export const INDUSTRIAL_ORDER_STATE_LABELS: Record<IndustrialOrderState, string> = {
  AGUARDANDO_AUTORIZACAO: 'Aguardando autorização',
  NA_FILA: 'Na fila',
  EM_EXECUCAO: 'Em execução',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
}

/** Rótulos pt-BR dos tipos de operação industrial. */
export const INDUSTRIAL_OPERATION_LABELS: Record<IndustrialOrderRecordOperation, string> = {
  FABRICATION: 'Fabricação convencional',
  REVISION: 'Revisão',
  EMERGENCY_FABRICATION: 'Fabricação emergencial',
}

type IndustrialOrderRecordOperation = 'FABRICATION' | 'REVISION' | 'EMERGENCY_FABRICATION'

/** Classe de cor canônica por estado (verde positivo, âmbar atenção, vermelho crítico). */
export function industrialOrderStateTone(state: IndustrialOrderState): string {
  switch (state) {
    case 'CONCLUIDA':
      return 'is-success'
    case 'EM_EXECUCAO':
      return 'is-info'
    case 'NA_FILA':
      return 'is-neutral'
    case 'AGUARDANDO_AUTORIZACAO':
      return 'is-warning'
    case 'CANCELADA':
      return 'is-danger'
  }
}

/** True quando o estado pertence à fila ativa (não terminal). */
export function isQueueState(state: IndustrialOrderState): boolean {
  return state === 'AGUARDANDO_AUTORIZACAO' || state === 'NA_FILA' || state === 'EM_EXECUCAO'
}

/** Guarda: reduz string arbitrária ao estado canônico (nunca inventa estado). */
export function toOrderState(value: unknown): IndustrialOrderState | null {
  const raw = typeof value === 'string' ? value.trim() : ''
  return (INDUSTRIAL_ORDER_STATES as readonly string[]).includes(raw)
    ? (raw as IndustrialOrderState)
    : null
}

/** Rótulo pt-BR do estado (estado desconhecido ⇒ rótulo cru, nunca inventado). */
export function buildStateLabel(state: IndustrialOrderState): string {
  return INDUSTRIAL_ORDER_STATE_LABELS[state]
}

/** Rótulo pt-BR da operação (operação desconhecida ⇒ rótulo cru, nunca inventado). */
export function buildOperationLabel(operation: string): string {
  if (operation === 'FABRICATION') return INDUSTRIAL_OPERATION_LABELS.FABRICATION
  if (operation === 'REVISION') return INDUSTRIAL_OPERATION_LABELS.REVISION
  if (operation === 'EMERGENCY_FABRICATION')
    return INDUSTRIAL_OPERATION_LABELS.EMERGENCY_FABRICATION
  return operation || 'Operação'
}

/** Evento do histórico append-only da ordem (espelho da migração 0128). */
export interface IndustrialOrderHistoryEventView {
  at: string
  kind: string
  description: string
  gpId?: string
}

export type IndustrialUiStatus =
  | 'loading'
  | 'gate-disabled'
  | 'ready'
  | 'empty-queue'
  | 'no-specs'
  | 'error'
  | 'unavailable'

export interface IndustrialCapacityView {
  /** Capacidade prevista do próximo ciclo: 2 + fábrica + estrutura industrial. */
  projected: number
  /** Níveis efetivos usados na fórmula (apresentação da fórmula canônica). */
  factoryLevel: number
  industrialStructureLevel: number
  /** Capacidade histórica do último ciclo registrado (null = sem histórico). */
  historical: number | null
}

export interface IndustrialIndicatorsView {
  capacity: IndustrialCapacityView | null
  /** Pontos industriais necessários para as ordens pendentes (null = sem fila consultável). */
  requiredPoints: number | null
  /** Capacidade comprometida prevista para o próximo ciclo (null = sem fila consultável). */
  committedPoints: number | null
  /** Capacidade ociosa prevista (null = sem fila consultável). */
  idlePoints: number | null
  queueCount: number | null
  runningCount: number | null
}

export interface IndustrialQueueRowView {
  id: string
  priority: number
  familyKey: ChassisComponentCostKey | null
  familyLabel: string
  imageUrl: string
  versionLabel: string
  operation: string
  operationLabel: string
  quantityRequested: number
  quantityDelivered: number
  totalCost: number | null
  pointsRequired: number
  pointsConsumed: number
  progressPct: number
  forecastText: string
  state: IndustrialOrderState
  stateLabel: string
  stateTone: string
}

export interface IndustrialSpecOptionView {
  specificationId: string
  familyKey: ChassisComponentCostKey
  familyLabel: string
  versionLabel: string
  unitCost: number | null
  imageUrl: string
}
