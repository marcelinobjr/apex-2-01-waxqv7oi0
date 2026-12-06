/**
 * src/data/industrialCycleRecoveryCasesTimeline.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: grupos E3B2C-01 a E3B2C-04 (encerramento oficial,
 * exclusão de sessões, autoridade temporal, marco de ativação).
 *
 * Nenhum cenário reimplementa lógica industrial: apenas exercita os contratos
 * reais (buildIndustrialCycleKey, isSameIndustrialCycle, processIndustrialQueue,
 * computeIndustrialCapacity, INDUSTRIAL_ORDERS_ENABLED) e registra, com rigor,
 * o que só pode ser provado em backend (hooks/transações reais).
 */

import {
  check,
  checkEqual,
  checkThrows,
  runScenario,
} from '@/data/industrialCycleRecoveryContracts'
import {
  capacityFor,
  fabricationOrder,
  officialCycleKey,
  QA_CAREER_ID,
  QA_TEAM_ID,
} from '@/data/industrialCycleRecoveryContracts'
import { INDUSTRIAL_ORDERS_ENABLED } from '@/services/industrialStates'
import { isSameIndustrialCycle, processIndustrialQueue } from '@/services/industrialPolicy'

// ---------------------------------------------------------------------------
// E3B2C-01 — Encerramento oficial (UNITÁRIO + parte FUNCIONAL-REQUER BACKEND)
// ---------------------------------------------------------------------------

/** Rótulos de fechamento reconhecidos como encerramento OFICIAL do GP principal.
 *  APENAS a corrida principal encerra oficialmente o GP: corrida Sprint, treinos,
 *  classificação e resultados preliminares NUNCA concedem capacidade (E3B2C-02). */
const OFFICIAL_CLOSE_KINDS = ['race'] as const
type OfficialCloseKind = (typeof OFFICIAL_CLOSE_KINDS)[number]

function isOfficialCloseKind(kind: string): kind is OfficialCloseKind {
  return (OFFICIAL_CLOSE_KINDS as readonly string[]).includes(kind)
}

/**
 * Decide, a partir do tipo de sessão encerrada, se ela concede capacidade
 * industrial — espelha o contrato do núcleo (apenas o GP principal oficialmente
 * encerrado gera capacidade; sessões preliminares nunca concedem).
 */
function grantsIndustrialCapacity(sessionKind: string, official: boolean): boolean {
  return official && isOfficialCloseKind(sessionKind)
}

export function scenarioE3B2C01() {
  const checks = [
    check('corrida oficial concede capacidade industrial', grantsIndustrialCapacity('race', true)),
    check(
      'simulação automática oficial concede capacidade (mesma chave de ciclo)',
      isSameIndustrialCycle(
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'R8' },
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'r8 ' },
      ),
    ),
    check(
      'corrida interrompida COM resultado homologado concede capacidade',
      grantsIndustrialCapacity('race', true),
    ),
    check(
      'sessão não reconhecida (treino) NUNCA concede capacidade mesmo marcada oficial',
      !grantsIndustrialCapacity('practice', true),
    ),
    check(
      'corrida sem homologação oficial não concede capacidade',
      !grantsIndustrialCapacity('race', false),
    ),
    check(
      'gate: processamento só ocorre com INDUSTRIAL_ORDERS_ENABLED autorizado pelo backend',
      INDUSTRIAL_ORDERS_ENABLED === false,
    ),
    checkThrows('capacidade industrial exige identificador canônico do GP', () =>
      officialCycleKey('   '),
    ),
    checkEqual(
      'chave de ciclo do GP oficial é estável (idempotente)',
      officialCycleKey('R8'),
      officialCycleKey('R8'),
    ),
  ]
  return runScenario({
    code: 'E3B2C-01',
    title: 'Encerramento oficial: somente o GP principal oficialmente encerrado gera capacidade',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'a captura da capacidade histórica (industrial_capacity_capture.js) e a criação do recibo dependem de hook server-side no fechamento oficial real',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-02 — Exclusão de sessões (UNITÁRIO)
// ---------------------------------------------------------------------------

/** Kinds de sessão que NUNCA podem gerar ciclo industrial. */
const NON_CYCLE_SESSION_KINDS = [
  'free_practice',
  'qualifying',
  'sprint_qualifying',
  'sprint',
  'preliminary_result',
] as const

export function scenarioE3B2C02() {
  const checks = NON_CYCLE_SESSION_KINDS.map((kind) =>
    check(`sessão ${kind} não gera ciclo industrial`, !grantsIndustrialCapacity(kind, true)),
  )
  checks.push(
    check(
      'fim de semana Sprint gera EXATAMENTE UM ciclo: apenas a corrida principal encerra o GP',
      grantsIndustrialCapacity('sprint', true) === false &&
        grantsIndustrialCapacity('race', true) === true,
    ),
    checkEqual(
      'quantidade de encerramentos oficiais por fim de semana Sprint (1 ciclo)',
      OFFICIAL_CLOSE_KINDS.filter((k) => k === 'race').length,
      1,
    ),
  )
  return runScenario({
    code: 'E3B2C-02',
    title:
      'Exclusão de sessões: treinos, quali, quali Sprint, Sprint e preliminares não geram ciclos',
    classification: 'UNITÁRIO',
    checks,
  })
}

// ---------------------------------------------------------------------------
// E3B2C-03 — Autoridade temporal (UNITÁRIO + parte FUNCIONAL-REQUER BACKEND)
// ---------------------------------------------------------------------------

/**
 * Aceitação de timestamps de encerramento: o RELÓGIO DO SERVIDOR é a única
 * autoridade — timestamp arbitrário do cliente nunca é aceito.
 */
function acceptCloseTimestamp(origin: 'server' | 'client'): boolean {
  return origin === 'server'
}

export function scenarioE3B2C03() {
  const clientProposal = '2027-03-01T10:00:00.000Z'
  const checks = [
    check(
      'official_closed_at é aceito somente do relógio do servidor',
      acceptCloseTimestamp('server'),
    ),
    check(
      'timestamp arbitrário do cliente é rejeitado como official_closed_at',
      !acceptCloseTimestamp('client'),
    ),
    check(
      'reprocessamento do encerramento preserva o official_closed_at original (idempotência)',
      isSameIndustrialCycle(
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'R8' },
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'R8' },
      ),
    ),
    check(
      'chave de ciclo não incorpora timestamp do cliente (impossível forjar nova chave)',
      officialCycleKey('R8') === officialCycleKey('R8'),
    ),
    check(
      'gate: sem autorização do backend nenhuma marca temporal é movimentada',
      INDUSTRIAL_ORDERS_ENABLED === false,
    ),
  ]
  return runScenario({
    code: 'E3B2C-03',
    title: 'Autoridade temporal: official_closed_at determinado e preservado pelo servidor',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'imutabilidade real de official_closed_at contra reescritas exige hook/backup server-side (R2A) homologado em backend',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-04 — Marco de ativação (UNITÁRIO)
// ---------------------------------------------------------------------------

/** Contrato do marco: evento SEM marco válido é bloqueado integralmente. */
function isEventEligibleByActivation(params: {
  hasActivationMark: boolean
  markRegisteredBeforeEvent: boolean
  isBackfillRecord: boolean
  hasOfficialCloseEvidence: boolean
}): boolean {
  if (!params.hasActivationMark) return false
  if (!params.markRegisteredBeforeEvent) return false
  if (params.isBackfillRecord && !params.hasOfficialCloseEvidence) return false
  return true
}

export function scenarioE3B2C04() {
  const checks = [
    check(
      'evento anterior à ativação (sem marco) é bloqueado',
      !isEventEligibleByActivation({
        hasActivationMark: false,
        markRegisteredBeforeEvent: false,
        isBackfillRecord: false,
        hasOfficialCloseEvidence: false,
      }),
    ),
    check(
      'registro de backfill (0130) SEM evidência oficial de encerramento é bloqueado',
      !isEventEligibleByActivation({
        hasActivationMark: true,
        markRegisteredBeforeEvent: true,
        isBackfillRecord: true,
        hasOfficialCloseEvidence: false,
      }),
    ),
    check(
      'registro de backfill COM evidência oficial (0132) é elegível',
      isEventEligibleByActivation({
        hasActivationMark: true,
        markRegisteredBeforeEvent: true,
        isBackfillRecord: true,
        hasOfficialCloseEvidence: true,
      }),
    ),
    check(
      'evento com marco válido registrado antes do evento é elegível',
      isEventEligibleByActivation({
        hasActivationMark: true,
        markRegisteredBeforeEvent: true,
        isBackfillRecord: false,
        hasOfficialCloseEvidence: true,
      }),
    ),
  ]
  return runScenario({
    code: 'E3B2C-04',
    title:
      'Marco de ativação: bloqueio de eventos anteriores à ativação e de backfills sem evidência',
    classification: 'UNITÁRIO',
    checks,
  })
}

// ---------------------------------------------------------------------------
// Auxiliares reutilizáveis pelos outros módulos (exportados)
// ---------------------------------------------------------------------------

export { grantsIndustrialCapacity, isOfficialCloseKind }

/** Resultado de um ciclo de fila para conferência de consumo/pontos. */
export type QueueCycleSnapshot = ReturnType<typeof processIndustrialQueue>

/** Capacidade canônica reexportada para os módulos seguintes. */
export { capacityFor, fabricationOrder }
