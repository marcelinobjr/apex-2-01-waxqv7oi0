// pocketbase/migrations/0047_career_dependent_collections_user_scoping_rls.js
// APEX GP Manager 2.0 — CAREER-USER-SCOPING-01 (Fechamento)
// Aplica regras de RLS (API rules) padronizadas em todas as coleções dependentes
// que possuem user_id, garantindo isolamento por usuário e bypass SUPERADMIN/ADMIN.

migrate(
  (app) => {
    const dependentCollections = [
      'season_events',
      'car_components',
      'rd_projects',
      'facility_projects',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'team_technical_state',
      'academy_contracts',
      'career_receipts',
      'career_state',
    ]

    const userScopingRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)"
    const userScopingCreateRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || @request.body.user_id = @request.auth.id)"

    for (const name of dependentCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        let changed = false

        if (col.listRule !== userScopingRule) {
          col.listRule = userScopingRule
          changed = true
        }
        if (col.viewRule !== userScopingRule) {
          col.viewRule = userScopingRule
          changed = true
        }
        if (col.createRule !== userScopingCreateRule) {
          col.createRule = userScopingCreateRule
          changed = true
        }
        if (col.updateRule !== userScopingRule) {
          col.updateRule = userScopingRule
          changed = true
        }
        if (col.deleteRule !== userScopingRule) {
          col.deleteRule = userScopingRule
          changed = true
        }

        if (changed) {
          app.save(col)
        }
      } catch (err) {
        console.warn(
          `[0047_career_dependent_collections_user_scoping_rls] Aviso na coleção ${name}:`,
          err,
        )
      }
    }
  },
  (app) => {
    // Reversão não necessária — regras de RLS garantem conformidade com segurança de dados
  },
)
