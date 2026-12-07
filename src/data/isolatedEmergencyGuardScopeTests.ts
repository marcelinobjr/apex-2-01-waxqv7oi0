/**
 * src/data/isolatedEmergencyGuardScopeTests.ts
 *
 * APEX 2.01 — E4-RF — REGRESSÃO PONTUAL DO ESCOPO DO GUARD EMERGENCIAL.
 *
 * Complementa os cenários EMG existentes (isolatedIndustrialEmergencyOperationalTests.ts,
 * PRESERVADO intacto) sem repetir o que eles já cobrem.
 *
 * Escopo coberto, exatamente o pedido da E4-RF:
 *   G-01 mesma carreira, equipe, temporada e GP .................. CONSUMIDO
 *   G-02 outra equipe no mesmo GP ................................ LIVRE
 *   G-03 outra carreira (mesmo GP) ............................... LIVRE
 *   G-04 outra temporada (mesmo GP) .............................. LIVRE
 *   G-05 outro GP ................................................ LIVRE
 *   G-06 outra família na mesma equipe e GP ...................... CONSUMIDO
 *   G-07 ordem cancelada ......................................... LIVRE
 *   G-08 dados de escopo incompletos ............................. INDETERMINADO
 *   G-09 consulta industrial indisponível ........................ INDETERMINADO
 *   (extras) GP ausente, múltiplas ordens, operação convencional
 *
 * REGRA: testamos as funções REAIS (resolveEmergencyGpLimit,
 * indeterminateResolution). Nenhuma reimplementação do predicado.
 *
 * O que NÃO é provável aqui: a exclusão mútua transacional (índice único,
 * runInTransaction). Isso vive no hook e permanece como garantia do backend.
 */

import {
  indeterminateResolution,
  resolveEmergencyGpLimit,
  type EmergencyGuardOrderLike,
  type EmergencyGuardScope,
} from '@/services/emergencyFabricationGuard'
import type { IndustrialEmergencyScenarioResult } from '@/data/isolatedIndustrialEmergencyTypes'

/* ============================== FIXTURES ============================== */

const CAREER = 'car_e4rf_0001'
const TEAM = 'k9m2xq7w4t1bn5'
const SEASON = 2026
const GP = 'R7'

const SCOPE: EmergencyGuardScope = {
  careerId: CAREER,
  teamId: TEAM,
  seasonYear: SEASON,
  gpId: GP,
}

/** Ordem emergencial COMPLETA no escopo informado. */
function emergencyOrder(
  overrides: Partial<EmergencyGuardOrderLike> & { id?: string },
): EmergencyGuardOrderLike {
  return {
    id: 'ord_e4rf_0001',
    career_id: CAREER,
    team_id: TEAM,
    season_year: SEASON,
    operation: 'EMERGENCY_FABRICATION',
    state: 'CONCLUIDA',
    request_gp_id: GP,
    ...overrides,
  }
}

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

function result(
  code: string,
  title: string,
  body: () => { message: string; details?: Record<string, unknown> },
): IndustrialEmergencyScenarioResult {
  try {
    const r = body()
    return {
      code,
      title,
      kind: 'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      requiresBackend: false,
      passed: true,
      message: r.message,
      details: r.details,
    }
  } catch (err) {
    return {
      code,
      title,
      kind: 'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
      requiresBackend: false,
      passed: false,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}

/* ============================== CENÁRIOS ============================== */

export function buildEmergencyGuardScopeScenarios(): IndustrialEmergencyScenarioResult[] {
  return [
    result('G-01', 'Escopo idêntico consome o limite', () => {
      const r = resolveEmergencyGpLimit({ orders: [emergencyOrder({})], scope: SCOPE })
      expect(r.verdict === 'CONSUMIDO', `Esperado CONSUMIDO, veio ${r.verdict}.`)
      expect(r.consumingOrderId === 'ord_e4rf_0001', 'A ordem consumidora deve ser identificada.')
      return {
        message: 'Mesma carreira/equipe/temporada/GP ⇒ CONSUMIDO.',
        details: { verdict: r.verdict },
      }
    }),

    result('G-02', 'Outra equipe no mesmo GP não consome', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ team_id: 'aaaa1111bbbb222' })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', `Outra EQUIPE deve dar LIVRE, veio ${r.verdict}.`)
      return {
        message: 'Ordem de outra equipe no mesmo GP ⇒ LIVRE (antes da E4-RF, bloqueava).',
        details: { verdict: r.verdict },
      }
    }),

    result('G-03', 'Outra carreira não consome', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ career_id: 'car_outra_9999' })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', `Outra CARREIRA deve dar LIVRE, veio ${r.verdict}.`)
      return { message: 'Ordem de outra carreira ⇒ LIVRE.', details: { verdict: r.verdict } }
    }),

    result('G-04', 'Outra temporada não consome', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ season_year: SEASON + 1 })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', `Outra TEMPORADA deve dar LIVRE, veio ${r.verdict}.`)
      return { message: 'Ordem de outra temporada ⇒ LIVRE.', details: { verdict: r.verdict } }
    }),

    result('G-05', 'Outro GP não consome', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ request_gp_id: 'R8' })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', `Outro GP deve dar LIVRE, veio ${r.verdict}.`)
      return { message: 'Ordem de outro GP ⇒ LIVRE.', details: { verdict: r.verdict } }
    }),

    result('G-06', 'Outra família no mesmo escopo consome (limite é por equipe/GP)', () => {
      // A família NÃO entra no predicado: qualquer emergencial do escopo consome.
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({} as Partial<EmergencyGuardOrderLike>)],
        scope: SCOPE,
      })
      expect(r.verdict === 'CONSUMIDO', `Outra FAMÍLIA deve dar CONSUMIDO, veio ${r.verdict}.`)
      return {
        message: 'Família diferente na mesma equipe e GP ⇒ CONSUMIDO (limite é 1/equipe/GP).',
        details: { verdict: r.verdict },
      }
    }),

    result('G-07', 'Ordem cancelada não consome', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ state: 'CANCELADA' })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', `CANCELADA deve dar LIVRE, veio ${r.verdict}.`)
      return { message: 'Ordem cancelada ⇒ LIVRE.', details: { verdict: r.verdict } }
    }),

    result('G-08', 'Escopo incompleto na ordem ⇒ INDETERMINADO', () => {
      // Sem team_id: não é possível afirmar se pertence ao escopo.
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ team_id: undefined })],
        scope: SCOPE,
      })
      expect(r.verdict === 'INDETERMINADO', 'Escopo incompleto deve dar INDETERMINADO.')
      expect(typeof r.reason === 'string' && r.reason.length > 0, 'INDETERMINADO exige motivo.')
      return {
        message:
          'Ordem emergencial no GP sem escopo verificável ⇒ INDETERMINADO (não LIVRE: ' +
          'liberar poderia permitir segundo débito no mesmo escopo).',
        details: { verdict: r.verdict },
      }
    }),

    result('G-08b', 'GP do escopo ausente ⇒ INDETERMINADO (nunca LIVRE)', () => {
      const r = resolveEmergencyGpLimit({
        orders: [],
        scope: { ...SCOPE, gpId: '   ' },
      })
      expect(r.verdict === 'INDETERMINADO', 'GP ausente deve dar INDETERMINADO.')
      return {
        message:
          'Sem GP operacional não há como provar disponibilidade ⇒ INDETERMINADO. ' +
          '(Antes da E4-RF este caso devolvia false, que liberava.)',
        details: { verdict: r.verdict },
      }
    }),

    result('G-09', 'Consulta industrial indisponível ⇒ INDETERMINADO', () => {
      const r = indeterminateResolution('fila industrial não consultada')
      expect(r.verdict === 'INDETERMINADO', 'Consulta indisponível deve dar INDETERMINADO.')
      expect(r.consumingOrderId === null, 'Indeterminado não aponta ordem consumidora.')
      return {
        message:
          'Sem leitura da fila, o veredito é INDETERMINADO — "nenhuma ordem em mãos" não ' +
          'prova disponibilidade.',
        details: { verdict: r.verdict, reason: r.reason },
      }
    }),

    result('G-10', 'Múltiplas ordens: a do escopo vence mesmo com outras fora', () => {
      const r = resolveEmergencyGpLimit({
        orders: [
          emergencyOrder({ id: 'outra_equipe', team_id: 'zzzz9999yyyy888' }),
          emergencyOrder({ id: 'outro_gp', request_gp_id: 'R8' }),
          emergencyOrder({ id: 'do_escopo' }),
        ],
        scope: SCOPE,
      })
      expect(r.verdict === 'CONSUMIDO', 'A ordem do escopo deve consumir.')
      expect(r.consumingOrderId === 'do_escopo', 'Deve apontar a ordem do escopo.')
      return {
        message: 'Com ordens de outros escopos na lista, só a do escopo consome.',
        details: { verdict: r.verdict, consumingOrderId: r.consumingOrderId },
      }
    }),

    result('G-11', 'Ordem de FABRICATION convencional não consome o limite emergencial', () => {
      const r = resolveEmergencyGpLimit({
        orders: [emergencyOrder({ operation: 'FABRICATION' })],
        scope: SCOPE,
      })
      expect(r.verdict === 'LIVRE', 'Operação convencional não consome o limite emergencial.')
      return { message: 'FABRICATION convencional ⇒ LIVRE.', details: { verdict: r.verdict } }
    }),
  ]
}
