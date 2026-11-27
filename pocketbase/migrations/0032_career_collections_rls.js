migrate(
  (app) => {
    // Migração de consolidação e garantia idempotente das regras de RLS das coleções de Carreira
    // Garantindo que listRule, viewRule, updateRule e deleteRule exijam user_id = @request.auth.id
    // e createRule exija autenticação (@request.auth.id != '').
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
    ]

    const authOwnerRule = "@request.auth.id != '' && user_id = @request.auth.id"
    const authCreateRule = "@request.auth.id != ''"

    for (const name of careerCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        let changed = false

        if (col.listRule !== authOwnerRule) {
          col.listRule = authOwnerRule
          changed = true
        }
        if (col.viewRule !== authOwnerRule) {
          col.viewRule = authOwnerRule
          changed = true
        }
        if (col.createRule !== authCreateRule) {
          col.createRule = authCreateRule
          changed = true
        }
        if (col.updateRule !== authOwnerRule) {
          col.updateRule = authOwnerRule
          changed = true
        }
        if (col.deleteRule !== authOwnerRule) {
          col.deleteRule = authOwnerRule
          changed = true
        }

        if (changed) {
          app.save(col)
        }
      } catch (err) {
        console.warn(`[0032_career_collections_rls] Aviso na coleção ${name}:`, err)
      }
    }
  },
  (app) => {
    // Reversão não é necessária pois as regras já garantem segurança de dados por usuário
  },
)
