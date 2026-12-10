/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — leitura do estado dos gates (somente leitura, credencial de QA).
 *
 * POST /backend/v1/qa/rd-gates
 *
 * Por que existe: a missão exige verificar o comportamento EFETIVO dos gates,
 * e não presumi-los. Variável ausente, vazia, 'false' e 'true' produzem
 * comportamentos diferentes, e o teste precisa distinguir os quatro casos.
 *
 * Também serve ao qa:rd para provar que nenhuma rota de QA está exposta em
 * produção: se este endpoint existir com flag de produção, o comando falha.
 */
routerAdd('POST', '/backend/v1/qa/rd-gates', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  function ler(nome) {
    let bruto = null
    try {
      const v = $os.getenv(nome)
      bruto = v === undefined || v === null ? null : String(v)
    } catch (_) {
      bruto = null
    }
    const definida = bruto !== null && bruto.trim() !== ''
    const valor = definida ? bruto.trim().toLowerCase() : ''
    const ligado = valor === 'true' || valor === '1'
    return {
      nome: nome,
      // 'ausente' | 'vazia' | 'true' | 'false' | outro valor literal
      estado: !definida ? (bruto === null ? 'ausente' : 'vazia') : valor,
      ligado: ligado,
    }
  }

  const gates = [
    ler('INDUSTRIAL_ORDERS_ENABLED'),
    ler('RD_SPECIFICATIONS_ENABLED'),
    ler('RD_V2_GP_PROCESSING_ENABLED'),
    ler('RD_V2_GP_AUTOPROCESS'),
    ler('RD_V2_PROJECTS_LOCKED'),
    ler('RD_V2_TECH_ENGINE_ENABLED'),
    ler('RD_V2_SPECIFICATIONS_REGISTER_ENABLED'),
    ler('RD_QA_FIXTURE_CLEANUP'),
    ler('RD_V2_ANNUAL_ENABLED'),
  ]

  // Ambiente: o backend de QA é o de desenvolvimento. A rota existe aqui; em
  // produção a variável VITE_POCKETBASE_URL aponta para outro host.
  let backend = ''
  try {
    backend = String($os.getenv('VITE_POCKETBASE_URL') || '')
  } catch (_) {
    backend = ''
  }

  const algumGateOperacionalLigado = gates.some(function (g) {
    return (
      g.ligado && g.nome !== 'RD_QA_FIXTURE_CLEANUP' // gate de teste, ligado de propósito no dev
    )
  })

  return c.json(200, {
    ok: true,
    gates: gates,
    backend: backend,
    algum_gate_operacional_ligado: algumGateOperacionalLigado,
  })
})
