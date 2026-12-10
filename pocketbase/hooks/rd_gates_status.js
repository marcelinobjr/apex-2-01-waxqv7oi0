/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — leitura do estado EFETIVO dos gates (somente leitura, credencial QA).
 *
 * POST /backend/v1/qa/rd-gates
 *
 * Por que existe: a missão exige verificar o comportamento efetivo dos gates, e
 * não presumi-los. Variável ausente, vazia, 'false' e 'true' produzem
 * comportamentos diferentes, e o teste precisa distinguir os quatro casos.
 *
 * MEDIÇÃO IMPORTANTE (10/12/2026): nesta instância `$os.getenv` devolve VAZIO
 * para todas as chaves, inclusive as que estão configuradas no projeto. As
 * configurações vivem como SECRETS do Skip Cloud, lidas por `$secrets.get`.
 * Por isso esta rota consulta AS DUAS vias e reporta qual respondeu — assim o
 * comportamento de cada gate é comprovado, não presumido.
 */
routerAdd('POST', '/backend/v1/qa/rd-gates', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  // Lê pelas duas vias e diz qual respondeu.
  function ler(nome) {
    let porEnv = null
    let porSecret = null
    try {
      const v = $os.getenv(nome)
      porEnv = v === undefined || v === null ? null : String(v)
    } catch (_) {
      porEnv = null
    }
    try {
      const s = $secrets.get(nome)
      porSecret = s === undefined || s === null ? null : String(s)
    } catch (_) {
      porSecret = null
    }

    const envDefinida = porEnv !== null && porEnv.trim() !== ''
    const secretDefinida = porSecret !== null && porSecret.trim() !== ''
    const valor = envDefinida ? porEnv.trim() : secretDefinida ? porSecret.trim() : ''
    const normalizado = valor.toLowerCase()
    const ligado = normalizado === 'true' || normalizado === '1'

    return {
      nome: nome,
      via: envDefinida ? 'env' : secretDefinida ? 'secret' : 'ausente',
      estado: valor === '' ? 'ausente/vazia' : normalizado,
      ligado: ligado,
    }
  }

  const nomes = [
    'INDUSTRIAL_ORDERS_ENABLED',
    'RD_SPECIFICATIONS_ENABLED',
    'RD_V2_GP_PROCESSING_ENABLED',
    'RD_V2_GP_AUTOPROCESS',
    'RD_V2_PROJECTS_LOCKED',
    'RD_V2_TECH_ENGINE_ENABLED',
    'RD_V2_SPECIFICATIONS_REGISTER_ENABLED',
    'RD_QA_FIXTURE_CLEANUP',
    'RD_V2_ANNUAL_ENABLED',
    'RD_V2_CYCLES_ENABLED',
  ]
  const gates = []
  for (let i = 0; i < nomes.length; i++) gates.push(ler(nomes[i]))

  const operacionaisLigados = []
  for (let i = 0; i < gates.length; i++) {
    if (gates[i].ligado && gates[i].nome !== 'RD_QA_FIXTURE_CLEANUP') {
      operacionaisLigados.push(gates[i].nome)
    }
  }

  return c.json(200, {
    ok: true,
    gates: gates,
    operacionais_ligados: operacionaisLigados,
    algum_gate_operacional_ligado: operacionaisLigados.length > 0,
  })
})
