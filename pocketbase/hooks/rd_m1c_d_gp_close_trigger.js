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
// DECISÃO DE ENGENHARIA — POR QUE CHAMA A ROTA E NÃO UM NÚCLEO IMPORTADO:
// A JSVM do PocketBase avalia cada arquivo de hook isoladamente: uma função
// declarada em outro arquivo NÃO fica visível dentro deste callback. Medido no
// servidor:
//     ReferenceError: buildRdGpProcessorCore is not defined
// O padrão que atravessa arquivos é o registro de rota (`routerAdd`), que é
// global ao processo. Exportar função entre arquivos não funciona.
//
// Então o motor é reutilizado pela ROTA que já o expõe — `POST
// /backend/v1/rd/gp/process` — por chamada interna HTTP autenticada. Assim:
//   - existe UM caminho de processamento só (nada duplicado, nada divergente);
//   - o gatilho herda TODAS as validações e proteções já homologadas;
//   - falha de P&D não toca o resultado esportivo.
// Custo: uma requisição interna por GP encerrado — irrelevante (um GP por
// rodada) e o processamento é idempotente de qualquer forma.
//
// AUTENTICAÇÃO (medida): a rota exige `requireAuth`. Chamada interna não
// carrega sessão de jogador — sem token ela responde 401 (visto no log). O hook
// emite um token do DONO da carreira, que é o mesmo usuário que o jogo usaria.
//
// TRÊS GARANTIAS DO DESENHO:
// 1. NUNCA invalida nem duplica o resultado esportivo. Qualquer falha vira log
//    e o evento segue válido; o resultado homologado não é tocado.
// 2. RD-02 (Correção do P&D): o padrão agora é LIGADO. A causa raiz do P&D
//    parado foi exatamente o default desligado — carreira real nunca era
//    processada (só fixtures de QA). O sinal é inspecionado, não presumido:
//      - RD_V2_GP_AUTOPROCESS ausente/vazio  → PROCESSA (novo default RD-02);
//      - 'true' / '1'                        → PROCESSA;
//      - 'false' / '0' / outro valor         → NÃO processa (kill-switch
//        explícito do operador é respeitado). Fixture de QA processa sempre.
//    O processamento em si continua idempotente e transacional (M1C-B).
// 3. CARREIRA DE FIXTURE exercita o caminho completo mesmo com a flag
//    desligada, via `rules_frozen.qa_dev_env = true`. Carreira real com a flag
//    desligada não é processada.

// PÓS-COMMIT, NÃO DURANTE A TRANSAÇÃO.
// Medido: com `onRecordUpdate` a chamada interna enxergava o evento AINDA
// dentro da transação — sem `official_closed_at` visível — e a rota respondia
// 422 (GP não encerrado), embora o registro tivesse sido gravado logo depois.
// `onRecordAfterUpdateSuccess` roda DEPOIS do commit, então o processador lê o
// evento como o resto do sistema lê.
onRecordAfterUpdateSuccess((e) => {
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

    const careerId = String(ev.get('career_id') || '')
    const eventId = String(ev.get('id') || '')

    // RD-02: sinal em três estados — 'on' | 'off' | 'default' (ausente/vazio).
    // Apenas 'off' bloqueia carreira real; default passa a processar.
    const brutoSinal =
      $os.getenv('RD_V2_GP_AUTOPROCESS') === undefined ||
      $os.getenv('RD_V2_GP_AUTOPROCESS') === null
        ? ''
        : String($os.getenv('RD_V2_GP_AUTOPROCESS')).trim().toLowerCase()
    const sinal =
      brutoSinal === '' ? 'default' : ['true', '1'].indexOf(brutoSinal) >= 0 ? 'on' : 'off'
    const ehLigada = sinal !== 'off'

    // Fixture de QA: prova o caminho real com a flag desligada, sem tocar
    // carreira real.
    let ehFixture = false
    let tokenDono = ''
    try {
      const car = e.app.findRecordById('careers', careerId)
      let regras = {}
      try {
        regras = JSON.parse(car.get('rules_frozen') || '{}') || {}
      } catch (_) {
        regras = {}
      }
      ehFixture = regras.qa_dev_env === true
      const dono = e.app.findRecordById('users', car.getString('user_id'))
      tokenDono = dono.newAuthToken()
    } catch (_) {
      ehFixture = false
    }

    if (!ehLigada && !ehFixture) return e.next()

    // Sprint nunca avança P&D.
    const formato = String(ev.get('weekend_format') || '').toUpperCase()
    if (formato.indexOf('SPRINT') >= 0) return e.next()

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
          Authorization: tokenDono,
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
