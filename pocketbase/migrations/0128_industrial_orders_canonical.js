// pocketbase/migrations/0128_industrial_orders_canonical.js
// APEX 2.01 — Engenharia V2, Etapa E2: PERSISTÊNCIA DAS ORDENS INDUSTRIAIS
// E DOS CICLOS PRODUTIVOS (Política Industrial V1).
//
// Migração ADITIVA (duas coleções novas + índices). NÃO modifica industrialPolicy,
// rd_projects, car_components, career_state, inventário, PU nem ledger financeiro.
// Não insere dados (nenhuma ordem real ou fictícia é criada aqui).
//
// Contrato: src/services/industrialPolicy.ts (E1, intocado) +
// src/services/industrialPersistence.ts (E2, camada de persistência).
//
// industrial_orders — uma ordem industrial (fabricação | revisão | emergencial):
// - IDENTIFICADOR ÚNICO: o id do registro (gerado pelo banco); a CHAVE DE
//   IDEMPOTÊNCIA (idempotency_key) é o identificador canônico e determinístico
//   da solicitação (mesma entrada ⇒ mesma chave), com índice ÚNICO — nenhuma
//   ordem duplicada, nem sob reprocessamento ou requisições concorrentes.
// - Campos derivados (custos, pontos, progresso, quantidades, estados) são
//   gravados SOMENTE pelo backend (rotas autorizadas do pb_hooks); o cliente
//   NÃO tem create/update/delete (regras nulas).
//
// industrial_cycle_receipts — recibo do ciclo produtivo por GP:
// - Índice ÚNICO por carreira+equipe+temporada+GP (e pela chave canônica de
//   ciclo da E1): um mesmo GP NUNCA concede capacidade duas vezes.
//
// Regras de acesso (mesmo padrão da 0125):
// - list/view: dono do registro (user_id) ou papéis administrativos.
// - create/update/delete: NULOS — a escrita acontece SOMENTE pelas rotas
//   autorizadas do servidor (pb_hooks, $app.save), que derivam custos,
//   capacidade, progresso e estados das configurações canônicas.

migrate(
  (app) => {
    const careersId = app.findCollectionByNameOrId('careers').id
    const usersId = '_pb_users_auth_'

    const ownerListRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)"

    // ------------------------------------------------------------------
    // Coleção 1: industrial_orders
    // ------------------------------------------------------------------
    let orders = null
    try {
      orders = app.findCollectionByNameOrId('industrial_orders')
    } catch (_) {
      orders = null
    }
    if (!orders) {
      orders = new Collection({
        name: 'industrial_orders',
        type: 'base',
        listRule: ownerListRule,
        viewRule: ownerListRule,
        // Escrita NUNCA pelo cliente: null = somente o backend ($app.save).
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'career_id',
            type: 'relation',
            required: true,
            collectionId: careersId,
            maxSelect: 1,
          },
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersId,
            maxSelect: 1,
          },
          { name: 'team_id', type: 'text', required: true, maxSize: 30 },
          { name: 'season_year', type: 'number', required: true, onlyInt: true },
          // Chave de idempotência canônica e determinística da solicitação
          // (identificador único da ordem no escopo autorizado).
          { name: 'idempotency_key', type: 'text', required: true, maxSize: 200 },
          // Tipo de operação (Política Industrial V1).
          {
            name: 'operation',
            type: 'select',
            required: true,
            values: ['FABRICATION', 'REVISION', 'EMERGENCY_FABRICATION'],
            maxSelect: 1,
          },
          // Família do componente (uma das 8 não-PU da E1).
          { name: 'component_type', type: 'text', required: true, maxSize: 30 },
          // Especificação técnica vinculada (quando aplicável — canonical id da D1).
          { name: 'specification_id', type: 'text', maxSize: 120 },
          // Unidade física vinculada (apenas revisão — serial preservado).
          { name: 'physical_unit_id', type: 'text', maxSize: 120 },
          { name: 'quantity_requested', type: 'number', required: true, onlyInt: true },
          { name: 'quantity_completed', type: 'number', required: false, onlyInt: true },
          // Custos e pontos — SEMPRE derivados pelo backend (config canônica).
          { name: 'unit_cost_authorized', type: 'number', required: true, onlyInt: false },
          { name: 'total_cost_authorized', type: 'number', required: true, onlyInt: false },
          { name: 'points_required', type: 'number', required: true, onlyInt: true },
          { name: 'points_consumed', type: 'number', required: false, onlyInt: true },
          // Prioridade na fila (menor = primeiro; empate resolve por chave).
          { name: 'queue_priority', type: 'number', required: false, onlyInt: true },
          // Máquina de estados operacionais (E2, seção 3).
          {
            name: 'state',
            type: 'select',
            required: true,
            values: ['AGUARDANDO_AUTORIZACAO', 'NA_FILA', 'EM_EXECUCAO', 'CONCLUIDA', 'CANCELADA'],
            maxSelect: 1,
          },
          // Estado da autorização financeira (execução financeira é a E3).
          {
            name: 'finance_state',
            type: 'select',
            required: true,
            values: ['PENDENTE', 'AUTORIZADA', 'REJEITADA'],
            maxSelect: 1,
          },
          // Referência futura ao lançamento financeiro (E3 — permanece vazia na E2).
          { name: 'finance_entry_id', type: 'text', maxSize: 80 },
          { name: 'request_gp_id', type: 'text', maxSize: 60 },
          { name: 'start_gp_id', type: 'text', maxSize: 60 },
          { name: 'completion_gp_id', type: 'text', maxSize: 60 },
          // Progresso individual por unidade: [{unitId, position, pointsRequired,
          // pointsDone, workCompleted, delivered}] — delivered permanece false
          // na E2 (entrega física é a E3; NADA é criado em car_components).
          { name: 'unit_progress', type: 'json', maxSize: 500_000 },
          // Histórico de alterações (append-only).
          { name: 'history', type: 'json', maxSize: 500_000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          // IDEMPOTÊNCIA da solicitação: a mesma entrada nunca gera duas ordens
          // (mesmo sob reprocessamento ou requisições concorrentes).
          'CREATE UNIQUE INDEX idx_ind_order_idem ON industrial_orders (idempotency_key)',
          // Uma única revisão ATIVA da mesma unidade por temporada (parcial:
          // canceladas ficam de fora — impede revisões simultâneas da peça).
          "CREATE UNIQUE INDEX idx_ind_order_revision_unit ON industrial_orders (career_id, team_id, season_year, physical_unit_id) WHERE operation = 'REVISION' AND state NOT IN ('CANCELADA')",
          // Limite de 1 fabricação emergencial por equipe e GP (parcial).
          "CREATE UNIQUE INDEX idx_ind_order_emergency_gp ON industrial_orders (career_id, team_id, season_year, request_gp_id) WHERE operation = 'EMERGENCY_FABRICATION' AND state NOT IN ('CANCELADA')",
          'CREATE INDEX idx_ind_orders_career ON industrial_orders (career_id)',
          'CREATE INDEX idx_ind_orders_scope ON industrial_orders (career_id, team_id, season_year, state)',
        ],
      })
      app.save(orders)
    }

    // ------------------------------------------------------------------
    // Coleção 2: industrial_cycle_receipts
    // ------------------------------------------------------------------
    let receipts = null
    try {
      receipts = app.findCollectionByNameOrId('industrial_cycle_receipts')
    } catch (_) {
      receipts = null
    }
    if (!receipts) {
      receipts = new Collection({
        name: 'industrial_cycle_receipts',
        type: 'base',
        listRule: ownerListRule,
        viewRule: ownerListRule,
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'career_id',
            type: 'relation',
            required: true,
            collectionId: careersId,
            maxSelect: 1,
          },
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersId,
            maxSelect: 1,
          },
          { name: 'team_id', type: 'text', required: true, maxSize: 30 },
          { name: 'season_year', type: 'number', required: true, onlyInt: true },
          // Identificador canônico do GP (mesma normalização da E1).
          { name: 'gp_id', type: 'text', required: true, maxSize: 60 },
          // Chave canônica de ciclo (buildIndustrialCycleKey da E1).
          { name: 'cycle_key', type: 'text', required: true, maxSize: 200 },
          // Capacidade calculada (2 + Fábrica + Estrutura), consumida e ociosa.
          { name: 'capacity_points', type: 'number', required: true, onlyInt: true },
          { name: 'consumed_points', type: 'number', required: false, onlyInt: true },
          { name: 'idle_points', type: 'number', required: false, onlyInt: true },
          // Ordens processadas e resultados do processamento (E1, formato
          // IndustrialQueueCycleResult — sem duplicar o motor).
          { name: 'processed_order_ids', type: 'json', maxSize: 200_000 },
          { name: 'results', type: 'json', maxSize: 1_000_000 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          // IDEMPOTÊNCIA DO CICLO NO BANCO: o mesmo GP nunca concede capacidade
          // duas vezes (chave canônica da E1 + escopo carreira/equipe/temporada/GP).
          'CREATE UNIQUE INDEX idx_ind_cycle_key ON industrial_cycle_receipts (cycle_key)',
          'CREATE UNIQUE INDEX idx_ind_cycle_gp ON industrial_cycle_receipts (career_id, team_id, season_year, gp_id)',
          'CREATE INDEX idx_ind_cycle_career ON industrial_cycle_receipts (career_id)',
        ],
      })
      app.save(receipts)
    }
  },
  (app) => {
    // Reversão: remove apenas as coleções criadas nesta migração.
    try {
      app.delete(app.findCollectionByNameOrId('industrial_cycle_receipts'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('industrial_orders'))
    } catch (_) {}
  },
)
