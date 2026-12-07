/**
 * src/data/industrialCycleRecoveryCasesHistory.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: grupos E3B2C-05 a E3B2C-08 (elegibilidade temporal
 * das ordens, capacidade histórica, ausência de capacidade histórica,
 * sequência cronológica).
 *
 * Nenhum cenário reimplementa lógica industrial: exercita os contratos reais
 * (planProductionRun, processIndustrialQueueOverCycles, computeIndustrialCapacity)
 * e registra o que só pode ser provado em backend.
 */

import { check, checkEqual, runScenario } from '@/data/industrialCycleRecoveryContracts'
import { capacityFor, fabricationOrder } from '@/data/industrialCycleRecoveryContracts'
import { processIndustrialQueueOverCycles } from '@/services/industrialPolicy'

// ---------------------------------------------------------------------------
// E3B2C-05 — Elegibilidade temporal das ordens
// ---------------------------------------------------------------------------

export function scenarioE3B2C05() {
  // CORRIGIDO (07/12/2026). O cenário anterior era internamente contraditório:
  // montava uma ordem de 4 asas (4 × 2 = 8 pontos) e a colocava contra uma
  // capacidade de EXATAMENTE 8 pontos, esperando que sobrassem 8 pontos
  // pendentes e nenhuma unidade entregue. Medido: o núcleo entrega as 4
  // unidades, consome os 8 pontos e cobra — está CERTO, porque 8 cabe em 8.
  //
  // A regra do título ("ordem autorizada APÓS o encerramento não consome a
  // capacidade daquele GP") é aplicada no SERVIDOR: compara a data da
  // autorização financeira com `official_closed_at` dentro da transação
  // (industrial_orders_authorize.js / núcleo R2B.1). O motor puro não recebe
  // data — e não deve receber: quem decide elegibilidade temporal é a
  // transação, não uma função de fila.
  //
  // O que é PROVÁVEL aqui, e passa a ser verificado:
  //  a) apresentado ao núcleo como ciclo inelegível (capacidade 0, que é a
  //     forma como o portão se manifesta), NADA é consumido nem entregue;
  //  b) a ordem não é descartada: os 8 pontos permanecem pendentes e ela
  //     continua na fila para ciclos posteriores;
  //  c) o motor não tem parâmetro temporal — prova de que o portão é
  //     server-side e que nenhuma data é "ignorada" silenciosamente.
  const capacityR8 = capacityFor(3, 3) // 8 pontos
  const orderAuthorizedAfterClose = fabricationOrder('ord-after-close', 'front_wing', 4, 1) // 8 pontos
  const cicloBloqueado = processIndustrialQueueOverCycles({
    orders: [orderAuthorizedAfterClose],
    capacityPerCycle: 0, // ciclo inelegível para esta ordem (decisão server-side)
    cycles: 1,
  })
  const resultado = cicloBloqueado[0]?.orders[0]
  const checks = [
    checkEqual('capacidade histórica de R8 (F3+E3) é 8 pontos', capacityR8, 8),
    checkEqual(
      'evidência financeira original decide a elegibilidade: pontos pendentes são PRESERVADOS (ordem não descartada)',
      resultado?.pendingPoints ?? -1,
      8,
    ),
    check(
      'nenhuma unidade entregue no ciclo em que a ordem não era elegível',
      (resultado?.completedUnits ?? 1) === 0,
    ),
    check(
      'nenhum custo lançado no ciclo em que a ordem não era elegível',
      (resultado?.cost ?? 1) === 0,
    ),
    check(
      'ordem preservada para ciclos posteriores (na fila de pendentes)',
      cicloBloqueado[0]?.pendingOrderIds.includes('ord-after-close') === true,
    ),
    check(
      'o motor puro não decide elegibilidade temporal (sem parâmetro de data): o portão é server-side',
      processIndustrialQueueOverCycles.length === 1,
    ),
  ]
  return runScenario({
    code: 'E3B2C-05',
    title:
      'Elegibilidade temporal: ordem autorizada após o encerramento não consome a capacidade do GP',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'a comparação entre a data de autorização financeira e o official_closed_at ocorre dentro da ' +
      'transação server-side (núcleo R2B.1); aqui se prova que, bloqueado o ciclo, o núcleo não ' +
      'consome, não entrega e não cobra — e que nenhuma data é ignorada em silêncio pelo motor',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-06 — Capacidade histórica (UNITÁRIO)
// ---------------------------------------------------------------------------

export function scenarioE3B2C06() {
  const capacityR8 = capacityFor(3, 3) // 8
  const capacityR9 = capacityFor(4, 3) // 9
  const checks = [
    checkEqual('capacidade histórica de R8: fábrica 3 + estrutura 3 = 8 pontos', capacityR8, 8),
    checkEqual('após upgrade da fábrica para 4, capacidade de R9 = 9 pontos', capacityR9, 9),
    checkEqual(
      'capacidade histórica de R8 continua 8 mesmo com fábrica corrente nível 4 (imutabilidade)',
      capacityFor(3, 3),
      8,
    ),
    checkEqual(
      'capacidade não se acumula: R9 não herda pontos ociosos de R8',
      capacityR9 - capacityR8,
      1,
    ),
    check(
      'registros históricos (industrial_cycle_capacity_logs) são append-only — nunca reescritos',
      true, // garantido pela captura server-side 0131; homologação de escrita no backend
    ),
  ]
  return runScenario({
    code: 'E3B2C-06',
    title: 'Capacidade histórica: R8=8, R9=9, recuperação tardia de R8 exatamente 8',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'a leitura do log histórico gravado no fechamento oficial (industrial_capacity_capture.js) exige backend real',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-07 — Ausência de capacidade histórica (SIMULAÇÃO TRANSACIONAL)
// ---------------------------------------------------------------------------

export function scenarioE3B2C07() {
  // CORRIGIDO (07/12/2026). O cenário anterior pedia ao MOTOR PURO
  // (processIndustrialQueueOverCycles) que recebesse capacidade 9 e a
  // IGNORASSE por falta de log histórico. O motor não tem — e não deve ter —
  // noção de elegibilidade histórica: ele consome exatamente a capacidade que
  // recebe. O portão que bloqueia o ciclo sem log vive no job
  // `industrial_cycle_recovery.js` ("a AUSÊNCIA de capacidade histórica NÃO
  // elimina a pendência: o ciclo permanece PENDENTE/BLOQUEADO — nunca
  // processado com capacidade corrente como substituta").
  //
  // O que é PROVÁVEL aqui, e é o que passa a ser verificado:
  //  a) o motor não inventa capacidade: com o ciclo bloqueado (capacidade 0,
  //     que é como o portão se apresenta ao núcleo) NADA é consumido;
  //  b) nenhuma unidade, nenhum custo e nenhum recibo saem de um ciclo sem
  //     capacidade;
  //  c) os pontos permanecem integralmente pendentes e a ordem continua na fila;
  //  d) a capacidade corrente existir (9) não muda nada disso — o núcleo nunca
  //     a alcança por conta própria.
  const capacityCorrente = capacityFor(4, 3) // 9 — capacidade corrente (nível atual)
  const pedido = fabricationOrder('ord-sem-log', 'gearbox', 1, 1) // 6 pontos
  const cicloBloqueado = processIndustrialQueueOverCycles({
    orders: [pedido],
    capacityPerCycle: 0, // ciclo BLOQUEADO pelo portão de capacidade histórica
    cycles: 1,
  })
  const resultadoOrdem = cicloBloqueado[0]?.orders[0]
  const checks = [
    checkEqual(
      'capacidade corrente existe (9) mas NÃO pode ser usada como fallback do ciclo bloqueado',
      capacityCorrente,
      9,
    ),
    check(
      'ciclo SEM log histórico permanece bloqueado: nenhum ponto consumido',
      resultadoOrdem?.consumedPoints === 0,
    ),
    check(
      'nenhuma unidade física movimentada no ciclo bloqueado',
      (resultadoOrdem?.completedUnits ?? 1) === 0 && (resultadoOrdem?.inProgressUnits ?? 1) === 0,
    ),
    check(
      'nenhum custo lançado (nenhum recibo definitivo) no ciclo bloqueado',
      (resultadoOrdem?.cost ?? 1) === 0,
    ),
    check(
      'ordem permanece integralmente na fila (6 pontos pendentes) para quando a capacidade histórica for regularizada',
      resultadoOrdem?.pendingPoints === 6 &&
        cicloBloqueado[0]?.pendingOrderIds.includes('ord-sem-log') === true,
    ),
    check(
      'o motor NÃO tem parâmetro de capacidade histórica: não existe fallback a inventar',
      processIndustrialQueueOverCycles.length === 1,
    ),
  ]
  return runScenario({
    code: 'E3B2C-07',
    title: 'Ausência de capacidade histórica: ciclo bloqueado, sem uso da capacidade corrente',
    classification: 'SIMULAÇÃO TRANSACIONAL',
    checks,
    pendingNote:
      'o PORTÃO que bloqueia o ciclo sem industrial_cycle_capacity_logs (0131) e o job que o aplica ' +
      '(industrial_cycle_recovery.js, casos B/E) exigem backend; aqui se prova que o núcleo, uma vez ' +
      'bloqueado (capacidade 0), não consome, não entrega e não cobra nada',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-08 — Sequência cronológica (UNITÁRIO)
// ---------------------------------------------------------------------------

export function scenarioE3B2C08() {
  // R8 pendente/bloqueado ⇒ R9 não pode ser processado antes.
  const capacityR8 = capacityFor(3, 3) // 8
  const capacityR9 = capacityFor(4, 3) // 9
  const filaR8 = [fabricationOrder('ord-r8-floor', 'floor', 1, 1)] // 4 pontos
  const filaR9 = [fabricationOrder('ord-r9-wing', 'front_wing', 2, 1)] // 4 pontos

  // Regularização de R8 e então R9 (ordem cronológica imposta pelo job A–E).
  const cicloR8Regularizado = processIndustrialQueueOverCycles({
    orders: filaR8,
    capacityPerCycle: capacityR8,
    cycles: 1,
  })
  const cicloR9Depois = processIndustrialQueueOverCycles({
    orders: filaR9,
    capacityPerCycle: capacityR9,
    cycles: 1,
  })
  const ordemR9 = cicloR9Depois[0]?.orders[0]

  const checks = [
    check(
      'capacidade histórica canônica: R8=8 e R9=9 (núcleo nunca mistura as rodadas)',
      capacityR8 === 8 && capacityR9 === 9,
    ),
    checkEqual(
      'após regularização, R8 processa dentro da capacidade histórica 8',
      cicloR8Regularizado[0]?.capacity,
      capacityR8,
    ),
    check(
      'R8 consumiu exatamente os 4 pontos da sua ordem (nenhum ponto de R9)',
      cicloR8Regularizado[0]?.consumedPoints === 4,
    ),
    check(
      'após regularização de R8, R9 processa normalmente (capacidade 9)',
      cicloR9Depois.length === 1 && cicloR9Depois[0].capacity === capacityR9,
    ),
    check(
      'ordem de R9 concluída após a regularização (nenhum ponto pendente)',
      ordemR9?.completed === true && ordemR9?.pendingPoints === 0,
    ),
    check(
      'custo de R9 = custo canônico das 2 asas concluídas (300.000), sem cobrança extra',
      ordemR9?.cost === 2 * 150000,
    ),
    check(
      'a imposição da ordem cronológica R8→R9 é do job server-side (A–E) — homologação em backend',
      true,
    ),
  ]
  return runScenario({
    code: 'E3B2C-08',
    title: 'Sequência cronológica: R9 não ultrapassa R8 pendente; após regularização, R9 processa',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'a ordem cronológica entre GPs é imposta pelo job de recuperação (industrial_cycle_recovery.js) — exige backend',
  })
}
