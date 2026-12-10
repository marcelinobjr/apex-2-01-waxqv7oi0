// 0140 — APEX 2.01 — M5: CICLOS REGULAMENTARES E COMPATIBILIDADE.
//
// Duas coleções, ambas SEM escrita de cliente (create/update/delete nulos:
// só o servidor grava). É o mesmo desenho de industrial_event_close_evidence
// e component_specifications — histórico técnico não se edita pela API.
//
// 1. rd_regulation_applications — o regulamento que VIGOROU em cada
//    carreira/equipe/temporada, por escopo. Append-only: uma mudança
//    administrativa futura cria NOVA entrada; a que já vigorou nunca é
//    reescrita. É a prova histórica de que a regra aplicada ficou registrada.
//
// 2. rd_specification_compliance — o estado de compatibilidade de uma
//    especificação em relação a um regulamento. Guarda o veredito técnico
//    (COMPATIVEL / INCOMPATIVEL / DEPENDE_DE_ADAPTACAO) e, quando houver
//    adaptação, o vínculo com a especificação adaptada. Nenhum fator de
//    desempenho entra aqui: compatibilidade é característica técnica.
//
// Nenhum dado real é migrado. Nenhum inventário é tocado. Nenhuma peça é
// criada. As especificações existentes continuam intocadas — o vínculo com o
// ciclo é OPCIONAL e nasce vazio, o que o código trata como incompatível
// (fail-closed) até ser classificado.

migrate(
  (app) => {
    // ------------------------------------------------ aplicações vigentes
    const temAplicacoes = (() => {
      try {
        app.findCollectionByNameOrId('rd_regulation_applications')
        return true
      } catch (_) {
        return false
      }
    })()

    if (!temAplicacoes) {
      const careersId = app.findCollectionByNameOrId('careers').id
      const aplicacoes = new Collection({
        name: 'rd_regulation_applications',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        createRule: null,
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
          // CHASSI | PU
          { name: 'scope', type: 'text', required: true },
          // R26, R31, ...
          { name: 'regulation_code', type: 'text', required: true },
          // ESTABILIDADE | REVISAO_PARCIAL | GRANDE_MUDANCA
          { name: 'nature', type: 'text', required: true },
          { name: 'valid_from', type: 'number', required: true, onlyInt: true },
          { name: 'valid_to', type: 'number', required: true, onlyInt: true },
          { name: 'announced_at', type: 'number', required: false, onlyInt: true },
          { name: 'affected_areas', type: 'json', required: false },
          { name: 'compatibility_requirements', type: 'json', required: false },
          { name: 'requires_new_concept', type: 'bool', required: false },
          // origem do registro: qual configuração o gerou
          { name: 'config_version', type: 'number', required: false, onlyInt: true },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          // uma única vigência por carreira/equipe/temporada/escopo: se a
          // regra mudar, o registro anterior permanece e o novo entra com
          // revisão administrativa — mas dois VIGENTES ao mesmo tempo, não.
          'CREATE UNIQUE INDEX idx_regapp_scope ON rd_regulation_applications (career_id, team_id, season_year, scope)',
          'CREATE INDEX idx_regapp_career ON rd_regulation_applications (career_id, season_year)',
        ],
      })
      app.save(aplicacoes)
    }

    // ------------------------------------------------ conformidade de specs
    const temConformidade = (() => {
      try {
        app.findCollectionByNameOrId('rd_specification_compliance')
        return true
      } catch (_) {
        return false
      }
    })()

    if (!temConformidade) {
      const careersId = app.findCollectionByNameOrId('careers').id
      const specsId = app.findCollectionByNameOrId('component_specifications').id
      const conformidade = new Collection({
        name: 'rd_specification_compliance',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.auth.role = 'ADMIN' || user_id = @request.auth.id)",
        createRule: null,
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
          {
            name: 'specification_id',
            type: 'relation',
            required: true,
            collectionId: specsId,
            maxSelect: 1,
          },
          { name: 'scope', type: 'text', required: true },
          { name: 'regulation_code', type: 'text', required: true },
          // COMPATIVEL | INCOMPATIVEL | DEPENDE_DE_ADAPTACAO
          { name: 'verdict', type: 'text', required: true },
          // quando adaptada: a especificação derivada que passou a ser legal
          {
            name: 'adapted_specification_id',
            type: 'relation',
            required: false,
            collectionId: specsId,
            maxSelect: 1,
          },
          { name: 'note', type: 'text', required: false },
          { name: 'evaluated_at', type: 'date', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_speccomp_unique ON rd_specification_compliance (specification_id, scope, regulation_code)',
          'CREATE INDEX idx_speccomp_career ON rd_specification_compliance (career_id)',
        ],
      })
      app.save(conformidade)
    }

    console.log(
      '0140: coleções regulamentares criadas (rd_regulation_applications, ' +
        'rd_specification_compliance) — escrita exclusiva do servidor.',
    )
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('rd_specification_compliance'))
    } catch (_) {}
    try {
      app.delete(app.findCollectionByNameOrId('rd_regulation_applications'))
    } catch (_) {}
  },
)
