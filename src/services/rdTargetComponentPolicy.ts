/**
 * src/services/rdTargetComponentPolicy.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D2-B1: COMPONENTE-ALVO EXPLÍCITO.
 *
 * Camada PURA (sem I/O, sem PocketBase, sem interface) que dá ao pipeline de
 * P&D a capacidade de aceitar um COMPONENTE-ALVO EXPLÍCITO — uma das oito
 * famílias canônicas não-PU — definido ANTES do início da pesquisa e
 * permanentemente associado ao projeto.
 *
 * Regras desta etapa:
 * - A família informada deve ser uma das oito canônicas
 *   (floor, diffuser, brakes, front_wing, rear_wing, gearbox, sidepods,
 *   suspension) — a mesma lista de SPECIFICATION_COMPONENT_TYPES (D1).
 * - A família deve ser COMPATÍVEL com a categoria técnica do projeto
 *   (RD_CATEGORY_TARGETS, em src/data/rdConfig.ts): os atributos-alvo da
 *   categoria precisam intersectar os atributos-alvo da família. Incompatível
 *   = rejeitado com mensagem pt-BR.
 * - O componente-alvo é OPCIONAL e definido SOMENTE na criação do projeto:
 *   projetos legados (sem componente-alvo) mantêm o comportamento atual
 *   integralmente — SEM inferência retroativa de componente-alvo.
 * - NÃO substitui o sorteio legado de fabricação: enquanto o controle de
 *   ativação (rdActivationControl) estiver DESLIGADO, o rd_pipeline.js
 *   continua sortear via COMPONENTS[category] + RNG de project_seed,
 *   intocado. O novo caminho (fabricar a partir da família alvo) só existe
 *   para o FUTURO consumo do modelo D1/D2 e NÃO entra em execução agora.
 * - Nenhum efeito esportivo, nenhuma fabricação e nenhuma despesa aqui.
 */

import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import { INITIAL_STOCK_COMPONENT_LABELS } from '@/services/initialComponentStockPolicy'
import { RD_CATEGORY_TARGETS, type RdCategory, type RdStateCanonical } from '@/data/rdConfig'
import type { SpecificationOriginProjectInput } from '@/services/componentSpecificationRegistry'

/** As oito famílias canônicas não-PU (espelha SPECIFICATION_COMPONENT_TYPES da D1). */
export const RD_TARGET_COMPONENT_FAMILIES: readonly ChassisComponentCostKey[] = [
  'floor',
  'diffuser',
  'brakes',
  'front_wing',
  'rear_wing',
  'gearbox',
  'sidepods',
  'suspension',
]

/** Atributos-alvo canônicos de CADA família (interseção com RD_CATEGORY_TARGETS). */
export const RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES: Record<ChassisComponentCostKey, string[]> = {
  floor: ['aeroDownforce', 'aeroEfficiency'],
  diffuser: ['aeroDownforce', 'aeroEfficiency'],
  front_wing: ['aeroDownforce', 'aeroEfficiency'],
  sidepods: ['aeroDownforce', 'thermalManagement'],
  brakes: ['brakingPerformance'],
  gearbox: ['mechanicalGrip', 'chassisReliability'],
  suspension: ['mechanicalGrip', 'chassisBalance'],
  rear_wing: ['aeroDownforce', 'aeroEfficiency'],
}

/** Erro canônico da camada (pt-BR, terminologia APEX). */
export class RdTargetComponentError extends Error {}

export interface RdTargetComponentInput {
  /** Categoria técnica do projeto (aero/chassis/braking/tyre/thermal/reliability). */
  category: RdCategory
  /** Família explícita desejada — uma das oito canônicas não-PU. */
  targetComponent?: string | null
}

/** Resultado da validação: família normalizada + compatibilidade comprovada. */
export interface RdTargetComponentResolution {
  /** Família canônica validada (sempre definida quando a resolução succeed). */
  targetComponent: ChassisComponentCostKey
  /** Rótulo canônico pt-BR da família. */
  label: string
  /** Atributos-alvo da família (interseção coberta pela categoria). */
  familyAttributes: string[]
}

/**
 * Valida e normaliza o componente-alvo explícito de um projeto de P&D.
 * - `undefined`/null/vazio  → projeto LEGADO (sem componente-alvo): retorna
 *   null SEM erro (nenhuma inferência retroativa).
 * - Família fora das oito    → erro canônico.
 * - Família incompatível com a categoria → erro canônico (atributos não casam).
 */
export function resolveTargetComponent(
  input: RdTargetComponentInput,
): RdTargetComponentResolution | null {
  const raw = input.targetComponent
  if (raw === undefined || raw === null || String(raw).trim() === '') return null

  const family = String(raw).trim() as ChassisComponentCostKey
  if (!(RD_TARGET_COMPONENT_FAMILIES as readonly string[]).includes(family)) {
    throw new RdTargetComponentError(
      'Família de componente-alvo inválida: ' +
        String(raw) +
        '. Use uma das famílias canônicas não-PU (' +
        RD_TARGET_COMPONENT_FAMILIES.join(', ') +
        ').',
    )
  }

  const familyAttributes = RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES[family]
  const categoryTargets = RD_CATEGORY_TARGETS[input.category] ?? []
  const compatible = familyAttributes.some((attr) => categoryTargets.includes(attr as never))
  if (!compatible) {
    throw new RdTargetComponentError(
      'Componente-alvo incompatível com a área de engenharia "' +
        input.category +
        '": a família ' +
        family +
        ' atua sobre (' +
        familyAttributes.join(', ') +
        ') e a área sobre (' +
        categoryTargets.join(', ') +
        '). Escolha uma família compatível.',
    )
  }

  return {
    targetComponent: family,
    label: INITIAL_STOCK_COMPONENT_LABELS[family],
    familyAttributes,
  }
}

/**
 * Verifica se um projeto JÁ EXISTENTE tem componente-alvo válido associado —
 * sem inferir: valor ausente/ilegível = projeto legado (null, sem erro).
 * Usado nas rotas de progresso/fabricação para decidir o caminho (legado
 * preservado) sem tocar registros antigos.
 */
export function readStoredTargetComponent(value: unknown): ChassisComponentCostKey | null {
  if (value === null || value === undefined) return null
  const raw = String(value).trim()
  if (raw === '') return null
  if (!(RD_TARGET_COMPONENT_FAMILIES as readonly string[]).includes(raw)) return null
  return raw as ChassisComponentCostKey
}

/**
 * NOVO CAMINHO (flag ativa, FUTURO): versão server-authoritative do componente
 * a fabricar. Enquanto a flag está desligada, NUNCA é chamada — o pipeline
 * legado sorteia via COMPONENTS[category] + RNG de project_seed. Aqui não há
 * sorteio: a família explícita do projeto é a única fonte (nunca o cliente).
 */
export function resolveFabricationComponent(params: {
  storedTargetComponent: unknown
  legacyCategory: string
  legacyPick: { type: string; name: string }
  activationEnabled: boolean
}): { type: string; name: string; source: 'explicit_target' | 'legacy_rng' } {
  if (!params.activationEnabled) {
    return { type: params.legacyPick.type, name: params.legacyPick.name, source: 'legacy_rng' }
  }
  const target = readStoredTargetComponent(params.storedTargetComponent)
  if (!target) {
    // Projeto legado sem componente-alvo: sorteio legado permanece.
    return { type: params.legacyPick.type, name: params.legacyPick.name, source: 'legacy_rng' }
  }
  return {
    type: target,
    name: INITIAL_STOCK_COMPONENT_LABELS[target],
    source: 'explicit_target',
  }
}

/**
 * Liberação da especificação (espelha isSpecificationReleaseAllowed da D1):
 * estados que AUTORIZAM o registro de especificação via rota autorizada.
 * Projetos FRACASSADOS, CANCELADOS ou ainda EM PESQUISA nunca liberam.
 */
export const RD_SPECIFICATION_RELEASE_ALLOWED_STATES: readonly RdStateCanonical[] = [
  'DESIGNED',
  'MANUFACTURING',
  'READY',
  'INSTALLED',
]

/**
 * Gate de registro: um projeto pode originar especificação liberada?
 * (server-side — nunca confia no payload do cliente).
 */
export function canProjectReleaseSpecification(
  projectStatusCanonical: RdStateCanonical | string,
): boolean {
  return (RD_SPECIFICATION_RELEASE_ALLOWED_STATES as readonly string[]).includes(
    projectStatusCanonical,
  )
}

/** Contrato mínimo de projeto de P&D para derivar a especificação no servidor. */
export interface RdProjectSpecificationSource extends SpecificationOriginProjectInput {
  /** Componente-alvo explícito gravado no projeto (quando existir). */
  target_component?: string
  /** Categoria técnica do projeto (validação de compatibilidade família/categoria). */
  category?: RdCategory
}

/**
 * Controle de ativação do NOVO pipeline (Etapa D2-B1) — DESATIVADO POR PADRÃO.
 * Este objeto é a única fonte da flag no frontend; a validação definitiva é
 * sempre no backend (rd_specifications_gateway.js lê a variável de ambiente
 * RD_SPECIFICATIONS_ENABLED, default 'false' — o cliente não pode contornar).
 */
export const RD_SPECIFICATIONS_ENABLED = false

/** Motivo canônico exibido enquanto o controle está desativado (pt-BR). */
export const RD_SPECIFICATIONS_DISABLED_REASON =
  'O novo modelo de especificações técnicas ainda não está ativo nesta temporada.'
