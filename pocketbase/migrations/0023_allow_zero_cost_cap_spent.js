// pocketbase/migrations/0023_allow_zero_cost_cap_spent.js
migrate(
  (app) => {
    const careerState = app.findCollectionByNameOrId('career_state')
    const field = careerState.fields.getByName('cost_cap_spent')
    if (field) {
      field.required = false
    }
    app.save(careerState)
  },
  (app) => {
    try {
      const careerState = app.findCollectionByNameOrId('career_state')
      const field = careerState.fields.getByName('cost_cap_spent')
      if (field) {
        field.required = true
      }
      app.save(careerState)
    } catch (_) {}
  },
)
