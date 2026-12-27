// pocketbase/hooks/rd_gate_probe.js
// SONDA TEMPORÁRIA DE GATE — 27/12/2026. Remover depois de medir.
//
// POR QUE EXISTE: o dono relatou "verifica todos p&d" com um print em que a aba
// Projetos diz "A contratação V2 ... está desligada
// (RD_V2_TECH_ENGINE_ENABLED=false)". A variável ESTÁ configurada no projeto
// (`skip_env_list` mostra a chave). Medir de fora não distingue estes casos:
//   (a) env existe com valor diferente de "true";
//   (b) env NÃO chega ao hook e o secret também não;
//   (c) env ausente e o valor está num SECRET com grafia diferente.
// Esta rota responde exatamente qual via entregou o valor, sem imprimir o valor
// em si (só o comprimento e se é "true"/"1"/vazio/outro).
routerAdd('POST', '/backend/v1/rd/gate-probe', (c) => {
  const esperado = String($secrets.get('RD_GATE_PROBE_TOKEN') || '').trim()
  const recebido = String(c.request.header.get('x-probe-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden', esperadoPresente: esperado.length > 0 })
  }

  function medir(nome) {
    let porEnv = null
    let porEnvErro = ''
    let porSecret = null
    let porSecretErro = ''

    try {
      const a = $os.getenv(nome)
      porEnv = a === undefined || a === null ? null : String(a)
    } catch (e) {
      porEnvErro = String(e && e.message ? e.message : e)
    }
    try {
      const b = $secrets.get(nome)
      porSecret = b === undefined || b === null ? null : String(b)
    } catch (e) {
      porSecretErro = String(e && e.message ? e.message : e)
    }

    const envDef = porEnv !== null && porEnv.trim() !== ''
    const secDef = porSecret !== null && porSecret.trim() !== ''
    const valor = envDef ? porEnv.trim() : secDef ? porSecret.trim() : ''
    const n = valor.toLowerCase()
    return {
      nome: nome,
      via: envDef ? 'env' : secDef ? 'secret' : 'ausente',
      valorLido: valor === '' ? '(vazio)' : '(nao-vazio, ' + valor.length + ' chars)',
      ehTrue: n === 'true' || n === '1',
      envErro: porEnvErro,
      secretErro: porSecretErro,
    }
  }

  return c.json(200, {
    ok: true,
    gates: [
      medir('RD_V2_TECH_ENGINE_ENABLED'),
      medir('RD_V2_PROJECTS_LOCKED'),
      medir('INDUSTRIAL_ORDERS_ENABLED'),
      medir('RD_SPECIFICATIONS_ENABLED'),
      medir('RD_V2_GP_PROCESSING_ENABLED'),
      medir('RD_V2_SPECIFICATIONS_REGISTER_ENABLED'),
      medir('RD_V2_ANNUAL_ENABLED'),
      medir('RD_V2_CYCLES_ENABLED'),
      medir('RD_V2_TRANSITION_ENABLED'),
      medir('RD_V2_PU_ENABLED'),
      medir('RD_V2_AI_ENABLED'),
    ],
  })
})
