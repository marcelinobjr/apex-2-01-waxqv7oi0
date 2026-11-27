migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('car_components')

    // Verificar o campo component_type
    const typeField = collection.fields.getByName('component_type')
    if (typeField && typeField.type === 'select') {
      const currentValues = Array.isArray(typeField.values) ? [...typeField.values] : []
      let updated = false
      if (!currentValues.includes('floor')) {
        currentValues.push('floor')
        updated = true
      }
      if (!currentValues.includes('diffuser')) {
        currentValues.push('diffuser')
        updated = true
      }
      if (updated) {
        typeField.values = currentValues
        if (typeof typeField.maxSelect === 'number' && typeField.maxSelect > currentValues.length) {
          typeField.maxSelect = currentValues.length
        }
        app.save(collection)
      }
    }
  },
  (app) => {
    // Revert: manter compatibilidade (não é necessário remover valores do enum)
  },
)
