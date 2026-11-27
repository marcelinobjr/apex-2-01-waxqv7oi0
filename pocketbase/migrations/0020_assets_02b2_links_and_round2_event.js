/**
 * 0020_assets_02b2_links_and_round2_event.js
 *
 * ASSETS-02B2 + Correção de Rodada 2 e Resolução de Pilotos:
 * 1. Vincula canonicamente portrait_asset_id na coleção 'drivers' a partir de 'assets_manifest'
 *    usando source_reference explícito (ex: pil_0063 -> AST-DRV-0077, pil_0062 -> AST-DRV-0108, etc.)
 * 2. Garante que todas as 24 rodadas de activeCircuits existam em 'season_events' para a carreira
 *    ativa (bxba348bu0xiy44) e qualquer temporada em andamento.
 * 3. Atualiza os nomes nos standings da temporada 2026 para os nomes canônicos reais dos pilotos.
 * 4. Garante sincronização de contracts_ledger em career_state a partir de driver_contracts ativos.
 */

migrate(
  (app) => {
    console.log('[0020_ASSETS_02B2] Iniciando migração de vínculos e etapa da Rodada 2...')

    // 1. VINCULAÇÃO CANÔNICA DE DRIVERS -> ASSETS_MANIFEST
    const driversCol = app.findCollectionByNameOrId('drivers')
    const manifestCol = app.findCollectionByNameOrId('assets_manifest')

    const driverAssets = app.findRecordsByFilter(
      'assets_manifest',
      "category = 'PILOTOS'",
      '',
      1000,
      0,
    )

    console.log(
      `[0020_ASSETS_02B2] ${driverAssets.length} assets de pilotos encontrados no manifesto.`,
    )

    // Mapear source_reference -> asset_id
    const assetByDriverId = {}
    for (let i = 0; i < driverAssets.length; i++) {
      const ast = driverAssets[i]
      const srcRef = ast.getString('source_reference')
      const assetId = ast.getString('asset_id')
      if (srcRef && srcRef.startsWith('pil_')) {
        assetByDriverId[srcRef] = assetId
      }
    }

    // Conferências obrigatórias da especificação
    console.log(`[0020_ASSETS_02B2] Verificando vínculos obrigatórios:`)
    console.log(`  - pil_0063 (Will Power) => ${assetByDriverId['pil_0063'] || 'NÃO ENCONTRADO'}`)
    console.log(
      `  - pil_0062 (Oscar Piastri) => ${assetByDriverId['pil_0062'] || 'NÃO ENCONTRADO'}`,
    )

    if (assetByDriverId['pil_0063'] !== 'AST-DRV-0077') {
      console.warn(
        `[0020_ASSETS_02B2] ALERTA: pil_0063 esperava AST-DRV-0077, obteve ${assetByDriverId['pil_0063']}`,
      )
    }
    if (assetByDriverId['pil_0062'] !== 'AST-DRV-0108') {
      console.warn(
        `[0020_ASSETS_02B2] ALERTA: pil_0062 esperava AST-DRV-0108, obteve ${assetByDriverId['pil_0062']}`,
      )
    }

    // Atualizar cada driver na coleção drivers
    const allDbDrivers = app.findRecordsByFilter('drivers', 'active = true', '', 1000, 0)
    let linkedCount = 0
    const driverNameMap = {}

    for (let i = 0; i < allDbDrivers.length; i++) {
      const drv = allDbDrivers[i]
      const dId = drv.getString('driver_id')
      const dName = drv.getString('display_name')
      if (dId && dName) {
        driverNameMap[dId] = dName
      }
      const matchedAssetId = assetByDriverId[dId]
      if (matchedAssetId) {
        drv.set('portrait_asset_id', matchedAssetId)
        app.save(drv)
        linkedCount++
      }
    }
    console.log(
      `[0020_ASSETS_02B2] ✓ ${linkedCount} pilotos vinculados com sucesso a portrait_asset_id.`,
    )

    // 2. CRIAÇÃO DAS ETAPAS RESTANTES (RODADAS 2 A 24) PARA A CARREIRA ATIVA
    const activeCircuitsList = [
      { id: 'CIR-0001', name: 'Albert Park Circuit', country: 'AU' },
      { id: 'CIR-0002', name: 'Shanghai International Circuit', country: 'CN' },
      { id: 'CIR-0003', name: 'Suzuka International Racing Course', country: 'JP' },
      { id: 'CIR-0004', name: 'Bahrain International Circuit', country: 'BH' },
      { id: 'CIR-0005', name: 'Jeddah Corniche Circuit', country: 'SA' },
      { id: 'CIR-0006', name: 'Miami International Autodrome', country: 'US' },
      { id: 'CIR-0007', name: 'Circuit Gilles-Villeneuve', country: 'CA' },
      { id: 'CIR-0008', name: 'Circuit de Monaco', country: 'MC' },
      { id: 'CIR-0009', name: 'Circuit de Barcelona-Catalunya', country: 'ES' },
      { id: 'CIR-0010', name: 'Madring', country: 'ES' },
      { id: 'CIR-0011', name: 'Red Bull Ring', country: 'AT' },
      { id: 'CIR-0012', name: 'Silverstone Circuit', country: 'GB' },
      { id: 'CIR-0013', name: 'Hungaroring', country: 'HU' },
      { id: 'CIR-0014', name: 'Circuit de Spa-Francorchamps', country: 'BE' },
      { id: 'CIR-0015', name: 'Circuit Zandvoort', country: 'NL' },
      { id: 'CIR-0016', name: 'Autodromo Nazionale Monza', country: 'IT' },
      { id: 'CIR-0017', name: 'Baku City Circuit', country: 'AZ' },
      { id: 'CIR-0018', name: 'Marina Bay Street Circuit', country: 'SG' },
      { id: 'CIR-0019', name: 'Circuit of the Americas', country: 'US' },
      { id: 'CIR-0020', name: 'Autódromo Hermanos Rodríguez', country: 'MX' },
      { id: 'CIR-0021', name: 'Autódromo de Interlagos', country: 'BR' },
      { id: 'CIR-0022', name: 'Las Vegas Strip Circuit', country: 'US' },
      { id: 'CIR-0023', name: 'Lusail International Circuit', country: 'QA' },
      { id: 'CIR-0024', name: 'Yas Marina Circuit', country: 'AE' },
    ]

    const careers = app.findRecordsByFilter('careers', '', '', 100, 0)
    const eventsCol = app.findCollectionByNameOrId('season_events')

    for (let c = 0; c < careers.length; c++) {
      const car = careers[c]
      const seasons = app.findRecordsByFilter('seasons', `career_id = "${car.id}"`, '', 10, 0)
      for (let s = 0; s < seasons.length; s++) {
        const season = seasons[s]
        const existingEvents = app.findRecordsByFilter(
          'season_events',
          `season_id = "${season.id}"`,
          'round',
          100,
          0,
        )

        const existingRounds = {}
        for (let e = 0; e < existingEvents.length; e++) {
          existingRounds[existingEvents[e].getInt('round')] = existingEvents[e]
        }

        let createdEvents = 0
        for (let r = 1; r <= activeCircuitsList.length; r++) {
          if (!existingRounds[r]) {
            const trk = activeCircuitsList[r - 1]
            const newEv = new Record(eventsCol)
            newEv.set('career_id', car.id)
            newEv.set('season_id', season.id)
            newEv.set('user_id', car.getString('user_id'))
            newEv.set('round', r)
            newEv.set('circuit_id', trk.id)
            newEv.set('track_name', trk.name)
            newEv.set('country_code', trk.country)
            newEv.set('status', 'SCHEDULED')
            newEv.set('weather', {
              condition: r % 5 === 0 ? 'CHUVA_LEVE' : 'SECO',
              airTempC: 22 + (r % 8),
              trackTempC: 32 + (r % 10),
            })
            app.save(newEv)
            createdEvents++
          }
        }
        if (createdEvents > 0) {
          console.log(
            `[0020_ASSETS_02B2] ✓ Criadas ${createdEvents} etapas restantes para a temporada ${season.id}`,
          )
        }

        // 3. ATUALIZAR NOMES REAIS DOS PILOTOS NOS STANDINGS DA TEMPORADA
        const dStandingsJson = season.getString('drivers_standings')
        if (dStandingsJson) {
          try {
            const standings = JSON.parse(dStandingsJson)
            let updated = false
            for (let i = 0; i < standings.length; i++) {
              const item = standings[i]
              const realName = driverNameMap[item.driverId]
              if (
                realName &&
                (item.driverName.startsWith('Piloto ') || item.driverName === item.driverId)
              ) {
                item.driverName = realName
                updated = true
              }
            }
            if (updated) {
              season.set('drivers_standings', standings)
              app.save(season)
              console.log(
                `[0020_ASSETS_02B2] ✓ Standings de pilotos atualizados com nomes reais na temporada ${season.id}`,
              )
            }
          } catch (e) {
            console.warn('[0020_ASSETS_02B2] Erro ao parsear drivers_standings:', e)
          }
        }
      }

      // 4. ATUALIZAR CONTRACTS_LEDGER EM CAREER_STATE PARA EQUIPE AUDI
      const states = app.findRecordsByFilter('career_state', `career_id = "${car.id}"`, '', 1, 0)
      if (states.length > 0) {
        const stateRec = states[0]
        const activeContracts = app.findRecordsByFilter(
          'driver_contracts',
          `career_id = "${car.id}" && team_id = "${car.getString('managed_team_id')}" && contract_status = "ACTIVE"`,
          'role',
          10,
          0,
        )

        let d1Contract = null
        let d2Contract = null

        for (let i = 0; i < activeContracts.length; i++) {
          const c = activeContracts[i]
          if (c.getString('role') === 'PRIMARY_1' && !d1Contract) {
            d1Contract = c
          } else if (c.getString('role') === 'PRIMARY_2' && !d2Contract) {
            d2Contract = c
          }
        }

        if (d1Contract || d2Contract) {
          const currentLedger = {}
          if (d1Contract) {
            currentLedger.driver1 = {
              driverId: d1Contract.getString('driver_id'),
              salaryAnnual: d1Contract.getInt('salary_annual'),
              durationYears:
                d1Contract.getInt('end_season') - d1Contract.getInt('start_season') + 1,
            }
          }
          if (d2Contract) {
            currentLedger.driver2 = {
              driverId: d2Contract.getString('driver_id'),
              salaryAnnual: d2Contract.getInt('salary_annual'),
              durationYears:
                d2Contract.getInt('end_season') - d2Contract.getInt('start_season') + 1,
            }
          }

          stateRec.set('contracts_ledger', currentLedger)
          app.save(stateRec)
          console.log(
            `[0020_ASSETS_02B2] ✓ contracts_ledger atualizado em career_state:`,
            currentLedger,
          )
        }
      }
    }

    console.log('[0020_ASSETS_02B2] Migração concluída com sucesso.')
  },
  (app) => {
    // down migration no-op
  },
)
