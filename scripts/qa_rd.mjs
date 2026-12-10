// scripts/qa_rd.mjs
// APEX 2.01 — RD-QA: comando unificado das suítes de P&D.
//
//   npm run qa:rd              roda tudo (M1A, M1B, M1C-A) e emite laudo agregado
//   npm run qa:rd -- --only=M1B
//   npm run qa:rd -- --list    lista as suítes registradas
//   npm run qa:rd -- --json    laudo em JSON puro (para outra ferramenta consumir)
//
// UM ponto de entrada, UM contrato de autenticação, UM formato de resultado.
// Não é uma quarta infraestrutura: ele chama os selftests que já existem
// (rd_m1a_selftest, rd_m1b_selftest, rd_m1c_a_selftest + runner externo) e só
// organiza a saída.
//
// AUTENTICAÇÃO — só por ambiente. O token NUNCA é impresso, gravado ou
// versionado. Precedência (a mesma dos hooks, fail-closed):
//   QA_SELFTEST_TOKEN  |  QA_BOOTSTRAP_TOKEN
// Sem token no ambiente, aborta com exit 4 e explica onde configurar.
//
// AMBIENTE — nunca roda em produção: as rotas de QA existem apenas no backend
// de desenvolvimento e respondem 403 sem a credencial.
//
// Para incorporar uma suíte futura (M1C-B, M1C-C), basta registrar mais um item
// no array SUITES abaixo, com o mesmo contrato de saída.

import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'

const BACKEND = String(
  process.env.APEX_BACKEND ||
    process.env.VITE_POCKETBASE_URL ||
    'https://apex-gp-manager-20-copy-copy-17599.shrd01.internal.goskip.dev',
).replace(/\/+$/, '')

const TOKEN = String(process.env.QA_SELFTEST_TOKEN || process.env.QA_BOOTSTRAP_TOKEN || '').trim()

const argv = process.argv.slice(2)
const onlyArg = argv.find((a) => a.startsWith('--only='))
const ONLY = onlyArg ? onlyArg.split('=')[1].toUpperCase().split(',') : null
const COMO_JSON = argv.includes('--json')
const SO_LISTAR = argv.includes('--list')

// ---------------------------------------------------------------------------
// Registro das suítes.
//   tipo 'server'  -> executa no hook (rota de selftest)
//   tipo 'runner'  -> executa este script externo (precisa de concorrência real)
// Cada teste: { id, nome, estado } com estado em
//   PASS | FAIL | NAO_EXECUTADO | BLOQUEADO
// ---------------------------------------------------------------------------
const SUITES = [
  {
    id: 'M1A',
    nome: 'Capacidade de pesquisa',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1a',
    metodo: 'GET',
  },
  {
    id: 'M1B',
    nome: 'Infraestrutura financeira',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1b',
    metodo: 'POST',
  },
  {
    id: 'M1C-A',
    nome: 'Criação transacional e concorrência',
    tipo: 'runner',
    script: 'scripts/run_rd_m1c_a_suite.mjs',
  },
  {
    id: 'M1B-09B',
    nome: 'M1B-09 complementar (fixture inédita)',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1b-09b',
    metodo: 'POST',
  },
  {
    id: 'M1C-B',
    nome: 'Processamento oficial por GP',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1c-b',
    metodo: 'POST',
  },
]

function cor(s, c) {
  const codigos = { verde: 32, vermelho: 31, amarelo: 33, cinza: 90, azul: 36, negrito: 1 }
  return `\u001b[${codigos[c] || 0}m${s}\u001b[0m`
}

function marcador(estado) {
  if (estado === 'PASS') return cor('PASS', 'verde')
  if (estado === 'FAIL') return cor('FAIL', 'vermelho')
  if (estado === 'NAO_EXECUTADO') return cor('NÃO EXECUTADO', 'amarelo')
  if (estado === 'BLOQUEADO') return cor('BLOQUEADO', 'amarelo')
  return estado
}

/**
 * Versão canônica e commit testados.
 * A versão vem do package.json (é ele que o Skip incrementa), não de um numero
 * digitado à mão. O commit vem do ambiente quando o CI o fornece.
 */
async function versaoAtual() {
  let versao = null
  try {
    const pkg = JSON.parse(await readFile('package.json', 'utf8'))
    versao = pkg.version || null
  } catch (_) {}
  return {
    versao: versao || process.env.APEX_VERSION || '(desconhecida)',
    commit: process.env.APEX_COMMIT || process.env.GIT_COMMIT || '(informe em APEX_COMMIT)',
  }
}

async function httpJson(caminho, metodo, corpo) {
  const res = await fetch(BACKEND + caminho, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', 'x-apex-qa-token': TOKEN },
    body: metodo === 'GET' ? undefined : JSON.stringify(corpo || {}),
  })
  const texto = await res.text()
  let json = null
  try {
    json = JSON.parse(texto)
  } catch (_) {
    json = { _raw: texto.slice(0, 400) }
  }
  return { status: res.status, json }
}

async function rodarServidor(s) {
  const r = await httpJson(s.rota, s.metodo, { _qa_token: TOKEN })
  if (r.status === 403) {
    return { erro: 'BLOQUEADO: credencial recusada pela rota de QA', testes: [] }
  }
  if (r.status !== 200 || !r.json || !Array.isArray(r.json.results)) {
    return {
      erro: `HTTP ${r.status} sem laudo: ${JSON.stringify(r.json).slice(0, 200)}`,
      testes: [],
    }
  }
  const testes = r.json.results.map((t) => ({
    id: t.id,
    nome: t.name,
    estado: !t.executed ? 'NAO_EXECUTADO' : t.passed ? 'PASS' : 'FAIL',
    detalhe: t.detail || '',
  }))
  return { testes }
}

async function rodarRunner(s) {
  return new Promise((resolve) => {
    const filho = spawn('node', [s.script], {
      env: { ...process.env, QA_SELFTEST_TOKEN: TOKEN, APEX_BACKEND: BACKEND },
      cwd: process.cwd(),
    })
    let saida = ''
    filho.stdout.on('data', (d) => {
      saida += d.toString()
      process.stdout.write(d)
    })
    filho.stderr.on('data', (d) => {
      saida += d.toString()
      process.stderr.write(d)
    })
    filho.on('close', (codigo) => {
      // O runner imprime "[PASS] 01 — nome" / "[NÃO EXECUTADO] ..." / "[FAIL] ..."
      const testes = []
      for (const linha of saida.split('\n')) {
        const m = linha.match(/^\[(PASS|FAIL|NÃO EXECUTADO)\]\s+(\S+)\s+—\s+(.+)$/)
        if (m) {
          testes.push({
            id: m[2],
            nome: m[3].trim(),
            estado: m[1] === 'NÃO EXECUTADO' ? 'NAO_EXECUTADO' : m[1],
            detalhe: '',
          })
        }
      }
      resolve({ testes, codigo })
    })
  })
}

async function auditarResiduos() {
  const r = await httpJson('/backend/v1/qa/rd-audit', 'GET')
  if (r.status !== 200) return { indisponivel: true, erro: `HTTP ${r.status}` }
  return r.json
}

async function main() {
  if (SO_LISTAR) {
    console.log('Suítes registradas em qa:rd:')
    for (const s of SUITES) {
      console.log(`  ${s.id.padEnd(8)} ${s.nome}  (${s.tipo})`)
    }
    return 0
  }

  if (!TOKEN) {
    console.error(
      cor('Credencial de QA ausente (fail-closed).', 'vermelho') +
        '\nDefina QA_SELFTEST_TOKEN (ou QA_BOOTSTRAP_TOKEN) no ambiente antes de rodar.\n' +
        'O valor está no secret do backend de desenvolvimento — nunca no repositório.',
    )
    return 4
  }

  const selecionadas = SUITES.filter((s) => !ONLY || ONLY.includes(s.id))
  if (!selecionadas.length) {
    console.error(`Nenhuma suíte corresponde a --only=${JSON.stringify(ONLY)}`)
    return 4
  }

  const inicio = Date.now()
  const info = await versaoAtual()

  if (!COMO_JSON) {
    console.log('='.repeat(74))
    console.log(cor('APEX 2.01 — QA funcional das suítes de P&D', 'negrito'))
    console.log('Backend: ' + BACKEND)
    console.log('Versão: ' + info.versao + ' | commit: ' + info.commit)
    console.log('Suítes: ' + selecionadas.map((s) => s.id).join(', '))
    console.log('='.repeat(74) + '\n')
  }

  const laudo = {
    backend: BACKEND,
    versao: info.versao,
    commit: info.commit,
    suites: [],
    resumo: {},
    residuos: null,
    duracao_ms: 0,
  }

  for (const s of selecionadas) {
    if (!COMO_JSON) console.log(cor(`>>> ${s.id} — ${s.nome}`, 'azul'))
    let resultado
    try {
      resultado = s.tipo === 'server' ? await rodarServidor(s) : await rodarRunner(s)
    } catch (e) {
      resultado = { erro: String(e && e.message ? e.message : e), testes: [] }
    }

    if (resultado.erro) {
      laudo.suites.push({
        id: s.id,
        nome: s.nome,
        estado: 'BLOQUEADO',
        erro: resultado.erro,
        testes: [],
        pass: 0,
        fail: 0,
        nao_executados: 0,
        total: 0,
      })
      if (!COMO_JSON) console.log(`    ${cor('BLOQUEADO', 'amarelo')}: ${resultado.erro}\n`)
      continue
    }

    const testes = resultado.testes || []
    const pass = testes.filter((t) => t.estado === 'PASS').length
    const fail = testes.filter((t) => t.estado === 'FAIL').length
    const ne = testes.filter((t) => t.estado === 'NAO_EXECUTADO').length

    laudo.suites.push({
      id: s.id,
      nome: s.nome,
      estado: fail > 0 ? 'FAIL' : ne > 0 ? 'PARCIAL' : 'PASS',
      pass,
      fail,
      nao_executados: ne,
      total: testes.length,
      testes,
    })

    if (!COMO_JSON) console.log('')
  }

  laudo.residuos = await auditarResiduos()

  let totalPass = 0
  let totalFail = 0
  let totalNE = 0
  let totalBloq = 0
  let totalTestes = 0
  for (const s of laudo.suites) {
    totalPass += s.pass || 0
    totalFail += s.fail || 0
    totalNE += s.nao_executados || 0
    totalTestes += s.total || 0
    if (s.estado === 'BLOQUEADO') totalBloq++
  }
  laudo.resumo = {
    suites: laudo.suites.length,
    suites_bloqueadas: totalBloq,
    testes: totalTestes,
    pass: totalPass,
    fail: totalFail,
    nao_executados: totalNE,
  }
  laudo.duracao_ms = Date.now() - inicio

  if (COMO_JSON) {
    console.log(JSON.stringify(laudo, null, 2))
  } else {
    console.log('='.repeat(74))
    console.log(cor('LAUDO INDIVIDUAL', 'negrito'))
    console.log('='.repeat(74))
    for (const s of laudo.suites) {
      const cab =
        s.estado === 'BLOQUEADO'
          ? cor('BLOQUEADO', 'amarelo')
          : s.estado === 'FAIL'
            ? cor('FAIL', 'vermelho')
            : s.estado === 'PARCIAL'
              ? cor('PARCIAL', 'amarelo')
              : cor('PASS', 'verde')
      console.log(`\n${s.id} — ${s.nome}: ${cab}`)
      if (s.erro) console.log('   ' + s.erro)
      for (const t of s.testes || []) {
        console.log(`   [${marcador(t.estado)}] ${t.id} — ${t.nome}`)
        if (t.detalhe) console.log(`             ${t.detalhe}`)
      }
    }

    console.log('\n' + '='.repeat(74))
    console.log(cor('RESUMO AGREGADO', 'negrito'))
    console.log('='.repeat(74))
    console.log(
      `Suítes: ${laudo.resumo.suites} | ` +
        `testes: ${laudo.resumo.testes} | ` +
        cor(`PASS ${laudo.resumo.pass}`, 'verde') +
        ' | ' +
        cor(`FAIL ${laudo.resumo.fail}`, laudo.resumo.fail > 0 ? 'vermelho' : 'cinza') +
        ' | ' +
        cor(`NÃO EXECUTADO ${laudo.resumo.nao_executados}`, 'amarelo') +
        (laudo.resumo.suites_bloqueadas
          ? ' | ' + cor(`suítes bloqueadas ${laudo.resumo.suites_bloqueadas}`, 'amarelo')
          : ''),
    )

    console.log('\n' + cor('LIMPEZA DE FIXTURES', 'negrito'))
    if (!laudo.residuos || laudo.residuos.indisponivel) {
      console.log(
        cor('   NÃO VERIFICADO', 'amarelo') +
          ' — rota de auditoria indisponível: ' +
          (laudo.residuos && laudo.residuos.erro),
      )
    } else if (laudo.residuos.limpo) {
      console.log(cor('   LIMPO', 'verde') + ' — nenhum fixture de teste no banco.')
    } else {
      console.log(
        cor(`   RESÍDUO: ${laudo.residuos.total_residuo}`, 'vermelho') +
          ' — ' +
          JSON.stringify(laudo.residuos.detalhe),
      )
    }

    console.log('\n' + '='.repeat(74))
    console.log(
      cor('QA ESTRUTURAL (Skip: setup/lint/build/integrations) é resolvido pelo', 'cinza') +
        '\n' +
        cor('pipeline do Skip e NÃO é o QA funcional medido aqui. test.ran=false', 'cinza') +
        '\n' +
        cor('no pipeline NÃO significa aprovação funcional.', 'cinza'),
    )
    console.log(`Duração: ${(laudo.duracao_ms / 1000).toFixed(1)}s`)
    console.log('='.repeat(74))
  }

  // Exit 0 só sem FAIL e sem suíte bloqueada. NÃO_EXECUTADO por limitação de
  // ambiente é declarado no laudo e não derruba o comando.
  if (totalFail > 0 || totalBloq > 0) return 1
  return 0
}

main()
  .then((codigo) => process.exit(codigo))
  .catch((e) => {
    console.error('Falha crítica: ' + (e && e.message ? e.message : String(e)))
    process.exit(3)
  })
