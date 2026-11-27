/**
 * asset_pipeline.js — ASSETS-02 (integração canônica dos 433 assets)
 *
 * Reconciliação do manifesto (coleção `assets_manifest`) com os catálogos do
 * PocketBase. Nenhum vínculo é posicional: o vínculo nasce SEMPRE da coluna
 * `source_reference` do manifesto.
 *
 * Regras não negociáveis:
 * - NUNCA usar índice/ordem de linha; somente (category, source_reference).
 * - Idempotente: aplicar duas vezes produz o mesmo estado.
 * - Os 67 retratos genéricos (driver_portrait_generic, source_reference vazio)
 *   permanecem SEM vínculo — reserva para novatos/academia.
 * - Nenhuma licença é inventada (rights_status permanece o do manifesto).
 * - Regras de acesso preservadas: apenas superusuários/admin importam e reconciliam.
 *
 * ⚠ SCOPING (corrigido 11/11/2026):
 * O JSVM do PocketBase executa cada callback em um pool separado — função ou
 * variável de topo NÃO é acessível dentro do callback (ReferenceError). Por isso
 * TODA a lógica vive inline dentro de cada callback. Não extrair para helper.
 */

// Endpoint de reconciliação manual (superusuário) — usado após /catalogs/import.
routerAdd(
  'POST',
  '/backend/v1/assets/reconcile',
  function (event) {
    var app = event.app

    var PLANS = [
      {
        category: 'driver_portrait',
        target: 'drivers',
        keyField: 'driver_id',
        linkField: 'portrait_asset_id',
      },
      {
        category: 'team_emblem',
        target: 'teams',
        keyField: 'team_id',
        linkField: 'emblem_asset_id',
      },
      {
        category: 'team_car',
        target: 'teams',
        keyField: 'team_id',
        linkField: 'team_image_asset_id',
      },
      {
        category: 'team_small_logo',
        target: 'teams',
        keyField: 'team_id',
        linkField: 'small_logo_asset_id',
      },
      {
        category: 'engine_logo',
        target: 'engines',
        keyField: 'engine_id',
        linkField: 'logo_asset_id',
      },
      {
        category: 'circuit_svg',
        target: 'circuits',
        keyField: 'circuit_id',
        linkField: 'svg_asset_id',
      },
      {
        category: 'manager_portrait',
        target: 'managers',
        keyField: 'manager_id',
        linkField: 'image_asset_filename',
      },
    ]

    var result = {
      assets_total: app.countRecords('assets_manifest'),
      links: {},
      missing_assets: [],
      cleared: 0,
      linked: 0,
      unchanged: 0,
    }

    if (result.assets_total === 0) {
      console.warn('APEX assets: assets_manifest vazio — reconciliação abortada (Fase A pendente)')
      result.aborted = true
      return event.json(200, result)
    }

    // --- Manifesto indexado por (categoria, source_reference) ---
    var byRef = {}
    var assets = app.findRecordsByFilter('assets_manifest', '', '', 2000, 0)
    for (var i = 0; i < assets.length; i++) {
      var r = assets[i]
      var ref = r.getString('source_reference')
      if (!ref) continue
      var cat = r.getString('category')
      if (!byRef[cat]) byRef[cat] = {}
      if (byRef[cat][ref]) {
        console.warn(
          'APEX assets: source_reference duplicada ' + cat + '/' + ref + ' — primeira mantida',
        )
        continue
      }
      byRef[cat][ref] = r
    }

    // --- Reconcilia cada plano ---
    for (var p = 0; p < PLANS.length; p++) {
      var plan = PLANS[p]
      var refMap = byRef[plan.category] || {}
      var rows = app.findRecordsByFilter(plan.target, '', '', 2000, 0)
      var stats = { total: 0, linked: 0, unchanged: 0, cleared: 0 }

      for (var k = 0; k < rows.length; k++) {
        var entity = rows[k]
        var entityKey = entity.getString(plan.keyField)
        var asset = refMap[entityKey]
        var current = entity.getString(plan.linkField) || ''

        if (!asset) {
          result.missing_assets.push(plan.target + ':' + entityKey)
          if (current) {
            entity.set(plan.linkField, '')
            app.save(entity)
            stats.cleared += 1
          }
          continue
        }

        stats.total += 1
        var desired = asset.getString('asset_id')
        if (current === desired) {
          stats.unchanged += 1
          continue
        }
        entity.set(plan.linkField, desired)
        app.save(entity)
        stats.linked += 1
      }

      result.links[plan.category] = stats
      result.linked += stats.linked
      result.unchanged += stats.unchanged
      result.cleared += stats.cleared
    }

    console.log(
      'APEX assets: reconciliação executada — linked=' +
        result.linked +
        ' unchanged=' +
        result.unchanged +
        ' cleared=' +
        result.cleared,
    )
    return event.json(200, result)
  },
  $apis.requireSuperuserAuth(),
)

// Endpoint de auditoria (superusuário) — contagens por categoria e coberturas.
routerAdd(
  'GET',
  '/backend/v1/assets/status',
  function (event) {
    var app = event.app

    var assets = app.findRecordsByFilter('assets_manifest', '', '', 2000, 0)
    var byCategory = {}
    var generic = 0
    var proprietary = 0
    var zeroDims = 0
    var mit = 0
    for (var i = 0; i < assets.length; i++) {
      var a = assets[i]
      var category = a.getString('category')
      byCategory[category] = (byCategory[category] || 0) + 1
      var rs = a.getString('rights_status')
      if (rs === 'proprietary') proprietary += 1
      if (rs === 'MIT') mit += 1
      if (category === 'driver_portrait_generic') generic += 1
      if (a.getInt('width_px') === 0 || a.getInt('height_px') === 0) zeroDims += 1
    }

    return event.json(200, {
      assets_total: assets.length,
      by_category: byCategory,
      generic_portraits_reserved: generic,
      rights_proprietary: proprietary,
      rights_mit: mit,
      dimensions_unknown: zeroDims,
    })
  },
  $apis.requireSuperuserAuth(),
)
