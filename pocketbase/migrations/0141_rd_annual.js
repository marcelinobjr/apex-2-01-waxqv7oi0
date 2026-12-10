// 0141 — APEX 2.01 — M6: PROGRAMA ANUAL (desenvolvimento do monoposto seguinte).
//
// Coleção rd_annual_projects: um projeto ESTRUTURAL por equipe/temporada-alvo.
// Escrita exclusiva do servidor (create/update/delete nulos), como as demais
// coleções históricas.
//
// O QUE ESTA COLEÇÃO NÃO FAZ:
//  - não fabrica peça física;
//  - não instala componente;
//  - não altera o carro atual;
//  - não consome a política industrial.
// Ela guarda a DECISÃO e o CONCEITO destinado à próxima temporada; a promoção
// desse conceito é da etapa G.
//
// regulation_snapshot congela o regulamento no momento da autorização: mudar a
// configuração depois não altera projeto já aberto nem projeto congelado.

migrate(
  (app) => {
    const existe = (() => {
      try {
        app.findCollectionByNameOrId('rd_annual_projects')
        return true
      } catch (_) {
        return false
      }
    })()
    if (existe) return

    const careersId = app.findCollectionByNameOrId('careers').id
    const projetos = new Collection({
      name: 'rd_annual_projects',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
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
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
        },
        { name: 'team_id', type: 'text', required: true },
        // temporada de origem (em que o projeto foi aberto) e alvo (a do carro)
        { name: 'origin_season', type: 'number', required: true, onlyInt: true },
        { name: 'target_season', type: 'number', required: true, onlyInt: true },
        // CONTINUIDADE | EVOLUCAO | REFORMULACAO | REVOLUCAO
        { name: 'philosophy', type: 'text', required: true },
        // regulamento aplicado ao PRÓXIMO carro, congelado na autorização
        { name: 'regulation_snapshot', type: 'json', required: true },
        { name: 'regulation_code', type: 'text', required: true },
        { name: 'scope', type: 'text', required: true },
        // OPEN | RUNNING | FROZEN | ABANDONED
        { name: 'state', type: 'text', required: true },
        { name: 'authorized_investment', type: 'number', required: true },
        { name: 'consumed_investment', type: 'number', required: false },
        { name: 'total_gps', type: 'number', required: true, onlyInt: true },
        { name: 'duration_gps', type: 'number', required: true, onlyInt: true },
        { name: 'gps_processed', type: 'number', required: false, onlyInt: true },
        { name: 'progress_pct', type: 'number', required: false },
        { name: 'unlocked_after_gp', type: 'number', required: true, onlyInt: true },
        // resultado técnico: deltas por atributo, erro de conceito, evento
        { name: 'concept_result', type: 'json', required: false },
        { name: 'technical_reports', type: 'json', required: false },
        { name: 'frozen_at', type: 'date', required: false },
        { name: 'abandoned_at', type: 'date', required: false },
        // seed determinística do projeto — nunca muda
        { name: 'seed', type: 'text', required: true },
        { name: 'config_version', type: 'number', required: false, onlyInt: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        // UM projeto anual por equipe e temporada-alvo (a missão proíbe dois)
        'CREATE UNIQUE INDEX idx_annual_team_target ON rd_annual_projects (career_id, team_id, target_season)',
        'CREATE INDEX idx_annual_career ON rd_annual_projects (career_id, target_season)',
      ],
    })
    app.save(projetos)

    // marcas de processamento por GP — idempotência do avanço anual
    const existeMarca = (() => {
      try {
        app.findCollectionByNameOrId('rd_annual_gp_marks')
        return true
      } catch (_) {
        return false
      }
    })()
    if (!existeMarca) {
      const marcas = new Collection({
        name: 'rd_annual_gp_marks',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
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
            collectionId: '_pb_users_auth_',
            maxSelect: 1,
          },
          { name: 'annual_project_id', type: 'text', required: true },
          { name: 'event_id', type: 'text', required: true },
          { name: 'season_year', type: 'number', required: true, onlyInt: true },
          { name: 'round', type: 'number', required: true, onlyInt: true },
          { name: 'processing_key', type: 'text', required: true },
          { name: 'installment', type: 'number', required: false },
          { name: 'gps_after', type: 'number', required: false, onlyInt: true },
          { name: 'processed_at', type: 'date', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_annual_mark_key ON rd_annual_gp_marks (processing_key)',
          'CREATE INDEX idx_annual_mark_project ON rd_annual_gp_marks (annual_project_id)',
        ],
      })
      app.save(marcas)
    }

    console.log(
      '0141: rd_annual_projects e rd_annual_gp_marks criadas — escrita exclusiva do servidor.',
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('rd_annual_gp_marks'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('rd_annual_projects'))
    } catch (_) {}
  },
)
