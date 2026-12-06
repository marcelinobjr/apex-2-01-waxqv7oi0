// 0132 — APEX 2.01 — E3-B2-B-R2A: DISTINÇÃO ENTRE EVIDÊNCIA REAL E BACKFILL.
//
// Problema: a migração 0130 (já aplicada, intocada) fez backfill de
// official_closed_at nos eventos COMPLETED com homologação usando O INSTANTE
// DA MIGRAÇÃO — isso NÃO é evidência do encerramento real do GP. A partir da
// E3-B2-B-R2A a capacidade histórica é capturada pelo SERVIDOR no ato do
// encerramento oficial (industrial_capacity_capture.js) e o process-cycle usa
// EXCLUSIVAMENTE essa evidência.
//
// Solução (somente aditiva): coleção server-write-only
// industrial_event_close_evidence que registra a PROVA REAL de encerramento de
// cada evento (instante oficial + origem da captura). Eventos preenchidos por
// backfill NÃO recebem registro aqui — a AUSÊNCIA de prova real é o que torna
// o evento INELEGÍVEL para produção retroativa, sem inventar histórico, sem
// flag no evento homologado e sem alterar a 0130.
//
// Nenhum dado real é movimentado nesta migração (nenhum backfill aqui): os
// registros de prova são criados apenas pelo SERVIDOR, no encerramento oficial
// com INDUSTRIAL_ORDERS_ENABLED ativo — e nenhum existe enquanto os gates
// permanecerem false.
//
// RLS: leitura pela carreira dona (ou admin); escrita EXCLUSIVA do servidor.
migrate(
  (app) => {
    const has = (() => {
      try {
        app.findCollectionByNameOrId('industrial_event_close_evidence')
        return true
      } catch (_) {
        return false
      }
    })()
    if (has) return
    const careersId = app.findCollectionByNameOrId('careers').id
    const evidence = new Collection({
      name: 'industrial_event_close_evidence',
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
        { name: 'season_id', type: 'text', required: true },
        { name: 'event_id', type: 'text', required: true },
        { name: 'season_year', type: 'number', required: true, onlyInt: true },
        { name: 'round', type: 'number', required: true, onlyInt: true },
        { name: 'gp_id', type: 'text', required: true },
        { name: 'official_closed_at', type: 'date', required: true },
        {
          name: 'evidence_source',
          type: 'text',
          required: true,
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        // Um único registro de prova por evento — imutável por desenho
        // (create-only, escrita nula para o cliente, nunca atualizado).
        'CREATE UNIQUE INDEX idx_ind_close_evidence_event ON industrial_event_close_evidence (event_id)',
      ],
    })
    app.save(evidence)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('industrial_event_close_evidence'))
    } catch (_) {
      // nada a reverter
    }
  },
)
