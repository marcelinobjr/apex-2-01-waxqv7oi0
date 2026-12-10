/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — limpeza CONTROLADA de fixtures de teste.
 *
 * POST /backend/v1/qa/rd-cleanup
 *
 * CAUSA RAIZ DOS RESÍDUOS (medida, não suposta):
 * `findRecordsByFilter` com placeholder (`career_id = {:c}`) NÃO casa em campo
 * de RELAÇÃO nesta instância — devolve zero em silêncio. A primeira versão
 * desta rota filtrava assim, todos os laços apagavam nada, e o `catch (_) {}`
 * escondia o fato. Resultado: usuários de fixture ficavam presos como
 * referência obrigatória em component_specifications.
 *
 * CORREÇÃO: a seleção é feita LENDO em código e comparando os campos
 * (getString/g.getString), nunca por filtro de relação. Registrar origem é
 * explícito: só são candidatos os usuários com e-mail `@apex-test.invalid`,
 * e só são apagados os registros cujo user_id/career_id PERTENCE a um desses
 * usuários. Nada é apagado por prefixo de nome, por ausência de carreira, nem
 * por "parecer órfão".
 *
 * ORDEM DAS DEPENDÊNCIAS (dentro de UMA transação, para não deixar estado
 * pela metade): provas de encerramento → marcas → especificações → projetos →
 * recibos → estado → eventos → temporadas → carreiras → usuários.
 *
 * GUARDAS PRESERVADAS: nenhuma regra de coleção é alterada; nenhuma guarda de
 * integridade é desligada. A rota exige credencial de QA. Uma especificação
 * com carreira ou usuário que NÃO seja de fixture nunca é tocada.
 *
 * As especificações são append-only por desenho (createRule/updateRule/
 * deleteRule = null para o cliente). O servidor apaga apenas as que ele mesmo
 * criou em execução de teste, comprovadas por pertencerem a usuário de fixture.
 */
routerAdd('POST', '/backend/v1/qa/rd-cleanup', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const log = []
  function anota(msg) {
    log.push(msg)
  }

  // ---- 1. candidatos: SOMENTE e-mail de fixture ----
  let usuariosFixture = []
  try {
    usuariosFixture = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 500, 0)
  } catch (e) {
    usuariosFixture = []
    anota('falha ao listar usuários de fixture: ' + String(e))
  }
  // Sem usuário de fixture ainda pode haver órfã: a execução anterior apagou
  // os pais e travou na especificação. Segue adiante — a varredura de órfãs
  // comprovadas (abaixo) decide o que sai.
  if (usuariosFixture.length === 0) {
    anota('nenhum usuário de fixture; verificando órfãs de execução anterior')
  }
  const idsFixture = {}
  for (let i = 0; i < usuariosFixture.length; i++) idsFixture[usuariosFixture[i].id] = true

  // ---- 2. carreiras desses usuários (lidas e comparadas em código) ----
  let todasCarreiras = []
  try {
    todasCarreiras = $app.findRecordsByFilter('careers', 'id != ""', '', 2000, 0)
  } catch (e) {
    todasCarreiras = []
    anota('falha ao listar carreiras: ' + String(e))
  }
  const carreirasFixture = {}
  for (let i = 0; i < todasCarreiras.length; i++) {
    const car = todasCarreiras[i]
    if (idsFixture[String(car.getString('user_id') || '')]) {
      carreirasFixture[car.id] = true
    }
  }
  anota('carreiras de fixture: ' + Object.keys(carreirasFixture).length)

  // ---- 3. specs, projetos, recibos, estados: lidos e COMPARADOS EM CÓDIGO ----
  // (filtro por relação é o defeito; aqui não se usa)
  const alvos = {
    specs: [],
    projects: [],
    receipts: [],
    states: [],
    marks: [],
    events: [],
    evidence: [],
    seasons: [],
  }

  function coletar(colecao, campoCarreira, destino) {
    let regs = []
    try {
      regs = $app.findRecordsByFilter(colecao, 'id != ""', '', 3000, 0)
    } catch (e) {
      anota('falha ao listar ' + colecao + ': ' + String(e))
      return
    }
    for (let i = 0; i < regs.length; i++) {
      const r = regs[i]
      let ehFixture = false
      // pertence a uma carreira de fixture?
      try {
        if (campoCarreira && carreirasFixture[String(r.getString(campoCarreira) || '')]) {
          ehFixture = true
        }
      } catch (_) {}
      // ou diretamente a um usuário de fixture?
      try {
        if (!ehFixture && idsFixture[String(r.getString('user_id') || '')]) {
          ehFixture = true
        }
      } catch (_) {}
      if (ehFixture) destino.push(r)
    }
    anota(colecao + ': ' + destino.length + ' de fixture')
  }

  coletar('industrial_event_close_evidence', 'career_id', alvos.evidence)
  coletar('rd_gp_processing_marks', 'career_id', alvos.marks)
  coletar('component_specifications', 'career_id', alvos.specs)
  coletar('rd_projects', 'career_id', alvos.projects)
  coletar('career_receipts', 'career_id', alvos.receipts)
  coletar('career_state', 'career_id', alvos.states)
  coletar('season_events', 'career_id', alvos.events)
  coletar('seasons', 'career_id', alvos.seasons)

  // ---- 4. exclusão na ordem das dependências, em transação ----
  //
  // ÓRFÃS COMPROVADAS: uma especificação pode ter ficado sem carreira e sem
  // usuário porque a versão anterior desta rota apagou os pais e foi bloqueada
  // na especificação pela guarda ESPEC-GUARD-02. Excluir por "está órfã" seria
  // improviso. O critério aqui é a ORIGEM: specification_id no formato
  // canônico do motor V2 desta missão (SPEC-<8>-<ano>-<6>-<FAMILIA>-V<n>) E
  // component_type dentro das oito famílias canônicas E origin_project_id
  // vazio ou apontando para projeto inexistente. Especificação real tem
  // carreira e usuário vivos — não cai em nenhuma destas condições.
  try {
    const FAMILIAS = [
      'floor',
      'diffuser',
      'brakes',
      'front_wing',
      'rear_wing',
      'gearbox',
      'sidepods',
      'suspension',
    ]
    const todas = $app.findRecordsByFilter('component_specifications', 'id != ""', '', 3000, 0)
    let orfas = 0
    for (let i = 0; i < todas.length; i++) {
      const sp = todas[i]
      const cid = String(sp.getString('career_id') || '')
      const uid = String(sp.getString('user_id') || '')
      let carreiraViva = false
      let usuarioVivo = false
      try {
        $app.findRecordById('careers', cid)
        carreiraViva = true
      } catch (_) {}
      try {
        $app.findRecordById('users', uid)
        usuarioVivo = true
      } catch (_) {}
      if (carreiraViva || usuarioVivo) continue // dado com dono vivo: nunca toca

      // CRITÉRIO ÚNICO E EXPLÍCITO: o registro tem de carregar o marcador
      // QA_FIXTURE no próprio histórico de origem. Nome, formato do
      // specification_id e ausência de dono NÃO autorizam exclusão — foi
      // exatamente essa a vulnerabilidade apontada pelo proprietário.
      const hist = JSON.stringify(sp.get('origin_history') || [])
      if (hist.indexOf('QA_FIXTURE') < 0) continue
      if (FAMILIAS.indexOf(familia) < 0) continue
      alvos.specs.push(sp)
      orfas++
    }
    anota('especificações órfãs de origem V2 comprovada: ' + orfas)
  } catch (e) {
    anota('falha na varredura de órfãs: ' + String(e))
  }

  // ---- 4. exclusão na ordem das dependências, em transação ----
  const apagados = {
    evidence: 0,
    marks: 0,
    specs: 0,
    projects: 0,
    receipts: 0,
    states: 0,
    events: 0,
    seasons: 0,
    careers: 0,
    users: 0,
  }
  const falhas = []

  try {
    $app.runInTransaction(function (txApp) {
      function apagaLista(lista, colecao, chaveContador) {
        for (let i = 0; i < lista.length; i++) {
          try {
            const rec = txApp.findRecordById(colecao, lista[i].id)
            txApp.delete(rec)
            apagados[chaveContador]++
          } catch (e) {
            falhas.push(colecao + ' ' + lista[i].id + ': ' + String(e).substring(0, 120))
          }
        }
      }
      apagaLista(alvos.evidence, 'industrial_event_close_evidence', 'evidence')
      apagaLista(alvos.marks, 'rd_gp_processing_marks', 'marks')
      apagaLista(alvos.specs, 'component_specifications', 'specs')
      apagaLista(alvos.projects, 'rd_projects', 'projects')
      apagaLista(alvos.receipts, 'career_receipts', 'receipts')
      apagaLista(alvos.states, 'career_state', 'states')
      apagaLista(alvos.events, 'season_events', 'events')
      apagaLista(alvos.seasons, 'seasons', 'seasons')

      // carreiras de fixture
      for (const cid in carreirasFixture) {
        try {
          const rec = txApp.findRecordById('careers', cid)
          txApp.delete(rec)
          apagados.careers++
        } catch (e) {
          falhas.push('careers ' + cid + ': ' + String(e).substring(0, 120))
        }
      }

      // usuários de fixture
      for (let i = 0; i < usuariosFixture.length; i++) {
        try {
          const rec = txApp.findRecordById('users', usuariosFixture[i].id)
          txApp.delete(rec)
          apagados.users++
        } catch (e) {
          falhas.push('users ' + usuariosFixture[i].email + ': ' + String(e).substring(0, 160))
        }
      }
    })
  } catch (eTx) {
    anota('transação revertida: ' + String(eTx))
    return c.json(500, { ok: false, error: String(eTx), log: log })
  }

  return c.json(200, {
    ok: true,
    apagados: apagados,
    falhas: falhas,
    log: log,
  })
})
