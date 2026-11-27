// pocketbase/migrations/0027_canonical_team_emblems_and_logos_repair.js
// APEX GP Manager 2.0 — CATALOG-REPAIR-02
// Correção NA ORIGEM dos vínculos de emblemas e logos reduzidas das 33 equipes.
// Regra P0 aprovada: cada equipe recebe o emblema (AST-EMB-*) e a small logo (AST-LGR-*)
// do MESMO sufixo numérico físico comprovado do seu carro na migração 0026:
// McLaren → AST-CAR-0018 / AST-EMB-0018 / AST-LGR-0018
// Mercedes → AST-CAR-0019 / AST-EMB-0019 / AST-LGR-0019
// Ferrari → AST-CAR-0011 / AST-EMB-0011 / AST-LGR-0011
// Alfa Romeo → AST-CAR-0001 / AST-EMB-0001 / AST-LGR-0001
// AlphaTauri → AST-CAR-0002 / AST-EMB-0002 / AST-LGR-0002
// Vínculos marcados com a anotação canônica: "por correspondência, pendente de validação visual".

migrate(
  (app) => {
    // Mapeamento canônico derivado pela correspondência física do carro comprovada na 0026
    const canonicalTeamMap = {
      team_0001: { suffix: '0019', name: 'Mercedes', code: 'MER' },
      team_0002: { suffix: '0018', name: 'McLaren', code: 'MCL' },
      team_0003: { suffix: '0011', name: 'Ferrari', code: 'FER' },
      team_0004: { suffix: '0023', name: 'Red Bull Racing', code: 'RBR' },
      team_0005: { suffix: '0005', name: 'Aston Martin', code: 'AMR' },
      team_0006: { suffix: '0006', name: 'Audi', code: 'AUD' },
      team_0007: { suffix: '0028', name: 'Williams', code: 'WIL' },
      team_0008: { suffix: '0022', name: 'Racing Bulls', code: 'RBU' },
      team_0009: { suffix: '0013', name: 'Haas', code: 'HAA' },
      team_0010: { suffix: '0003', name: 'Alpine', code: 'ALP' },
      team_0011: { suffix: '0009', name: 'Cadillac', code: 'CAD' },
      team_0012: { suffix: '0021', name: 'Porsche', code: 'POR' },
      team_0013: { suffix: '0014', name: 'Honda', code: 'HON' },
      team_0014: { suffix: '0016', name: 'Lamborghini', code: 'LAM' },
      team_0015: { suffix: '0004', name: 'Andretti', code: 'AND' },
      team_0016: { suffix: '0008', name: 'BYD', code: 'BYD' },
      team_0017: { suffix: '0020', name: 'Penske', code: 'PEN' },
      team_0018: { suffix: '0017', name: 'Lotus', code: 'LOT' },
      team_0019: { suffix: '0027', name: 'Toyota', code: 'TOY' },
      team_0020: { suffix: '0007', name: 'Benetton', code: 'BEN' },
      team_0021: { suffix: '0010', name: 'Copersucar', code: 'COP' },
      team_0022: { suffix: '0001', name: 'Alfa Romeo', code: 'ALF' },
      team_0023: { suffix: '0002', name: 'AlphaTauri', code: 'ATU' },
      team_0024: { suffix: '0012', name: 'Fittipaldi', code: 'FIT' },
      team_0025: { suffix: '0015', name: 'Jordan', code: 'JOR' },
      team_0026: { suffix: '0024', name: 'Renault', code: 'REN' },
      team_0027: { suffix: '0025', name: 'Sauber', code: 'SAU' },
      team_0028: { suffix: '0026', name: 'Toleman', code: 'TOL' },
      team_0029: { suffix: '0029', name: 'Gurgel Racing', code: 'GUR' },
      team_0030: { suffix: '0030', name: 'Hotwells GP', code: 'HOT' },
      team_0031: { suffix: '0031', name: 'De Tomaso Corse', code: 'DTC' },
      team_0032: { suffix: '0032', name: 'Lotec Racing', code: 'LTC' },
      team_0033: { suffix: '0033', name: 'Venturi Motorsport', code: 'VEN' },
    }

    // 1. Atualizar a coleção teams (33 equipes)
    const teamRecords = app.findRecordsByFilter('teams', 'active = true', 'team_id', 100, 0)
    let updatedTeamsCount = 0

    for (let i = 0; i < teamRecords.length; i++) {
      const rec = teamRecords[i]
      const teamId = rec.getString('team_id')
      const mapping = canonicalTeamMap[teamId]

      if (mapping) {
        const carAssetId = `AST-CAR-${mapping.suffix}`
        const embAssetId = `AST-EMB-${mapping.suffix}`
        const lrAssetId = `AST-LGR-${mapping.suffix}`

        rec.set('emblem_asset_id', embAssetId)
        rec.set('small_logo_asset_id', lrAssetId)
        rec.set('team_image_asset_id', carAssetId)
        rec.set('side_view_asset_id', carAssetId)
        rec.set(
          'notes',
          `Vínculo por correspondência física com o carro (${carAssetId}), pendente de validação visual (CATALOG-REPAIR-02). Carro: ${carAssetId}; Emblema: ${embAssetId}; Logo reduzida: ${lrAssetId}`,
        )
        app.save(rec)
        updatedTeamsCount++
      }
    }

    console.log(
      `[0027_canonical_team_emblems_and_logos_repair] Atualizados vínculos de ${updatedTeamsCount} equipes na coleção teams.`,
    )

    // 2. Atualizar a coleção assets_manifest para manter integridade dos metadados de emblemas e logos
    let updatedManifestCount = 0
    for (const teamId in canonicalTeamMap) {
      const mapping = canonicalTeamMap[teamId]
      const embAssetId = `AST-EMB-${mapping.suffix}`
      const lrAssetId = `AST-LGR-${mapping.suffix}`

      // Atualiza manifesto do emblema se existir
      try {
        const embRec = app.findFirstRecordByData('assets_manifest', 'asset_id', embAssetId)
        embRec.set('source_reference', teamId)
        embRec.set('alt_text', `Emblema oficial da equipe ${mapping.name}`)
        embRec.set(
          'notes',
          `Vínculo por correspondência com ${mapping.name} (${mapping.code}), pendente de validação visual (CATALOG-REPAIR-02)`,
        )
        app.save(embRec)
        updatedManifestCount++
      } catch (_) {
        // Se não existir o registro no manifesto, segue sem erro
      }

      // Atualiza manifesto da logo reduzida se existir
      try {
        const lrRec = app.findFirstRecordByData('assets_manifest', 'asset_id', lrAssetId)
        lrRec.set('source_reference', teamId)
        lrRec.set('alt_text', `Logo reduzida da equipe ${mapping.name}`)
        lrRec.set(
          'notes',
          `Vínculo por correspondência com ${mapping.name} (${mapping.code}), pendente de validação visual (CATALOG-REPAIR-02)`,
        )
        app.save(lrRec)
        updatedManifestCount++
      } catch (_) {
        // Se não existir o registro no manifesto, segue sem erro
      }
    }

    console.log(
      `[0027_canonical_team_emblems_and_logos_repair] Atualizados ${updatedManifestCount} metadados no assets_manifest.`,
    )
  },
  (app) => {
    // Rollback idempotente: sem efeitos colaterais destrutivos
  },
)
