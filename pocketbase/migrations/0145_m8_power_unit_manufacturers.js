/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — FABRICANTES DE UNIDADE DE POTÊNCIA.
 *
 * A validação do PocketBase checa as access rules contra os campos da coleção
 * NO MOMENTO do save. Por isso as regras são atribuídas DEPOIS de todos os
 * campos — foi o erro medido na primeira tentativa desta migração.
 */
migrate(
  (app) => {
    const careersId = app.findCollectionByNameOrId('careers').id
    const usersId = '_pb_users_auth_'

    const regraDono = "@request.auth.id != '' && user_id = @request.auth.id"

    function aplicarRegra(col, escrita) {
      col.listRule = regraDono
      col.viewRule = regraDono
      col.createRule = escrita ? regraDono : null
      col.updateRule = escrita ? regraDono : null
      col.deleteRule = null
    }

    // ============================================================ fabricantes
    const manufacturers = new Collection({ name: 'power_unit_manufacturers', type: 'base' })
    manufacturers.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: careersId,
        cascadeDelete: true,
      }),
    )
    manufacturers.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: usersId,
        cascadeDelete: false,
      }),
    )
    manufacturers.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    manufacturers.fields.add(new TextField({ name: 'display_name', required: true }))
    manufacturers.fields.add(new TextField({ name: 'catalog_engine_id', required: false }))
    manufacturers.fields.add(new TextField({ name: 'country_code', required: false }))
    manufacturers.fields.add(
      new NumberField({ name: 'nominal_power', required: true, onlyInt: true }),
    )
    manufacturers.fields.add(
      new NumberField({ name: 'nominal_reliability', required: true, onlyInt: true }),
    )
    manufacturers.fields.add(new NumberField({ name: 'engineering_level', onlyInt: true }))
    manufacturers.fields.add(new TextField({ name: 'current_specification_id', required: false }))
    manufacturers.fields.add(new JSONField({ name: 'history', maxSize: 2000000 }))
    manufacturers.fields.add(new BoolField({ name: 'works_team_eligible' }))
    manufacturers.fields.add(new TextField({ name: 'notes' }))
    manufacturers.indexes = [
      'CREATE UNIQUE INDEX idx_pum_key ON power_unit_manufacturers (career_id, manufacturer_key)',
      'CREATE INDEX idx_pum_career ON power_unit_manufacturers (career_id)',
    ]
    aplicarRegra(manufacturers, false)
    app.save(manufacturers)

    // =================================================== especificações (PU)
    const specs = new Collection({ name: 'power_unit_specifications', type: 'base' })
    specs.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: careersId,
        cascadeDelete: false,
      }),
    )
    specs.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: usersId,
        cascadeDelete: false,
      }),
    )
    specs.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    specs.fields.add(new NumberField({ name: 'season_year', required: true, onlyInt: true }))
    specs.fields.add(new NumberField({ name: 'version_number', required: true, onlyInt: true }))
    specs.fields.add(new TextField({ name: 'version_label' }))
    specs.fields.add(new NumberField({ name: 'power', required: true, onlyInt: true }))
    specs.fields.add(new NumberField({ name: 'reliability', required: true, onlyInt: true }))
    specs.fields.add(new TextField({ name: 'pu_regulation_id' }))
    specs.fields.add(new TextField({ name: 'regulatory_status' }))
    specs.fields.add(new TextField({ name: 'program_key' }))
    specs.fields.add(new TextField({ name: 'predecessor_specification_id' }))
    specs.fields.add(new JSONField({ name: 'deltas', maxSize: 200000 }))
    specs.fields.add(new JSONField({ name: 'origin_history', maxSize: 1000000 }))
    specs.fields.add(new TextField({ name: 'released_at' }))
    specs.fields.add(new BoolField({ name: 'is_homologated' }))
    specs.indexes = [
      'CREATE UNIQUE INDEX idx_pus_version ON power_unit_specifications (career_id, manufacturer_key, season_year, version_number)',
      'CREATE INDEX idx_pus_career ON power_unit_specifications (career_id)',
      'CREATE INDEX idx_pus_manu ON power_unit_specifications (career_id, manufacturer_key)',
    ]
    aplicarRegra(specs, false)
    app.save(specs)

    // ============================================================ programas
    const programs = new Collection({ name: 'power_unit_programs', type: 'base' })
    programs.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: careersId,
        cascadeDelete: true,
      }),
    )
    programs.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: usersId,
        cascadeDelete: false,
      }),
    )
    programs.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    programs.fields.add(new TextField({ name: 'program_key', required: true }))
    programs.fields.add(
      new NumberField({ name: 'from_season_year', required: true, onlyInt: true }),
    )
    programs.fields.add(
      new NumberField({ name: 'target_season_year', required: true, onlyInt: true }),
    )
    programs.fields.add(
      new NumberField({ name: 'target_version_number', required: true, onlyInt: true }),
    )
    programs.fields.add(new TextField({ name: 'pu_regulation_id' }))
    programs.fields.add(new TextField({ name: 'strategy' }))
    programs.fields.add(new NumberField({ name: 'investment', onlyInt: true }))
    programs.fields.add(new NumberField({ name: 'duration_gps', onlyInt: true }))
    programs.fields.add(new NumberField({ name: 'gps_elapsed', onlyInt: true }))
    programs.fields.add(new TextField({ name: 'status' }))
    programs.fields.add(new JSONField({ name: 'outcome', maxSize: 500000 }))
    programs.fields.add(new JSONField({ name: 'state_history', maxSize: 1000000 }))
    programs.fields.add(new TextField({ name: 'completed_at' }))
    programs.fields.add(new TextField({ name: 'result_specification_id' }))
    programs.indexes = [
      'CREATE UNIQUE INDEX idx_pup_key ON power_unit_programs (career_id, program_key)',
      'CREATE INDEX idx_pup_career ON power_unit_programs (career_id)',
      'CREATE INDEX idx_pup_status ON power_unit_programs (career_id, status)',
    ]
    aplicarRegra(programs, false)
    app.save(programs)

    // ================================================= fornecimento (contrato)
    const supply = new Collection({ name: 'power_unit_supply_contracts', type: 'base' })
    supply.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: careersId,
        cascadeDelete: true,
      }),
    )
    supply.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: usersId,
        cascadeDelete: false,
      }),
    )
    supply.fields.add(new TextField({ name: 'team_id', required: true }))
    supply.fields.add(new NumberField({ name: 'season_year', required: true, onlyInt: true }))
    supply.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    supply.fields.add(new TextField({ name: 'specification_id', required: true }))
    supply.fields.add(new TextField({ name: 'supply_type' }))
    supply.fields.add(new BoolField({ name: 'allows_midseason_upgrade' }))
    supply.fields.add(new NumberField({ name: 'supply_fee', onlyInt: true }))
    supply.fields.add(new JSONField({ name: 'contract_history', maxSize: 500000 }))
    supply.indexes = [
      'CREATE UNIQUE INDEX idx_pusc_team_year ON power_unit_supply_contracts (career_id, team_id, season_year)',
      'CREATE INDEX idx_pusc_career ON power_unit_supply_contracts (career_id)',
    ]
    aplicarRegra(supply, false)
    app.save(supply)
  },
  (app) => {
    for (const nome of [
      'power_unit_supply_contracts',
      'power_unit_programs',
      'power_unit_specifications',
      'power_unit_manufacturers',
    ]) {
      try {
        app.delete(app.findCollectionByNameOrId(nome))
      } catch (_) {}
    }
  },
)
