/**
 * 0044_realign_hungaroring_spa_calendar_numbering.js
 *
 * CALENDAR-NUMBERING-01:
 * Alinha o catálogo de circuitos no PocketBase com a ordem canônica do calendário oficial:
 * - Etapa 13: Circuit de Spa-Francorchamps (Bélgica) ↔ 13-Belgica.svg ↔ AST-TRK-0013
 * - Etapa 14: Hungaroring (Hungria) ↔ 14-Hungria.svg ↔ AST-TRK-0014
 *
 * Atualiza coleções `circuits`, `assets_manifest` e `official_calendars` onde houver etapas 13 e 14.
 */

migrate(
  (app) => {
    console.log('[0044_CALENDAR_NUMBERING] Alinhando Spa (13) e Hungaroring (14)...')

    // 1. Atualizar coleção `circuits`
    try {
      const circuits = app.findRecordsByFilter(
        'circuits',
        'circuit_id = "CIR-0013" || circuit_id = "CIR-0014"',
        '',
        10,
        0,
      )

      for (let i = 0; i < circuits.length; i++) {
        const c = circuits[i]
        const cid = c.getString('circuit_id')
        if (cid === 'CIR-0013') {
          // CIR-0013 no banco é Spa-Francorchamps (display_name: Circuit de Spa-Francorchamps)
          c.set('svg_path', 'circuitos/svg/13-Belgica.svg')
          c.set('svg_asset_id', 'AST-TRK-0013')
          app.save(c)
          console.log('[0044_CALENDAR_NUMBERING] ✓ CIR-0013 (Spa) atualizado para 13-Belgica.svg')
        } else if (cid === 'CIR-0014') {
          // CIR-0014 no banco é Hungaroring (display_name: Hungaroring)
          c.set('svg_path', 'circuitos/svg/14-Hungria.svg')
          c.set('svg_asset_id', 'AST-TRK-0014')
          app.save(c)
          console.log(
            '[0044_CALENDAR_NUMBERING] ✓ CIR-0014 (Hungaroring) atualizado para 14-Hungria.svg',
          )
        }
      }
    } catch (err) {
      console.warn('[0044_CALENDAR_NUMBERING] Aviso ao atualizar coleção circuits:', err)
    }

    // 2. Atualizar coleção `assets_manifest`
    try {
      const assets = app.findRecordsByFilter(
        'assets_manifest',
        'asset_id = "AST-TRK-0013" || asset_id = "AST-TRK-0014"',
        '',
        10,
        0,
      )

      for (let i = 0; i < assets.length; i++) {
        const a = assets[i]
        const aid = a.getString('asset_id')
        if (aid === 'AST-TRK-0013') {
          a.set('file_path', 'APEX2_circuitos_43/circuitos/svg/13-Belgica.svg')
          a.set('alt_text', 'Traçado vetorial SVG do Circuit de Spa-Francorchamps')
          a.set('source_reference', 'CIR-0013')
          a.set('notes', 'Traçado Circuit de Spa-Francorchamps (Stavelot, BE); status: ativo')
          app.save(a)
          console.log('[0044_CALENDAR_NUMBERING] ✓ AST-TRK-0013 atualizado para 13-Belgica.svg')
        } else if (aid === 'AST-TRK-0014') {
          a.set('file_path', 'APEX2_circuitos_43/circuitos/svg/14-Hungria.svg')
          a.set('alt_text', 'Traçado vetorial SVG do Hungaroring')
          a.set('source_reference', 'CIR-0014')
          a.set('notes', 'Traçado Hungaroring (Mogyoród, HU); status: ativo')
          app.save(a)
          console.log('[0044_CALENDAR_NUMBERING] ✓ AST-TRK-0014 atualizado para 14-Hungria.svg')
        }
      }
    } catch (err) {
      console.warn('[0044_CALENDAR_NUMBERING] Aviso ao atualizar coleção assets_manifest:', err)
    }

    // 3. Atualizar `official_calendars` existentes para que round 13 seja Spa (CIR-0013) e round 14 seja Hungaroring (CIR-0014)
    try {
      const calendars = app.findRecordsByFilter('official_calendars', '', '', 50, 0)
      for (let i = 0; i < calendars.length; i++) {
        const cal = calendars[i]
        const rawJson = cal.getString('rounds')
        if (!rawJson) continue
        let roundsList = []
        try {
          roundsList = JSON.parse(rawJson)
        } catch (_) {
          continue
        }
        if (!Array.isArray(roundsList)) continue

        let changed = false
        for (let j = 0; j < roundsList.length; j++) {
          const r = roundsList[j]
          if (r.round === 13 && r.circuit_id !== 'CIR-0013') {
            r.circuit_id = 'CIR-0013'
            r.track_name = 'Circuit de Spa-Francorchamps'
            r.country_code = 'BE'
            r.country_name = 'Bélgica'
            r.length_km = 7.004
            r.laps = 44
            changed = true
          } else if (r.round === 14 && r.circuit_id !== 'CIR-0014') {
            r.circuit_id = 'CIR-0014'
            r.track_name = 'Hungaroring'
            r.country_code = 'HU'
            r.country_name = 'Hungria'
            r.length_km = 4.381
            r.laps = 70
            changed = true
          }
        }

        if (changed) {
          cal.set('rounds', roundsList)
          app.save(cal)
          console.log(
            '[0044_CALENDAR_NUMBERING] ✓ official_calendars record atualizado: ' +
              cal.getString('id'),
          )
        }
      }
    } catch (err) {
      console.warn('[0044_CALENDAR_NUMBERING] Aviso ao atualizar coleção official_calendars:', err)
    }

    console.log('[0044_CALENDAR_NUMBERING] Migração 0044 finalizada com sucesso.')
  },
  (app) => {
    // down migration no-op
  },
)
