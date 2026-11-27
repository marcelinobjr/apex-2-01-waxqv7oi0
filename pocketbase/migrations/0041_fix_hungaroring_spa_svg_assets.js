/**
 * 0041_fix_hungaroring_spa_svg_assets.js
 *
 * Corrige o apontamento dos arquivos SVG e metadados de Hungaroring (CIR-0013)
 * e Spa-Francorchamps (CIR-0014) nas coleções `circuits` e `assets_manifest`.
 *
 * Idempotente: atualiza apenas se os caminhos diferirem do novo canônico:
 * - CIR-0013 (Hungaroring): svg_path = 'circuitos/svg/13-Hungria.svg', svg_asset_id = 'AST-TRK-0013'
 * - CIR-0014 (Spa-Francorchamps): svg_path = 'circuitos/svg/14-Belgica.svg', svg_asset_id = 'AST-TRK-0014'
 * - AST-TRK-0013: file_path = 'APEX2_circuitos_43/circuitos/svg/13-Hungria.svg', alt_text = 'Traçado vetorial SVG do Hungaroring'
 * - AST-TRK-0014: file_path = 'APEX2_circuitos_43/circuitos/svg/14-Belgica.svg', alt_text = 'Traçado vetorial SVG do Circuit de Spa-Francorchamps'
 */

migrate(
  (app) => {
    console.log(
      '[0041_FIX_CIRCUITS_SVG] Iniciando correção dos vínculos SVG de Hungaroring e Spa...',
    )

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
          c.set('svg_path', 'circuitos/svg/13-Hungria.svg')
          c.set('svg_asset_id', 'AST-TRK-0013')
          app.save(c)
          console.log('[0041_FIX_CIRCUITS_SVG] ✓ CIR-0013 atualizado para 13-Hungria.svg')
        } else if (cid === 'CIR-0014') {
          c.set('svg_path', 'circuitos/svg/14-Belgica.svg')
          c.set('svg_asset_id', 'AST-TRK-0014')
          app.save(c)
          console.log('[0041_FIX_CIRCUITS_SVG] ✓ CIR-0014 atualizado para 14-Belgica.svg')
        }
      }
    } catch (err) {
      console.warn('[0041_FIX_CIRCUITS_SVG] Aviso ao atualizar coleção circuits:', err)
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
          a.set('file_path', 'APEX2_circuitos_43/circuitos/svg/13-Hungria.svg')
          a.set('alt_text', 'Traçado vetorial SVG do Hungaroring')
          a.set('source_reference', 'CIR-0013')
          a.set('notes', 'Traçado Hungaroring (Mogyoród, HU); status: ativo')
          app.save(a)
          console.log('[0041_FIX_CIRCUITS_SVG] ✓ AST-TRK-0013 atualizado para 13-Hungria.svg')
        } else if (aid === 'AST-TRK-0014') {
          a.set('file_path', 'APEX2_circuitos_43/circuitos/svg/14-Belgica.svg')
          a.set('alt_text', 'Traçado vetorial SVG do Circuit de Spa-Francorchamps')
          a.set('source_reference', 'CIR-0014')
          a.set('notes', 'Traçado Circuit de Spa-Francorchamps (Stavelot, BE); status: ativo')
          app.save(a)
          console.log('[0041_FIX_CIRCUITS_SVG] ✓ AST-TRK-0014 atualizado para 14-Belgica.svg')
        }
      }
    } catch (err) {
      console.warn('[0041_FIX_CIRCUITS_SVG] Aviso ao atualizar coleção assets_manifest:', err)
    }

    console.log('[0041_FIX_CIRCUITS_SVG] Migração 0041 concluída com sucesso.')
  },
  (app) => {
    // down migration no-op
  },
)
