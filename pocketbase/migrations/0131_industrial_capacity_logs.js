// 0131 — APEX 2.01 — E3-B2-B-R1: CONTRATO DE CAPACIDADE HISTÓRICA.
//
// LACUNA DECLARADA EXPRESSAMENTE (item 4 da E3-B2-B-R1): NÃO existe hoje
// mecanismo persistido que comprove os níveis de Fábrica e Estrutura
// Industrial VIGENTES NO INSTANTE do encerramento oficial de um GP
// (facilities_state em career_state é estado CORRENTE; `updated` é mutável
// e proibido como evidência temporal). Este contrato NÃO INVENTA valores
// históricos: ele apenas cria o registro persistido dos níveis vigentes por
// ciclo, para que a captura real no fechamento oficial — e o uso dele na
// recuperação de ciclos pendentes — seja implementado na E3-B2-B-R2.
//
// O hook industrial_orders.js (process-cycle) JÁ grava nesta coleção quando o
// ciclo é processado dentro da janela do encerramento (evidência
// PROCESS_CYCLE_AT_OFFICIAL_CLOSE). A gravação no ATO do encerramento oficial
// (teamManagement.ts → advanceNextRound/closeWeekend) e o consumo dela na
// recuperação tardia são o trabalho da E3-B2-B-R2 — não desta rodada.
//
// RLS: leitura pela carreira dona (ou admin); escrita EXCLUSIVA do servidor.
migrate(
  (app) => {
    const has = (() => {
      try {
        app.findCollectionByNameOrId('industrial_cycle_capacity_logs')
        return true
      } catch (_) {
        return false
      }
    })()
    if (has) return
    const careersId = app.findCollectionByNameOrId('careers').id
    const logs = new Collection({
      name: 'industrial_cycle_capacity_logs',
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
        { name: 'gp_id', type: 'text', required: true },
        { name: 'round', type: 'number', onlyInt: true },
        { name: 'factory_level', type: 'number', onlyInt: true },
        { name: 'industrial_structure_level', type: 'number', onlyInt: true },
        { name: 'capacity_points', type: 'number', onlyInt: true },
        { name: 'evidence_source', type: 'text' },
        { name: 'captured_at', type: 'date', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ind_cap_log_cycle ON industrial_cycle_capacity_logs (career_id, team_id, season_year, gp_id)',
      ],
    })
    app.save(logs)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('industrial_cycle_capacity_logs'))
    } catch (_) {
      // nada a reverter
    }
  },
)
