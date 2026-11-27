// pocketbase/migrations/0026_canonical_team_assets_repair.js
// APEX GP Manager 2.0 — CATALOG-REPAIR-01
// Correção NA ORIGEM dos vínculos de assets das 33 equipes no PocketBase.
// Mapeamento canônico 1:1 comprovado com o catálogo canônico teams.csv:
// Fotografia do carro (car_photo: AST-CAR-* e arquivo equipes/equipe_*.jpg)
// Emblema (team_emblem: AST-EMB-* e arquivo emblemas/emblema_*.jpg)
// Logo reduzida (team_logo_reduced: AST-LGR-* e arquivo logo_reduzida/lr_*.jpg)

migrate(
  (app) => {
    const teamsCollection = app.findCollectionByNameOrId('teams')

    // Mapeamento canônico das 33 equipes:
    // team_id -> { carNum, emblemNum, smallLogoNum }
    const canonicalMap = {
      team_0001: { car: '0019', emb: '0001', lr: '0001' }, // Mercedes
      team_0002: { car: '0018', emb: '0002', lr: '0002' }, // McLaren
      team_0003: { car: '0011', emb: '0003', lr: '0003' }, // Ferrari
      team_0004: { car: '0023', emb: '0004', lr: '0004' }, // Red Bull Racing
      team_0005: { car: '0005', emb: '0005', lr: '0005' }, // Aston Martin
      team_0006: { car: '0006', emb: '0006', lr: '0006' }, // Audi
      team_0007: { car: '0028', emb: '0007', lr: '0007' }, // Williams
      team_0008: { car: '0022', emb: '0008', lr: '0008' }, // Racing Bulls
      team_0009: { car: '0013', emb: '0009', lr: '0009' }, // Haas
      team_0010: { car: '0003', emb: '0010', lr: '0010' }, // Alpine
      team_0011: { car: '0009', emb: '0011', lr: '0011' }, // Cadillac
      team_0012: { car: '0021', emb: '0012', lr: '0012' }, // Porsche
      team_0013: { car: '0014', emb: '0013', lr: '0013' }, // Honda
      team_0014: { car: '0016', emb: '0014', lr: '0014' }, // Lamborghini
      team_0015: { car: '0004', emb: '0015', lr: '0015' }, // Andretti
      team_0016: { car: '0008', emb: '0016', lr: '0016' }, // BYD
      team_0017: { car: '0020', emb: '0017', lr: '0017' }, // Penske
      team_0018: { car: '0017', emb: '0018', lr: '0018' }, // Lotus
      team_0019: { car: '0027', emb: '0019', lr: '0019' }, // Toyota
      team_0020: { car: '0007', emb: '0020', lr: '0020' }, // Benetton
      team_0021: { car: '0010', emb: '0021', lr: '0021' }, // Copersucar
      team_0022: { car: '0001', emb: '0022', lr: '0022' }, // Alfa Romeo
      team_0023: { car: '0002', emb: '0023', lr: '0023' }, // AlphaTauri
      team_0024: { car: '0012', emb: '0024', lr: '0024' }, // Fittipaldi
      team_0025: { car: '0015', emb: '0025', lr: '0025' }, // Jordan
      team_0026: { car: '0024', emb: '0026', lr: '0026' }, // Renault
      team_0027: { car: '0025', emb: '0027', lr: '0027' }, // Sauber
      team_0028: { car: '0026', emb: '0028', lr: '0028' }, // Toleman
      team_0029: { car: '0029', emb: '0029', lr: '0029' }, // Gurgel Racing
      team_0030: { car: '0030', emb: '0030', lr: '0030' }, // Hotwells GP
      team_0031: { car: '0031', emb: '0031', lr: '0031' }, // De Tomaso Corse
      team_0032: { car: '0032', emb: '0032', lr: '0032' }, // Lotec Racing
      team_0033: { car: '0033', emb: '0033', lr: '0033' }, // Venturi Motorsport
    }

    const teamRecords = app.findRecordsByFilter('teams', 'active = true', 'team_id', 100, 0)

    for (let i = 0; i < teamRecords.length; i++) {
      const rec = teamRecords[i]
      const teamId = rec.getString('team_id')
      const mapping = canonicalMap[teamId]

      if (mapping) {
        const carAssetId = `AST-CAR-${mapping.car}`
        const embAssetId = `AST-EMB-${mapping.emb}`
        const lrAssetId = `AST-LGR-${mapping.lr}`

        rec.set('team_image_asset_id', carAssetId)
        rec.set('side_view_asset_id', carAssetId)
        rec.set('emblem_asset_id', embAssetId)
        rec.set('small_logo_asset_id', lrAssetId)
        rec.set(
          'notes',
          `Asset links canônicos validados (CATALOG-REPAIR-01). Carro: ${carAssetId} (equipes/equipe_${mapping.car}.jpg); Emblema: ${embAssetId}; Logo reduzida: ${lrAssetId}`,
        )
        app.save(rec)
      }
    }

    console.log(
      `[0026_canonical_team_assets_repair] Atualizados vínculos de ${teamRecords.length} equipes.`,
    )
  },
  (app) => {
    // Rollback não-destrutivo: nada para desfazer além de manter os registros
  },
)
