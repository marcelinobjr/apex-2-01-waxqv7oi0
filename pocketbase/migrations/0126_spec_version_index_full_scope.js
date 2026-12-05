// pocketbase/migrations/0126_spec_version_index_full_scope.js
// APEX 2.01 — Engenharia V2, Etapa D2-B1: CORREÇÃO ADITIVA DOS ÍNDICES da
// coleção `component_specifications` (criada na migração 0125, Etapa D2-A).
//
// A 0125 condicionou o índice único de versão a "origin_project_id != ''",
// deixando especificações ORIGINAIS DE FÁBRICA (sem projeto de origem) fora da
// garantia de unicidade. Isso está ERRADO para o modelo canônico da D1:
// - O índice único composto (career_id, team_id, season_year, component_type,
//   version_number) deve abranger TODAS as especificações, inclusive as
//   originais de fábrica: pode existir UMA V1 de cada família, mas NUNCA duas
//   V1 da mesma família no mesmo escopo (carreira+equipe+temporada).
// - SOMENTE o índice único de origin_project_id permanece PARCIAL
//   (WHERE origin_project_id != ''), pois especificações de fábrica não têm
//   projeto de origem (NULL/vazio não colide no índice parcial).
//
// Esta migração NÃO modifica o arquivo 0125 (já aplicado): é corretiva ADITIVA,
// recriando apenas o índice idx_spec_version_unique em escopo pleno. Aplicada
// SOMENTE no preview. Nada de dados é alterado (sem backfill, sem V1 fabricada
// para lacunas históricas — regra D1/B1/B2 preservada).

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('component_specifications')

    const indexes = []
    for (const sql of col.indexes) {
      // Remove a definição antiga (parcial) do índice de versão — será recriada.
      if (sql.indexOf('idx_spec_version_unique') !== -1) continue
      indexes.push(sql)
    }
    // Índice único composto em ESCOPO PLENO: vale para TODAS as especificações
    // (P&D e originais de fábrica). Uma V1 por família por escopo; evolução
    // sempre cria versão NOVA (nunca sobrescreve).
    indexes.push(
      'CREATE UNIQUE INDEX idx_spec_version_unique ON component_specifications (career_id, team_id, season_year, component_type, version_number)',
    )
    col.set('indexes', indexes)
    app.save(col)
  },
  (app) => {
    // Reversão: restaura a definição parcial original da 0125.
    const col = app.findCollectionByNameOrId('component_specifications')
    const indexes = []
    for (const sql of col.indexes) {
      if (sql.indexOf('idx_spec_version_unique') !== -1) continue
      indexes.push(sql)
    }
    indexes.push(
      "CREATE UNIQUE INDEX idx_spec_version_unique ON component_specifications (career_id, team_id, season_year, component_type, version_number) WHERE origin_project_id != ''",
    )
    col.set('indexes', indexes)
    app.save(col)
  },
)
