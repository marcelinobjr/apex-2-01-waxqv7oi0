// pocketbase/hooks/rd_qa_ref_scan.js
// APEX 2.01 — diagnóstico: QUEM referencia `careers` como relação OBRIGATÓRIA.
//
// POST /backend/v1/qa/rd-ref-scan
//
// A limpeza falha com "part of a required reference in record" sem dizer DE
// ONDE. Esta rota percorre o SCHEMA efetivo (não uma lista escrita à mão) e
// devolve, para cada coleção com campo relation required apontando para
// `careers`, quantos registros da carreira informada ainda existem.
//
// Somente LEITURA. Não altera nada.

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

  // Monta o mapa de relações a partir do SCHEMA, não de lista manual.
  const alvos = { careers: 'pbc_1614458036', users: '_pb_users_auth_' }
  const achados = []
  let colecoes = []
  try {
    colecoes = $app.findAllCollections()
  } catch (_) {
    colecoes = []
  }

  for (let i = 0; i < colecoes.length; i++) {
    const col = colecoes[i]
    if (col.name === 'users') continue
    let campos = []
    try {
      campos = col.fields || []
    } catch (_) {
      campos = []
    }
    for (let f = 0; f < campos.length; f++) {
      const campo = campos[f]
      if (campo.type !== 'relation') continue
      if (campo.required !== true) continue
      let alvo = ''
      if (campo.collectionId === alvos.careers) alvo = 'careers'
      if (campo.collectionId === alvos.users) alvo = 'users'
      if (!alvo) continue
      const info = {
        colecao: col.name,
        campo: campo.name,
        alvo: alvo,
        cascade: campo.cascadeDelete === true,
        maxSelect: campo.maxSelect,
        registros: 0,
      }
      // conta registros que ainda existem apontando para a carreira
      if (alvo === 'careers' && cid) {
        try {
          const recs = $app.findRecordsByFilter(col.name, campo.name + ' = {:c}', '', 500, 0, {
            c: cid,
          })
          info.registros = recs.length
        } catch (_) {
          info.registros = -1
        }
        // campo multi-relação não casa com "=" ; tenta via ~
        if (info.registros === 0) {
          try {
            const recs2 = $app.findRecordsByFilter(col.name, campo.name + ' ~ {:c}', '', 500, 0, {
              c: cid,
            })
            info.registros = recs2.length
          } catch (_) {}
        }
      }
      achados.push(info)
    }
  }

  // Também lista as coleções que têm user_id obrigatório
  const usersObrig = []
  for (let i = 0; i < colecoes.length; i++) {
    const col = colecoes[i]
    let campos = []
    try {
      campos = col.fields || []
    } catch (_) {}
    for (let f = 0; f < campos.length; f++) {
      const campo = campos[f]
      if (campo.type !== 'relation') continue
      if (campo.collectionId !== alvos.users) continue
      if (campo.required !== true) continue
      usersObrig.push({
        colecao: col.name,
        campo: campo.name,
        cascade: campo.cascadeDelete === true,
      })
    }
  }

  return c.json(200, {
    ok: true,
    career_id: cid,
    relacoesParaCareers: achados,
    relacoesParaUsers: usersObrig,
    totalColecoes: colecoes.length,
  })
})
