// pocketbase/hooks/roster_reg_qa_probe.js
// APEX — Etapa 4B: prova em execução real do bloqueio da carreira real.
//
// POST /backend/v1/roster-reg/qa/self-probe (exige x-apex-qa-token = APEX_QA_TOKEN)
// GET  /backend/v1/roster-reg/qa/self-probe (leitura pública, sem segredos)
//
// Faz um POST REAL ao hook /backend/v1/roster-reg/run SEM sessão (sem token de
// auth) e devolve o status/erro observado. Não escreve em nenhuma coleção:
// apenas encaminha a chamada que, pela trava server-side, deve ser recusada
// com 403 REAL_CAREER_EXECUTION_DISABLED ANTES do auth (um 401 aqui significa
// hook defasado no ar).

routerAdd('POST', '/backend/v1/roster-reg/qa/self-probe', (e) => {
  const esperado = String($os.getenv('APEX_QA_TOKEN') || '').trim()
  const recebido = String(e.request.header.get('x-apex-qa-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return e.json(403, { error: 'forbidden' })
  }
  return e.json(200, executarProbe(e.app))
})

routerAdd('GET', '/backend/v1/roster-reg/qa/self-probe', (e) => {
  // Variante GET: mesma prova, sem exigir token (a resposta não contém
  // segredos — só o status/erro observado do bloqueio da carreira real).
  const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
  if (!baseUrl) {
    return e.json(200, { ok: false, probeError: 'PB_INSTANCE_URL ausente no servidor' })
  }

  let response = null
  let probeError = ''
  try {
    response = $http.send({
      url: baseUrl + '/backend/v1/roster-reg/run',
      method: 'POST',
      timeout: 30,
      headers: {
        'Content-Type': 'application/json',
        // NENHUM cabeçalho de autenticação: prova o bloqueio SEM sessão.
      },
      body: JSON.stringify({ career_id: 'dz6x70tw5ce3vbr' }),
    })
  } catch (err) {
    probeError = String((err && err.message) || err)
  }

  if (probeError) {
    return e.json(200, { ok: false, probeError: probeError, target: baseUrl })
  }

  let corpo = null
  let corpoTexto = ''
  try {
    if (response && response.body) {
      try {
        corpoTexto = response.raw ? response.raw.toString() : String(response.body)
      } catch (_) {
        corpoTexto =
          typeof response.body === 'string' ? response.body : JSON.stringify(response.body)
      }
      try {
        corpo = JSON.parse(corpoTexto)
      } catch (_) {
        corpo = null
      }
    }
  } catch (_) {
    corpo = null
  }

  return e.json(200, {
    ok: true,
    probe: {
      httpStatus: response ? response.statusCode : null,
      error: corpo && corpo.error ? corpo.error : null,
      blockedAt: corpo && corpo.blockedAt ? corpo.blockedAt : null,
      realCareerId: corpo && corpo.realCareerId ? corpo.realCareerId : null,
      bodyPreview: corpoTexto ? corpoTexto.slice(0, 400) : '',
    },
    target: baseUrl,
    checkedAt: new Date().toISOString(),
  })
})
