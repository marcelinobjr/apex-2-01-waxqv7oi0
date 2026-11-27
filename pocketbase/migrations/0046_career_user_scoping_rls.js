// pocketbase/migrations/0046_career_user_scoping_rls.js
// APEX GP MANAGER 2.0 — CAREER-USER-SCOPING-01
// Isolamento rigoroso de dados entre usuários (RLS de servidor)
// Garante que:
// 1. list/view exijam user_id = @request.auth.id (ou role SUPERADMIN/admin)
// 2. create exija @request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.body.user_id = @request.auth.id)
// 3. update/delete exijam user_id = @request.auth.id (ou role SUPERADMIN/admin)
// 4. Coleções de catálogo global mantêm acesso somente-leitura para usuários autenticados

migrate(
  (app) => {
    const careerCollections = [
      'careers',
      'career_state',
      'career_receipts',
      'seasons',
      'season_events',
      'car_components',
      'rd_projects',
      'facility_projects',
      'team_technical_state',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'academy_contracts',
    ]

    const listAndReadRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"
    const createRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.body.user_id = @request.auth.id)"
    const updateAndDeleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"

    for (const name of careerCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        let changed = false

        if (col.listRule !== listAndReadRule) {
          col.listRule = listAndReadRule
          changed = true
        }
        if (col.viewRule !== listAndReadRule) {
          col.viewRule = listAndReadRule
          changed = true
        }
        if (col.createRule !== createRule) {
          col.createRule = createRule
          changed = true
        }
        if (col.updateRule !== updateAndDeleteRule) {
          col.updateRule = updateAndDeleteRule
          changed = true
        }
        if (col.deleteRule !== updateAndDeleteRule) {
          col.deleteRule = updateAndDeleteRule
          changed = true
        }

        if (changed) {
          app.save(col)
          console.log(`[0046_career_user_scoping_rls] Regras RLS atualizadas para ${name}`)
        }
      } catch (err) {
        console.warn(`[0046_career_user_scoping_rls] Aviso na coleção ${name}:`, err)
      }
    }
  },
  (app) => {
    // Reversão defensiva mantendo regras seguras de 0042
    const careerCollections = [
      'careers',
      'career_state',
      'career_receipts',
      'seasons',
      'season_events',
      'car_components',
      'rd_projects',
      'facility_projects',
      'team_technical_state',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'academy_contracts',
    ]
    const fallbackCreateRule = "@request.auth.id != ''"
    for (const name of careerCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        col.createRule = fallbackCreateRule
        app.save(col)
      } catch (_) {}
    }
  },
)
