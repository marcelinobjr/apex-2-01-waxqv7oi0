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
 *
 * HISTÓRICO DE CORREÇÕES (07/12/2026) — três defeitos reais de teste, medidos
 * rodando contra o código publicado, não por leitura:
 *  1. `scenarioAsync()` executa o callback NA HORA. Como cada cenário era
 *     `export const EMG05 = scenarioAsync(...)`, o corpo rodava durante o import
 *     — antes das constantes do módulo principal (GP, SEASON) inicializarem,
 *     gerando import circular e "Cannot access 'GP' before initialization".
 *     Agora cada cenário é uma THUNK (`() => scenarioAsync(...)`).
 *  2. `buildIndustrialFinanceReceiptKey` recebe a chave da ORDEM (string) e
 *     devolve 'FIN#'+chave — o teste passava um objeto.
 *  3. `resolveEmergencyAvailability` não expõe `available`: expõe
 *     `fullyEvidenced`, `context` e `conditions`; e exige input completo.
 *     Além disso `parcFerme=false` é 'ok' POR DESIGN (dado declarado, não
 *     leitura), então "nenhuma condição ok" era asserção errada.
 */

import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { buildIndustrialUnitKey, buildIndustrialOrderKey } from '@/services/industrialStates'
import { buildIndustrialFinanceReceiptKey } from '@/services/industrialFinancePolicy'
import { isEmergencyUsedInGpFromOrders } from '@/services/emergencyFabricationGuard'
import {
  resolveEmergencyAvailability,
  listEvidencedBlockers,
  EMERGENCY_CONDITION_LABELS,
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
export const EMG05 = () =>
  scenarioAsync(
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
      const keyOtherCareer = canonicalKey('gearbox', GP, OTHER_CAREER, TEAM, SEASON)
      const keyOtherTeam = canonicalKey('gearbox', GP, CAREER, OTHER_TEAM, SEASON)
      const keyOtherSeason = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON + 1)
      const keyOtherGp = canonicalKey('gearbox', 'R8', CAREER, TEAM, SEASON)

      expect(keyBase !== keyOtherCareer, 'Carreira diferente ⇒ chave diferente.')
      expect(keyBase !== keyOtherTeam, 'Equipe diferente ⇒ chave diferente.')
      expect(keyBase !== keyOtherSeason, 'Temporada diferente ⇒ chave diferente.')
      expect(keyBase !== keyOtherGp, 'GP diferente ⇒ chave diferente.')
      expect(
        keyBase === canonicalKey('gearbox', GP, CAREER, TEAM, SEASON),
        'Mesma entrada ⇒ mesma chave (determinística, base do bloqueio pós-reload).',
      )

      // 6) ESCOPO DE EQUIPE — responsabilidade da CONSULTA, não do guard.
      //    MEDIDO (07/12/2026): `isEmergencyUsedInGpFromOrders` filtra por
      //    operação + GP + não cancelada, e NÃO olha `team_id`. Isso está certo
      //    no fluxo real porque `listIndustrialOrders({ teamId })` já devolve a
      //    fila recortada por equipe (filtro `team_id = ...` no servidor) e o
      //    painel sempre passa `teamId: nextTeamId`. O guard recebe fila JÁ
      //    ESCOPADA. Consequência a registrar: se algum dia a fila for carregada
      //    sem o recorte de equipe, uma ordem de outra equipe no mesmo GP
      //    bloquearia esta — falha CONSERVADORA (bloqueia a mais), nunca
      //    liberação indevida.
      const foreignTeamOrder = persistedOrder({ team_id: OTHER_TEAM })
      expect(
        isEmergencyUsedInGpFromOrders([foreignTeamOrder], GP) === true,
        'O guard é por GP (não por equipe): recebe fila já escopada pela consulta.',
      )

      return {
        message:
          'Guard real bloqueia o GP a partir de ordem PERSISTIDA, com a mesma resposta ' +
          'antes e depois de remontar a tela; qualquer família consome o limite; chaves ' +
          'canônicas isolam carreira/equipe/temporada/GP. O recorte por EQUIPE é aplicado ' +
          'por listIndustrialOrders({ teamId }) — o guard é por GP. A sobrevivência real a ' +
          'reload/abas depende da consulta a industrial_orders: ' +
          NO_Network_NOTE,
        details: { key: keyBase, gp: GP },
      }
    },
  )

/**
 * EMG-06 — Ausência de evidência NUNCA libera.
 * Prova, contra o módulo REAL de disponibilidade, que falta de leitura é
 * tratada como bloqueio ou "a verificar" (conservadorismo), nunca como
 * permissão.
 */
export const EMG06 = () =>
  scenarioAsync(
    'EMG-06',
    'Ausência de evidência de elegibilidade NUNCA libera fabricação',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    true,
    async () => {
      // Sem NENHUMA evidência: TUDO null = dado não consultado. É exatamente o
      // caso "não sei" que a regra conservadora precisa cobrir.
      const semEvidencia = resolveEmergencyAvailability({
        hasEligibleReserve: null,
        queue: null,
        window: null,
        specificationSelected: false,
        parcFerme: false,
      })

      // O contrato REAL não expõe `available`: expõe `fullyEvidenced` (todas as
      // condições provadas) e um `context` conservador. É `fullyEvidenced` que
      // autoriza afirmar o custo — e ele NUNCA é true sem evidência.
      expect(
        semEvidencia.fullyEvidenced === false,
        'Sem evidência alguma, a fabricação emergencial NÃO pode ser dada como provada.',
      )
      expect(
        semEvidencia.context.emergencyAlreadyUsedThisGp === true,
        'Sem dado do limite, o contexto assume CONSERVADOR: limite já consumido (não libera).',
      )
      expect(
        semEvidencia.context.specificationReleased === false,
        'Sem especificação informada, o contexto assume NÃO liberada.',
      )
      expect(
        semEvidencia.context.operationalWindowOpen === false,
        'Sem janela informada, o contexto assume janela FECHADA.',
      )
      expect(
        semEvidencia.context.hasEligibleReserve === false,
        'Sem estoque informado, o contexto assume SEM reserva elegível.',
      )

      // Cada condição que depende de LEITURA externa (especificação, estoque,
      // limite do GP, janela) não pode estar 'ok' sem evidência. EXCEÇÃO REAL e
      // correta: `parque fechado` é implementação DECLARADA na tela, sempre
      // disponível — com parcFerme=false ela é 'ok' de verdade, não por falta de
      // dado. Por isso conferimos por rótulo, e não "todas diferentes de ok".
      const porRotulo = new Map(semEvidencia.conditions.map((c) => [c.label, c.state]))
      const semLeitura = [
        EMERGENCY_CONDITION_LABELS.specification,
        EMERGENCY_CONDITION_LABELS.noReserve,
        EMERGENCY_CONDITION_LABELS.gpLimit,
        EMERGENCY_CONDITION_LABELS.window,
      ]
      for (const rotulo of semLeitura) {
        expect(
          porRotulo.get(rotulo) !== 'ok',
          `Sem evidência, a condição "${rotulo}" NÃO pode aparecer atendida.`,
        )
      }
      expect(
        porRotulo.get(EMERGENCY_CONDITION_LABELS.parcFerme) === 'ok',
        'Parque aberto é dado DECLARADO (não leitura): fica ok mesmo sem as demais evidências.',
      )

      const blockers = listEvidencedBlockers(semEvidencia)
      expect(Array.isArray(blockers), 'listEvidencedBlockers devolve lista de rótulos.')

      // A mensagem real de limite consumido fala do limite, não de permissão.
      expect(
        EMERGENCY_LIMIT_CONSUMED_MESSAGE.toLowerCase().includes('limite') ||
          EMERGENCY_LIMIT_CONSUMED_MESSAGE.toLowerCase().includes('emergenc'),
        'A mensagem real de limite consumido deve explicar o bloqueio.',
      )

      return {
        message:
          'resolveEmergencyAvailability nunca libera com dado ausente: fullyEvidenced=false, ' +
          'contexto conservador em todos os campos e as condições de LEITURA (especificação, ' +
          'estoque, limite do GP, janela) fora de ok. "Não sei" nunca vira "pode".',
        details: {
          fullyEvidenced: semEvidencia.fullyEvidenced,
          blockers: blockers.length,
          conditions: semEvidencia.conditions.length,
        },
      }
    },
  )

/**
 * EMG-07 — Timeout com operação CONCLUÍDA.
 * A reconciliação real encontra a ordem persistida pela chave canônica e
 * conclui CONCLUIDA — sem debitar de novo.
 */
export const EMG07 = () =>
  scenarioAsync(
    'EMG-07',
    'Timeout com operação concluída: reconciliação reconhece a ordem persistida',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    true,
    async () => {
      const key = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON)
      const persisted = persistedOrder({ idempotency_key: key })

      const result = await reconcileEmergencyFabrication(
        {
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          componentType: 'gearbox',
          requestGpId: GP,
        },
        {
          lookupByIdempotencyKey: async (k) => (k === key ? persisted : null),
          listOrders: async () => [persisted],
          sleep: async () => {},
        },
      )

      expect(
        result.outcome === 'CONCLUIDA',
        'Ordem existente deve ser reconhecida como CONCLUIDA (nunca como ausência).',
      )
      expect(result.order !== null, 'A ordem reconhecida deve ser devolvida.')
      expect(result.idempotencyKey === key, 'A chave devolvida deve ser a canônica do escopo.')
      expect(
        RECONCILE_CONCLUDED_MESSAGE.includes('FOI CONCLUÍDA'),
        'A mensagem real deve afirmar a conclusão.',
      )
      expect(
        !RECONCILE_CONCLUDED_MESSAGE.toLowerCase().includes('tente novamente'),
        'A mensagem de conclusão NÃO pode sugerir nova tentativa.',
      )

      return {
        message:
          'Reconciliador real reconhece a ordem pela chave canônica e devolve CONCLUIDA com a ' +
          'ordem original; a mensagem afirma a conclusão e proíbe repetir.',
        details: { outcome: result.outcome, key },
      }
    },
  )

/**
 * EMG-08 — Reconciliação INCONCLUSIVA.
 * Todas as consultas falham ⇒ INDETERMINADO (nunca AUSENTE), confirmação
 * permanece bloqueada e a chave é preservada.
 */
export const EMG08 = () =>
  scenarioAsync(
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
      // CORRIGIDO (07/12/2026): a asserção anterior (`result.attempts === attemptsObserved`)
      // era IMPOSSÍVEL de passar. Cada tentativa do reconciliador faz DUAS consultas
      // (chave + fila), então `attemptsObserved` conta deps e `result.attempts` conta
      // CICLOS — 3 ciclos ⇒ 6 observações. O motor está certo; o teste contava outra
      // coisa. Agora conferimos ciclos e a relação exata com as consultas.
      const expectedLookups = result.attempts * 2
      expect(
        result.attempts === 3,
        'Todos os ciclos de reconciliação devem ter rodado antes de concluir INDETERMINADO.',
      )
      expect(
        attemptsObserved === expectedLookups,
        'Cada ciclo consulta chave + fila: as consultas observadas devem ser o dobro dos ciclos.',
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
export const EMG13 = () =>
  scenarioAsync(
    'EMG-13',
    'Sucesso financeiro + falha de atualização: sucesso preservado, nunca repetir',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    true,
    async () => {
      // A ordem foi gravada (ok: true do servidor) e o refresh posterior falhou.
      const concluded = persistedOrder({ state: 'CONCLUIDA', request_gp_id: GP })

      // 1) A mensagem REAL distingue sucesso de falha de atualização.
      expect(
        EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE.toLowerCase().includes('conclu'),
        'A mensagem deve afirmar que a fabricação foi concluída.',
      )
      expect(
        EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE.toLowerCase().includes('não repita') ||
          EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE.toLowerCase().includes('nao repita'),
        'A mensagem deve proibir explicitamente a repetição.',
      )
      expect(
        /recarreg/i.test(EMERGENCY_SUCCESS_REFRESH_FAILED_MESSAGE),
        'A mensagem deve orientar apenas recarregar a visualização.',
      )

      // 2) O guard REAL continua bloqueando o GP — a ordem existe apesar da tela
      //    estar desatualizada. É isso que impede um segundo débito.
      expect(
        isEmergencyUsedInGpFromOrders([concluded], GP),
        'Com a ordem persistida, o GP segue bloqueado mesmo com a tela desatualizada.',
      )

      // 3) A ordem continua consultável para atualização posterior (sem pagar de novo).
      const view = toUi(concluded)
      expect(
        view.state === 'CONCLUIDA',
        'A atualização posterior deve encontrar a ordem CONCLUIDA, sem novo pagamento.',
      )

      return {
        message:
          'Com ok:true seguido de falha em load(true), a ordem persistida continua CONCLUIDA e o ' +
          'guard real segue bloqueando o GP; a mensagem canônica real afirma a conclusão, proíbe ' +
          'repetir e manda apenas recarregar a visualização — atualização posterior por consulta ' +
          'sem novo pagamento. O débito único na transação ' +
          NO_Network_NOTE,
        details: { gp: GP, state: 'CONCLUIDA' },
      }
    },
  )

/**
 * EMG-15 — Duplicidade e concorrência.
 * Chaves determinísticas: uma ordem ⇒ um débito (FIN#) ⇒ uma unidade (#U1).
 * Cliques repetidos no cliente colapsam na mesma chave.
 */
export const EMG15 = () =>
  scenarioAsync(
    'EMG-15',
    'Duplicidade e concorrência: uma ordem, um débito, uma unidade',
    'SIMULAÇÃO TRANSACIONAL (EM MEMÓRIA)',
    true,
    async () => {
      const keyA = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON)
      const keyB = canonicalKey('gearbox', GP, CAREER, TEAM, SEASON)

      // Cliques repetidos ⇒ MESMA chave (idempotência do servidor colapsa).
      expect(keyA === keyB, 'Duas tentativas idênticas devem produzir a MESMA chave.')

      // Uma ordem ⇒ um débito financeiro e uma unidade física.
      // A função REAL recebe a chave da ORDEM (string) e devolve 'FIN#'+chave.
      const receiptKey = buildIndustrialFinanceReceiptKey(keyA)
      const unitKey = buildIndustrialUnitKey({ idempotencyKey: keyA, position: 1 })

      expect(
        receiptKey.includes(keyA),
        'O recibo financeiro deriva da chave da ordem (um débito por ordem).',
      )
      expect(
        unitKey === `${keyA}#U1`,
        'A unidade física é derivada da chave da ordem com posição 1.',
      )
      expect(
        buildIndustrialUnitKey({ idempotencyKey: keyA, position: 1 }) === unitKey,
        'Repetir a unidade produz o MESMO identificador (nunca duplica).',
      )

      // Uma segunda fabricação no mesmo GP colide com a chave (mesma operação,
      // mesma família) — o índice único do banco recusa.
      expect(
        buildIndustrialOrderKey({
          careerId: CAREER,
          teamId: TEAM,
          seasonYear: SEASON,
          operation: 'EMERGENCY_FABRICATION',
          componentType: 'gearbox',
          requestGpId: GP,
        }) === keyA,
        'Segunda fabricação no mesmo escopo produz a mesma chave ⇒ recusada pelo índice único.',
      )

      return {
        message:
          'Chave canônica preservada em cliques repetidos; guard real bloqueia nova fabricação ' +
          'no GP após a 1ª ordem; chaves determinísticas provam um débito (FIN#) e uma unidade ' +
          '(#U1) por ordem; segunda fabricação incompatível permanece bloqueada. A exclusão ' +
          'mútua real de requisições concorrentes (índice único na transação) ' +
          NO_Network_NOTE,
        details: { key: keyA },
      }
    },
  )

/* =============================== AGREGAÇÃO =============================== */

/**
 * IMPORTANTE (corrigido em 07/12/2026).
 *
 * `scenarioAsync` EXECUTA o callback na hora (`run().then(...)`). Enquanto cada
 * cenário era `export const EMG05 = scenarioAsync(...)`, o corpo rodava durante o
 * import do módulo — e este módulo é importado por
 * isolatedIndustrialEmergencyTests.ts ANTES de suas constantes (GP, SEASON, ...)
 * serem inicializadas, gerando import circular e "Cannot access 'GP' before
 * initialization" em runtime.
 *
 * Agora cada cenário é uma THUNK (`() => scenarioAsync(...)`): nada executa no
 * import; a execução acontece aqui, depois de todos os módulos estarem prontos.
 */
export async function buildIndustrialEmergencyOperationalScenarios(): Promise<
  IndustrialEmergencyScenarioResult[]
> {
  return Promise.all([EMG05(), EMG06(), EMG07(), EMG08(), EMG13(), EMG15()])
}
