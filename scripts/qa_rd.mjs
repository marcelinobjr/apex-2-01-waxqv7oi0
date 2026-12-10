// scripts/qa_rd.mjs
// APEX 2.01 — RD-QA: comando unificado das suítes de P&D.
//
//   npm run qa:rd              roda tudo, emite o laudo e limpa fixtures
//   npm run qa:rd -- --only=M1B,M2
//   npm run qa:rd -- --list    lista as suítes registradas
//   npm run qa:rd -- --json    laudo em JSON puro
//   npm run qa:rd -- --sem-limpeza   não chama a limpeza de fixtures
//
// UM ponto de entrada, UM contrato de autenticação, UM formato de resultado.
// Não é uma quarta infraestrutura: chama os selftests que já existem.
//
// AUTENTICAÇÃO — só por ambiente. Precedência (a mesma dos hooks, fail-closed):
//   QA_SELFTEST_TOKEN  |  QA_BOOTSTRAP_TOKEN
// Sem token, aborta com exit 4. O valor nunca é impresso nem gravado.
//
// AMBIENTE — as rotas de QA existem apenas no backend de desenvolvimento e
// respondem 403 sem a credencial. Não há caminho para produção.
//
// LIMPEZA (correção de causa, 10/12/2026): uma suíte que aborta no meio não
// executa o próprio `finally` e deixa fixtures. Por isso o comando chama
// `POST /backend/v1/qa/rd-cleanup` ao final — em qualquer desfecho — e audita
// de novo. Só apaga fixture comprovada (e-mail @apex-test.invalid, padrão
// canônico de especificação de teste, ou registro cujo dono/carreira já não
// existe). Nenhum dado legítimo é tocado.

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
const SEM_LIMPEZA = argv.includes('--sem-limpeza')

// ---------------------------------------------------------------------------
// Registro das suítes.
//   tipo 'server'  -> executa no hook (rota de selftest)
//   tipo 'runner'  -> executa script externo (precisa de concorrência real)
// Estado de cada teste: PASS | FAIL | PARCIAL | NAO_EXECUTADO | BLOQUEADO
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
    id: 'M1B-09B',
    nome: 'M1B-09 complementar (fixture inédita)',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1b-09b',
    metodo: 'POST',
  },
  {
    id: 'M1C-A',
    nome: 'Criação transacional e concorrência',
    tipo: 'runner',
    script: 'scripts/run_rd_m1c_a_suite.mjs',
  },
  {
    id: 'M1C-B',
    nome: 'Processamento oficial por GP',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1c-b',
    metodo: 'POST',
  },
  {
    id: 'M1C-C',
    nome: 'Proteção server-side dos projetos',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1c-c',
    metodo: 'POST',
  },
  {
    id: 'M1C-D',
    nome: 'Integração ao encerramento oficial',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m1c-d',
    metodo: 'POST',
  },
  {
    id: 'M2',
    nome: 'Motor matemático do P&D',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m2',
    metodo: 'POST',
  },
  {
    id: 'M3',
    nome: 'Componente-alvo',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m3',
    metodo: 'POST',
  },
  {
    id: 'M4',
    nome: 'Especificações tecnológicas',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m4',
    metodo: 'POST',
  },
  {
    id: 'M5',
    nome: 'Ciclos regulamentares',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m5',
    metodo: 'POST',
  },
  {
    id: 'M6',
    nome: 'Desenvolvimento anual',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m6',
    metodo: 'POST',
  },
  {
    id: 'M6-BAL',
    nome: 'Rebalanceamento anual',
    tipo: 'server',
    rota: '/backend/v1/qa/rd-m6-bal',
    metodo: 'POST',
  },
  // ANNUAL-INT NÃO entra na execução padrão: ela exercita as rotas REAIS de
  // escrita e por isso precisa de RD_V2_ANNUAL_ENABLED ligado. Ligar um gate
  // operacional no meio de um comando de regressão é exatamente o tipo de
  // risco que já causou esquecimento antes. Ela é executada à parte, com
  // `npm run qa:rd:int` (que liga, roda e desliga), e o resultado dela consta
  // no relatório separado do QA estrutural.
]

function cor(s, c) {
  const codigos = { verde: 32, vermelho: 31, amarelo: 33, cinza: 90, azul: 36, negrito: 1 }
  return `\u001b[${codigos[c] || 0}m${s}\u001b[0m`
}

function marcador(estado) {
  if (estado === 'PASS') return cor('PASS', 'verde')
  if (estado === 'FAIL') return cor('FAIL', 'vermelho')
  if (estado === 'NAO_EXECUTADO') return cor('NÃO EXECUTADO', 'amarelo')
  if (estado === 'PARCIAL') return cor('PARCIAL', 'amarelo')
  if (estado === 'BLOQUEADO') return cor('BLOQUEADO', 'amarelo')
  return estado
}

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
    estado: t.executed === false ? 'NAO_EXECUTADO' : t.passed ? 'PASS' : 'FAIL',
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
    filho.on('close', () => {
      const testes = []
      for (const linha of saida.split('\n')) {
        const m = linha.match(
          /^(?:✅|❌|⏸️)?\s*\[(PASS|FAIL|PARCIAL|NAO EXECUTADO|NÃO EXECUTADO)\]\s+(\S+)\s+—\s+(.+)$/,
        )
        if (m) {
          const bruto = m[1]
          testes.push({
            id: m[2],
            nome: m[3].trim(),
            estado:
              bruto === 'PARCIAL'
                ? 'PARCIAL'
                : bruto.indexOf('EXECUTADO') >= 0
                  ? 'NAO_EXECUTADO'
                  : bruto,
            detalhe: '',
          })
        }
      }
      resolve({ testes })
    })
  })
}

async function auditarResiduos() {
  const r = await httpJson('/backend/v1/qa/rd-audit', 'GET')
  if (r.status !== 200) return { indisponivel: true, erro: `HTTP ${r.status}` }
  return r.json
}

async function limparFixtures() {
  const r = await httpJson('/backend/v1/qa/rd-cleanup', 'POST', { _qa_token: TOKEN })
  if (r.status !== 200) return { indisponivel: true, erro: `HTTP ${r.status}` }
  return r.json
}

/**
 * Estado EFETIVO dos gates. Nenhum deles é presumido: a rota de QA lê as duas
 * vias de configuração e reporta qual respondeu. Se algum gate OPERACIONAL
 * estiver ligado, o comando avisa e o resumo marca GATE_LIGADO — um run de QA
 * nunca deve passar com feature de produção ativa no backend de teste.
 *
 * Serve também de proteção contra execução em produção: se o backend
 * responderr com os gates ligados e sem `RD_QA_FIXTURE_CLEANUP`, é sinal de que
 * o comando apontou para o ambiente errado.
 */
async function verificarGates() {
  const r = await httpJson('/backend/v1/qa/rd-gates', 'POST', { _qa_token: TOKEN })
  if (r.status !== 200) return { indisponivel: true, erro: `HTTP ${r.status}` }
  return r.json
}

async function main() {
  if (SO_LISTAR) {
    console.log('Suítes registradas em qa:rd:')
    for (const s of SUITES) console.log(`  ${s.id.padEnd(9)} ${s.nome}  (${s.tipo})`)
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
    limpeza: null,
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
        parcial: 0,
        nao_executados: 0,
        total: 0,
      })
      if (!COMO_JSON) console.log(`    ${cor('BLOQUEADO', 'amarelo')}: ${resultado.erro}\n`)
      continue
    }

    const testes = resultado.testes || []
    const pass = testes.filter((t) => t.estado === 'PASS').length
    const fail = testes.filter((t) => t.estado === 'FAIL').length
    const par = testes.filter((t) => t.estado === 'PARCIAL').length
    const ne = testes.filter((t) => t.estado === 'NAO_EXECUTADO').length

    laudo.suites.push({
      id: s.id,
      nome: s.nome,
      estado: fail > 0 ? 'FAIL' : ne > 0 || par > 0 ? 'PARCIAL' : 'PASS',
      pass,
      fail,
      parcial: par,
      nao_executados: ne,
      total: testes.length,
      testes,
    })
    if (!COMO_JSON) console.log('')
  }

  // ------------------------------------------------------------------
  // LIMPEZA + AUDITORIA (em qualquer desfecho). Corrige a causa do resíduo:
  // suíte que aborta não roda o próprio finally, então o comando limpa.
  // ------------------------------------------------------------------
  if (!SEM_LIMPEZA) {
    laudo.limpeza = await limparFixtures()
  }
  laudo.residuos = await auditarResiduos()

  // GATES: verificação do estado EFETIVO, não presumido.
  laudo.gates = await verificarGates()

  let totalPass = 0
  let totalFail = 0
  let totalParcial = 0
  let totalNE = 0
  let totalBloq = 0
  let totalTestes = 0
  for (const s of laudo.suites) {
    totalPass += s.pass || 0
    totalFail += s.fail || 0
    totalParcial += s.parcial || 0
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
    parcial: totalParcial,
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
      console.log(
        `\n${s.id} — ${s.nome}: ${cab} (${s.pass || 0}/${s.total || 0}` +
          (s.parcial ? ` · ${s.parcial} PARCIAL` : '') +
          (s.nao_executados ? ` · ${s.nao_executados} n/exec` : '') +
          ')',
      )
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
      `Suítes: ${laudo.resumo.suites} | testes: ${laudo.resumo.testes} | ` +
        cor(`PASS ${laudo.resumo.pass}`, 'verde') +
        ' | ' +
        cor(`PARCIAL ${laudo.resumo.parcial}`, 'amarelo') +
        ' | ' +
        cor(`FAIL ${laudo.resumo.fail}`, laudo.resumo.fail > 0 ? 'vermelho' : 'cinza') +
        ' | ' +
        cor(`NÃO EXECUTADO ${laudo.resumo.nao_executados}`, 'amarelo') +
        (laudo.resumo.suites_bloqueadas
          ? ' | ' + cor(`suítes bloqueadas ${laudo.resumo.suites_bloqueadas}`, 'amarelo')
          : ''),
    )

    if (laudo.limpeza && !laudo.limpeza.indisponivel) {
      const a = laudo.limpeza.apagados || {}
      const totalApagado = Object.keys(a).reduce((soma, k) => soma + (a[k] || 0), 0)
      const falhas = (laudo.limpeza.falhas || []).length
      console.log(
        '\n' +
          cor('LIMPEZA', 'negrito') +
          ': ' +
          totalApagado +
          ' registro(s) de fixture removido(s)' +
          (falhas ? cor(` · ${falhas} falha(s)`, 'vermelho') : ''),
      )
    } else if (!SEM_LIMPEZA) {
      console.log(cor('\nLIMPEZA: indisponível', 'amarelo'))
    }

    console.log('\n' + cor('GATES', 'negrito'))
    if (!laudo.gates || laudo.gates.indisponivel) {
      console.log(cor('   NÃO VERIFICADO', 'amarelo') + ' — ' + (laudo.gates && laudo.gates.erro))
    } else {
      for (const g of laudo.gates.gates || []) {
        const etiqueta = g.ligado ? cor('LIGADO', 'vermelho') : cor('desligado', 'cinza')
        console.log(`   ${g.nome.padEnd(40)} ${etiqueta}  (${g.via}: ${g.estado})`)
      }
      if (laudo.gates.algum_gate_operacional_ligado) {
        console.log(
          cor('   ATENÇÃO: gate operacional ligado no backend de QA: ', 'vermelho') +
            (laudo.gates.operacionais_ligados || []).join(', '),
        )
      } else {
        console.log(cor('   todos os gates operacionais desligados', 'verde'))
      }
    }

    console.log('\n' + cor('RESÍDUOS', 'negrito'))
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

  // Saída: falha se algum teste falhou, se alguma suíte bloqueou, se há resíduo,
  // ou se algum gate OPERACIONAL está ligado no backend de QA.
  const gateLigado = laudo.gates && laudo.gates.algum_gate_operacional_ligado
  const temResiduo = laudo.residuos && laudo.residuos.limpo === false
  if (totalFail > 0 || totalBloq > 0 || gateLigado || temResiduo) return 1
  return 0
}

main()
  .then((codigo) => process.exit(codigo))
  .catch((e) => {
    console.error('Falha crítica: ' + (e && e.message ? e.message : String(e)))
    process.exit(3)
  })
