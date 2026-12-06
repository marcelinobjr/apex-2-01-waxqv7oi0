// 0133 — APEX 2.01 — E3-B2-B-R2B.2: REGISTRO DE TENTATIVAS/INCONSISTÊNCIAS DA
// RECUPERAÇÃO AUTOMÁTICA SERVER-SIDE.
//
// Coleção SOMENTE ADITIVA usada pelo job industrial_cycle_recovery.js para
// persistir o estado de tentativas dos ciclos pendentes entre execuções:
//   - status TRANSIENT: falha transitória — nova tentativa no próximo tick,
//     com limite persistente de tentativas (o job compara `attempts`);
//   - status BLOCKED_INCONSISTENCY: bloqueio permanente do núcleo (ex.:
//     ausência de capacidade histórica) — pendência PRESERVADA, sem novas
//     tentativas e sem repetição de log a cada minuto.
// NÃO é um lock de execução: a idempotência/concorrência continua garantida
// pelos índices únicos já existentes (0128 recibo, 0129 entrega) e pela
// transação do núcleo. Nenhum dado real é movimentado aqui.
//
// RLS: leitura pela carreira dona (ou admin); escrita EXCLUSIVA do servidor.
migrate(
  (app) => {
    const has = (() => {
      try {
        app.findCollectionByNameOrId('industrial_recovery_attempts')
        return true
      } catch (_) {
        return false
      }
    })()
    if (has) return
    const careersId = app.findCollectionByNameOrId('careers').id
    const attempts = new Collection({
      name: 'industrial_recovery_attempts',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
      createRule: null, // escrita EXCLUSIVA do servidor (job de recuperação)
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
        { name: 'status', type: 'text', required: true },
        { name: 'attempts', type: 'number', required: false, onlyInt: true },
        { name: 'last_error', type: 'text', required: false },
        { name: 'last_attempted_at', type: 'date', required: false },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ind_recovery_attempts_scope ON industrial_recovery_attempts (career_id, team_id, season_year, gp_id)',
      ],
    })
    app.save(attempts)
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('industrial_recovery_attempts'))
    } catch (_) {
      // nada a reverter
    }
  },
)
