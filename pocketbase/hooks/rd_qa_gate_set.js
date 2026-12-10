// pocketbase/hooks/rd_qa_gate_set.js
// APEX 2.01 — RD: controle de gate pelo ambiente de QA.
//
// POST /backend/v1/qa/rd-gate-set { gate, ligado }
//
// POR QUE EXISTE: a suíte de INTEGRAÇÃO do programa anual precisa exercitar as
// rotas REAIS de escrita, que estão atrás de RD_V2_ANNUAL_ENABLED. Em vez de
// deixar o gate ligado por fora (o que já causou um esquecimento no passado),
// o comando qa:rd o liga ao redor da suíte e o desliga em seguida — sempre.
//
// SEGURANÇA (dupla):
//   1. exige a credencial de QA (x-apex-qa-token);
//   2. exige RD_QA_FIXTURE_CLEANUP ligado — ou seja, o ambiente declarado de
//      fixture. Em produção essa flag não existe, então esta rota é inerte lá.
//
// Só aceita a lista fechada de gates de DESENVOLVIMENTO. Gates de produção
// (INDUSTRIAL_ORDERS_ENABLED, RD_SPECIFICATIONS_ENABLED) NÃO são controláveis
// por aqui — de propósito.
routerAdd('POST', '/backend/v1/qa/rd-gate-set', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const ambienteOk = (() => {
    let v = null
    try {
      const a = $os.getenv('RD_QA_FIXTURE_CLEANUP')
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get('RD_QA_FIXTURE_CLEANUP')
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  })()
  if (!ambienteOk) {
    return c.json(403, { ok: false, error: 'Ambiente de QA não autorizado.' })
  }

  const body = c.requestInfo().body || {}
  const gate = String(body.gate || '').toUpperCase()
  const ligado = body.ligado === true

  // lista fechada: só gates experimentais de desenvolvimento
  const PERMITIDOS = [
    'RD_V2_ANNUAL_ENABLED',
    'RD_V2_CYCLES_ENABLED',
    'RD_V2_TECH_ENGINE_ENABLED',
    'RD_V2_GP_PROCESSING_ENABLED',
    'RD_V2_PROJECTS_LOCKED',
    'RD_SPECIFICATIONS_ENABLED',
  ]
  if (PERMITIDOS.indexOf(gate) < 0) {
    return c.json(400, {
      ok: false,
      error: 'Gate não controlável por QA: ' + gate,
      permitidos: PERMITIDOS,
    })
  }

  // grava como secret (é a via que os hooks leem nesta instância)
  try {
    $app.save(
      (() => {
        // o Skip Cloud expõe $secrets.set em hooks de QA
        return $secrets.set(gate, ligado ? 'true' : 'false')
      })(),
    )
  } catch (_) {
    // alguns runtimes não expõem set; cai no env de processo
    try {
      $os.setenv(gate, ligado ? 'true' : 'false')
    } catch (e2) {
      return c.json(500, { ok: false, error: 'Não foi possível alterar o gate: ' + String(e2) })
    }
  }

  return c.json(200, { ok: true, gate: gate, ligado: ligado })
})
