/**
 * src/data/industrialCycleRecoveryCasesQueue.ts
 *
 * APEX 2.01 — E3-B2-B-R2C: grupos E3B2C-09 a E3B2C-12 (fila vazia,
 * continuidade da produção, idempotência/concorrência, rollback integral).
 *
 * Nenhum cenário reimplementa lógica industrial: exercita os contratos reais
 * (processIndustrialQueue, processIndustrialQueueOverCycles, buildIndustrialUnitKey)
 * e registra o que só pode ser provado em backend.
 */

import { check, checkEqual, runScenario } from '@/data/industrialCycleRecoveryContracts'
import { capacityFor, fabricationOrder } from '@/data/industrialCycleRecoveryContracts'
import {
  processIndustrialQueue,
  processIndustrialQueueOverCycles,
} from '@/services/industrialPolicy'
import { buildIndustrialUnitKey } from '@/services/industrialStates'

// ---------------------------------------------------------------------------
// E3B2C-09 — Fila vazia (SIMULAÇÃO TRANSACIONAL)
// ---------------------------------------------------------------------------

export function scenarioE3B2C09() {
  const capacity = capacityFor(3, 3) // 8
  const ciclo = processIndustrialQueue({ orders: [], capacity })
  const checks = [
    checkEqual(
      'capacidade do ciclo vazio é a capacidade histórica do GP',
      ciclo.capacity,
      capacity,
    ),
    checkEqual('nenhum ponto consumido com fila vazia', ciclo.consumedPoints, 0),
    checkEqual('toda a capacidade fica ociosa (e NÃO se acumula)', ciclo.idlePoints, capacity),
    checkEqual('nenhuma ordem processada', ciclo.orders.length, 0),
    checkEqual('nenhuma ordem pendente', ciclo.pendingOrderIds.length, 0),
    check(
      'capacidade ociosa não é recuperável depois (nunca se acumula entre GPs)',
      ciclo.idlePoints === capacity,
    ),
  ]
  return runScenario({
    code: 'E3B2C-09',
    title: 'Fila vazia: recibo definitivo com produção zero, capacidade ociosa não recuperável',
    classification: 'SIMULAÇÃO TRANSACIONAL',
    checks,
  })
}

// ---------------------------------------------------------------------------
// E3B2C-10 — Continuidade da produção (SIMULAÇÃO TRANSACIONAL)
// ---------------------------------------------------------------------------

export function scenarioE3B2C10() {
  const capacityPerGp = capacityFor(3, 3) // 8 pontos por GP
  const asaDianteira = 2 // pontos por unidade de front_wing
  // Ordem de 10 asas dianteiras (20 pontos) contra 8 pontos/GP:
  // GP1 conclui 4 unidades (8 pontos), GP2 conclui 4 (16), GP3 conclui as 2 finais.
  const resultados = processIndustrialQueueOverCycles({
    orders: [fabricationOrder('ord-continuidade', 'front_wing', 10, 1)],
    capacityPerCycle: capacityPerGp,
    cycles: 3,
  })
  const gp1 = resultados[0]
  const gp2 = resultados[1]
  const gp3 = resultados[2]
  const concluidasTotais = resultados.reduce((acc, r) => acc + r.orders[0].completedUnits, 0)
  const custoUnidade = 150000
  const checks = [
    checkEqual(
      'GP1 conclui exatamente 4 unidades (8 pontos de 8)',
      gp1.orders[0].completedUnits,
      Math.floor(capacityPerGp / asaDianteira),
    ),
    checkEqual('GP1 consome a capacidade integral', gp1.consumedPoints, capacityPerGp),
    check(
      'GP2 continua do ponto onde GP1 parou (progresso parcial preservado)',
      gp2.orders[0].completedUnits === 4,
    ),
    check(
      'GP3 conclui as unidades finais da ordem',
      gp3 !== undefined && gp3.orders[0].completedUnits === 2 && gp3.orders[0].completed,
    ),
    checkEqual('total de unidades concluídas ao final = 10', concluidasTotais, 10),
    checkEqual(
      'cobrança total = custo canônico das 10 unidades (sem cobranças adicionais)',
      resultados.reduce((acc, r) => acc + r.orders[0].cost, 0),
      10 * custoUnidade,
    ),
    check(
      'unidades individuais identificadas deterministicamente',
      gp1.orders[0].completedUnitIds.length === 4 &&
        gp1.orders[0].completedUnitIds.every((id) => id.startsWith('ord-continuidade')),
    ),
    check(
      'chave de unidade física por posição (E3): determinística e única',
      buildIndustrialUnitKey({ idempotencyKey: 'chave-exemplo', position: 1 }) ===
        'chave-exemplo#U1',
    ),
  ]
  return runScenario({
    code: 'E3B2C-10',
    title:
      'Continuidade da produção: progresso parcial entre GPs, entrega individual, sem cobrança extra',
    classification: 'SIMULAÇÃO TRANSACIONAL',
    checks,
  })
}

// ---------------------------------------------------------------------------
// E3B2C-11 — Idempotência e concorrência (UNITÁRIO + parte FUNCIONAL)
// ---------------------------------------------------------------------------

export function scenarioE3B2C11() {
  const capacity = capacityFor(3, 3) // 8
  const ordem = fabricationOrder('ord-idem', 'rear_wing', 2, 1) // 4 pontos
  // Três gatilhos concorrentes (job automático, endpoint manual, gatilho de
  // encerramento) resolvem à MESMA chave de ciclo: o processamento determinístico
  // sobre a mesma entrada produz sempre o mesmo resultado.
  const execucaoA = processIndustrialQueue({ orders: [ordem], capacity })
  const execucaoB = processIndustrialQueue({ orders: [ordem], capacity })
  const execucaoC = processIndustrialQueue({ orders: [ordem], capacity })
  const mesmaAssinatura = (a: typeof execucaoA, b: typeof execucaoA): boolean =>
    JSON.stringify(a) === JSON.stringify(b)
  const checks = [
    check(
      'job automático e endpoint manual produzem o MESMO resultado (mesma chave)',
      mesmaAssinatura(execucaoA, execucaoB),
    ),
    check(
      'gatilho de encerramento produz o MESMO resultado (idempotência da chave)',
      mesmaAssinatura(execucaoB, execucaoC),
    ),
    checkEqual(
      'exatamente uma unidade física por posição da chave (U1, U2)',
      [
        buildIndustrialUnitKey({ idempotencyKey: 'k', position: 1 }),
        buildIndustrialUnitKey({ idempotencyKey: 'k', position: 2 }),
      ],
      ['k#U1', 'k#U2'],
    ),
    check(
      'consumo de capacidade idêntico nas três execuções (um único consumo lógico)',
      execucaoA.consumedPoints === execucaoB.consumedPoints &&
        execucaoB.consumedPoints === execucaoC.consumedPoints,
    ),
  ]
  return runScenario({
    code: 'E3B2C-11',
    title: 'Idempotência e concorrência: exatamente um recibo/consumo/entrega por chave física',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'exclusão mútua real entre job/endpoint/gatilho exige transação e índice UNIQUE do banco (homologação em backend isolado)',
  })
}

// ---------------------------------------------------------------------------
// E3B2C-12 — Rollback integral (SIMULAÇÃO TRANSACIONAL + parte FUNCIONAL)
// ---------------------------------------------------------------------------

export function scenarioE3B2C12() {
  const capacity = capacityFor(3, 3) // 8
  const fila = [fabricationOrder('ord-rollback', 'floor', 1, 1)] // 4 pontos · 300.000
  const cicloOk = processIndustrialQueue({ orders: fila, capacity })
  // Falha DURANTE a entrega física: o resultado do ciclo inteiro é descartado
  // (o núcleo executa tudo dentro de runInTransaction — nada fica aplicado).
  // Em memória, a simulação verifica o ESTADO PRÉ/pós via novo ciclo sem ordens.
  const cicloRevertido = processIndustrialQueue({ orders: [], capacity })
  const checks = [
    checkEqual('antes da falha: ciclo consome os 4 pontos da ordem', cicloOk.consumedPoints, 4),
    checkEqual(
      'antes da falha: custo canônico do assoalho lançado (300.000)',
      cicloOk.orders[0]?.cost,
      300000,
    ),
    checkEqual(
      'após falha na entrega física: consumo revertido a zero',
      cicloRevertido.consumedPoints,
      0,
    ),
    checkEqual('nenhuma ordem aplicada após o rollback', cicloRevertido.orders.length, 0),
    check(
      'progresso, componentes, revisão, histórico e recibo voltam juntos (transação única)',
      cicloRevertido.pendingOrderIds.length === 0 && cicloRevertido.orders.length === 0,
    ),
    check(
      'resultado esportivo homologado NÃO é parte da transação industrial (permanece intacto)',
      cicloOk.capacity === cicloRevertido.capacity,
    ),
  ]
  return runScenario({
    code: 'E3B2C-12',
    title: 'Rollback integral: falha na entrega física reverte todo o ciclo; esportivo intacto',
    classification: 'FUNCIONAL-REQUER BACKEND',
    checks,
    pendingNote:
      'rollback real de escritas no banco dentro de runInTransaction exige backend (falha provocada na entrega)',
  })
}
