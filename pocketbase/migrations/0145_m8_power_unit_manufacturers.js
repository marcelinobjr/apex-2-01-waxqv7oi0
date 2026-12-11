/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — FABRICANTES DE UNIDADE DE POTÊNCIA.
 *
 * Cria a entidade TECNOLÓGICA independente das equipes:
 *   power_unit_manufacturers   — o fabricante no escopo da carreira
 *   power_unit_specifications  — versão tecnológica vigente (histórico imutável)
 *   power_unit_programs        — programa de desenvolvimento (uma vez por versão)
 *   power_unit_supply_contracts— qual versão cada equipe usa em cada temporada
 *
 * POR QUE UMA ESPECIFICAÇÃO SEPARADA DE `engines`:
 *   `engines` é o CATÁLOGO GLOBAL do jogo (fora da carreira, sem user_id).
 *   O desenvolvimento da PU é POR CARREIRA e POR TEMPORADA: precisa de
 *   isolamento (career_id), versionamento, histórico e regulamento próprio.
 *   Misturar os dois faria uma carreira alterar o catálogo de outra.
 *
 * REGRAS GRAVADAS NO SCHEMA:
 *   - power_unit_specifications tem índice UNIQUE por
 *     (career_id, manufacturer_id, season_year, version_number): não existe
 *     duas versões com o mesmo número.
 *   - o índice de `power_unit_programs` é UNIQUE por
 *     (career_id, program_key): um programa por versão-alvo, para que a
 *     evolução aconteça UMA vez, não uma por equipe cliente (§3).
 *   - power_unit_supply_contracts tem UNIQUE por
 *     (career_id, team_id, season_year): uma equipe usa UMA especificação por
 *     temporada (§8 — registro inequívoco).
 *
 * FAIL-CLOSED: nenhuma regra aqui liga comportamento novo por si. Quem
 * consome decide pelo gate RD_V2_PU_ENABLED (nasce desligado).
 */
migrate(
  (app) => {
    // ============================================================ fabricantes
    const manufacturers = new Collection({
      name: 'power_unit_manufacturers',
      type: 'base',
      listRule: "@request.auth.id != '' && user_id = @request.auth.id",
      viewRule: "@request.auth.id != '' && user_id = @request.auth.id",
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    manufacturers.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('careers').id,
        cascadeDelete: true,
      }),
    )
    manufacturers.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
        cascadeDelete: false,
      }),
    )
    // Identidade estável do fabricante DENTRO da carreira (ex: 'pu_renault').
    // Não é o id do catálogo `engines`: é a identidade tecnológica da carreira.
    manufacturers.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    manufacturers.fields.add(new TextField({ name: 'display_name', required: true }))
    // Vínculo opcional ao catálogo global — quando existir, para herdar nome/cor.
    manufacturers.fields.add(new TextField({ name: 'catalog_engine_id', required: false }))
    manufacturers.fields.add(new TextField({ name: 'country_code', required: false }))
    // Tecnologia vigente (nominal). São os MESMOS nomes que o motor esportivo
    // consome via catalogEnginePower / catalogEngineReliability.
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
    app.save(manufacturers)

    // =================================================== especificações (PU)
    const specs = new Collection({
      name: 'power_unit_specifications',
      type: 'base',
      listRule: "@request.auth.id != '' && user_id = @request.auth.id",
      viewRule: "@request.auth.id != '' && user_id = @request.auth.id",
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    specs.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('careers').id,
        cascadeDelete: false,
      }),
    )
    specs.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
        cascadeDelete: false,
      }),
    )
    specs.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    specs.fields.add(new NumberField({ name: 'season_year', required: true, onlyInt: true }))
    specs.fields.add(new NumberField({ name: 'version_number', required: true, onlyInt: true }))
    specs.fields.add(new TextField({ name: 'version_label' }))
    // Atributos nominais DESTA versão. Toda equipe que usar esta especificação
    // recebe EXATAMENTE estes valores (§3 — nenhum sorteio por cliente).
    specs.fields.add(new NumberField({ name: 'power', required: true, onlyInt: true }))
    specs.fields.add(new NumberField({ name: 'reliability', required: true, onlyInt: true }))
    // Ciclo regulamentar de PU a que esta versão pertence (§7 — independente
    // do regulamento de chassi).
    specs.fields.add(new TextField({ name: 'pu_regulation_id', required: false }))
    specs.fields.add(new TextField({ name: 'regulatory_status' })) // VIGENTE|FUTURA|OBSOLETA
    // Rastreabilidade: qual programa produziu esta versão.
    specs.fields.add(new TextField({ name: 'program_key', required: false }))
    specs.fields.add(new TextField({ name: 'predecessor_specification_id', required: false }))
    specs.fields.add(new JSONField({ name: 'deltas', maxSize: 200000 }))
    specs.fields.add(new JSONField({ name: 'origin_history', maxSize: 1000000 }))
    specs.fields.add(new TextField({ name: 'released_at' }))
    specs.fields.add(new BoolField({ name: 'is_homologated' }))
    specs.indexes = [
      'CREATE UNIQUE INDEX idx_pus_version ON power_unit_specifications (career_id, manufacturer_key, season_year, version_number)',
      'CREATE INDEX idx_pus_career ON power_unit_specifications (career_id)',
      'CREATE INDEX idx_pus_manu ON power_unit_specifications (career_id, manufacturer_key)',
    ]
    app.save(specs)

    // ========================================================= programas
    const programs = new Collection({
      name: 'power_unit_programs',
      type: 'base',
      listRule: "@request.auth.id != '' && user_id = @request.auth.id",
      viewRule: "@request.auth.id != '' && user_id = @request.auth.id",
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    programs.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('careers').id,
        cascadeDelete: true,
      }),
    )
    programs.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
        cascadeDelete: false,
      }),
    )
    programs.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    // Chave determinística: <carreira>:<fabricante>:<anoAlvo>:v<versão>
    // Garante UM programa por versão-alvo, não um por equipe cliente.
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
    programs.fields.add(new TextField({ name: 'strategy' })) // CONSERVADORA|EQUILIBRADA|AGRESSIVA
    programs.fields.add(new NumberField({ name: 'investment', onlyInt: true }))
    programs.fields.add(new NumberField({ name: 'duration_gps', onlyInt: true }))
    programs.fields.add(new NumberField({ name: 'gps_elapsed', onlyInt: true }))
    programs.fields.add(new TextField({ name: 'status' })) // ACTIVE|COMPLETED|FAILED_ABORTED
    programs.fields.add(new JSONField({ name: 'outcome', maxSize: 500000 }))
    programs.fields.add(new JSONField({ name: 'state_history', maxSize: 1000000 }))
    programs.fields.add(new TextField({ name: 'completed_at' }))
    programs.fields.add(new TextField({ name: 'result_specification_id' }))
    programs.indexes = [
      'CREATE UNIQUE INDEX idx_pup_key ON power_unit_programs (career_id, program_key)',
      'CREATE INDEX idx_pup_career ON power_unit_programs (career_id)',
      'CREATE INDEX idx_pup_status ON power_unit_programs (career_id, status)',
    ]
    app.save(programs)

    // ================================================= fornecimento (contrato)
    const supply = new Collection({
      name: 'power_unit_supply_contracts',
      type: 'base',
      listRule: "@request.auth.id != '' && user_id = @request.auth.id",
      viewRule: "@request.auth.id != '' && user_id = @request.auth.id",
      createRule: null,
      updateRule: null,
      deleteRule: null,
    })
    supply.fields.add(
      new RelationField({
        name: 'career_id',
        required: true,
        maxSelect: 1,
        collectionId: app.findCollectionByNameOrId('careers').id,
        cascadeDelete: true,
      }),
    )
    supply.fields.add(
      new RelationField({
        name: 'user_id',
        required: true,
        maxSelect: 1,
        collectionId: '_pb_users_auth_',
        cascadeDelete: false,
      }),
    )
    supply.fields.add(new TextField({ name: 'team_id', required: true }))
    supply.fields.add(new NumberField({ name: 'season_year', required: true, onlyInt: true }))
    supply.fields.add(new TextField({ name: 'manufacturer_key', required: true }))
    supply.fields.add(new TextField({ name: 'specification_id', required: true }))
    supply.fields.add(new TextField({ name: 'supply_type' })) // WORKS|CUSTOMER
    // Vigência: a versão vale para a temporada inteira, salvo contrato explícito
    // que permita evolução intra-temporada (§8).
    supply.fields.add(new BoolField({ name: 'allows_midseason_upgrade' }))
    supply.fields.add(new NumberField({ name: 'supply_fee', onlyInt: true }))
    supply.fields.add(new JSONField({ name: 'contract_history', maxSize: 500000 }))
    supply.indexes = [
      'CREATE UNIQUE INDEX idx_pusc_team_year ON power_unit_supply_contracts (career_id, team_id, season_year)',
      'CREATE INDEX idx_pusc_career ON power_unit_supply_contracts (career_id)',
    ]
    app.save(supply)
  },
  (app) => {
    // down — remove na ordem inversa das dependências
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
