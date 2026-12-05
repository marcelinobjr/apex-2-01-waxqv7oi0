// pocketbase/migrations/0125_component_specifications_canonical.js
// APEX 2.01 — Engenharia V2, Etapa D2-A: PERSISTÊNCIA CANÔNICA DAS ESPECIFICAÇÕES TÉCNICAS.
//
// Migração ADITIVA (coleção nova + índices). NÃO modifica rd_projects,
// car_components, career_state, inventário de PU nem ledger financeiro.
// NÃO preenche especificações V1 para componentes legados e NÃO reconstrói
// versões históricas por inferência (regra D1/B1/B2 preservada).
//
// Contrato: src/services/componentSpecificationRegistry.ts (Etapa D1).
//
// Índices (parciais — PocketBase/SQLite suportam WHERE em índices):
// - Único por (carreira, equipe, temporada, família, versão) APENAS para
//   especificações originadas de projeto de P&D (origin_project_id != '').
//   Especificações ORIGINAIS DE FÁBRICA (sem projeto de origem) ficam FORA
//   do índice parcial — múltiplas originais são permitidas por design.
// - Único por origin_project_id (parcial) — um mesmo projeto de P&D nunca
//   origina duas especificações (idempotência garantida PELO BANCO, inclusive
//   sob requisições concorrentes e reprocessamento).
//
// Regras de acesso:
// - list/view: dono do registro (user_id) ou papéis administrativos.
// - create: NULO — ninguém cria via API REST direta do cliente; a criação
//   acontece SOMENTE pela rota autorizada do servidor (pb_hooks, $app.save).
// - update/delete: NULO — cliente nunca altera ganhos, versões, custos,
//   projetos de origem nem estado de liberação. Especificação liberada é
//   imutável no resultado técnico; evolução cria NOVA especificação.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('component_specifications')
    } catch (_) {
      col = null
    }
    if (col) return // idempotente: nada a fazer se já existir

    const careersId = app.findCollectionByNameOrId('careers').id
    const rdId = (() => {
      try {
        return app.findCollectionByNameOrId('rd_projects').id
      } catch (_) {
        return ''
      }
    })()
    const usersId = '_pb_users_auth_'

    const ownerListRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)"

    col = new Collection({
      name: 'component_specifications',
      type: 'base',
      listRule: ownerListRule,
      viewRule: ownerListRule,
      // Criação e exclusão NUNCA pelo cliente (null = somente superusuários do
      // backend); a criação autorizada acontece na rota do pb_hooks.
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
        // Identificador canônico da especificação (buildSpecificationId da D1).
        { name: 'specification_id', type: 'text', required: true, maxSize: 120 },
        // Família do componente (uma das 8 não-PU do contrato D1).
        { name: 'component_type', type: 'text', required: true, maxSize: 30 },
        { name: 'component_label', type: 'text', maxSize: 120 },
        { name: 'version_number', type: 'number', required: true, onlyInt: true },
        { name: 'version_label', type: 'text', maxSize: 10 },
        // Projeto de P&D de origem (opcional: especificações de fábrica não têm).
        {
          name: 'origin_project_id',
          type: 'relation',
          required: false,
          collectionId: rdId,
          maxSelect: 1,
        },
        // Especificação predecessora (de onde esta versão derivou).
        { name: 'predecessor_specification_id', type: 'text', maxSize: 120 },
        // Atributos técnicos afetados (chaves canônicas de rdConfig).
        { name: 'target_attributes', type: 'json', maxSize: 200_000 },
        // Resultado técnico (imutável após a liberação).
        { name: 'technical_result', type: 'json', required: true, maxSize: 500_000 },
        {
          name: 'release_state',
          type: 'select',
          required: true,
          values: ['LIBERADA', 'AGUARDANDO_LIBERACAO', 'NAO_LIBERADA'],
          maxSelect: 1,
        },
        // Custo unitário NOMINAL de fabricação (custo canônico da família).
        { name: 'unit_fabrication_cost', type: 'number', required: true, onlyInt: false },
        // Histórico de origem (append-only).
        { name: 'origin_history', type: 'json', maxSize: 500_000 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        // Um mesmo projeto de P&D nunca origina duas especificações
        // (parcial: especificações de fábrica, sem projeto, ficam de fora).
        "CREATE UNIQUE INDEX idx_spec_origin_project ON component_specifications (origin_project_id) WHERE origin_project_id != ''",
        // Versão única por (carreira, equipe, temporada, família, versão)
        // para especificações originadas de P&D; especificações originais de
        // fábrica NÃO são bloqueadas por este índice (parcial).
        "CREATE UNIQUE INDEX idx_spec_version_unique ON component_specifications (career_id, team_id, season_year, component_type, version_number) WHERE origin_project_id != ''",
        'CREATE INDEX idx_spec_career ON component_specifications (career_id)',
        'CREATE INDEX idx_spec_scope ON component_specifications (career_id, team_id, season_year, component_type)',
        'CREATE INDEX idx_spec_key ON component_specifications (career_id, specification_id)',
      ],
    })
    app.save(col)
  },
  (app) => {
    // Reversão: remove apenas a coleção criada nesta migração.
    try {
      app.delete(app.findCollectionByNameOrId('component_specifications'))
    } catch (_) {}
  },
)
