// 0130 — APEX 2.01 — E3-B2-B-R1: CONSISTÊNCIA TEMPORAL DOS CICLOS INDUSTRIAIS.
//
// Evidência temporal oficial para o process-cycle (industrial_orders.js):
// 1) season_events.official_closed_at (DateField) — INSTANTE OFICIAL PERSISTIDO
//    do encerramento do GP, gravado pelo SERVIDOR no fechamento oficial
//    (status COMPLETED + homologatedResult). Nunca horário informado pelo
//    cliente, nunca o campo `updated`. Com results.homologatedResult presente,
//    eventos COMPLETED sem o novo campo recebem o horário de MIGRAÇÃO como
//    evidência conservadora (o encerramento ocorreu ANTES desta entrega —
//    qualquer ordem autorizada depois dela é posterior ao encerramento).
//    O backfill é idempotente: só toca COMPLETED com homologação e campo vazio.
// 2) industrial_activation_marks — MARCO DE ATIVAÇÃO da Engenharia V2,
//    persistido e controlado pelo SERVIDOR, no escopo
//    carreira+equipe+temporada. A simples existência de evento COMPLETED com
//    resultado homologado NÃO autoriza recuperação de capacidade de época em
//    que o sistema estava DESATIVADO: sem marco vigente, o ciclo é bloqueado
//    (pt-BR). NENHUM marco é criado para carreiras reais nesta rodada; os
//    gates permanecem false. RLS: a carreira lê o próprio marco; a escrita é
//    exclusivamente do SERVIDOR (create/update/delete = null).
//
// Regras preservadas: nenhum dado esportivo é alterado; nenhum gate ativado;
// índices únicos existentes (0128/0129) intocados.
migrate(
  (app) => {
    // --- 1) official_closed_at em season_events ---
    const eventsCol = app.findCollectionByNameOrId('season_events')
    if (!eventsCol.fields.getByName('official_closed_at')) {
      eventsCol.fields.add(new DateField({ name: 'official_closed_at' }))
    }
    // Índice de consulta temporal (não-único, idempotente).
    eventsCol.addIndex('idx_season_events_official_close', false, 'official_closed_at', '')
    app.save(eventsCol)

    // Backfill idempotente: apenas COMPLETED com homologação e campo vazio.
    app
      .db()
      .newQuery(`
    UPDATE season_events
    SET official_closed_at = '2026-12-06 00:00:00.000Z'
    WHERE status = 'COMPLETED'
      AND official_closed_at IS NULL
      AND results LIKE '%homologatedResult%'
  `)
      .execute()

    // --- 2) coleção do marco de ativação (sem registros nesta rodada) ---
    const careersId = app.findCollectionByNameOrId('careers').id
    const hasMarks = (() => {
      try {
        app.findCollectionByNameOrId('industrial_activation_marks')
        return true
      } catch (_) {
        return false
      }
    })()
    if (!hasMarks) {
      const marks = new Collection({
        name: 'industrial_activation_marks',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        createRule: null, // escrita EXCLUSIVA do servidor (hooks)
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
          { name: 'season_year', type: 'number', required: true, onlyInt: true },
          { name: 'activated_at', type: 'date', required: true },
          { name: 'activated_by', type: 'text', required: false },
          { name: 'note', type: 'text', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_ind_act_mark_scope ON industrial_activation_marks (career_id, team_id, season_year)',
        ],
      })
      app.save(marks)
    }
  },
  (app) => {
    const eventsCol = app.findCollectionByNameOrId('season_events')
    eventsCol.removeIndex('idx_season_events_official_close')
    if (eventsCol.fields.getByName('official_closed_at')) {
      eventsCol.fields.removeByName('official_closed_at')
    }
    app.save(eventsCol)
    try {
      const marks = app.findCollectionByNameOrId('industrial_activation_marks')
      app.delete(marks)
    } catch (_) {
      // nada a reverter
    }
  },
)
