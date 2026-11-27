/**
 * 0021_link_drivers_portrait_asset_id.js
 *
 * ASSETS-02B2: Vinculação canônica dos 188 pilotos a portrait_asset_id
 * usando match explícito entre drv.driver_id e ast.source_reference
 * na coleção 'assets_manifest' (category = 'PILOTOS').
 */

migrate(
  (app) => {
    console.log('[0021_LINK_DRIVERS] Iniciando vinculação de portrait_asset_id...')

    const manifestItems = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'PILOTOS'",
      '',
      500,
      0,
    )

    console.log(`[0021_LINK_DRIVERS] Manifest items PILOTOS: ${manifestItems.length}`)

    const mapping = {}
    for (let i = 0; i < manifestItems.length; i++) {
      const ast = manifestItems[i]
      const src = ast.getString('source_reference')
      const astId = ast.getString('asset_id')
      if (src && src.startsWith('pil_')) {
        mapping[src] = astId
      }
    }

    // Validações obrigatórias
    console.log(`[0021_LINK_DRIVERS] pil_0063 => ${mapping['pil_0063']}`)
    console.log(`[0021_LINK_DRIVERS] pil_0062 => ${mapping['pil_0062']}`)

    const allDrivers = app.findRecordsByFilter('drivers', '', '', 500, 0)
    let updatedCount = 0

    for (let i = 0; i < allDrivers.length; i++) {
      const drv = allDrivers[i]
      const dId = drv.getString('driver_id')
      const targetAssetId = mapping[dId]
      if (targetAssetId) {
        drv.set('portrait_asset_id', targetAssetId)
        app.save(drv)
        updatedCount++
      }
    }

    console.log(
      `[0021_LINK_DRIVERS] Concluído: ${updatedCount} de ${allDrivers.length} pilotos atualizados com portrait_asset_id.`,
    )
  },
  (app) => {
    // down migration
  },
)
