#!/usr/bin/env node
// scripts/qa_rd_int.mjs — APEX 2.01
//
// Executa a suíte de INTEGRAÇÃO do programa anual, que exercita as rotas REAIS
// de escrita e por isso precisa do gate RD_V2_ANNUAL_ENABLED ligado.
//
// CONTRATO DE SEGURANÇA DESTE SCRIPT:
//   1. Lê o estado do gate antes de começar;
//   2. liga o gate;
//   3. roda a suíte;
//   4. DESLIGA o gate — no finally, em sucesso, erro ou Ctrl+C;
//   5. relê e imprime o estado final, para que ninguém saia daqui sem saber.
//
// A ligação/desligamento usa a rota /backend/v1/qa/rd-gate-set, que exige
// credencial de QA E ambiente de fixture. Em produção ela é inerte.
//
// Uso:  QA_SELFTEST_TOKEN=... node scripts/qa_rd_int.mjs

const BACKEND = (
  process.env.APEX_BACKEND ||
  process.env.PB_BACKEND ||
  'https://apex-gp-manager-20-copy-copy-17599.shrd01.internal.goskip.dev'
).replace(/\/+$/, '')
const TOKEN = (process.env.QA_SELFTEST_TOKEN || process.env.QA_BOOTSTRAP_TOKEN || '').trim()
const GATE = 'RD_V2_ANNUAL_ENABLED'

async function post(path, body) {
  const res = await fetch(BACKEND + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': TOKEN },
    body: JSON.stringify({ _qa_token: TOKEN, ...body }),
  })
  const json = await res.json().catch(() => null)
  return { status: res.status, json }
}

async function lerGate() {
  const r = await post('/backend/v1/qa/rd-gates', {})
  if (r.status !== 200 || !r.json) return null
  const gates = r.json.gates || []
  for (const g of gates) if (g.nome === GATE) return g.ligado === true
  return null
}

async function definirGate(ligado) {
  const r = await post('/backend/v1/qa/rd-gate-set', { gate: GATE, ligado: ligado === true })
  return r.status === 200 && r.json && r.json.ok === true
}

let saiu = false
async function encerrar(codigo) {
  if (saiu) return
  saiu = true
  const desligou = await definirGate(false)
  const final = await lerGate()
  console.log(
    (desligou ? 'GATE DESLIGADO' : 'FALHA AO DESLIGAR O GATE') +
      ' · estado final de ' +
      GATE +
      ' = ' +
      String(final),
  )
  process.exit(codigo)
}

async function main() {
  if (!TOKEN) {
    console.error('Credencial de QA ausente (fail-closed). Defina QA_SELFTEST_TOKEN.')
    return 2
  }

  const antes = await lerGate()
  if (antes === null) {
    console.error('Não foi possível ler o gate. Abortando sem ligar nada.')
    return 3
  }
  console.log('Gate antes: ' + GATE + ' = ' + antes)

  if (!(await definirGate(true))) {
    console.error(
      'Não foi possível LIGAR o gate pela rota de QA. A suíte de integração exige\n' +
        'RD_V2_ANNUAL_ENABLED ligado; ligue manualmente no Skip Cloud, rode:\n' +
        '  curl -X POST .../backend/v1/qa/rd-annual-int -H "x-apex-qa-token: $TOKEN"\n' +
        'e desligue em seguida.',
    )
    return 4
  }
  console.log('Gate ligado para a suíte de integração.')

  // DUAS suítes de integração, ambas com rotas REAIS:
  //   ANNUAL-INT — programa anual (precisa do gate RD_V2_ANNUAL_ENABLED)
  //   SPORT-INT  — resolução tecnológica por cockpit (não precisa de gate
  //                de escrita; usa só fixtures e a rota de leitura)
  //   LIFECYCLE-INT — liberar/arquivar e as proteções da especificação
  //                (precisa de RD_V2_SPECIFICATIONS_REGISTER_ENABLED)
  const SUITES = [
    { id: 'ANNUAL-INT', rota: '/backend/v1/qa/rd-annual-int' },
    { id: 'SPORT-INT', rota: '/backend/v1/qa/rd-sport-int' },
    { id: 'LIFECYCLE-INT', rota: '/backend/v1/qa/rd-lifecycle-int' },
  ]
  let tudoPassou = true
  const resumo = []
  for (const s of SUITES) {
    const r = await post(s.rota, {})
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.results)) {
      console.error(
        s.id +
          ': suíte não devolveu resultados — HTTP ' +
          r.status +
          ' ' +
          JSON.stringify(r.json).slice(0, 200),
      )
      tudoPassou = false
      resumo.push({ id: s.id, passou: 0, total: 0, erro: true })
      continue
    }
    const passou = r.json.passedCount
    const total = r.json.executedCount
    console.log('\n' + s.id + ': ' + passou + '/' + total)
    for (const t of r.json.results) {
      console.log((t.passed ? '  [PASS] ' : '  [FAIL] ') + t.id + ' — ' + t.name)
      if (!t.passed) console.log('          ' + String(t.detail).slice(0, 160))
    }
    if (passou !== total) tudoPassou = false
    resumo.push({ id: s.id, passou: passou, total: total, erro: false })
  }

  console.log('\n=== RESUMO qa:rd:int ===')
  for (const x of resumo) {
    console.log('  ' + x.id.padEnd(12) + (x.erro ? 'BLOQUEADO' : x.passou + '/' + x.total))
  }
  const somaPassou = resumo.reduce((a, b) => a + b.passou, 0)
  const somaTotal = resumo.reduce((a, b) => a + b.total, 0)
  console.log('  ' + 'TOTAL'.padEnd(12) + somaPassou + '/' + somaTotal)
  return tudoPassou ? 0 : 1
}

// Ctrl+C ou término inesperado: desliga o gate de qualquer forma
process.on('SIGINT', () => void encerrar(130))
process.on('SIGTERM', () => void encerrar(143))
process.on('uncaughtException', (e) => {
  console.error('Exceção: ' + (e && e.message ? e.message : e))
  void encerrar(1)
})

main()
  .then((codigo) => encerrar(codigo))
  .catch((e) => {
    console.error('Falha: ' + (e && e.message ? e.message : e))
    void encerrar(1)
  })
