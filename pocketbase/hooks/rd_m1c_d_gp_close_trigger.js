// pocketbase/hooks/rd_m1c_d_gp_close_trigger.js
// APEX 2.01 — M1C-D: INTEGRAÇÃO OPERACIONAL DO P&D V2 AO ENCERRAMENTO DO GP.
//
// O QUE FALTAVA: o processador de P&D existia e estava homologado (M1C-B,
// 11/11), mas NADA o chamava quando um GP era encerrado oficialmente. A
// pesquisa só avançava se alguém batesse na rota na mão.
//
// O QUE ESTE HOOK FAZ: ao encerrar oficialmente um GP (primeira fixação de
// `official_closed_at` em season_events), dispara o processamento do P&D.
//
// DECISÃO DE ENGENHARIA — POR QUE CHAMA A ROTA E NÃO O NÚCLEO DIRETO:
// A JSVM do PocketBase avalia cada arquivo de hook isoladamente: uma função
// declarada em `rd_gp_processor_core.js` NÃO é visível dentro do callback deste
// arquivo (medido: `ReferenceError: buildRdGpProcessorCore is not defined` no
// log do servidor). O padrão que funciona em arquivo próprio é `routerAdd`
// (registro de rota), não exportação de função.
//
// Então o núcleo é reutilizado pela ROTA que já o expõe — `POST
// /backend/v1/rd/gp/process` — via chamada interna HTTP com o token de QA.
// Vantagens, e são as razões da escolha:
//   - UM caminho de processamento só (nada duplicado, nada que possa divergir);
//   - o gatilho herda TODAS as validações e proteções já homologadas;
//   - falha de P&D não toca o resultado esportivo: a chamada é isolada e o
//     resultado só é logado.
// Custo: uma requisição interna por GP encerrado — irrelevante (um GP por
// rodada) e o processamento é idempotente de qualquer forma.
//
// TRÊS GARANTIAS QUE DEFINEM O DESENHO:
//
// 1. NUNCA invalida nem duplica o resultado esportivo. Qualquer falha vira log
//    e o evento segue válido. O resultado homologado da corrida não é tocado.
//
// 2. DESLIGADO POR PADRÃO. `RD_V2_GP_AUTOPROCESS` precisa ser exatamente
//    'true' ou '1'. Ausente, vazio, 'false' ou qualquer outra coisa → não
//    processa nada. Não há presunção: o valor é inspecionado.
//
// 3. CARREIRA DE FIXTURE exercita o caminho completo mesmo com a flag
//    desligada, via `rules_frozen.qa_dev_env = true`. Carreira real com a flag
//    desligada não é processada.

onRecordUpdate((e) => {
  try {
    const ev = e.record
    if (!ev || ev.collection().name !== 'season_events') return e.next()

    // Só a PRIMEIRA fixação do instante oficial interessa.
    let originalClose = ''
    try {
      originalClose = String(ev.original().get('official_closed_at') || '')
    } catch (_) {
      originalClose = ''
    }
    const newClose = String(ev.get('official_closed_at') || '')
    if (!newClose || originalClose) return e.next()

    // Flag lida EXATAMENTE, sem coerção frouxa.
    const bruto = $os.getenv('RD_V2_GP_AUTOPROCESS')
    const ehLigada =
      bruto !== undefined &&
      bruto !== null &&
      ['true', '1'].includes(String(bruto).trim().toLowerCase())

    const careerId = String(ev.get('career_id') || '')
    const eventId = String(ev.get('id') || '')

    // Fixture de QA: prova o caminho real com a flag desligada, sem tocar
    // carreira real.
    let ehFixture = false
    try {
      const car = e.app.findRecordById('careers', careerId)
      let regras = {}
      try {
        regras = JSON.parse(car.get('rules_frozen') || '{}') || {}
      } catch (_) {
        regras = {}
      }
      ehFixture = regras.qa_dev_env === true
    } catch (_) {
      ehFixture = false
    }

    if (!ehLigada && !ehFixture) return e.next()

    // Sprint nunca avança P&D.
    const formato = String(ev.get('weekend_format') || '').toUpperCase()
    if (formato.indexOf('SPRINT') >= 0) return e.next()

    // Chama a rota homologada com o token de QA. O token é do ambiente — nunca
    // escrito no código.
    const baseUrl = String($os.getenv('PB_INSTANCE_URL') || '').replace(/\/+$/, '')
    const qaToken = String(
      $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
    ).trim()

    let resposta = null
    try {
      const res = $http.send({
        url: baseUrl + '/backend/v1/rd/gp/process',
        method: 'POST',
        timeout: 30,
        headers: {
          'Content-Type': 'application/json',
          'x-apex-qa-token': qaToken,
        },
        body: JSON.stringify({
          career_id: careerId,
          event_id: eventId,
          _qa_token: qaToken,
          _origin: 'GP_CLOSE_TRIGGER',
        }),
      })
      try {
        resposta = JSON.parse(res.raw ? res.raw.toString() : String(res.body))
      } catch (_) {
        resposta = null
      }
      console.log(
        '[RD-M1C-D] encerramento do GP ' +
          String(ev.get('round') || '?') +
          ' (evento ' +
          eventId.substring(0, 8) +
          '): HTTP ' +
          res.statusCode +
          ' processados=' +
          (resposta && resposta.processados !== undefined ? resposta.processados : '?') +
          ' recusados=' +
          (resposta && resposta.recusados !== undefined ? resposta.recusados : '?') +
          ' ignorados=' +
          (resposta && resposta.ignorados !== undefined ? resposta.ignorados : '?'),
      )
    } catch (httpErr) {
      console.warn(
        '[RD-M1C-D] falha ao acionar o processamento de P&D no encerramento ' +
          '(resultado esportivo preservado):',
        httpErr,
      )
    }
  } catch (err) {
    // O ESPORTE NUNCA É AFETADO POR FALHA DE P&D.
    console.warn(
      '[RD-M1C-D] falha no processamento automático de P&D (resultado esportivo preservado):',
      err,
    )
  }
  return e.next()
}, 'season_events')
