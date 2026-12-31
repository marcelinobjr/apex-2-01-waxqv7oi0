/// <reference path="../pb_data/types.d.ts" />
// 0159 — CORRETIVA: a unicidade de career_car_liveries passa a incluir team_id.
// A garagem 2D edita as 33 equipes; com o índice antigo (career_id, car_slot),
// a escolha do carro 2 de uma equipe colidia com a de outra. Nova chave:
// (career_id, team_id, car_slot). As linhas antigas (sem team_id) são de um
// deploy de minutos e não têm valor: removidas para a nova chave única valer.

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('career_car_liveries')

    // Linhas de team_id vazio (deploy curto da 0157 sem escopo de equipe).
    const obsoletas = app.findRecordsByFilter('career_car_liveries', 'team_id = ""', '', 0, 0)
    for (const rec of obsoletas) app.delete(rec)

    const indexes = (collection.indexes || []).filter((idx) => !idx.includes('idx_car_livery_slot'))
    indexes.push(
      'CREATE UNIQUE INDEX idx_car_livery_slot_team ON career_car_liveries (career_id, team_id, car_slot)',
    )
    collection.indexes = indexes
    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('career_car_liveries')
    if (!collection) return
    const indexes = (collection.indexes || []).filter(
      (idx) => !idx.includes('idx_car_livery_slot_team'),
    )
    indexes.push(
      'CREATE UNIQUE INDEX idx_car_livery_slot ON career_car_liveries (career_id, car_slot)',
    )
    collection.indexes = indexes
    app.save(collection)
  },
)
