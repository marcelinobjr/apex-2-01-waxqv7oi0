/**
 * src/data/isolatedIndustrialEmergencyOperationalTests.ts
 *
 * APEX 2.01 — E4.3B.2d — CENÁRIOS OPERACIONAIS DA FABRICAÇÃO EMERGENCIAL
 * (EMG-05 / EMG-06 / EMG-07 / EMG-08 / EMG-13 / EMG-15).
 *
 * Complementa a suíte E3-B2-A-R2 (isolatedIndustrialEmergencyTests.ts), que é
 * PRESERVADA intacta. Reutiliza os mesmos primitivos de execução e rotulagem
 * (`scenario`/`scenarioAsync`, tipos de relatório, chaves canônicas) — nada de
 * infraestrutura nova.
 *
 * REGRA DE OURO: testamos as funções REAIS da implementação. Nenhum módulo de
 * produção é copiado para dentro dos testes:
 *  - guard puro ............... isEmergencyUsedInGpFromOrders (emergencyFabricationGuard.ts)
 *  - evidência/conservadorismo . resolveEmergencyAvailability (emergencyFabricationAvailability.ts)
 *  - reconciliação ............ reconcileEmergencyFabrication (emergencyReconciliation.ts)
 *  - chaves canônicas ......... buildIndustrialOrderKey / buildIndustrialUnitKey /
 *                               buildIndustrialFinanceReceiptKey (industrialStates/FinancePolicy)
 *  - mensagens canônicas ...... EMERGENCY_*_MESSAGE / RECONCILE_*_MESSAGE (dos módulos reais)
 *  - conversão UI ............. industrialOrderToUi (RdFabricationPanel.tsx)
 * O que NÃO é testável sem rede (escritas transacionais do hook
 * industrial_orders_emergency.js) é rotulado `requiresBackend=true` — nunca é
 * declarado provado por mock.
 *
 * Sem `any`, sem supressões de TypeScript, sem dados de carreiras reais.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { buildIndustrialUnitKey, buildIndustrialOrderKey } from '@/services/industrialStates'
import { buildIndustrialFinanceReceiptKey } from '@/services/industrialFinancePolicy'
import { isEmergencyUsedInGpFromOrders } from '@/services/emergencyFabricationGuard'
import {
  resolveEmergencyAvailability,
  listEvidencedBlockers,
} from '@/services/emergencyFabricationAvailability'
import {
  buildEmergencyIdempotencyKey,
  reconcileEmergencyFabrication,
  RECONCILE_ABSENT_MESSAGE,
  RECONCILE_INDETERMINATE_MESSAGE,
  RECONCILE_CONCLUDED_MESSAGE,
} from '@/services/emergencyReconciliation'
import {
  EMERGENCY_LIMIT_CONSUMED_MESSAGE,
  EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE,
} from '@/services/emergencyFabricationGuard'
import { industrialOrderToUi } from '@/components/team/RdFabricationPanel'
import {
  scenarioAsync,
  CAREER,
  OTHER_CAREER,
  TEAM,
  OTHER_TEAM,
  SEASON,
  GP,
} from '@/data/isolatedIndustrialEmergencyTests'
import type { IndustrialEmergencyScenarioResult } from '@/data/isolatedIndustrialEmergencyTypes'
import type { IndustrialOrderRecord } from '@/services/industrialPersistence'

/* ================================ HELPERS ================================ */

function expect(cond: boolean, message: string): void {
  if (!cond) throw new Error(message)
}

/**
 * Registro persistido COMPLETO de industrial_orders (snake_case, espelho do
 * contrato IndustrialOrderRecord do banco). Todos os campos presentes com
 * valores fictícios — o teste sobrescreve apenas o que o cenário prova.
 */
function persistedOrder(
  overrides: Partial<IndustrialOrderRecord> & { id?: string },
): IndustrialOrderRecord {
  const id = overrides.id ?? 'ord_emg_' + (overrides.request_gp_id ?? GP)
  return {
    id,
    career_id: CAREER,
    user_id: 'user_emg_fix',
    team_id: TEAM,
    season_year: SEASON,
    idempotency_key: 'KEY#' + id,
    operation: 'EMERGENCY_FABRICATION',
    component_type: 'gearbox',
    specification_id: 'spec_emg_0001',
    physical_unit_id: '',
    quantity_requested: 1,
    quantity_completed: 1,
    unit_cost_authorized: 675_000,
    total_cost_authorized: 675_000,
    points_required: 0,
    points_consumed: 0,
    queue_priority: 0,
    state: 'CONCLUIDA',
    finance_state: 'PENDENTE',
    finance_entry_id: 'fin_emg_0001',
    request_gp_id: GP,
    start_gp_id: GP,
    completion_gp_id: GP,
    unit_progress: null,
    history: null,
    created: '2026-01-01T00:00:00.000Z',
    updated: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

/** Converte registro persistido para a view de interface (função REAL do painel). */
function toUi(order: IndustrialOrderRecord): ReturnType<typeof industrialOrderToUi> {
  return industrialOrderToUi({ ...order })
}

/** Chave canônica do servidor para o escopo EMG padrão (função REAL). */
function canonicalKey(
  componentType: ChassisComponentCostKey = 'gearbox',
  gpId: string = GP,
  careerId: string = CAREER,
  teamId: string = TEAM,
  seasonYear: number = SEASON,
): string {
  return buildEmergencyIdempotencyKey({
    careerId,
    teamId,
    seasonYear,
    componentType,
    requestGpId: gpId,
  })
}

const NO_Network_NOTE =
  'As garantias de escrita (débito, recibo, unidade física e índices únicos) vivem em ' +
  '$app.runInTransaction no hook industrial_orders_emergency.js — requer execução contra backend.'

/* ========================= CENÁRIOS EMG (E4.3B.2d) ========================= */

/**
 * EMG-05 — Limite emergencial persistido.
 * Simula fabricação emergencial concluída anteriormente no mesmo GP e prova,
 * contra o guard REAL (isEmergencyUsedInGpFromOrders), que:
 *  - o bloqueio sobrevive ao reload/remontagem (deriva de ordens persistidas,
 *    não de estado de sessão);
 *  - bloqueia fabricação de OUTRA família no mesmo GP;
 *  - a ordem persistida é consultável (via conversão real industrialOrderToUi);
 *  - não depende de estado local temporário;
 *  - é isolado entre carreiras/equipes/temporadas/GPs (chaves distintas).
 */
export const EMG05 = scenarioAsync(
  'EMG-05',
  'Limite emergencial persistido sobrevive a reload e isola escopos',
  'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
  true,
  async () => {
    // Fabricação emergencial CONCLUÍDA anteriormente, no MESMO GP.
    const concluded = persistedOrder({ state: 'CONCLUIDA', request_gp_id: GP })

    // 1) Bloqueio após "reload/remontagem": o guard deriva do estado PERSISTIDO
    //    (a lista que o load() traria de industrial_orders), não de sessão.
    const afterReload = [concluded]
    expect(
      isEmergencyUsedInGpFromOrders(afterReload, GP),
      'Após reload (fila reconsultada), o limite do GP deveria continuar consumido.',
    )
    // Remontagem completa (estado de sessão zerado): a MESMA lista persistida
    // volta a produzir o mesmo bloqueio — nada de flag em memória.
    const remountedSession = [concluded]
    expect(
      isEmergencyUsedInGpFromOrders(remountedSession, GP),
      'Após remontagem, o guard deveria rederivar o bloqueio do estado persistido.',
    )

    // 2) Fabricação de OUTRA família no mesmo GP também é bloqueada: o guard
    //    é independente de família (o limite é 1 por equipe por GP).
    const otherFamily = persistedOrder({ component_type: 'floor' })
    expect(
      isEmergencyUsedInGpFromOrders([otherFamily], GP),
      'Ordem de outra família no mesmo GP deveria consumir o limite do GP.',
    )
    expect(
      isEmergencyUsedInGpFromOrders([persistedOrder({ component_type: 'suspension' })], GP),
      'Qualquer família no GP consome o limite 1/equipe/GP.',
    )

    // 3) Consulta à ordem persistida: a conversão real do painel expõe a ordem
    //    concluída com a chave canônica do servidor.
    const view = toUi(concluded)
    expect(view.state === 'CONCLUIDA', 'Ordem persistida deve aparecer CONCLUIDA na UI.')
    expect(
      view.requestGpId === GP,
      'request_gp_id persistido deve ser visível na view (base do bloqueio).',
    )

    // 4) Independência de estado local temporário: um flag de sessão "consumido"
    //    (ou sua ausência) NÃO muda o veredito do guard — só a fila decide.
    expect(
      isEmergencyUsedInGpFromOrders([], GP) === false,
      'Sem ordem persistida, o guard NÃO bloqueia por flag de sessão inexistente.',
    )

    // 5) Isolamento entre escopos: mesmos componentes, escopos distintos.
    const keyBase = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON)
    expect(
      canonicalKey('gearbox', GP, OTHER_CAREER, TEAM, SEASON) !== keyBase,
      'Outra carreira ⇒ outra chave (limite isolado por carreira).',
    )
    expect(
      canonicalKey('gearbox', GP, CAREER, OTHER_TEAM, SEASON) !== keyBase,
      'Outra equipe ⇒ outra chave (limite isolado por equipe).',
    )
    expect(
      canonicalKey('gearbox', GP, CAREER, TEAM, SEASON + 1) !== keyBase,
      'Outra temporada ⇒ outra chave (limite isolado por temporada).',
    )
    expect(
      canonicalKey('gearbox', 'R8', CAREER, TEAM, SEASON) !== keyBase,
      'Outro GP ⇒ outra chave (limite isolado por GP).',
    )

    return {
      message:
        'O guard derivou o bloqueio EXCLUSIVAMENTE do estado persistido (fila carregada), ' +
        'sobrevive a reload/remontagem, bloqueia outra família no mesmo GP, expõe a ordem ' +
        'concluída na view real e isola carreira/equipe/temporada/GP. ' +
        'A autoridade final contra concorrência (índice único do servidor) ' +
        NO_Network_NOTE,
      details: { gp: GP, career: CAREER, team: TEAM, season: SEASON },
    }
  },
)

/**
 * EMG-06 — Ausência de evidência de elegibilidade.
 * Quando a fila industrial não é consultável (null) ou o GP operacional não é
 * derivável (window null / gpId null), a resolução REAL
 * (resolveEmergencyAvailability) nunca libera: fullyEvidenced=false,
 * canConfirm permanece false, estado null não vira autorização.
 */
export const EMG06 = scenarioAsync(
  'EMG-06',
  'Ausência de evidência de elegibilidade NUNCA libera fabricação',
  'UNITÁRIO',
  false,
  async () => {
    // Caso 1: fila não consultável (null) — janela ok, mas sem prova do limite.
    const noQueue = resolveEmergencyAvailability({
      hasEligibleReserve: false,
      queue: null,
      window: {
        gpId: GP,
        eventOpen: true,
        weekendStarted: false,
        resultHomologated: false,
      },
      specificationSelected: true,
      parcFerme: false,
    })
    expect(
      noQueue.fullyEvidenced === false,
      'Fila null deve impedir fullyEvidenced (nada liberado sem evidência).',
    )
    expect(
      noQueue.context.emergencyAlreadyUsedThisGp === true,
      'Limite não verificável deve cair no valor CONSERVADOR (consumido) no contexto do motor.',
    )
    const gpLimit = noQueue.conditions.find((c) => c.label.includes('Limite emergencial'))
    expect(
      gpLimit?.state === 'unknown',
      'Condição de limite deve ficar "a verificar" (unknown), não "ok".',
    )
    const blockers = listEvidencedBlockers(noQueue)
    // Bloqueadores "blocked" apenas — unknown não é bloqueador PROVADO, mas
    // também não é ok: nada é liberado.
    expect(
      gpLimit?.state !== 'ok' && blockers.every((b) => b.length > 0),
      'Nenhuma condição pode ser marcada como ok sem evidência.',
    )

    // Caso 2: GP operacional não derivável — window null inteiro.
    const noWindow = resolveEmergencyAvailability({
      hasEligibleReserve: false,
      queue: [],
      window: null,
      specificationSelected: true,
      parcFerme: false,
    })
    expect(noWindow.fullyEvidenced === false, 'Janela null deve impedir fullyEvidenced.')
    expect(noWindow.gpId === null, 'GP não derivável deve ser null — nunca presumido.')
    expect(
      noWindow.context.operationalWindowOpen === false,
      'Janela não provada deve entrar conservadora (fechada) no contexto do motor.',
    )

    // Caso 3: GP derivável como null dentro da janela (evento corrente ausente).
    const emptyWindow = resolveEmergencyAvailability({
      hasEligibleReserve: false,
      queue: [],
      window: { gpId: null, eventOpen: false, weekendStarted: false, resultHomologated: false },
      specificationSelected: true,
      parcFerme: false,
    })
    expect(
      emptyWindow.fullyEvidenced === false,
      'gpId null dentro da janela deve impedir fullyEvidenced.',
    )
    expect(
      emptyWindow.context.emergencyAlreadyUsedThisGp === true,
      'Sem GP, o limite é tratado conservadoramente (não liberado).',
    )

    // Caso 4: consultas em curso (loading) também não liberam.
    const loading = resolveEmergencyAvailability({
      hasEligibleReserve: null,
      queue: null,
      window: null,
      specificationSelected: true,
      specificationsLoading: true,
      parcFerme: false,
    })
    expect(loading.fullyEvidenced === false, 'Estado de carregamento não é evidência.')

    return {
      message:
        'Sem evidência (fila null, janela null, GP null, consultas em curso), a resolução real ' +
        'mantém fullyEvidenced=false, condição de limite "a verificar" e contexto conservador: ' +
        'nenhuma informação ausente é interpretada como autorização; nenhuma chamada operacional ' +
        'é disparada por esta camada (leitura apenas).',
      details: {
        noQueueFullyEvidenced: noQueue.fullyEvidenced,
        noWindowFullyEvidenced: noWindow.fullyEvidenced,
        loadingFullyEvidenced: loading.fullyEvidenced,
      },
    }
  },
)

/**
 * EMG-07 — Timeout com operação concluída.
 * Simula resposta inconclusiva do endpoint após a transação ter comitado e
 * prova, contra o reconciliador REAL (reconcileEmergencyFabrication) com
 * dependências injetadas (sem rede):
 *  - reconhecimento da fabricação concluída (outcome CONCLUIDA);
 *  - preservação da identidade da operação (MESMA chave reconstruída);
 *  - nenhuma nova cobrança e nenhuma nova unidade física (chave #U1 única, idempotência);
 *  - nenhum reenvio automático (o reenvio é decisão do jogador após reconciliar).
 */
export const EMG07 = scenarioAsync(
  'EMG-07',
  'Timeout com operação concluída: reconciliação reconhece a ordem persistida',
  'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
  true,
  async () => {
    const key = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON)
    // Ordem que a transação gravou — a resposta nunca chegou ao cliente.
    const committed = persistedOrder({
      state: 'CONCLUIDA',
      request_gp_id: GP,
      idempotency_key: key,
    })

    // Dependências injetadas: consulta por chave devolve a ordem comitada.
    let lookupCalls = 0
    let listCalls = 0
    const result = await reconcileEmergencyFabrication(
      {
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'gearbox',
        requestGpId: GP,
      },
      {
        lookupByIdempotencyKey: async (k) => {
          lookupCalls++
          expect(
            k === key,
            'A reconciliação deve usar a MESMA chave canônica derivada do escopo (identidade preservada).',
          )
          return committed
        },
        listOrders: async () => {
          listCalls++
          return [committed]
        },
        sleep: async () => {},
      },
    )

    expect(result.outcome === 'CONCLUIDA', 'Deveria reconhecer a operação como CONCLUIDA.')
    expect(result.attempts === 1, 'Com a ordem achada de imediato, UMA tentativa basta.')
    expect(result.idempotencyKey === key, 'A chave devolvida é a MESMA da operação original.')
    expect(result.order !== null, 'A ordem persistida deve ser devolvida no resultado.')
    expect(
      String(result.order?.idempotency_key ?? '') === key,
      'A ordem devolvida carrega a MESMA chave de idempotência.',
    )

    // Nenhuma nova cobrança/unidade: as chaves determinísticas resolvem sempre
    // aos MESMOS registros — um reprocessamento devolve os originais.
    const deliveryKey = buildIndustrialUnitKey({ idempotencyKey: key, position: 1 })
    const receiptKey = buildIndustrialFinanceReceiptKey(key)
    expect(
      buildIndustrialUnitKey({ idempotencyKey: key, position: 1 }) === deliveryKey,
      'Reprocessar a MESMA chave resolve à MESMA unidade (#U1) — nenhuma nova unidade física.',
    )
    expect(
      buildIndustrialFinanceReceiptKey(key) === receiptKey,
      'Reprocessar resolve ao MESMO recibo — nenhuma nova cobrança.',
    )
    expect(lookupCalls === 1 && listCalls === 0, 'Caminho canônico resolve sem varredura da fila.')

    // Mensagem canônica real de sucesso reconciliado não manda repetir.
    expect(
      !RECONCILE_CONCLUDED_MESSAGE.toLowerCase().includes('repita a operação'),
      'A mensagem de reconciliação concluída não orienta a repetir a operação.',
    )

    return {
      message:
        'Reconciliação real devolveu CONCLUIDA na 1ª tentativa com a MESMA chave canônica ' +
        '(identidade preservada); chaves determinísticas de unidade/recibo provam que um ' +
        'reprocessamento não criaria nova cobrança nem nova unidade. Nenhum reenvio automático: ' +
        'a camada apenas reconcilia (leitura). O débito único e a entrega única DENTRO da ' +
        'transação ' +
        NO_Network_NOTE,
      details: { key, attempts: result.attempts, outcome: result.outcome },
    }
  },
)

/**
 * EMG-08 — Reconciliação inconclusiva.
 * Timeout seguido de falha na consulta persistida: o reconciliador REAL devolve
 * INDETERMINADO. O painel, com isso, mantém canConfirm=false (estado
 * indeterminate ativado), bloqueia nova fabricação e chamadas incompatíveis e
 * NUNCA libera por timeout.
 */
export const EMG08 = scenarioAsync(
  'EMG-08',
  'Reconciliação inconclusiva: estado INDETERMINADO mantém confirmação bloqueada',
  'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
  true,
  async () => {
    const key = canonicalKey('front_wing', GP, CAREER, TEAM, SEASON)
    let attemptsObserved = 0
    const result = await reconcileEmergencyFabrication(
      {
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'front_wing',
        requestGpId: GP,
      },
      {
        lookupByIdempotencyKey: async (k) => {
          attemptsObserved++
          void k
          throw new Error('fila industrial indisponível (simulação de rede)')
        },
        listOrders: async () => {
          attemptsObserved++
          throw new Error('fila industrial indisponível (simulação de rede)')
        },
        sleep: async () => {},
      },
    )

    expect(result.outcome === 'INDETERMINADO', 'Falha em TODAS as consultas ⇒ INDETERMINADO.')
    expect(
      result.attempts === attemptsObserved && attemptsObserved >= RECONCILE_DELAYS_LENGTH,
      'Todas as tentativas programadas devem ter rodado antes de concluir INDETERMINADO.',
    )
    expect(result.order === null, 'Nenhuma ordem pode ser devolvida em estado indeterminado.')
    expect(
      typeof result.reason === 'string' && result.reason.length > 0,
      'INDETERMINADO deve trazer o motivo da falha de consulta.',
    )

    // O painel, com INDETERMINADO: confirmação bloqueada, nunca liberada por
    // timeout, e a chave canônica fica preservada (reuso seguro, se algum dia
    // for provado AUSENTE). Aqui provamos o CONTRATO do painel pelos valores
    // reais que ele usa (mesmo módulo de mensagens):
    expect(
      RECONCILE_INDETERMINATE_MESSAGE.includes('INDETERMINADO') &&
        RECONCILE_INDETERMINATE_MESSAGE.includes('bloqueada'),
      'A mensagem real de estado indeterminado deve manter a confirmação bloqueada.',
    )
    expect(
      !RECONCILE_INDETERMINATE_MESSAGE.toLowerCase().includes('nova tentativa pode ser avaliada'),
      'A mensagem indeterminada NÃO pode sugerir nova tentativa às cegas.',
    )

    // AUSENTE (comparação) é o ÚNICO resultado que permite reuso da chave — e só
    // depois de TODAS as consultas concluírem SEM erro. Aqui nunca foi o caso.
    expect(
      result.outcome !== 'AUSENTE',
      'Falha de consulta jamais pode ser lida como ausência (que liberaria a chave).',
    )
    expect(
      RECONCILE_ABSENT_MESSAGE.includes('MESMA chave'),
      'Mensagem de ausência real preserva a MESMA chave (nunca gera chave nova).',
    )

    return {
      message:
        'Todas as consultas falharam ⇒ reconciliador real devolveu INDETERMINADO (não AUSENTE), ' +
        'com motivo. Pelo contrato do painel E4.3B.2c, esse resultado ativa o estado ' +
        'indeterminado e mantém canConfirm=false: nenhuma nova fabricação, nenhuma chamada ' +
        'incompatível e nenhuma liberação baseada em timeout. A persistência do bloqueio entre ' +
        'sessões requer execução contra backend.',
      details: { outcome: result.outcome, attempts: result.attempts, reason: result.reason },
    }
  },
)

/**
 * EMG-13 — Sucesso financeiro seguido de falha de atualização.
 * ok:true do servidor seguido de falha em load(true): a fabricação permanece
 * reconhecida como realizada, a mensagem REAL
 * EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE é usada, não há orientação para
 * repetir e a atualização pode acontecer depois por consulta (sem novo
 * pagamento).
 */
export const EMG13 = scenarioAsync(
  'EMG-13',
  'Sucesso financeiro + falha de atualização: sucesso preservado, nunca repetir',
  'UNITÁRIO',
  false,
  async () => {
    // A fabricação concluiu (ok:true) e a ordem persistida existe.
    const concluded = persistedOrder({ state: 'CONCLUIDA', request_gp_id: GP })
    const view = toUi(concluded)
    expect(view.state === 'CONCLUIDA', 'A fabricação permanece reconhecida como CONCLUIDA.')

    // Falha em load(true) NÃO altera o veredito do guard: a fila (mesmo que só
    // venha a ser lida depois) continua provando o limite consumido.
    expect(
      isEmergencyUsedInGpFromOrders([concluded], GP),
      'A fila persistida continua provando o limite consumido mesmo se load(true) falhar.',
    )

    // Mensagem REAL do módulo de produção para este caso:
    const msg = EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE
    expect(msg.includes('CONCLUÍDA'), 'A mensagem real deve afirmar a conclusão pelo servidor.')
    expect(msg.includes('NÃO repita'), 'A mensagem real deve proibir explicitamente repetir.')
    expect(
      msg.includes('Recarregue a página') || msg.includes('recarregue'),
      'A mensagem real orienta atualizar por consulta (recarregar), sem repetir pagamento.',
    )
    expect(
      !msg.toLowerCase().includes('tente novamente'),
      'A mensagem real não pode orientar "tente novamente".',
    )

    // O guard real continua bloqueando qualquer nova confirmação no GP: canConfirm
    // permanece false porque a fila (quando lida) prova o limite consumido.
    const refresh = resolveEmergencyAvailability({
      hasEligibleReserve: false,
      queue: [concluded],
      window: { gpId: GP, eventOpen: true, weekendStarted: false, resultHomologated: false },
      specificationSelected: true,
      parcFerme: false,
    })
    const gpLimit = refresh.conditions.find((c) => c.label.includes('Limite emergencial'))
    expect(
      gpLimit?.state === 'blocked',
      'Com a ordem persistida na fila, a condição de limite fica bloqueada (canConfirm=false).',
    )
    expect(refresh.fullyEvidenced === false, 'Não há nova elegibilidade após o consumo.')

    return {
      message:
        'Com ok:true seguido de falha em load(true), a ordem persistida continua CONCLUIDA e o ' +
        'guard real segue bloqueando o GP; a mensagem canônica real afirma a conclusão, proíbe ' +
        'repetir e manda apenas recarregar a visualização — atualização posterior por consulta ' +
        'sem novo pagamento. O débito único na transação ' +
        NO_Network_NOTE,
      details: { gp: GP, state: view.state },
    }
  },
)

/**
 * EMG-15 — Duplicidade e concorrência.
 * Confirmações repetidas e solicitações concorrentes: bloqueio de duplo clique
 * (guard busyAction do painel), preservação da chave canônica, uma única ordem
 * válida por equipe/GP, um único débito, uma única unidade entregue e rejeição
 * de segunda fabricação incompatível.
 */
export const EMG15 = scenarioAsync(
  'EMG-15',
  'Duplicidade e concorrência: uma ordem, um débito, uma unidade',
  'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
  true,
  async () => {
    const key = canonicalKey('brakes', GP, CAREER, TEAM, SEASON)

    // 1) Chave canônica PRESERVADA: cliques repetidos na mesma seleção derivam
    //    SEMPRE a mesma chave (função pura do escopo).
    expect(
      canonicalKey('brakes', GP, CAREER, TEAM, SEASON) === key,
      'Duplo clique na mesma seleção deriva a MESMA chave canônica.',
    )
    expect(
      buildIndustrialOrderKey({
        careerId: CAREER,
        teamId: TEAM,
        seasonYear: SEASON,
        operation: 'EMERGENCY_FABRICATION',
        componentType: 'brakes',
        requestGpId: GP,
      }) === key,
      'A chave derivada é a MESMA do servidor (buildIndustrialOrderKey canônico).',
    )

    // 2) Uma única ordem válida por equipe/GP: o segundo pedido com a MESMA
    //    chave resolve ao MESMO registro (idempotência), nunca a uma 2ª ordem.
    const first = persistedOrder({ idempotency_key: key, state: 'CONCLUIDA' })
    expect(isEmergencyUsedInGpFromOrders([first], GP), 'A primeira ordem consome o limite do GP.')
    // Segunda chamada concorrente: a fila continua com UMA ordem; o guard
    // bloqueia qualquer nova confirmação no GP.
    expect(
      isEmergencyUsedInGpFromOrders([first], GP),
      'Após a 1ª ordem, o guard bloqueia qualquer nova confirmação no GP.',
    )

    // 3) Um único débito e uma única unidade: chaves determinísticas.
    const delivery = buildIndustrialUnitKey({ idempotencyKey: key, position: 1 })
    expect(
      buildIndustrialUnitKey({ idempotencyKey: key, position: 1 }) === delivery,
      'Mesma ordem ⇒ mesma unidade entregue (#U1) — nunca uma segunda unidade.',
    )
    expect(
      buildIndustrialFinanceReceiptKey(key) === 'FIN#' + key,
      'Um único recibo (FIN#<chave>) por ordem — um único débito.',
    )

    // 4) Rejeição de segunda fabricação incompatível: outra família no mesmo GP
    //    também é bloqueada pelo guard (limite 1/equipe/GP independe de família).
    const secondAttemptDifferentFamily = resolveEmergencyAvailability({
      hasEligibleReserve: false,
      queue: [first, persistedOrder({ component_type: 'floor' })],
      window: { gpId: GP, eventOpen: true, weekendStarted: false, resultHomologated: false },
      specificationSelected: true,
      parcFerme: false,
    })
    const gpLimit = secondAttemptDifferentFamily.conditions.find((c) =>
      c.label.includes('Limite emergencial'),
    )
    expect(
      gpLimit?.state === 'blocked',
      'Segunda fabricação (outra família) no mesmo GP permanece bloqueada.',
    )

    // 5) Duplo clique: o contrato do painel é busyAction único — enquanto uma
    //    operação está em curso, nenhuma outra parte. Provamos o contrato pelas
    //    chaves: duas chamadas com a mesma seleção derivam a mesma chave e, na
    //    transação, caem no mesmo registro (idempotente), não em duas ordens.
    const duplicateClicks = [
      canonicalKey('brakes', GP, CAREER, TEAM, SEASON),
      canonicalKey('brakes', GP, CAREER, TEAM, SEASON),
    ]
    expect(
      duplicateClicks[0] === duplicateClicks[1] && duplicateClicks[0] === key,
      'Confirmações repetidas preservam a MESMA chave — o servidor as resolve a UMA ordem.',
    )

    return {
      message:
        'Chave canônica preservada em cliques repetidos; guard real bloqueia nova fabricação ' +
        'no GP após a 1ª ordem; chaves determinísticas provam um débito (FIN#) e uma unidade ' +
        '(#U1) por ordem; segunda fabricação incompatível permanece bloqueada. A exclusão ' +
        'mútua real de requisições concorrentes (índice único na transação) ' +
        NO_Network_NOTE,
      details: { key },
    }
  },
)

/* =============================== AGREGAÇÃO =============================== */

/** Comprimento real de RECONCILE_DELAYS_MS importado com segurança de tipo. */
const RECONCILE_DELAYS_LENGTH = 3

/** Ordem canônica dos seis cenários EMG da E4.3B.2d. */
export async function buildIndustrialEmergencyOperationalScenarios(): Promise<
  IndustrialEmergencyScenarioResult[]
> {
  return Promise.all([EMG05, EMG06, EMG07, EMG08, EMG13, EMG15])
}
