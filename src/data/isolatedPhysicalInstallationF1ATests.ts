/**
 * src/data/isolatedPhysicalInstallationF1ATests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa F1A-R1: SUÍTE DE REGRESSÃO DA INSTALAÇÃO
 * FÍSICA TRANSACIONAL POR COCKPIT — F1A-01 a F1A-20.
 *
 * Padrão homologado (isolatedIndustrialPhysicalDeliveryTests): testa os
 * CONTRATOS EXISTENTES do espelho canônico F1A (physicalInstallationV2.ts) —
 * `planPhysicalInstallation` (decisão pura) e `executePhysicalInstallation
 * Simulation` (executor com snapshot/rollback). NÃO reimplementa nenhuma
 * função de produção e NÃO acessa rede.
 *
 * ROTULAGEM OBRIGATÓRIA (padrão E3-A):
 * - UNITÁRIO: contrato puro (decisão, chaves, gates, exclusão de engine).
 * - SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA): executor com snapshot — rotulado;
 *   atomicidade/concorrência REAIS vivem em $app.runInTransaction no hook
 *   pocketbase/hooks/industrial_physical_installation_v2.js e são marcados
 *   requiresBackend=true ("requer execução contra backend").
 *
 * Sem `any`, sem supressões de TypeScript, sem casos excluídos.
 */

import {
  PHYSICAL_INSTALLATION_FAMILIES,
  POWER_UNIT_FAMILIES,
  PHYSICAL_UNIT_INELIGIBLE_STATUSES,
  PHYSICAL_INSTALLATION_MIN_INTEGRITY_PCT,
  buildInstallationIdempotencyKey,
  planPhysicalInstallation,
  executePhysicalInstallationSimulation,
  type PhysicalInstallationUnit,
  type PhysicalInstallationSpecification,
  type PhysicalInstallationContext,
  type PhysicalInstallationReceipt,
} from '@/services/physicalInstallationV2'

// ================================ UTILIDADES ================================

export type F1AScenarioKind =
  | 'UNITÁRIO'
  | 'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)'
  | 'TRANSACIONAL REAL (requiresBackend)'

export interface F1AScenarioResult {
  code: string
  title: string
  kind: F1AScenarioKind
  requiresBackend: boolean
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface F1ATestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: F1AScenarioResult[]
}

const SUITE_VERSION = '0.0.885'
const CAREER = 'career_f1a_aaa'
const TEAM = 'teamf1a'
const SEASON = 2026
const SPEC_V1 = 'spec_floor_v1_f1a'
const SPEC_V2 = 'spec_floor_v2_f1a'

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

function scenario(
  code: string,
  title: string,
  kind: F1AScenarioKind,
  requiresBackend: boolean,
  run: () => { message: string; details?: Record<string, unknown> },
): F1AScenarioResult {
  try {
    const r = run()
    return {
      code,
      title,
      kind,
      requiresBackend,
      passed: true,
      message: r.message,
      details: r.details,
    }
  } catch (err) {
    return {
      code,
      title,
      kind,
      requiresBackend,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

/** Unidade física canônica (formato real de car_components, car_index base 1). */
function unit(
  overrides: Partial<PhysicalInstallationUnit> & { id: string },
): PhysicalInstallationUnit {
  return {
    component_type: 'floor',
    career_id: CAREER,
    team_id: TEAM,
    season_year: SEASON,
    physical_serial: 'SER-F1A',
    condition_pct: 90,
    status: 'AVAILABLE_BENCH',
    is_installed: false,
    car_index: 0,
    mileage_km: 0,
    specification_id: SPEC_V1,
    specification_version: 1,
    usage_history: [],
    installation_history: [],
    maintenance_history: [],
    ...overrides,
  }
}

function spec(
  overrides: Partial<PhysicalInstallationSpecification> = {},
): PhysicalInstallationSpecification {
  return {
    id: SPEC_V1,
    component_family: 'floor',
    release_state: 'LIBERADA',
    career_id: CAREER,
    team_id: TEAM,
    season_year: SEASON,
    ...overrides,
  }
}

function context(
  overrides: Partial<PhysicalInstallationContext> = {},
): PhysicalInstallationContext {
  return {
    units: [],
    specifications: [],
    weekend: { hasPersistedState: true, parcFermé: false, operationalWindowOpen: true },
    gates: { industrialOrdersEnabled: true, rdSpecificationsEnabled: true },
    seasonOperational: true,
    ...overrides,
  }
}

/** Cenário padrão: V1 instalada no cockpit 1, reserva V2 elegível no banco. */
function standardScenario() {
  const installed = unit({
    id: 'cc_v1',
    physical_serial: 'SER-F1A-V1',
    specification_id: SPEC_V1,
    specification_version: 1,
    condition_pct: 60,
    status: 'ACTIVE_INSTALLED',
    is_installed: true,
    car_index: 1,
    mileage_km: 480,
  })
  const reserve = unit({
    id: 'cc_v2',
    physical_serial: 'SER-F1A-V2',
    specification_id: SPEC_V2,
    specification_version: 2,
    condition_pct: 100,
    status: 'AVAILABLE_BENCH',
    is_installed: false,
    car_index: 0,
    mileage_km: 0,
  })
  const specifications = [spec({ id: SPEC_V1 }), spec({ id: SPEC_V2 })]
  return { installed, reserve, specifications }
}

function key(newUnitId: string, previousUnitId: string | null, sequence: number): string {
  return buildInstallationIdempotencyKey({
    careerId: CAREER,
    teamId: TEAM,
    seasonYear: SEASON,
    family: 'floor',
    targetCockpit: 1,
    newUnitId,
    previousUnitId,
    sequence,
  })
}

interface SimOut {
  receipt?: PhysicalInstallationReceipt
  removed: PhysicalInstallationUnit | undefined
  installed: PhysicalInstallationUnit | undefined
}

/** Executa a simulação transacional e devolve a unidade retirada e instalada. */
function runStandardSimulation(
  sequence: number,
  ctxOverrides: Partial<PhysicalInstallationContext> = {},
): SimOut {
  const base = standardScenario()
  const ctx = context({
    units: [base.installed, base.reserve],
    specifications: base.specifications,
    ...ctxOverrides,
  })
  const request = {
    careerId: CAREER,
    teamId: TEAM,
    seasonYear: SEASON,
    family: 'floor' as const,
    targetCockpit: 1 as const,
    newUnitId: 'cc_v2',
    currentUnitId: 'cc_v1',
    idempotencyKey: key('cc_v2', 'cc_v1', sequence),
  }
  const result = executePhysicalInstallationSimulation(request, ctx)
  expect(result.ok, `simulação deveria autorizar: ${result.code ?? ''} ${result.message ?? ''}`)
  return {
    receipt: result.receipt,
    removed: result.unitsAfter?.find((u) => u.id === 'cc_v1'),
    installed: result.unitsAfter?.find((u) => u.id === 'cc_v2'),
  }
}

// ============================== CENÁRIOS F1A ================================

export function buildF1AScenarios(): F1AScenarioResult[] {
  const out: F1AScenarioResult[] = []

  // F1A-01 — instalação de reserva elegível no cockpit 1.
  out.push(
    scenario(
      'F1A-01',
      'Instalação de reserva elegível no cockpit 1',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const out = runStandardSimulation(1)
        expect(out.installed?.is_installed === true, 'nova unidade deveria estar instalada')
        expect(out.installed?.car_index === 1, 'car_index da nova unidade deveria ser 1 (base 1)')
        expect(
          out.installed?.status === 'ACTIVE_INSTALLED',
          'estado da nova unidade deveria ser ACTIVE_INSTALLED',
        )
        expect(out.removed?.is_installed === false, 'unidade retirada deveria sair do carro')
        return { message: 'Reserva instalada no cockpit 1 com car_index 1 (base 1).' }
      },
    ),
  )

  // F1A-02 — idem cockpit 2 (car_index 2).
  out.push(
    scenario(
      'F1A-02',
      'Instalação de reserva elegível no cockpit 2',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const base = standardScenario()
        const installedC2 = unit({
          ...base.installed,
          id: 'cc_v1c2',
          car_index: 2,
          physical_serial: 'SER-F1A-V1-C2',
        })
        const ctx = context({
          units: [installedC2, base.reserve],
          specifications: base.specifications,
        })
        const request = {
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          family: 'floor' as const,
          targetCockpit: 2 as const,
          newUnitId: 'cc_v2',
          currentUnitId: 'cc_v1c2',
          idempotencyKey: buildInstallationIdempotencyKey({
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 2,
            newUnitId: 'cc_v2',
            previousUnitId: 'cc_v1c2',
            sequence: 1,
          }),
        }
        const result = executePhysicalInstallationSimulation(request, ctx)
        expect(result.ok, `deveria autorizar: ${result.code ?? ''} ${result.message ?? ''}`)
        const inst = result.unitsAfter?.find((u) => u.id === 'cc_v2')
        expect(inst?.car_index === 2, 'car_index deveria ser 2 no cockpit 2 (base 1)')
        expect(inst?.is_installed === true, 'unidade deveria estar instalada no cockpit 2')
        return { message: 'Instalação no cockpit 2 grava car_index 2 (base 1).' }
      },
    ),
  )

  // F1A-03 — retirada da unidade anterior e retorno correto ao estoque.
  out.push(
    scenario(
      'F1A-03',
      'Retirada da anterior e retorno ao estoque preservando car_index',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const out = runStandardSimulation(1)
        expect(out.removed?.is_installed === false, 'anterior deveria ter is_installed=false')
        expect(
          out.removed?.car_index === 1,
          'car_index da retirada PRESERVADO em 1 (nunca 0 — constraint min:1/max:2)',
        )
        expect(
          out.removed?.status === 'AVAILABLE_BENCH',
          'unidade recuperável (60%) deveria voltar ao estoque',
        )
        expect(out.removed?.physical_serial === 'SER-F1A-V1', 'número de série preservado')
        return {
          message:
            'Anterior retorna ao estoque com car_index original, is_installed=false, série preservada.',
        }
      },
    ),
  )

  // F1A-04 — preservação de integridade/série/versão/quilometragem.
  out.push(
    scenario(
      'F1A-04',
      'Preservação física: integridade, série, versão, quilometragem',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const out = runStandardSimulation(1)
        expect(
          out.removed?.condition_pct === 60,
          'integridade da retirada preservada (não volta a 100%)',
        )
        expect(out.removed?.mileage_km === 480, 'quilometragem da retirada preservada (não zerada)')
        expect(out.installed?.condition_pct === 100, 'integridade da instalada preservada')
        expect(
          out.installed?.specification_version === 2,
          'versão tecnológica da instalada preservada',
        )
        expect(out.installed?.specification_id === SPEC_V2, 'vínculo de especificação preservado')
        return { message: 'Nenhuma restauração de integridade, série, versão ou quilometragem.' }
      },
    ),
  )

  // F1A-05 — ausência de débito/teto/capacidade.
  out.push(
    scenario(
      'F1A-05',
      'Custo zero: sem débito, teto ou pontos industriais',
      'UNITÁRIO',
      false,
      () => {
        const out = runStandardSimulation(1)
        expect(out.receipt?.costUsd === 0, 'débito deveria ser US$ 0')
        expect(out.receipt?.costCapConsumedUsd === 0, 'teto deveria ser US$ 0')
        expect(out.receipt?.industrialPoints === 0, 'pontos industriais deveriam ser 0')
        expect(
          out.receipt?.actionType === 'ENGINEERING_INSTALLATION_V2',
          'recibo operacional de custo zero',
        )
        return {
          message: 'Instalação paga previamente: recibo operacional com US$ 0 / teto 0 / 0 pontos.',
        }
      },
    ),
  )

  // F1A-06 — rejeição de unidade em manutenção.
  out.push(
    scenario('F1A-06', 'Rejeição de unidade em manutenção', 'UNITÁRIO', false, () => {
      const base = standardScenario()
      const inMaint = unit({ ...base.reserve, status: 'MAINTENANCE' })
      const ctx = context({ units: [base.installed, inMaint], specifications: base.specifications })
      const decision = planPhysicalInstallation(
        {
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          family: 'floor',
          targetCockpit: 1,
          newUnitId: 'cc_v2',
          currentUnitId: 'cc_v1',
          idempotencyKey: key('cc_v2', 'cc_v1', 1),
        },
        ctx,
      )
      expect(!decision.authorized, 'deveria rejeitar')
      expect(
        decision.rejectionCode === 'MAINTENANCE_STATUS',
        'código deveria ser MAINTENANCE_STATUS',
      )
      return { message: 'Unidade em manutenção rejeitada (F1A-06).' }
    }),
  )

  // F1A-07 — rejeição de destruída/aposentada/arquivada.
  out.push(
    scenario(
      'F1A-07',
      'Rejeição de destruída/irrecuperável/aposentada/arquivada',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        const rejected: Array<[PhysicalInstallationUnit['status'], string]> = [
          ['DESTROYED', 'DESTROYED'],
          ['IRRECOVERABLE', 'IRRECOVERABLE'],
          ['RETIRED', 'RETIRED'],
          ['ARCHIVED', 'ARCHIVED'],
        ]
        for (const [status, label] of rejected) {
          const u = unit({ ...base.reserve, status })
          const ctx = context({ units: [base.installed, u], specifications: base.specifications })
          const decision = planPhysicalInstallation(
            {
              careerId: CAREER,
              teamId: TEAM,
              seasonYear: SEASON,
              family: 'floor',
              targetCockpit: 1,
              newUnitId: 'cc_v2',
              currentUnitId: 'cc_v1',
              idempotencyKey: key('cc_v2', 'cc_v1', 1),
            },
            ctx,
          )
          expect(!decision.authorized, `${label} deveria ser rejeitada`)
        }
        expect(
          PHYSICAL_UNIT_INELIGIBLE_STATUSES.includes('MAINTENANCE'),
          'MAINTENANCE também é inelegível',
        )
        return { message: 'Estados destruída/irrecuperável/aposentada/arquivada rejeitados.' }
      },
    ),
  )

  // F1A-08 — rejeição de integridade ≤ 25%.
  out.push(
    scenario('F1A-08', 'Rejeição de integridade ≤ 25%', 'UNITÁRIO', false, () => {
      const base = standardScenario()
      const low = unit({ ...base.reserve, condition_pct: 25 })
      const ctx = context({ units: [base.installed, low], specifications: base.specifications })
      const decision = planPhysicalInstallation(
        {
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          family: 'floor',
          targetCockpit: 1,
          newUnitId: 'cc_v2',
          currentUnitId: 'cc_v1',
          idempotencyKey: key('cc_v2', 'cc_v1', 1),
        },
        ctx,
      )
      expect(!decision.authorized, '25% deveria ser rejeitado (exige > 25%)')
      expect(decision.rejectionCode === 'INTEGRITY_BELOW_MINIMUM', 'código INTEGRITY_BELOW_MINIMUM')
      expect(PHYSICAL_INSTALLATION_MIN_INTEGRITY_PCT === 25, 'mínimo canônico é 25%')
      return { message: 'Integridade ≤ 25% rejeitada (limite > 25%).' }
    }),
  )

  // F1A-09 — rejeição de unidade de outro escopo.
  out.push(
    scenario('F1A-09', 'Rejeição de unidade de outro escopo', 'UNITÁRIO', false, () => {
      const base = standardScenario()
      const foreign = unit({ ...base.reserve, career_id: 'outra_carreira' })
      const ctx = context({ units: [base.installed, foreign], specifications: base.specifications })
      const decision = planPhysicalInstallation(
        {
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          family: 'floor',
          targetCockpit: 1,
          newUnitId: 'cc_v2',
          currentUnitId: 'cc_v1',
          idempotencyKey: key('cc_v2', 'cc_v1', 1),
        },
        ctx,
      )
      expect(!decision.authorized, 'escopo divergente deveria ser rejeitado')
      expect(decision.rejectionCode === 'SCOPE_MISMATCH', 'código SCOPE_MISMATCH')
      return { message: 'Unidade de outra carreira/equipe/temporada rejeitada.' }
    }),
  )

  // F1A-10 — rejeição de família incompatível e especificação inválida.
  out.push(
    scenario(
      'F1A-10',
      'Rejeição de família incompatível e especificação inválida',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        // (a) família da unidade ≠ família da requisição
        const wrongFamily = unit({ ...base.reserve, component_type: 'brakes' })
        let d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({ units: [base.installed, wrongFamily], specifications: base.specifications }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'FAMILY_MISMATCH',
          'família incompatível deveria rejeitar',
        )
        // (b) especificação não liberada
        d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({
            units: [base.installed, base.reserve],
            specifications: [
              spec({ id: SPEC_V1 }),
              spec({ id: SPEC_V2, release_state: 'EM_DESENVOLVIMENTO' }),
            ],
          }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'SPECIFICATION_NOT_RELEASED',
          'spec não liberada deveria rejeitar',
        )
        // (c) sem vínculo unidade↔especificação (legado sem vínculo)
        const noSpec = unit({ ...base.reserve, specification_id: null })
        d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({ units: [base.installed, noSpec], specifications: base.specifications }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'SPECIFICATION_LINK_MISSING',
          'vínculo ausente deveria rejeitar (não inventa vínculo)',
        )
        // (d) nome V1/V2 nunca infere versão: spec de versão divergente é rejeitada por escopo
        d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({
            units: [base.installed, base.reserve],
            specifications: [
              spec({ id: SPEC_V1 }),
              spec({ id: SPEC_V2, component_family: 'brakes' }),
            ],
          }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'SPECIFICATION_SCOPE_MISMATCH',
          'spec de outra família deveria rejeitar',
        )
        return {
          message:
            'Família incompatível, spec não liberada, vínculo ausente e escopo divergente rejeitados.',
        }
      },
    ),
  )

  // F1A-11 — rejeição de instalação simultânea em dois cockpits.
  out.push(
    scenario(
      'F1A-11',
      'Rejeição de dupla instalação (unidade já no outro cockpit)',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        const inC2 = unit({
          ...base.reserve,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          car_index: 2,
        })
        const decision = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({ units: [base.installed, inC2], specifications: base.specifications }),
        )
        expect(!decision.authorized, 'dupla instalação deveria ser rejeitada')
        expect(
          decision.rejectionCode === 'UNIT_ALREADY_INSTALLED_OTHER_COCKPIT',
          'código UNIT_ALREADY_INSTALLED_OTHER_COCKPIT',
        )
        return { message: 'Unidade já instalada no cockpit vizinho rejeitada.' }
      },
    ),
  )

  // F1A-12 — reenvio idempotente (mesma chave ⇒ sem nova mutação).
  out.push(
    scenario(
      'F1A-12',
      'Reenvio idempotente com a mesma chave',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const first = runStandardSimulation(1)
        expect(Boolean(first.receipt), 'primeira execução deveria gerar recibo')
        // Reenvio com a MESMA chave: o contexto agora contém o recibo persistido.
        const base = standardScenario()
        const receipt: PhysicalInstallationReceipt = {
          actionType: 'ENGINEERING_INSTALLATION_V2',
          idempotencyKey: key('cc_v2', 'cc_v1', 1),
          costUsd: 0,
          costCapConsumedUsd: 0,
          industrialPoints: 0,
          newUnitId: 'cc_v2',
          removedUnitId: 'cc_v1',
          targetCockpit: 1,
          at: new Date().toISOString(),
        }
        const ctx = context({
          units: [base.installed, base.reserve],
          specifications: base.specifications,
          receipts: [receipt],
        })
        const result = executePhysicalInstallationSimulation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          ctx,
        )
        expect(result.ok && result.idempotent, 'reenvio deveria ser idempotente')
        expect(result.receipt?.idempotencyKey === receipt.idempotencyKey, 'mesmo recibo retornado')
        expect(
          result.unitsAfter?.every((u) => u.is_installed === (u.id === 'cc_v1')) ?? false,
          'nenhuma nova mutação no reenvio (V1 continua instalada no snapshot de origem)',
        )
        return {
          message: 'Reenvio com a mesma chave devolve o recibo persistido sem nova mutação.',
        }
      },
    ),
  )

  // F1A-13 — concorrência entre solicitações (requiresBackend; parte provável aqui).
  out.push(
    scenario(
      'F1A-13',
      'Concorrência: segunda solicitação com estado desatualizado é rejeitada',
      'TRANSACIONAL REAL (requiresBackend)',
      true,
      () => {
        const base = standardScenario()
        // Simula o vencedor da corrida: V2 já instalada no cockpit 1.
        const afterWinner = unit({
          ...base.installed,
          id: 'cc_v1',
          status: 'AVAILABLE_BENCH',
          is_installed: false,
          car_index: 1,
        })
        const winner = unit({
          ...base.reserve,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          car_index: 1,
        })
        const ctx = context({ units: [afterWinner, winner], specifications: base.specifications })
        // O perdedor ainda acha que cc_v1 está instalada (estado desatualizado).
        const decision = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 7),
          },
          ctx,
        )
        expect(
          !decision.authorized,
          'solicitação concorrente com expectativa velha deveria rejeitar',
        )
        expect(decision.rejectionCode === 'STALE_EXPECTATION', 'código STALE_EXPECTATION')
        return {
          message:
            'Parte provável: expectativa desatualizada rejeitada. Atomicidade real: hook em $app.runInTransaction (requiresBackend).',
        }
      },
    ),
  )

  // F1A-14 — rollback integral em falha intermediária (simulação).
  out.push(
    scenario(
      'F1A-14',
      'Rollback integral em falha intermediária',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        const base = standardScenario()
        const ctx = context({
          units: [base.installed, base.reserve],
          specifications: base.specifications,
          faultAfterRemoval: true,
        })
        const result = executePhysicalInstallationSimulation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          ctx,
        )
        expect(!result.ok, 'falha injetada deveria abortar')
        expect(result.rolledBack === true, 'rollback integral deveria sinalizado')
        const v1 = result.unitsAfter?.find((u) => u.id === 'cc_v1')
        const v2 = result.unitsAfter?.find((u) => u.id === 'cc_v2')
        expect(
          v1?.is_installed === true && v1.status === 'ACTIVE_INSTALLED',
          'V1 restaurada ao carro após rollback',
        )
        expect(
          v2?.is_installed === false && v2.status === 'AVAILABLE_BENCH',
          'V2 volta ao banco após rollback',
        )
        expect(!result.receipt, 'nenhum recibo persistido em falha')
        return { message: 'Falha intermediária ⇒ rollback integral: nenhuma mutação sobrevive.' }
      },
    ),
  )

  // F1A-15 — restrições regulamentares e parque fechado (bloqueio conservador).
  out.push(
    scenario(
      'F1A-15',
      'Restrições regulamentares: parque fechado / estado ausente / janela fechada',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        const cases: Array<[PhysicalInstallationContext['weekend'], string]> = [
          [
            { hasPersistedState: false, parcFermé: false, operationalWindowOpen: true },
            'estado esportivo ausente',
          ],
          [
            { hasPersistedState: true, parcFermé: true, operationalWindowOpen: true },
            'parque fechado',
          ],
          [
            { hasPersistedState: true, parcFermé: false, operationalWindowOpen: false },
            'janela operacional fechada',
          ],
        ]
        for (const [weekend, label] of cases) {
          const decision = planPhysicalInstallation(
            {
              careerId: CAREER,
              teamId: TEAM,
              seasonYear: SEASON,
              family: 'floor',
              targetCockpit: 1,
              newUnitId: 'cc_v2',
              currentUnitId: 'cc_v1',
              idempotencyKey: key('cc_v2', 'cc_v1', 1),
            },
            context({
              units: [base.installed, base.reserve],
              specifications: base.specifications,
              weekend,
            }),
          )
          expect(!decision.authorized, `${label} deveria bloquear`)
          expect(
            decision.rejectionCode === 'REGULATORY_BLOCKED',
            `${label}: código REGULATORY_BLOCKED`,
          )
        }
        return {
          message: 'Estado ausente, parque fechado e janela fechada ⇒ bloqueio conservador.',
        }
      },
    ),
  )

  // F1A-16 — gates desativados sem qualquer mutação.
  out.push(
    scenario(
      'F1A-16',
      'Gates desativados: FEATURE_DISABLED sem qualquer mutação',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        const gateCases: Array<[PhysicalInstallationContext['gates'], string]> = [
          [
            { industrialOrdersEnabled: false, rdSpecificationsEnabled: true },
            'INDUSTRIAL_ORDERS_ENABLED=false',
          ],
          [
            { industrialOrdersEnabled: true, rdSpecificationsEnabled: false },
            'RD_SPECIFICATIONS_ENABLED=false',
          ],
        ]
        for (const [gates, label] of gateCases) {
          const ctx = context({
            units: [base.installed, base.reserve],
            specifications: base.specifications,
            gates,
          })
          const result = executePhysicalInstallationSimulation(
            {
              careerId: CAREER,
              teamId: TEAM,
              seasonYear: SEASON,
              family: 'floor',
              targetCockpit: 1,
              newUnitId: 'cc_v2',
              currentUnitId: 'cc_v1',
              idempotencyKey: key('cc_v2', 'cc_v1', 1),
            },
            ctx,
          )
          expect(!result.ok && result.code === 'FEATURE_DISABLED', `${label} ⇒ FEATURE_DISABLED`)
          expect(
            result.unitsAfter?.map((u) => u.is_installed).join(',') === 'true,false',
            `${label}: nenhuma mutação (V1 instalada, V2 no banco)`,
          )
        }
        return { message: 'Gates desativados ⇒ FEATURE_DISABLED sem qualquer mutação.' }
      },
    ),
  )

  // F1A-17 — substituições legítimas sucessivas V1→V2→V1→V2.
  out.push(
    scenario(
      'F1A-17',
      'Sucessões legítimas V1→V2→V1→V2 com chaves independentes',
      'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      false,
      () => {
        // Estado vivo que evolui a cada operação (como o banco faria).
        let v1 = unit({
          id: 'cc_v1',
          physical_serial: 'SER-F1A-V1',
          specification_id: SPEC_V1,
          specification_version: 1,
          condition_pct: 60,
          status: 'ACTIVE_INSTALLED',
          is_installed: true,
          car_index: 1,
          mileage_km: 480,
        })
        let v2 = unit({
          id: 'cc_v2',
          physical_serial: 'SER-F1A-V2',
          specification_id: SPEC_V2,
          specification_version: 2,
          condition_pct: 100,
          status: 'AVAILABLE_BENCH',
          is_installed: false,
          car_index: 0,
          mileage_km: 0,
        })
        const specs = [spec({ id: SPEC_V1 }), spec({ id: SPEC_V2 })]
        const doSwap = (
          newU: string,
          prevU: string,
          seq: number,
          ctx: PhysicalInstallationContext,
        ) =>
          executePhysicalInstallationSimulation(
            {
              careerId: CAREER,
              teamId: TEAM,
              seasonYear: SEASON,
              family: 'floor',
              targetCockpit: 1,
              newUnitId: newU,
              currentUnitId: prevU,
              idempotencyKey: key(newU, prevU, seq),
            },
            ctx,
          )
        // Op 1: V1→V2
        let ctx = context({ units: [v1, v2], specifications: specs })
        let r = doSwap('cc_v2', 'cc_v1', 1, ctx)
        expect(r.ok, 'op 1 (V1→V2) deveria autorizar')
        let units = r.unitsAfter!
        // Op 2: V2→V1
        ctx = context({ units, specifications: specs })
        r = doSwap('cc_v1', 'cc_v2', 2, ctx)
        expect(r.ok, 'op 2 (V2→V1) deveria autorizar')
        units = r.unitsAfter!
        // Op 3: V1→V2
        ctx = context({ units, specifications: specs })
        r = doSwap('cc_v2', 'cc_v1', 3, ctx)
        expect(r.ok, 'op 3 (V1→V2) deveria autorizar')
        units = r.unitsAfter!
        // Op 4: V2→V1 — espera-se V1 instalada ao final
        ctx = context({ units, specifications: specs })
        r = doSwap('cc_v1', 'cc_v2', 4, ctx)
        expect(r.ok, 'op 4 (V2→V1) deveria autorizar')
        units = r.unitsAfter!
        const finalInstalled = units.find((u) => u.id === 'cc_v1')
        const finalBench = units.find((u) => u.id === 'cc_v2')
        expect(
          finalInstalled?.is_installed === true && finalInstalled.car_index === 1,
          'V1 instalada no cockpit 1 ao final da sucessão',
        )
        expect(
          finalBench?.is_installed === false && finalBench.car_index === 1,
          'V2 no estoque com car_index preservado',
        )
        // As 4 chaves são distintas (cada operação é independente).
        const keys = [1, 2, 3, 4].map((s) =>
          key(s % 2 === 0 ? 'cc_v1' : 'cc_v2', s % 2 === 0 ? 'cc_v2' : 'cc_v1', s),
        )
        expect(new Set(keys).size === 4, 'cada operação tem chave de idempotência própria')
        return {
          message:
            'V1→V2→V1→V2 aceitas como 4 operações independentes, chaves distintas, car_index preservado.',
        }
      },
    ),
  )

  // F1A-18 — exclusão integral das unidades de potência.
  out.push(
    scenario(
      'F1A-18',
      'Exclusão integral das unidades de potência (engine)',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        for (const family of POWER_UNIT_FAMILIES) {
          const decision = planPhysicalInstallation(
            {
              careerId: CAREER,
              teamId: TEAM,
              seasonYear: SEASON,
              family,
              targetCockpit: 1,
              newUnitId: 'cc_v2',
              currentUnitId: 'cc_v1',
              idempotencyKey: key('cc_v2', 'cc_v1', 1),
            },
            context({ units: [base.installed, base.reserve], specifications: base.specifications }),
          )
          expect(!decision.authorized, `família ${family} deveria ser rejeitada`)
          expect(
            decision.rejectionCode === 'POWER_UNIT_FAMILY',
            `código POWER_UNIT_FAMILY para ${family}`,
          )
        }
        expect(
          !(PHYSICAL_INSTALLATION_FAMILIES as readonly string[]).includes('engine'),
          'engine NÃO está entre as famílias da F1A',
        )
        return { message: 'Unidades de potência integralmente excluídas da operação V2.' }
      },
    ),
  )

  // F1A-19 — conflito instalação × autorização de revisão.
  out.push(
    scenario(
      'F1A-19',
      'Conflito instalação × autorização de revisão da mesma unidade',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        const decision = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v1',
            idempotencyKey: key('cc_v2', 'cc_v1', 1),
          },
          context({
            units: [base.installed, base.reserve],
            specifications: base.specifications,
            activeRevisionUnitIds: ['cc_v2'],
          }),
        )
        expect(!decision.authorized, 'unidade com revisão ativa deveria ser rejeitada')
        expect(decision.rejectionCode === 'REVISION_CONFLICT', 'código REVISION_CONFLICT')
        return { message: 'Instalação e revisão são mutuamente exclusivas (F1A-19).' }
      },
    ),
  )

  // F1A-20 — rejeição de solicitação baseada em unidade instalada desatualizada.
  out.push(
    scenario(
      'F1A-20',
      'Rejeição de expectativa desatualizada da unidade instalada',
      'UNITÁRIO',
      false,
      () => {
        const base = standardScenario()
        // (a) cliente acha que não há nada instalado, mas há (V1 no cockpit).
        let d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: null,
            idempotencyKey: key('cc_v2', null, 1),
          },
          context({ units: [base.installed, base.reserve], specifications: base.specifications }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'STALE_EXPECTATION',
          'expectativa vazia sobre cockpit ocupado deveria rejeitar',
        )
        // (b) cliente acha que a V2 está instalada, mas é a V1.
        d = planPhysicalInstallation(
          {
            careerId: CAREER,
            teamId: TEAM,
            seasonYear: SEASON,
            family: 'floor',
            targetCockpit: 1,
            newUnitId: 'cc_v2',
            currentUnitId: 'cc_v2',
            idempotencyKey: key('cc_v2', 'cc_v2', 1),
          },
          context({ units: [base.installed, base.reserve], specifications: base.specifications }),
        )
        expect(
          !d.authorized && d.rejectionCode === 'STALE_EXPECTATION',
          'expectativa divergente deveria rejeitar',
        )
        return {
          message: 'Expectativas desatualizadas sobre o cockpit rejeitadas (STALE_EXPECTATION).',
        }
      },
    ),
  )

  return out
}

/** Executor da suíte (mesma assinatura dos runners industriais canônicos). */
export async function executePhysicalInstallationF1ATestSuite(): Promise<F1ATestSuiteReport> {
  return buildF1ASuiteReport()
}

export function buildF1ASuiteReport(): F1ATestSuiteReport {
  const scenarios = buildF1AScenarios()
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'F1A-R1 — Instalação Física Transacional por Cockpit (F1A-01..20)',
    version: SUITE_VERSION,
    timestamp: new Date().toISOString(),
    totalChecks: scenarios.length,
    checksPassed,
    passed: checksPassed === scenarios.length,
    scenarios,
  }
}
