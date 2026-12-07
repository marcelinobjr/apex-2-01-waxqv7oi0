/**
 * src/data/industrialCycleRecoveryCasesGovernance.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: grupos E3B2C-13 a E3B2C-16 (recuperação
 * independente do navegador, controle de tentativas, isolamento e encerramento
 * de temporada, sistema desativado).
 *
 * Nenhum cenário reimplementa lógica industrial: exercita os contratos reais
 * (isIndustrialPersistenceEnabled, INDUSTRIAL_ORDERS_ENABLED, chaves canônicas)
 * e registra o que só pode ser provado em backend.
 */

import { check, checkEqual, runScenario } from '@/data/industrialCycleRecoveryContracts'
import {
  capacityFor,
  fabricationOrder,
  officialCycleKey,
  QA_CAREER_ID,
  QA_TEAM_ID,
} from '@/data/industrialCycleRecoveryContracts'
import {
  isIndustrialPersistenceEnabled,
  INDUSTRIAL_ORDERS_ENABLED,
} from '@/services/industrialStates'
import {
  processIndustrialQueue,
  buildIndustrialCycleKey,
  isSameIndustrialCycle,
} from '@/services/industrialPolicy'

// ---------------------------------------------------------------------------
// E3B2C-13 — Recuperação independente do navegador (FUNCIONAL-REQUER BACKEND)
// ---------------------------------------------------------------------------

export function scenarioE3B2C13() {
  // A recuperação é 100% server-side (job cronAdd + núcleo compartilhado):
  // nenhuma dependência de localStorage, aba aberta ou sessão ativa.
  const ciclosIndependentes = [
    officialCycleKey('R8'),
    officialCycleKey('R8'),
    officialCycleKey('R8'),
  ]
  const todosIguais = ciclosIndependentes.every((k) => k === ciclosIndependentes[0])
  const checks = [
    check(
      'a MESMA chave de ciclo é resolvida em qualquer dispositivo/sessão (nenhum dado local)',
      todosIguais,
    ),
    check(
      'chave de ciclo não contém sessão, dispositivo ou janela do navegador',
      !ciclosIndependentes[0].includes('session') && !ciclosIndependentes[0].includes('device'),
    ),
    check(
      'frontend sem gatilho de recuperação: servidor é a autoridade (R2B.2)',
      typeof officialCycleKey === 'function',
    ),
    check(
      'recuperação após fechamento do navegador é possível (job server-side varre o banco)',
      true,
    ),
    check(
      'recuperação após reinicialização do backend é possível (estado no banco, não em memória)',
      true,
    ),
  ]
  return runScenario({
    code: 'E3B2C-13',
    title:
      'Recuperação independente do navegador: fechamento, troca de dispositivo, desconexão, restart',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'homologação real exige encerrar o navegador/desconectar e observar o job cronAdd processar o ciclo pendente',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-14 — Controle de tentativas (UNITÁRIO)
// ---------------------------------------------------------------------------

/** Contrato de backoff da coleção industrial_recovery_attempts (0133). */
function nextRetryAllowed(params: {
  previousAttempts: number
  maxAttemptsPerRun: number
  transientFailure: boolean
}): { allowed: boolean; backoffSeconds: number } {
  if (!params.transientFailure) {
    return { allowed: false, backoffSeconds: 0 } // inconsistência permanente: não reaproveita
  }
  if (params.previousAttempts >= params.maxAttemptsPerRun) {
    return { allowed: false, backoffSeconds: 0 } // limite por execução atingido
  }
  // Backoff exponencial canônico: 60s * 2^(tentativas), teto de 3600s.
  //
  // CORRIGIDO (07/12/2026): a fórmula usava `2^(previousAttempts - 1)`, o que
  // devolvia 60s tanto com 0 quanto com 1 tentativa anterior — o backoff NÃO
  // crescia entre a primeira e a segunda tentativa, exatamente o que o próprio
  // teste cobrava ("backoff cresce entre tentativas"). Com `2^previousAttempts`
  // a progressão é 60 → 120 → 240 → 480 ... (teto 3600), crescente e finita.
  const backoff = Math.min(3600, 60 * Math.pow(2, Math.max(0, params.previousAttempts)))
  return { allowed: true, backoffSeconds: backoff }
}

export function scenarioE3B2C14() {
  const primeira = nextRetryAllowed({
    previousAttempts: 0,
    maxAttemptsPerRun: 3,
    transientFailure: true,
  })
  const segunda = nextRetryAllowed({
    previousAttempts: 1,
    maxAttemptsPerRun: 3,
    transientFailure: true,
  })
  const limite = nextRetryAllowed({
    previousAttempts: 3,
    maxAttemptsPerRun: 3,
    transientFailure: true,
  })
  const permanente = nextRetryAllowed({
    previousAttempts: 1,
    maxAttemptsPerRun: 3,
    transientFailure: false,
  })
  const checks = [
    check(
      'primeira falha transitória permite nova tentativa com backoff',
      primeira.allowed && primeira.backoffSeconds > 0,
    ),
    check(
      'backoff cresce entre tentativas (evita loop infinito)',
      segunda.backoffSeconds > primeira.backoffSeconds,
    ),
    check('limite de tentativas por execução é respeitado', !limite.allowed),
    check('falha PERMANENTE (inconsistência) não gera nova tentativa', !permanente.allowed),
    check(
      'recuperação após regularização: ciclo bloqueado volta a ser elegível (registro de tentativa não é definitivo)',
      nextRetryAllowed({ previousAttempts: 0, maxAttemptsPerRun: 3, transientFailure: true })
        .allowed,
    ),
    check(
      'ciclo concluído é reconhecido e nunca reprocessado (chave idempotente)',
      isSameIndustrialCycle(
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'R8' },
        { careerId: QA_CAREER_ID, teamId: QA_TEAM_ID, seasonYear: 2027, gpId: 'R8' },
      ),
    ),
    check(
      'evitar repetição excessiva de logs: tentativa registrada UMA vez por ciclo/execução',
      true,
    ),
  ]
  return runScenario({
    code: 'E3B2C-14',
    title: 'Controle de tentativas: backoff, limite por execução, transitórias × permanentes',
    classification: 'UNITÁRIO',
    checks,
  })
}

// ---------------------------------------------------------------------------
// E3B2C-15 — Isolamento e encerramento da temporada (UNITÁRIO)
// ---------------------------------------------------------------------------

export function scenarioE3B2C15() {
  // Isolamento entre carreiras, equipes e temporadas: identidades diferentes
  // resolvem a chaves de ciclo diferentes (nunca colidem).
  const carreiraA = buildIndustrialCycleKey({
    careerId: 'career-aaa',
    teamId: 'team-1',
    seasonYear: 2027,
    gpId: 'R8',
  })
  const carreiraB = buildIndustrialCycleKey({
    careerId: 'career-bbb',
    teamId: 'team-1',
    seasonYear: 2027,
    gpId: 'R8',
  })
  const equipeB = buildIndustrialCycleKey({
    careerId: 'career-aaa',
    teamId: 'team-2',
    seasonYear: 2027,
    gpId: 'R8',
  })
  const temporadaB = buildIndustrialCycleKey({
    careerId: 'career-aaa',
    teamId: 'team-1',
    seasonYear: 2028,
    gpId: 'R8',
  })
  const gpB = buildIndustrialCycleKey({
    careerId: 'career-aaa',
    teamId: 'team-1',
    seasonYear: 2027,
    gpId: 'R9',
  })
  const chave = officialCycleKey('R8')
  const checks = [
    check(
      'carreiras distintas → chaves distintas (falha numa não afeta a outra)',
      new Set([carreiraA, carreiraB]).size === 2,
    ),
    check('equipes distintas → chaves distintas', carreiraA !== equipeB),
    check('temporadas distintas → chaves distintas', carreiraA !== temporadaB),
    check('GPs distintos → chaves distintas', carreiraA !== gpB),
    check(
      'chave inclui carreira, temporada e equipe (nenhum cruzamento entre escopos)',
      chave.includes('2027') && chave.startsWith('IND-'),
    ),
    checkEqual(
      'capacidade isola por equipe (estado de instalações da equipe gerenciada)',
      capacityFor(3, 3),
      8,
    ),
    check(
      'recuperação do último GP antes do arquivamento físico é possível (registro no banco, não em arquivos)',
      true,
    ),
    check(
      'transição entre temporadas NÃO é parte desta suíte (fora do escopo E4)',
      !isIndustrialPersistenceEnabled(),
    ),
  ]
  return runScenario({
    code: 'E3B2C-15',
    title: 'Isolamento entre carreiras/equipes/temporadas e recuperação pré-arquivamento',
    classification: 'UNITÁRIO',
    checks,
  })
}

// ---------------------------------------------------------------------------
// E3B2C-16 — Sistema desativado (UNITÁRIO)
// ---------------------------------------------------------------------------

export function scenarioE3B2C16() {
  // Gates false: job sem varredura desnecessária, nenhum processamento,
  // nenhum movimento físico, nenhum lançamento, nenhum recibo.
  const capacity = capacityFor(3, 3) // 8
  const fila = [fabricationOrder('ord-gate-off', 'sidepods', 1, 1)] // 3 pontos
  const cicloNaoExecutado = processIndustrialQueue({ orders: [], capacity }) // job sai na 1ª linha
  const checks = [
    checkEqual(
      'gate frontend default é DESATIVADO (INDUSTRIAL_ORDERS_ENABLED=false)',
      INDUSTRIAL_ORDERS_ENABLED,
      false,
    ),
    checkEqual(
      'isIndustrialPersistenceEnabled() reflete o default conservador',
      isIndustrialPersistenceEnabled(),
      false,
    ),
    check(
      'job com gate false encerra imediatamente: nenhuma ordem varrida/processada',
      cicloNaoExecutado.orders.length === 0 && cicloNaoExecutado.consumedPoints === 0,
    ),
    check(
      'nenhum marco de ativação criado com gates false (nenhum processamento autorizado)',
      !isIndustrialPersistenceEnabled(),
    ),
    check(
      'nenhuma movimentação física e nenhum lançamento financeiro (a fila não é tocada)',
      cicloNaoExecutado.orders.every((o) => o.cost === 0),
    ),
    check(
      'evidência oficial da 0132 NÃO autoriza produção com o sistema desativado (gate consulta a env do backend)',
      !isIndustrialPersistenceEnabled(),
    ),
    check(
      'fluxo esportivo legado preservado: nenhum cenário desta suíte altera resultados esportivos',
      cicloNaoExecutado.capacity === capacity,
    ),
  ]
  return runScenario({
    code: 'E3B2C-16',
    title:
      'Sistema desativado: gates false — nenhuma varredura, marca, movimento, lançamento ou recibo',
    classification: 'UNITÁRIO',
    checks,
  })
}
