/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — SONDA DE LIMITES DE ANO (QA, somente leitura).
 *
 * GET /backend/v1/qa/rd-schema-years
 *
 * Lista, em TODAS as coleções, os campos numéricos cujo nome contém
 * "year"/"season"/"ano", com min/max REAIS do schema vivo. Existe porque um
 * limite de ano pode viver em várias coleções e a fonte da verdade é o schema
 * aplicado, não o arquivo de migração que criou a coleção.
 */
routerAdd('GET', '/backend/v1/qa/rd-schema-years', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const colecoes = $app.findAllCollections ? $app.findAllCollections() : []
  const achados = []
  for (let i = 0; i < colecoes.length; i++) {
    const col = colecoes[i]
    let campos = []
    try {
      campos = col.fields || []
    } catch (_) {
      campos = []
    }
    for (let k = 0; k < campos.length; k++) {
      const f = campos[k]
      const nome = String(f.name || '')
      const n = nome.toLowerCase()
      const ehAno = n.indexOf('year') >= 0 || n.indexOf('season') >= 0 || n === 'ano'
      if (!ehAno) continue
      if (String(f.type) !== 'number') continue
      achados.push({
        colecao: String(col.name),
        campo: nome,
        min: f.min === null || f.min === undefined ? null : Number(f.min),
        max: f.max === null || f.max === undefined ? null : Number(f.max),
        required: f.required === true,
      })
    }
  }

  const limitados = achados.filter((x) => x.max !== null && x.max < 2100)
  return c.json(200, {
    ok: true,
    total_campos_de_ano: achados.length,
    com_teto_abaixo_de_2100: limitados,
    todos: achados,
  })
})
