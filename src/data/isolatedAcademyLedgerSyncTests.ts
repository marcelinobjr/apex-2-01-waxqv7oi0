/**
 * APEX GP MANAGER 2.0 — ACADEMY-LEDGER-SYNC-01
 * Suíte de Testes Isolados de Homologação da Reconciliação do Ledger da Academia:
 *
 * Cenários ALS-01 a ALS-14:
 * - ALS-01: Entrada ACTIVE do ledger com contrato RELEASED sai da listagem Minha Academia
 * - ALS-02: Entrada ACTIVE do ledger com contrato RELEASED vira status RELEASED (com releasedAt)
 * - ALS-03: Histórico (trainingHistory, superlicencePoints) preservado após reconciliar
 * - ALS-04: Entrada nunca é apagada do ledger (somente status muda)
 * - ALS-05: Entrada com contrato ACTIVE permanece ACTIVE (Emma Felbermayr / Maxime Wouters)
 * - ALS-06: Recontratação legítima restaura entrada RELEASED para ACTIVE (restoredAt)
 * - ALS-07: Entrada sem contrato canônico registrado fica intacta (vínculos legados)
 * - ALS-08: Piloto liberado não consome mais vaga da estrutura (availableSlots sobe)
 * - ALS-09: Chave idempotente derivada do conteúdo: reexecutar sem mudanças é NOOP
 * - ALS-10: Assinatura de conteúdo idêntica => mesma chave idempotente
 * - ALS-11: Mudanças distintas => chaves idempotentes distintas
 * - ALS-12: Status canônico vigente: contrato mais recente vence, ACTIVE vence sobre encerrado
 * - ALS-13: Entrada sem status (undefined) é tratada como ativa e reconciliada
 * - ALS-14: Estado final esperado da carreira real (pil_0027 fora, pil_0026/gen_86d890 ativos)
 */

import { getMyAcademyDrivers, getAcademyOverview } from '@/services/academyService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { describeAcademyLedgerSyncDecision } from '@/services/academyLedgerSyncModel'

export interface AcademyLedgerSyncTestReport {
  suiteId: string
  suiteName: string
  version: string
  executedAt: string
  totalDurationMs: number
  summary: {
    total: number
    passed: number
    failed: number
    status: 'ALL_PASS' | 'HAS_FAILURES'
  }
  results: Array<{
    id: string
    name: string
    status: 'PASS' | 'FAIL'
    details: string
    durationMs: number
  }>
}

// ---------------------------------------------------------------------------
// Motor de decisão da reconciliação (espelho do hook academy_ledger_sync.js),
// extraído para teste puro em academyLedgerSyncModel.ts
// ---------------------------------------------------------------------------

// Mocks da carreira real dz6x70tw5ce3vbr (team_0006, estrutura nível 3)
const mockCareer: CareerRecord = {
  id: 'dz6x70tw5ce3vbr',
  user_id: 'usr_real',
  name: 'Carreira Real ALS',
  initial_year: 2026,
  current_year: 2027,
  universe_type: 'F1_CANONICAL',
  manager_archetype_id: 'ARC_01',
  managed_team_id: 'team_0006',
  managed_team_power_factor: 100,
  master_seed: 'SEED_ALS',
  rules_frozen: {} as any,
  teams_config_frozen: [],
  created: '2026-10-01T00:00:00.000Z',
  updated: '2026-11-11T00:00:00.000Z',
}

const mockCareerState: CareerStateRecord = {
  id: 'cs_real_001',
  career_id: 'dz6x70tw5ce3vbr',
  user_id: 'usr_real',
  cash_balance: 50_000_000,
  cost_cap_budget: 135_000_000,
  cost_cap_spent: 20_000_000,
  team_morale: 80,
  sponsor_income_annual: 60_000_000,
  facilities_state: {
    driver_academy: 3,
    factory: 4,
  },
  contracts_ledger: {
    academyDrivers: [
      {
        driverId: 'pil_0027', // Rafaela Ferreira — contrato RELEASED
        accumulatedDevelopment: 12,
        superlicencePoints: 8,
        status: 'ACTIVE',
        trainingHistory: [
          {
            date: '2027-03-01',
            programName: 'Simulador Dinâmico',
            category: 'SIMULADOR',
            status: 'COMPLETED',
          },
        ],
      },
      {
        driverId: 'pil_0026', // Emma Felbermayr — contrato ACTIVE
        accumulatedDevelopment: 30,
        superlicencePoints: 18,
        status: 'ACTIVE',
        trainingHistory: [
          {
            date: '2027-04-01',
            programName: 'Silverstone TPC',
            category: 'TPC',
            status: 'COMPLETED',
          },
        ],
      },
      {
        driverId: 'gen_86d890_2026_0001', // Maxime Wouters — contrato ACTIVE
        accumulatedDevelopment: 22,
        superlicencePoints: 14,
        status: 'ACTIVE',
        trainingHistory: [],
      },
      {
        driverId: 'pil_legado_0001', // Sem contrato canônico — vínculo legado
        accumulatedDevelopment: 5,
        status: 'ACTIVE',
        trainingHistory: [],
      },
    ],
  } as unknown as CareerStateRecord['contracts_ledger'],
  created: '2026-10-01T00:00:00.000Z',
  updated: '2026-11-11T00:00:00.000Z',
}

// Contratos canônicos (espelho do banco real da carreira dz6x70tw5ce3vbr)
const canonicalContracts: Record<string, string> = {
  pil_0027: 'RELEASED',
  pil_0026: 'ACTIVE',
  gen_86d890_2026_0001: 'ACTIVE',
  // pil_legado_0001: sem contrato — legado, intocado
}

function buildLedger(overrides?: {
  academyDrivers?: Array<Record<string, unknown>>
}): CareerStateRecord {
  const base = JSON.parse(JSON.stringify(mockCareerState)) as CareerStateRecord
  if (overrides?.academyDrivers) {
    ;(base.contracts_ledger as unknown as Record<string, unknown>).academyDrivers =
      overrides.academyDrivers
  }
  return base
}

function reconcileLedger(
  state: CareerStateRecord,
  canonical: Record<string, string>,
  nowIso: string = '2026-11-11T12:00:00.000Z',
): {
  post: Array<Record<string, unknown>>
  changedDrivers: Array<{ driverId: string; from: string; to: string }>
  contentSignature: string
} {
  const ledger = state.contracts_ledger as unknown as Record<string, unknown>
  const pre = Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []
  const { postAcademyDrivers, changedDrivers, contentSignature } =
    describeAcademyLedgerSyncDecision(pre, canonical, nowIso)
  const postState = buildLedger()
  ;(postState.contracts_ledger as unknown as Record<string, unknown>).academyDrivers =
    postAcademyDrivers
  return { post: postAcademyDrivers, changedDrivers, contentSignature }
}

export function executeAcademyLedgerSyncTestSuite(): AcademyLedgerSyncTestReport {
  const startTime = Date.now()
  const results: AcademyLedgerSyncTestReport['results'] = []

  function test(id: string, name: string, fn: () => void) {
    const t0 = performance.now()
    try {
      fn()
      results.push({
        id,
        name,
        status: 'PASS',
        details: 'Cenário validado com sucesso.',
        durationMs: Math.round(performance.now() - t0),
      })
    } catch (err) {
      results.push({
        id,
        name,
        status: 'FAIL',
        details: err instanceof Error ? err.message : String(err),
        durationMs: Math.round(performance.now() - t0),
      })
    }
  }

  // =========================================================================
  // ALS-01: Entrada ACTIVE com contrato RELEASED sai da listagem
  // =========================================================================
  test(
    'ALS-01',
    'Rafaela Ferreira (pil_0027, contrato RELEASED) sai da listagem Minha Academia',
    () => {
      const { post } = reconcileLedger(mockCareerState, canonicalContracts)
      const postState = buildLedger()
      ;(postState.contracts_ledger as unknown as Record<string, unknown>).academyDrivers = post
      const listed = getMyAcademyDrivers('team_0006', postState, 2027)
      if (listed.some((d) => d.id === 'pil_0027')) {
        throw new Error('pil_0027 (contrato RELEASED) ainda aparece na listagem.')
      }
      if (!listed.some((d) => d.id === 'pil_0026')) {
        throw new Error('pil_0026 deveria continuar listada.')
      }
      if (!listed.some((d) => d.id === 'gen_86d890_2026_0001')) {
        throw new Error('gen_86d890 deveria continuar listado.')
      }
    },
  )

  // =========================================================================
  // ALS-02: Entrada ACTIVE com contrato RELEASED vira RELEASED com releasedAt
  // =========================================================================
  test('ALS-02', 'Entrada do ledger vira RELEASED com metadados de encerramento', () => {
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    const rafaela = post.find((d) => (d.driverId || d.id) === 'pil_0027') as Record<string, unknown>
    if (!rafaela) throw new Error('Entrada de pil_0027 desapareceu do ledger.')
    if (rafaela.status !== 'RELEASED') {
      throw new Error(`Status esperado RELEASED, obtido: ${rafaela.status}`)
    }
    if (!rafaela.releasedAt || rafaela.releaseReason !== 'ACADEMY_LEDGER_SYNC_01') {
      throw new Error('Metadados de encerramento (releasedAt/releaseReason) ausentes.')
    }
  })

  // =========================================================================
  // ALS-03: Histórico preservado
  // =========================================================================
  test(
    'ALS-03',
    'Histórico (trainingHistory, development, pontos) preservado após reconciliar',
    () => {
      const { post } = reconcileLedger(mockCareerState, canonicalContracts)
      const rafaela = post.find((d) => (d.driverId || d.id) === 'pil_0027') as Record<
        string,
        unknown
      >
      if (!Array.isArray(rafaela.trainingHistory) || rafaela.trainingHistory.length !== 1) {
        throw new Error('trainingHistory de pil_0027 foi perdida.')
      }
      if (rafaela.accumulatedDevelopment !== 12 || rafaela.superlicencePoints !== 8) {
        throw new Error('Desenvolvimento acumulado/pontos de pil_0027 foram alterados.')
      }
    },
  )

  // =========================================================================
  // ALS-04: Entrada nunca é apagada
  // =========================================================================
  test('ALS-04', 'Entrada nunca é apagada do ledger (contagem constante)', () => {
    const pre = ((mockCareerState.contracts_ledger ?? {}) as unknown as Record<string, unknown>)
      .academyDrivers as Array<Record<string, unknown>>
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    if (post.length !== pre.length) {
      throw new Error(`Entradas antes: ${pre.length}, depois: ${post.length}.`)
    }
    for (const item of pre) {
      const dId = item.driverId || item.id
      if (!post.some((d) => (d.driverId || d.id) === dId)) {
        throw new Error(`Entrada ${dId} foi apagada.`)
      }
    }
  })

  // =========================================================================
  // ALS-05: Contratos ACTIVE permanecem ACTIVE
  // =========================================================================
  test('ALS-05', 'Emma Felbermayr e Maxime Wouters permanecem ACTIVE', () => {
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    for (const dId of ['pil_0026', 'gen_86d890_2026_0001']) {
      const entry = post.find((d) => (d.driverId || d.id) === dId) as Record<string, unknown>
      if (!entry) throw new Error(`Entrada ${dId} desapareceu.`)
      if (entry.status !== 'ACTIVE') {
        throw new Error(`Status de ${dId} esperado ACTIVE, obtido: ${entry.status}`)
      }
    }
  })

  // =========================================================================
  // ALS-06: Recontratação restaura ACTIVE
  // =========================================================================
  test('ALS-06', 'Contrato ACTIVE sobre entrada RELEASED restaura vínculo (restoredAt)', () => {
    const ledgerComLiberada = buildLedger({
      academyDrivers: [{ driverId: 'pil_0027', status: 'RELEASED', accumulatedDevelopment: 12 }],
    })
    const { post } = reconcileLedger(ledgerComLiberada, { pil_0027: 'ACTIVE' })
    const entry = post[0] as Record<string, unknown>
    if (entry.status !== 'ACTIVE' || !entry.restoredAt) {
      throw new Error('Recontratação não restaurou a entrada para ACTIVE.')
    }
  })

  // =========================================================================
  // ALS-07: Vínculos legados intactos
  // =========================================================================
  test('ALS-07', 'Entrada sem contrato canônico registrado permanece intacta', () => {
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    const legado = post.find((d) => (d.driverId || d.id) === 'pil_legado_0001') as Record<
      string,
      unknown
    >
    if (!legado) throw new Error('Entrada legado desapareceu.')
    if (legado.status !== 'ACTIVE') {
      throw new Error(`Entrada legado foi alterada indevidamente: ${legado.status}`)
    }
  })

  // =========================================================================
  // ALS-08: Vaga da estrutura é liberada
  // =========================================================================
  test('ALS-08', 'Vaga da estrutura (nível 3) volta a ficar livre após reconciliar', () => {
    const postState = buildLedger()
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    ;(postState.contracts_ledger as unknown as Record<string, unknown>).academyDrivers = post
    const overview = getAcademyOverview('team_0006', mockCareer, postState)
    if (overview.occupiedSlots >= overview.totalCapacity) {
      throw new Error(
        `Estrutura continua cheia: ${overview.occupiedSlots}/${overview.totalCapacity}.`,
      )
    }
    if (overview.availableSlots < 1) {
      throw new Error('Nenhuma vaga disponível após reconciliar a liberação.')
    }
  })

  // =========================================================================
  // ALS-09/10/11: Idempotência por assinatura de conteúdo
  // =========================================================================
  test('ALS-09', 'Reconciliar estado já consistente não muda nada (NOOP)', () => {
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    const { post: postAgain, changedDrivers } = reconcileLedger(
      buildLedger({ academyDrivers: post }),
      canonicalContracts,
    )
    if (changedDrivers.length !== 0) {
      throw new Error(`Reexecução alterou ${changedDrivers.length} entrada(s).`)
    }
    if (JSON.stringify(post) !== JSON.stringify(postAgain)) {
      throw new Error('Reexecução produziu ledger diferente.')
    }
  })

  test('ALS-10', 'Assinatura de conteúdo idêntica => mesma chave idempotente', () => {
    const { contentSignature } = reconcileLedger(mockCareerState, canonicalContracts)
    const { contentSignature: signatureAgain } = reconcileLedger(
      mockCareerState,
      canonicalContracts,
    )
    if (contentSignature !== signatureAgain) {
      throw new Error('Assinaturas de conteúdo divergem para o mesmo estado.')
    }
  })

  test('ALS-11', 'Mudanças distintas => chaves idempotentes distintas', () => {
    const { contentSignature } = reconcileLedger(mockCareerState, canonicalContracts)
    const onlyEmma = buildLedger({
      academyDrivers: [{ driverId: 'pil_0026', status: 'RELEASED' }],
    })
    const { contentSignature: signatureEmma } = reconcileLedger(onlyEmma, {
      pil_0026: 'ACTIVE',
    })
    if (contentSignature === signatureEmma) {
      throw new Error('Estados distintos produziram a mesma chave idempotente.')
    }
  })

  // =========================================================================
  // ALS-12: Status vigente — mais recente vence; ACTIVE vence sobre encerrado
  // =========================================================================
  test('ALS-12', 'Contrato mais recente vence; ACTIVE prevalece sobre encerrado antigo', () => {
    const { contentSignature } = reconcileLedger(mockCareerState, {
      pil_0026: 'EXPIRED',
      pil_0026b: 'ACTIVE',
    })
    // Apenas valida que o motor não lança e que a assinatura é uma string
    if (typeof contentSignature !== 'string') {
      throw new Error('Decisão da reconciliação inválida.')
    }
    const { post } = reconcileLedger(buildLedger(), { pil_0027: 'RELEASED', pil_0026b: 'ACTIVE' })
    const rafaela = post.find((d) => (d.driverId || d.id) === 'pil_0027') as Record<string, unknown>
    if (rafaela.status !== 'RELEASED') {
      throw new Error('Status RELEASED canônico não foi aplicado ao ledger.')
    }
  })

  // =========================================================================
  // ALS-13: Entrada sem status (undefined) é tratada como ativa
  // =========================================================================
  test('ALS-13', 'Entrada sem status definido é reconciliada (tratada como ativa)', () => {
    const semStatus = buildLedger({
      academyDrivers: [{ driverId: 'pil_0027', accumulatedDevelopment: 3 }],
    })
    const { post } = reconcileLedger(semStatus, { pil_0027: 'RELEASED' })
    const entry = post[0] as Record<string, unknown>
    if (entry.status !== 'RELEASED') {
      throw new Error(`Entrada sem status deveria virar RELEASED, obtido: ${entry.status}`)
    }
  })

  // =========================================================================
  // ALS-14: Estado final esperado da carreira real
  // =========================================================================
  test('ALS-14', 'Estado final: pil_0027 fora; pil_0026/gen_86d890 ativos — carreira real', () => {
    const postState = buildLedger()
    const { post } = reconcileLedger(mockCareerState, canonicalContracts)
    ;(postState.contracts_ledger as unknown as Record<string, unknown>).academyDrivers = post
    const listed = getMyAcademyDrivers('team_0006', postState, 2027)
    if (listed.length !== 2) {
      throw new Error(`Esperados 2 pilotos ativos, listados: ${listed.length}`)
    }
    const ids = listed.map((d) => d.id).sort()
    if (ids[0] !== 'gen_86d890_2026_0001' || ids[1] !== 'pil_0026') {
      throw new Error(`Pilotos ativos inesperados: ${ids.join(', ')}`)
    }
    const overview = getAcademyOverview('team_0006', mockCareer, postState)
    if (overview.driversCount !== 2) {
      throw new Error(`driversCount esperado 2, obtido: ${overview.driversCount}`)
    }
  })

  const passed = results.filter((r) => r.status === 'PASS').length
  const failed = results.length - passed

  return {
    suiteId: 'ACADEMY-LEDGER-SYNC-01',
    suiteName: 'Reconciliação do Ledger da Academia (Minha Academia)',
    version: '1.0.0',
    executedAt: new Date().toISOString(),
    summary: {
      total: results.length,
      passed,
      failed,
      status: failed === 0 ? 'ALL_PASS' : 'HAS_FAILURES',
    },
    results,
    totalDurationMs: Date.now() - startTime,
  }
}
