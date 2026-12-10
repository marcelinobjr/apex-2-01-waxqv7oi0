// pocketbase/hooks/rd_qa_ref_scan.js
// APEX 2.01 — diagnóstico: QUEM referencia `careers`/`users` como OBRIGATÓRIO.
//
// POST /backend/v1/qa/rd-ref-scan   { career_id? }
//
// A limpeza falha com "part of a required reference in record" sem dizer DE
// ONDE. Esta rota percorre o SCHEMA efetivo e devolve, para cada coleção com
// campo relation `required` apontando para careers/users, quantos registros
// ainda existem. Somente LEITURA.
//
// NOTA DE API: no goja, `col.fields` de um Collection não é um array JS —
// é um campo de host. A leitura correta é `col.fields` via `getSchema()` não
// existe nesta versão; o caminho que funciona é ler o JSON do schema com
// `col.fields` convertido por `JSON.parse(JSON.stringify())` não sendo
// disponível para host objects. Por isso usamos `col.fields.all()` quando
// existe e caímos para iteração por índice com try/catch por campo.

routerAdd('POST', '/backend/v1/qa/rd-ref-scan', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden' })
  }
  const body = c.requestInfo().body || {}
  const cid = String(body.career_id || '').trim()

  const CAREERS_ID = 'pbc_1614458036'
  const USERS_ID = '_pb_users_auth_'

  let colecoes = []
  try {
    colecoes = $app.findAllCollections()
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }

  // Extrai a lista de campos de uma coleção, tentando as formas que existem
  // na API do PocketBase v0.36 dentro do goja.
  function listarCampos(col) {
    // 1) método do host object
    try {
      const fs = col.fields
      if (fs && typeof fs.all === 'function') return fs.all()
    } catch (_) {}
    // 2) array direto
    try {
      const fs = col.fields
      if (Array.isArray(fs)) return fs
    } catch (_) {}
    // 3) coleção de campos indexável
    try {
      const fs = col.fields
      const out = []
      if (fs && fs.length !== undefined) {
        for (let i = 0; i < fs.length; i++) {
          try {
            out.push(fs[i])
          } catch (_) {}
        }
      }
      return out
    } catch (_) {}
    return []
  }

  const paraCareers = []
  const paraUsers = []
  const diag = []

  for (let i = 0; i < colecoes.length; i++) {
    const col = colecoes[i]
    const nome = String(col.name || '')
    if (!nome || nome === 'users') continue
    const campos = listarCampos(col)
    if (diag.length < 3) {
      diag.push({ colecao: nome, camposLidos: campos.length })
    }
    for (let f = 0; f < campos.length; f++) {
      const campo = campos[f]
      if (!campo) continue
      if (String(campo.type || '') !== 'relation') continue
      if (campo.required !== true) continue
      const alvoId = String(campo.collectionId || '')
      const nomeCampo = String(campo.name || '')
      if (alvoId !== CAREERS_ID && alvoId !== USERS_ID) continue

      const info = {
        colecao: nome,
        campo: nomeCampo,
        alvo: alvoId === CAREERS_ID ? 'careers' : 'users',
        cascade: campo.cascadeDelete === true,
        maxSelect: campo.maxSelect,
        registros: null,
      }
      if (alvoId === CAREERS_ID && cid) {
        let n = 0
        let lido = false
        try {
          n = $app.findRecordsByFilter(nome, nomeCampo + ' = {:v}', '', 500, 0, { v: cid }).length
          lido = true
        } catch (_) {}
        if (!lido) {
          try {
            n = $app.findRecordsByFilter(nome, nomeCampo + ' ~ {:v}', '', 500, 0, { v: cid }).length
          } catch (_) {}
        }
        info.registros = n
      }
      ;(alvoId === CAREERS_ID ? paraCareers : paraUsers).push(info)
    }
  }

  // contagem bruta por coleção candidata, sem depender do schema
  const candidatas = [
    'component_specifications',
    'industrial_orders',
    'industrial_cycle_receipts',
    'industrial_cycle_capacity_logs',
    'industrial_activation_marks',
    'industrial_event_close_evidence',
    'industrial_recovery_attempts',
    'car_components',
    'career_receipts',
    'rd_specification_compliance',
    'rd_regulation_applications',
    'rd_annual_gp_marks',
    'rd_annual_projects',
    'rd_projects',
    'facility_projects',
    'team_technical_state',
    'driver_contracts',
    'driver_negotiations',
    'driver_career_records',
    'academy_contracts',
    'season_events',
    'seasons',
    'career_state',
    'careers',
    'user_play_sessions',
    'rd_gp_processing_marks',
  ]
  const contagem = []
  if (cid) {
    for (let i = 0; i < candidatas.length; i++) {
      const nome = candidatas[i]
      let n = -1
      try {
        n = $app.findRecordsByFilter(nome, 'career_id = {:v}', '', 500, 0, { v: cid }).length
      } catch (_) {
        try {
          n = $app.findRecordsByFilter(nome, 'id = {:v}', '', 500, 0, { v: cid }).length
        } catch (_) {
          n = -1
        }
      }
      if (n > 0) contagem.push({ colecao: nome, registros: n })
    }
  }

  return c.json(200, {
    ok: true,
    career_id: cid,
    totalColecoes: colecoes.length,
    diag: diag,
    relationsRequiredCareers: paraCareers,
    relationsRequiredUsers: paraUsers,
    registrosRestantesPorColecao: contagem,
  })
})
