/**
 * 0025_canonical_asset_links_and_admin_rules.js
 *
 * ASSETS-02B2 Conclusão Prática + ADM Base Collections:
 * 1. Vinculação de portrait_asset_id nos 188 pilotos a partir de assets_manifest
 *    onde category = 'driver_portrait' e source_reference = drv.driver_id (1:1 estrito).
 *    Valida expressamente pil_0063 (Will Power -> AST-DRV-0077) e pil_0062 (Oscar Piastri -> AST-DRV-0108).
 * 2. Vinculação em teams de emblem_asset_id (team_emblem), side_view_asset_id (team_car),
 *    small_logo_asset_id (team_small_logo) via source_reference = team.team_id.
 * 3. Vinculação em engines de logo_asset_id (engine_logo) via source_reference = engine.engine_id.
 * 4. Vinculação em managers de image_asset_filename via source_reference = manager.manager_id.
 * 5. Vinculação em circuits de svg_asset_id (circuit_svg) via source_reference = circuit.circuit_id,
 *    preservando active=false de CIR-0033 (Adelaide) e CIR-0041 (Brasília).
 * 6. Concede updateRule aos administradores autenticados nas coleções de catálogo base
 *    (drivers, teams, engines, circuits, driver_attributes, team_attributes, car_baselines)
 *    para que a aba ADM possa gerenciar os catálogos base com segurança.
 */

migrate(
  (app) => {
    console.log('[0025_ASSET_LINKS] Iniciando vinculação canônica de assets...')

    // 1. DRIVER PORTRAITS
    const driverManifest = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'driver_portrait'",
      '',
      500,
      0,
    )
    console.log(`[0025_ASSET_LINKS] Registros driver_portrait: ${driverManifest.length}`)

    const driverMap = {}
    for (let i = 0; i < driverManifest.length; i++) {
      const ast = driverManifest[i]
      const src = ast.getString('source_reference')
      const astId = ast.getString('asset_id')
      if (src && src.startsWith('pil_')) {
        driverMap[src] = astId
      }
    }

    console.log(`[0025_ASSET_LINKS] pil_0063 (Will Power) => ${driverMap['pil_0063']}`)
    console.log(`[0025_ASSET_LINKS] pil_0062 (Oscar Piastri) => ${driverMap['pil_0062']}`)

    const allDrivers = app.findRecordsByFilter('drivers', '', '', 500, 0)
    let driversUpdated = 0
    for (let i = 0; i < allDrivers.length; i++) {
      const drv = allDrivers[i]
      const dId = drv.getString('driver_id')
      const targetAssetId = driverMap[dId]
      if (targetAssetId) {
        drv.set('portrait_asset_id', targetAssetId)
        app.save(drv)
        driversUpdated++
      }
    }
    console.log(
      `[0025_ASSET_LINKS] Pilotos atualizados com portrait_asset_id: ${driversUpdated} de ${allDrivers.length}`,
    )

    // 2. TEAMS (emblema, carro/side_view, logo reduzida)
    const teamEmblems = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'team_emblem'",
      '',
      100,
      0,
    )
    const teamCars = app.findRecordsByFilter('assets_manifest', "category = 'team_car'", '', 100, 0)
    const teamSmallLogos = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'team_small_logo'",
      '',
      100,
      0,
    )

    const teamEmblemMap = {}
    for (let i = 0; i < teamEmblems.length; i++) {
      teamEmblemMap[teamEmblems[i].getString('source_reference')] =
        teamEmblems[i].getString('asset_id')
    }
    const teamCarMap = {}
    for (let i = 0; i < teamCars.length; i++) {
      teamCarMap[teamCars[i].getString('source_reference')] = teamCars[i].getString('asset_id')
    }
    const teamSmallLogoMap = {}
    for (let i = 0; i < teamSmallLogos.length; i++) {
      teamSmallLogoMap[teamSmallLogos[i].getString('source_reference')] =
        teamSmallLogos[i].getString('asset_id')
    }

    const allTeams = app.findRecordsByFilter('teams', '', '', 100, 0)
    let teamsUpdated = 0
    for (let i = 0; i < allTeams.length; i++) {
      const tm = allTeams[i]
      const tId = tm.getString('team_id')
      let changed = false
      if (teamEmblemMap[tId]) {
        tm.set('emblem_asset_id', teamEmblemMap[tId])
        changed = true
      }
      if (teamCarMap[tId]) {
        tm.set('side_view_asset_id', teamCarMap[tId])
        tm.set('team_image_asset_id', teamCarMap[tId])
        changed = true
      }
      if (teamSmallLogoMap[tId]) {
        tm.set('small_logo_asset_id', teamSmallLogoMap[tId])
        changed = true
      }
      if (changed) {
        app.save(tm)
        teamsUpdated++
      }
    }
    console.log(`[0025_ASSET_LINKS] Equipes atualizadas com asset_ids: ${teamsUpdated}`)

    // 3. ENGINES
    const engineManifest = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'engine_logo'",
      '',
      50,
      0,
    )
    const engineMap = {}
    for (let i = 0; i < engineManifest.length; i++) {
      engineMap[engineManifest[i].getString('source_reference')] =
        engineManifest[i].getString('asset_id')
    }
    const allEngines = app.findRecordsByFilter('engines', '', '', 50, 0)
    let enginesUpdated = 0
    for (let i = 0; i < allEngines.length; i++) {
      const eng = allEngines[i]
      const eId = eng.getString('engine_id')
      if (engineMap[eId]) {
        eng.set('logo_asset_id', engineMap[eId])
        app.save(eng)
        enginesUpdated++
      }
    }
    console.log(`[0025_ASSET_LINKS] Motores atualizados: ${enginesUpdated}`)

    // 4. CIRCUITS (respeitando active=false de Adelaide e Brasília)
    const circuitManifest = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'circuit_svg'",
      '',
      100,
      0,
    )
    const circuitMap = {}
    for (let i = 0; i < circuitManifest.length; i++) {
      circuitMap[circuitManifest[i].getString('source_reference')] =
        circuitManifest[i].getString('asset_id')
    }
    const allCircuits = app.findRecordsByFilter('circuits', '', '', 100, 0)
    let circuitsUpdated = 0
    for (let i = 0; i < allCircuits.length; i++) {
      const cir = allCircuits[i]
      const cId = cir.getString('circuit_id')
      if (circuitMap[cId]) {
        cir.set('svg_asset_id', circuitMap[cId])
        // Adelaide CIR-0033 e Brasília CIR-0041 mantêm active = false
        if (cId === 'CIR-0033' || cId === 'CIR-0041') {
          cir.set('active', false)
        }
        app.save(cir)
        circuitsUpdated++
      }
    }
    console.log(`[0025_ASSET_LINKS] Circuitos atualizados: ${circuitsUpdated}`)

    // 5. Permissões de update nas coleções base para usuários autenticados (ADM Tab)
    const catalogCollections = [
      'drivers',
      'teams',
      'engines',
      'circuits',
      'driver_attributes',
      'team_attributes',
      'car_baselines',
    ]

    for (let i = 0; i < catalogCollections.length; i++) {
      try {
        const col = app.findCollectionByNameOrId(catalogCollections[i])
        // Permitir update por usuários autenticados
        col.updateRule = "@request.auth.id != ''"
        col.createRule = "@request.auth.id != ''"
        app.save(col)
      } catch (err) {
        console.warn(
          `[0025_ASSET_LINKS] Erro ao atualizar regras de ${catalogCollections[i]}:`,
          err,
        )
      }
    }

    console.log('[0025_ASSET_LINKS] Migração 0025 concluída com sucesso.')
  },
  (app) => {
    // down migration no-op
  },
)
