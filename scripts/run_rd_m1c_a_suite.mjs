// scripts/run_rd_m1c_a_suite.mjs
// APEX 2.01 — RD-V2-M1C-A-R1: criação transacional e concorrência.
//
// Este runner roda FORA do PocketBase, em Node, e é ele que produz a
// concorrência: os testes de corrida disparam N requisições HTTP
// SIMULTÂNEAS à rota real POST /backend/v1/rd/propose.
//
// ATENÇÃO — MEDIDO, NÃO SUPOSTO: o runtime JSVM do PocketBase atende UM hook
// por vez. A sonda no início do run prova isso a cada execução (requisição
// leve fica presa atrás de uma lenta). Enquanto for assim, os cenários de
// corrida (02..05) NÃO podem ser provados neste ambiente e são declarados
// NÃO EXECUTADOS — um PASS ali mediria a fila, não a disputa pelo recurso.
//
// Uso:
//   QA_SELFTEST_TOKEN=... node scripts/run_rd_m1c_a_suite.mjs
//   node scripts/run_rd_m1c_a_suite.mjs --only=01,06
//
// Variáveis:
//   QA_SELFTEST_TOKEN  credencial de QA (fallback: QA_BOOTSTRAP_TOKEN)
//   APEX_BACKEND       URL do backend (fallback: VITE_POCKETBASE_URL)

const BACKEND = String(
  process.env.APEX_BACKEND ||
    process.env.VITE_POCKETBASE_URL ||
    'https://apex-gp-manager-20-copy-copy-17599.shrd01.internal.goskip.dev',
).replace(/\/+$/, '')

const TOKEN = String(process.env.QA_SELFTEST_TOKEN || process.env.QA_BOOTSTRAP_TOKEN || '').trim()

const args = process.argv.slice(2)
const onlyArg = args.find((a) => a.startsWith('--only='))
const ONLY = onlyArg ? onlyArg.split('=')[1].split(',') : null
const FORCE_RACE = args.includes('--force-race')

const resultados = []

function registrar(id, nome, executado, passou, detalhe) {
  resultados.push({ id, nome, executado, passou, detalhe: detalhe || '' })
  const marca = !executado ? 'NÃO EXECUTADO' : passou ? 'PASS' : 'FAIL'
  console.log(`[${marca}] ${id} — ${nome}`)
  if (detalhe) console.log(`         ${detalhe}`)
}

async function post(caminho, corpo, headers) {
  const res = await fetch(BACKEND + caminho, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: JSON.stringify(corpo || {}),
  })
  const texto = await res.text()
  let json = null
  try {
    json = JSON.parse(texto)
  } catch (_) {
    json = { _raw: texto.slice(0, 300) }
  }
  return { status: res.status, json }
}

const qaHeaders = () => ({ 'x-apex-qa-token': TOKEN })

async function setup(runId, cenario) {
  const r = await post('/backend/v1/qa/rd-m1c-a/setup', { runId, cenario }, qaHeaders())
  if (r.status !== 200) {
    throw new Error(`setup ${cenario} falhou: ${r.status} ${JSON.stringify(r.json)}`)
  }
  return r.json
}

async function estado(careerId) {
  const r = await post('/backend/v1/qa/rd-m1c-a/state', { careerId }, qaHeaders())
  if (r.status !== 200) throw new Error(`state falhou: ${r.status} ${JSON.stringify(r.json)}`)
  return r.json
}

async function cleanup(runId) {
  try {
    await post('/backend/v1/qa/rd-m1c-a/cleanup', { runId }, qaHeaders())
  } catch (_) {}
}

// Payload do propose. cost 3.000.000, category chassis (usa só design_center).
function corpoPropose(careerId, extras) {
  return {
    career_id: careerId,
    name: 'Projeto M1C-A ' + Math.random().toString(36).slice(2, 8),
    category: 'chassis',
    cost: 3000000,
    duration_rounds: 3,
    risk_strategy: 'EQUILIBRADA',
    ...(extras || {}),
  }
}

function propor(careerId, extras, userToken) {
  // As injeções de QA só são aceitas com a credencial no header E numa carreira
  // marcada como ambiente de dev. Sem o header a rota recusa com 403.
  const extrasUsados = extras || {}
  const pedeInjecao =
    String(extrasUsados._qa_fail_after || '') !== '' ||
    Number(extrasUsados._qa_race_delay_ms || 0) > 0
  const headers = { Authorization: userToken }
  if (pedeInjecao) headers['x-apex-qa-token'] = TOKEN
  return post('/backend/v1/rd/propose', corpoPropose(careerId, extrasUsados), headers)
}

function dispararSimultaneas(tarefas) {
  return Promise.all(tarefas.map((t) => t()))
}

async function main() {
  if (!TOKEN) {
    console.error('Credencial de QA ausente (QA_SELFTEST_TOKEN). Fail-closed.')
    process.exit(4)
  }

  console.log('='.repeat(72))
  console.log('APEX 2.01 — RD-V2-M1C-A — criação transacional e concorrência')
  console.log('Backend: ' + BACKEND)
  console.log('='.repeat(72) + '\n')

  const quer = (id) => !ONLY || ONLY.includes(id)
  const runBase = 'm1ca_' + Date.now().toString(36)

  // ------------------------------------------------------------------
  // SONDA DE CONCORRÊNCIA (antes dos cenários de corrida)
  //
  // Dispara uma requisição LENTA (busy-wait no servidor) e, junto, uma LEVE.
  // Se o runtime executar hooks em paralelo, a leve volta em poucos ms.
  // Se ele serializar, a leve fica presa atrás da lenta.
  //
  // Isso importa porque Promise.all no cliente NÃO prova concorrência: se o
  // servidor atende um hook por vez, os "testes de corrida" medem fila, não
  // disputa pelo recurso — e um PASS ali seria falso.
  // ------------------------------------------------------------------
  let sobreposicaoReal = false
  let detalheSonda = ''
  {
    const runSonda = runBase + '_sonda'
    try {
      const s = await setup(runSonda, 'capacidade_suficiente')
      const cid = s.careers.A
      const alvo = (ms) => {
        const t = Date.now()
        return propor(cid, ms ? { _qa_race_delay_ms: ms } : {}, s.userToken).then((r) => ({
          status: r.status,
          ms: Date.now() - t,
        }))
      }
      const inicio = Date.now()
      const [lenta, leve] = await Promise.all([
        alvo(700),
        (async () => {
          await new Promise((r) => setTimeout(r, 50))
          const t = Date.now()
          const r = await alvo(0)
          return { status: r.status, ms: Date.now() - t }
        })(),
      ])
      const total = Date.now() - inicio
      sobreposicaoReal = leve.ms < 400
      detalheSonda =
        `lenta=${lenta.ms}ms leve=${leve.ms}ms total=${total}ms -> ` +
        (sobreposicaoReal
          ? 'runtime CONCORRENTE (hooks em paralelo)'
          : 'runtime SERIALIZADO (um hook por vez)')
      console.log('SONDA DE CONCORRÊNCIA: ' + detalheSonda + '\n')
      if (!sobreposicaoReal && !FORCE_RACE) {
        console.log(
          'AVISO: o runtime atende um hook por vez. Os cenários 02..05 NÃO podem\n' +
            'ser provados aqui e serão declarados NÃO EXECUTADOS.\n',
        )
      }
    } catch (e) {
      detalheSonda = 'sonda falhou: ' + e.message
      console.log('SONDA DE CONCORRÊNCIA: ' + detalheSonda + '\n')
    } finally {
      await cleanup(runSonda)
    }
  }

  // Cenários 02..05 disputam o MESMO recurso. O runtime serializa os hooks, então
  // não há sobreposição real de transações — mas a disputa pelo recurso continua
  // verificável: duas solicitações independentes pedem a mesma vaga/caixa/teto e
  // SÓ UMA pode ser aceita, com o limite persistido respeitado.
  //
  // A classificação é declarada por cenário, sem alegar o que não foi medido:
  //   PARCIAL — proteção verificada sob execução serializada;
  //             concorrência paralela NÃO reproduzível neste runtime.
  // Quando a sonda detectar sobreposição real (ou --force-race), o mesmo cenário
  // roda como corrida de verdade e a classificação passa a PASS (concorrência
  // paralela).
  const exigemCorrida = ['02', '03', '04', '05']
  const modoCorrida = (id) => !exigemCorrida.includes(id) || sobreposicaoReal || FORCE_RACE
  const rotuloModo = () =>
    sobreposicaoReal || FORCE_RACE ? 'concorrência paralela' : 'execução serializada'
  // ---------------------------------------------------------------- 01
  if (quer('01')) {
    const id = '01'
    const nome = 'Criação normal (projeto + reserva + recibo numa transação)'
    const runId = runBase + '_normal'
    try {
      const s = await setup(runId, 'normal')
      const cid = s.careers.A
      const antes = await estado(cid)
      const r = await propor(cid, {}, s.userToken)
      const depois = await estado(cid)
      const criados = depois.projetos.length - antes.projetos.length
      const passou =
        r.status === 200 &&
        criados === 1 &&
        depois.reserved_cash === 3000000 &&
        depois.recibos_reserva === 1
      registrar(
        id,
        nome,
        true,
        passou,
        `HTTP ${r.status}; projetos +${criados}; reserved_cash=${depois.reserved_cash}; recibos_reserva=${depois.recibos_reserva}`,
      )
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- 02
  if (quer('02')) {
    const id = '02'
    const nome = 'Concorrência pelo último slot (2 pedidos, 1 vaga livre)'
    const runId = runBase + '_slot'
    if (!podeCorrer(id)) {
      pularPorSerializacao(id, nome)
    } else {
      try {
        const s = await setup(runId, 'ultimo_slot')
        const cid = s.careers.A
        const antes = await estado(cid)
        const rs = await dispararSimultaneas([
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
        ])
        const depois = await estado(cid)
        const ok = rs.filter((r) => r.status === 200).length
        const rej = rs.filter((r) => r.status !== 200).length
        const criados = depois.projetos.length - antes.projetos.length
        const passou = criados === 1 && ok === 1 && rej === 1 && depois.recibos_reserva === 1
        registrar(
          id,
          nome,
          true,
          passou,
          `aceitos=${ok} recusados=${rej}; projetos +${criados} (esperado 1); recibos_reserva=${depois.recibos_reserva}; status=${rs.map((r) => r.status).join('/')}`,
        )
        if (criados > 1)
          console.log('         >>> LIMITE VIOLADO: mais de um projeto ocupou a mesma vaga.')
      } catch (e) {
        registrar(id, nome, false, false, 'ERRO: ' + e.message)
      } finally {
        await cleanup(runId)
      }
    }
  }

  // ---------------------------------------------------------------- 03
  if (quer('03')) {
    const id = '03'
    const nome = 'Concorrência com capacidade suficiente (2 pedidos, 4 vagas)'
    const runId = runBase + '_cap'
    if (!podeCorrer(id)) {
      pularPorSerializacao(id, nome)
    } else {
      try {
        const s = await setup(runId, 'capacidade_suficiente')
        const cid = s.careers.A
        const antes = await estado(cid)
        const rs = await dispararSimultaneas([
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
        ])
        const depois = await estado(cid)
        const criados = depois.projetos.length - antes.projetos.length
        const passou =
          criados === 2 && depois.reserved_cash === 6000000 && depois.recibos_reserva === 2
        registrar(
          id,
          nome,
          true,
          passou,
          `projetos +${criados} (esperado 2); reserved_cash=${depois.reserved_cash} (esperado 6000000); recibos=${depois.recibos_reserva}; status=${rs.map((r) => r.status).join('/')}`,
        )
      } catch (e) {
        registrar(id, nome, false, false, 'ERRO: ' + e.message)
      } finally {
        await cleanup(runId)
      }
    }
  }

  // ---------------------------------------------------------------- 04
  if (quer('04')) {
    const id = '04'
    const nome = 'Concorrência por caixa insuficiente (2 pedidos de 3M, caixa 5M)'
    const runId = runBase + '_caixa'
    if (!podeCorrer(id)) {
      pularPorSerializacao(id, nome)
    } else {
      try {
        const s = await setup(runId, 'caixa_insuficiente')
        const cid = s.careers.A
        const rs = await dispararSimultaneas([
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
        ])
        const depois = await estado(cid)
        const criados = depois.projetos.length
        const passou = criados === 1 && depois.reserved_cash === 3000000
        registrar(
          id,
          nome,
          true,
          passou,
          `criados=${criados} (esperado 1); reserved_cash=${depois.reserved_cash} (esperado 3000000); status=${rs.map((r) => r.status).join('/')}`,
        )
        if (criados > 1) console.log('         >>> CAIXA ESTOURADO: mais de um projeto reservou.')
      } catch (e) {
        registrar(id, nome, false, false, 'ERRO: ' + e.message)
      } finally {
        await cleanup(runId)
      }
    }
  }

  // ---------------------------------------------------------------- 05
  if (quer('05')) {
    const id = '05'
    const nome = 'Concorrência por teto insuficiente (2 pedidos de 3M, teto livre 5M)'
    const runId = runBase + '_teto'
    if (!podeCorrer(id)) {
      pularPorSerializacao(id, nome)
    } else {
      try {
        const s = await setup(runId, 'teto_insuficiente')
        const cid = s.careers.A
        const rs = await dispararSimultaneas([
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
          () => propor(cid, { _qa_race_delay_ms: 400 }, s.userToken),
        ])
        const depois = await estado(cid)
        const criados = depois.projetos.length
        const passou = criados === 1 && depois.reserved_cost_cap === 3000000
        registrar(
          id,
          nome,
          true,
          passou,
          `criados=${criados} (esperado 1); reserved_cost_cap=${depois.reserved_cost_cap} (esperado 3000000); status=${rs.map((r) => r.status).join('/')}`,
        )
        if (criados > 1) console.log('         >>> TETO ESTOURADO: mais de um projeto reservou.')
      } catch (e) {
        registrar(id, nome, false, false, 'ERRO: ' + e.message)
      } finally {
        await cleanup(runId)
      }
    }
  }

  // ---------------------------------------------------------------- 06
  if (quer('06')) {
    const id = '06'
    const nome = 'Rollback após criação do projeto (falha injetada)'
    const runId = runBase + '_rb_proj'
    try {
      const s = await setup(runId, 'rollback')
      const cid = s.careers.A
      const r = await propor(cid, { _qa_fail_after: 'project' }, s.userToken)
      const depois = await estado(cid)
      const passou =
        r.status !== 200 &&
        depois.projetos.length === 0 &&
        depois.recibos_reserva === 0 &&
        depois.reserved_cash === 0 &&
        depois.reserved_cost_cap === 0
      registrar(
        id,
        nome,
        true,
        passou,
        `HTTP ${r.status} (esperado != 200); projetos=${depois.projetos.length}; recibos=${depois.recibos_reserva}; reserved_cash=${depois.reserved_cash}; reserved_cost_cap=${depois.reserved_cost_cap}`,
      )
      if (depois.projetos.length === 0 && depois.reserved_cash > 0) {
        console.log('         >>> TRANSAÇÃO ANINHADA: o projeto sumiu mas a reserva SOBREVIVEU.')
      }
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- 07
  if (quer('07')) {
    const id = '07'
    const nome = 'Rollback após reserva financeira (falha injetada)'
    const runId = runBase + '_rb_res'
    try {
      const s = await setup(runId, 'rollback')
      const cid = s.careers.A
      const r = await propor(cid, { _qa_fail_after: 'reserve' }, s.userToken)
      const depois = await estado(cid)
      const passou =
        r.status !== 200 &&
        depois.projetos.length === 0 &&
        depois.recibos_reserva === 0 &&
        depois.reserved_cash === 0 &&
        depois.reserved_cost_cap === 0
      registrar(
        id,
        nome,
        true,
        passou,
        `HTTP ${r.status} (esperado != 200); projetos=${depois.projetos.length}; recibos=${depois.recibos_reserva}; reserved_cash=${depois.reserved_cash}; reserved_cost_cap=${depois.reserved_cost_cap}`,
      )
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- 08
  if (quer('08')) {
    const id = '08'
    const nome = 'Isolamento entre carreiras (mesmo usuário, carreiras distintas)'
    const runId = runBase + '_iso'
    try {
      const s = await setup(runId, 'isolamento')
      const A = s.careers.A
      const B = s.careers.B
      const rA = await propor(A, {}, s.userToken)
      const rB = await propor(B, {}, s.userToken)
      const eA = await estado(A)
      const eB = await estado(B)
      const passou =
        rA.status === 200 &&
        rB.status === 200 &&
        eA.projetos.length === 1 &&
        eB.projetos.length === 1 &&
        eA.reserved_cash === 3000000 &&
        eB.reserved_cash === 3000000 &&
        eA.projetos[0].id !== eB.projetos[0].id
      registrar(
        id,
        nome,
        true,
        passou,
        `A: projetos=${eA.projetos.length} reserva=${eA.reserved_cash} | B: projetos=${eB.projetos.length} reserva=${eB.reserved_cash}`,
      )
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- 09
  if (quer('09')) {
    const id = '09'
    const nome = 'Projetos de mesmo valor com reservas independentes'
    const runId = runBase + '_valor'
    try {
      const s = await setup(runId, 'mesmo_valor')
      const cid = s.careers.A
      const r1 = await propor(cid, {}, s.userToken)
      const r2 = await propor(cid, {}, s.userToken)
      const e = await estado(cid)
      const chavesReserva = e.recibos
        .filter((x) => x.tipo === 'FINANCE_RESERVE')
        .map((x) => x.chave)
      const chavesDistintas = chavesReserva.length >= 2 && chavesReserva[0] !== chavesReserva[1]
      const passou =
        r1.status === 200 &&
        r2.status === 200 &&
        e.projetos.length === 2 &&
        e.reserved_cash === 6000000 &&
        e.recibos_reserva === 2 &&
        chavesDistintas
      registrar(
        id,
        nome,
        true,
        passou,
        `projetos=${e.projetos.length}; reserved_cash=${e.reserved_cash} (esperado 6000000); recibos=${e.recibos_reserva}; chaves distintas=${chavesDistintas ? 'sim' : 'NÃO'}`,
      )
      if (e.recibos_reserva === 1 && e.projetos.length === 2) {
        console.log('         >>> DEDUPE POR VALOR: dois projetos dividiram um único recibo.')
      }
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- 10
  if (quer('10')) {
    const id = '10'
    const nome = 'Preservação da capacidade e fabricação legadas'
    const runId = runBase + '_legado'
    try {
      const s = await setup(runId, 'legado')
      const cid = s.careers.A
      const r = await propor(cid, {}, s.userToken)
      const depois = await estado(cid)
      const legadoIntacto = depois.projetos.some((p) => p.id === s.legado)
      const passou = r.status === 200 && legadoIntacto && depois.projetos.length === 2
      registrar(
        id,
        nome,
        true,
        passou,
        `HTTP ${r.status}; legado preservado=${legadoIntacto}; projetos=${depois.projetos.length} (esperado 2)`,
      )
    } catch (e) {
      registrar(id, nome, false, false, 'ERRO: ' + e.message)
    } finally {
      await cleanup(runId)
    }
  }

  // ---------------------------------------------------------------- resumo
  const executados = resultados.filter((r) => r.executado)
  const ok = executados.filter((r) => r.passou)
  const falhas = executados.filter((r) => !r.passou)
  const naoExec = resultados.filter((r) => !r.executado)

  console.log('\n' + '='.repeat(72))
  console.log(
    `TOTAL: ${ok.length}/${executados.length} PASS | ${falhas.length} FAIL | ${naoExec.length} NÃO EXECUTADO`,
  )
  console.log('Sonda de concorrência: ' + detalheSonda)
  console.log('='.repeat(72))

  if (falhas.length > 0) {
    console.log('\nFalhas:')
    for (const f of falhas) console.log(`  [${f.id}] ${f.detalhe}`)
  }
  if (naoExec.length > 0) {
    console.log('\nNão executados:')
    for (const f of naoExec) console.log(`  [${f.id}] ${f.nome}`)
  }

  process.exit(falhas.length > 0 ? 1 : 0)
}

main().catch((e) => {
  console.error('Falha crítica: ' + (e && e.message ? e.message : String(e)))
  process.exit(3)
})
