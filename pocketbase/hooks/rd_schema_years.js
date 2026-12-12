/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — SONDA DE LIMITES DE ANO (QA, somente leitura).
 *
 * GET /backend/v1/qa/rd-schema-years
 *
 * Lista os campos de ano ("year"/"season") com min/max REAIS do schema vivo,
 * nas coleções onde o ano importa. A fonte da verdade é o schema aplicado,
 * não o arquivo de migração que criou a coleção.
 */
routerAdd('GET', '/backend/v1/qa/rd-schema-years', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const nomes = [
    'careers',
    'seasons',
    'season_events',
    'rd_annual_projects',
    'rd_annual_gp_marks',
    'power_unit_specifications',
    'power_unit_programs',
    'power_unit_supply_contracts',
    'component_specifications',
    'official_calendars',
    'driver_contracts',
    'academy_contracts',
    'facility_projects',
  ]

  const achados = []
  const diagnosticos = []

  for (let i = 0; i < nomes.length; i++) {
    let col = null
    try {
      col = $app.findCollectionByNameOrId(nomes[i])
    } catch (_) {
      diagnosticos.push({ colecao: nomes[i], erro: 'nao_encontrada' })
      continue
    }
    let campos = null
    let via = 'col.fields'
    try {
      campos = col.fields
    } catch (_) {
      campos = null
    }
    if (!campos || campos.length === undefined || campos.length === 0) {
      try {
        const obj = JSON.parse(JSON.stringify(col))
        if (obj.fields && obj.fields.length) {
          campos = obj.fields
          via = 'json.fields'
        } else if (obj.schema && obj.schema.length) {
          campos = obj.schema
          via = 'json.schema'
        }
      } catch (e) {
        diagnosticos.push({ colecao: nomes[i], erro: 'json:' + String(e).slice(0, 60) })
      }
    }
    const nCampos = campos && campos.length !== undefined ? campos.length : 0
    let anoNesta = 0
    if (nCampos === 0) {
      diagnosticos.push({ colecao: nomes[i], campos: 0, via: via })
      continue
    }

    for (let k = 0; k < nCampos; k++) {
      const f = campos[k] || {}
      const nomeCampo = String(f.name || '')
      const n = nomeCampo.toLowerCase()
      if (n.indexOf('year') < 0 && n.indexOf('season') < 0) continue
      const tipo = String(f.type || '').toLowerCase()
      if (tipo.indexOf('number') < 0) continue
      anoNesta++
      achados.push({
        colecao: nomes[i],
        campo: nomeCampo,
        min: f.min === null || f.min === undefined ? null : Number(f.min),
        max: f.max === null || f.max === undefined ? null : Number(f.max),
        required: f.required === true,
      })
    }
    diagnosticos.push({ colecao: nomes[i], campos: nCampos, campos_de_ano: anoNesta, via: via })
  }

  const limitados = []
  for (let i = 0; i < achados.length; i++) {
    const a = achados[i]
    if (a.max !== null && a.max < 2100) limitados.push(a)
  }

  return c.json(200, {
    ok: true,
    total_campos_de_ano: achados.length,
    com_teto_abaixo_de_2100: limitados,
    todos: achados,
    diagnosticos: diagnosticos,
  })
})
