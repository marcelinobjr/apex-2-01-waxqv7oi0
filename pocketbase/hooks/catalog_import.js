/**
 * catalog_import.js — importação dos catálogos CSV do APEX GP Manager 2.0.
 *
 * ⚠ SCOPING (corrigido 11/11/2026):
 * O JSVM do PocketBase executa cada callback em um pool separado — função ou
 * variável de topo NÃO é acessível dentro do callback e provoca ReferenceError
 * em runtime (o deploy chega a barrar com "Hook scoping error"). Por isso TODA a
 * lógica vive inline dentro de cada callback. Não extrair para helper.
 *
 * Esta versão preserva exatamente o comportamento anterior:
 *   - importa os CSVs na ordem de CATALOG_CONFIGS
 *   - escolhe chave de upsert por `keys`
 *   - converte números/booleanos conforme `numbers`/`bools`
 *   - grava o log em `import_logs`
 *   - endpoint manual protegido por superusuário e bootstrap idempotente
 */

// Endpoint manual de importação (superusuário).
routerAdd(
  'POST',
  '/backend/v1/catalogs/import',
  function (event) {
    var app = event.app

    var BASE_URL =
      'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/APEX2_catalogos_v01/'

    var CONFIGS = [
      {
        name: 'teams',
        file: 'teams.csv',
        fields: [
          'team_id',
          'display_name',
          'code',
          'country_code',
          'primary_color_hex',
          'secondary_color_hex',
          'emblem_asset_id',
          'team_image_asset_id',
          'side_view_asset_id',
          'small_logo_asset_id',
          'active',
          'notes',
        ],
        numbers: [],
        bools: ['active'],
        keys: ['team_id'],
      },
      {
        name: 'drivers',
        file: 'drivers.csv',
        fields: [
          'driver_id',
          'display_name',
          'first_name',
          'last_name',
          'short_code',
          'nationality_code',
          'birth_date',
          'preferred_number',
          'portrait_asset_id',
          'active',
          'notes',
        ],
        numbers: ['preferred_number'],
        bools: ['active'],
        keys: ['driver_id'],
      },
      {
        name: 'circuits',
        file: 'circuits.csv',
        fields: [
          'circuit_id',
          'display_name',
          'country_code',
          'city',
          'length_km',
          'turn_count',
          'layout_asset_id',
          'active',
          'notes',
          'tipo',
          'configuracao_tracado',
          'sentido_corrida',
          'abrasividade',
          'exigencia_aerodinamica',
          'exigencia_motor',
          'exigencia_tracao',
          'exigencia_frenagem',
          'carga_lateral',
          'recuperacao_energia',
          'dificuldade',
        ],
        numbers: ['length_km', 'turn_count'],
        bools: ['active'],
        keys: ['circuit_id'],
      },
      {
        name: 'engines',
        file: 'engines.csv',
        fields: ['engine_id', 'display_name', 'manufacturer', 'active', 'notes'],
        numbers: [],
        bools: ['active'],
        keys: ['engine_id'],
      },
      {
        name: 'managers',
        file: 'managers.csv',
        fields: ['manager_id', 'display_name', 'nationality_code', 'image_asset_filename', 'notes'],
        numbers: [],
        bools: [],
        keys: ['manager_id'],
      },
    ]

    function parseCsv(text) {
      var source = String(text || '').replace(/^\uFEFF/, '')
      var rows = []
      var row = []
      var field = ''
      var quoted = false
      for (var index = 0; index < source.length; index += 1) {
        var char = source[index]
        if (quoted) {
          if (char === '"' && source[index + 1] === '"') {
            field += '"'
            index += 1
          } else if (char === '"') {
            quoted = false
          } else {
            field += char
          }
        } else if (char === '"') {
          quoted = true
        } else if (char === ',') {
          row.push(field)
          field = ''
        } else if (char === '\n') {
          row.push(field.replace(/\r$/, ''))
          rows.push(row)
          row = []
          field = ''
        } else {
          field += char
        }
      }
      if (field !== '' || row.length > 0) {
        row.push(field.replace(/\r$/, ''))
        rows.push(row)
      }
      return rows.filter(function (item) {
        return item.some(function (value) {
          return value !== ''
        })
      })
    }

    function quoteFilter(value) {
      return "'" + String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"
    }

    var runId = new Date().toISOString() + '-' + $security.randomString(8)
    var resultados = []

    for (var ci = 0; ci < CONFIGS.length; ci++) {
      var config = CONFIGS[ci]
      var summary = {
        catalog: config.name,
        file: config.file,
        status: 'ok',
        rows_imported: 0,
        warnings: 0,
        errors: 0,
        messages: [],
      }
      var startedAt = new Date().toISOString()

      try {
        var response = $http.send({
          url: BASE_URL + config.file,
          method: 'GET',
          timeout: 120,
          headers: { 'User-Agent': 'APEX-GP-Manager' },
        })
        if (!response || response.statusCode >= 400) {
          summary.status = 'error'
          summary.messages.push('HTTP ' + (response ? response.statusCode : 'sem resposta'))
          resultados.push(summary)
          continue
        }

        var texto = ''
        try {
          texto = response.body ? response.raw.toString() : ''
        } catch (_) {
          texto = String(response.body || '')
        }

        var linhas = parseCsv(texto)
        if (linhas.length < 2) {
          summary.status = 'error'
          summary.messages.push('CSV vazio ou sem cabeçalho')
          resultados.push(summary)
          continue
        }

        var cabecalho = linhas[0].map(function (h) {
          return String(h).trim()
        })
        var col = app.findCollectionByNameOrId(config.name)

        for (var ri = 1; ri < linhas.length; ri++) {
          var valores = linhas[ri]
          var registro = null
          var original = {}

          // Upsert pela chave declarada em `keys`
          try {
            var partes = []
            var temTodasChaves = true
            for (var ki = 0; ki < config.keys.length; ki++) {
              var campoChave = config.keys[ki]
              var posChave = cabecalho.indexOf(campoChave)
              if (posChave < 0) {
                temTodasChaves = false
                break
              }
              partes.push(campoChave + ' = ' + quoteFilter(valores[posChave]))
            }
            if (temTodasChaves && partes.length > 0) {
              var existentes = app.findRecordsByFilter(config.name, partes.join(' && '), '', 1, 0)
              if (existentes.length > 0) registro = existentes[0]
            }
          } catch (_) {
            registro = null
          }

          if (!registro) registro = new Record(col)

          try {
            for (var fi = 0; fi < cabecalho.length; fi++) {
              var campo = cabecalho[fi]
              if (config.fields.indexOf(campo) < 0) continue
              var bruto = valores[fi] === undefined ? '' : valores[fi]
              original[campo] = bruto
              if (config.numbers.indexOf(campo) >= 0) {
                if (bruto === '') {
                  registro.set(campo, null)
                } else {
                  var numero = Number(bruto)
                  if (!isFinite(numero)) {
                    summary.warnings += 1
                    summary.messages.push(
                      config.file + ': linha ' + (ri + 1) + ' — número inválido em ' + campo,
                    )
                    registro.set(campo, null)
                  } else {
                    registro.set(campo, numero)
                  }
                }
              } else if (config.bools.indexOf(campo) >= 0) {
                registro.set(campo, String(bruto).toLowerCase() === 'true')
              } else {
                registro.set(campo, bruto)
              }
            }
            registro.set('raw', original)
            app.save(registro)
            summary.rows_imported += 1
          } catch (err) {
            summary.errors += 1
            summary.messages.push(
              config.file +
                ': linha ' +
                (ri + 1) +
                ' — ' +
                String(err && err.message ? err.message : err),
            )
          }
        }
      } catch (err) {
        summary.errors += 1
        summary.messages.push(String(err && err.message ? err.message : err))
      }

      if (summary.errors > 0) summary.status = summary.rows_imported > 0 ? 'partial' : 'error'
      else if (summary.warnings > 0) summary.status = 'warning'
      else
        summary.messages.push(config.file + ': ' + summary.rows_imported + ' registros importados')

      // Log da importação
      try {
        var colLog = app.findCollectionByNameOrId('import_logs')
        var log = new Record(colLog)
        log.set('run_id', runId)
        log.set('catalog', summary.catalog)
        log.set('status', summary.status)
        log.set('rows_imported', summary.rows_imported)
        log.set('warnings', summary.warnings)
        log.set('errors', summary.errors)
        log.set('messages', summary.messages.join('\n'))
        log.set('started_at', startedAt)
        app.save(log)
      } catch (_) {}

      console.log(
        'APEX: catálogo importado:',
        summary.catalog,
        summary.status,
        summary.rows_imported,
      )
      resultados.push(summary)
    }

    return event.json(200, { success: true, run_id: runId, catalogs: resultados })
  },
  $apis.requireSuperuserAuth(),
)

// O bootstrap automático foi removido: `onAfterBootstrap` não existe mais no
// PocketBase v0.23+. A importação agora é sempre explícita, por
// POST /backend/v1/catalogs/import (superusuário) — comportamento mais seguro,
// já que a versão anterior também não importava nada no bootstrap.
