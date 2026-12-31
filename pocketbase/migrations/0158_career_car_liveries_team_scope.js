/// <reference path="../pb_data/types.d.ts" />
// 0158 — Escopo por equipe na coleção career_car_liveries.
// A garagem 2D permite escolher livery por carro (C1/C2) da equipe gerida;
// o slot do carro é único dentro da carreira, então adicionamos team_id
// apenas como metadado de auditoria (sem mudar a chave de unicidade).
migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('career_car_liveries')
    if (!collection.fields.getByName('team_id')) {
      collection.fields.add(new TextField({ name: 'team_id' }))
    }
    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('career_car_liveries')
    const field = collection.fields.getByName('team_id')
    if (field) {
      collection.fields.removeByName('team_id')
    }
    app.save(collection)
  },
)
