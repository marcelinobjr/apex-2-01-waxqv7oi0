// pocketbase/hooks/rd_m1c_d_gp_close_trigger.js
// APEX 2.01 — M1C-D: integração do P&D V2 ao encerramento do GP.
//
// O QUE ESTE HOOK FAZ: ao encerrar oficialmente um GP (primeira fixação de
// `official_closed_at` em season_events), dispara o processamento do P&D.
//
// DECISÃO DE ENGENHARIA — POR QUE CHAMA A ROTA E NÃO UM NÚCLEO IMPORTADO:
// A JSVM do PocketBase avalia cada arquivo de hook isoladamente: uma função
// declarada em outro arquivo NÃO fica visível dentro deste callback. Medido no
// servidor:
//     ReferenceError: buildRdGpProcessorCore is not defined
// O padrão que atravessa arquivos é o registro de rota (`routerAdd`), global ao
// processo. Então o motor é reutilizado pela ROTA que já o expõe —
// `POST /backend/v1/rd/gp/process` — por chamada interna HTTP autenticada.
//
// TRÊS GARANTIAS DO DESENHO:
// 1. NUNCA invalida nem duplica o resultado esportivo.
// 2. RD-02: o processamento automático é LIGADO por padrão. Sinal em três
//    estados, inspecionado e não presumido:
//      - RD_V2_GP_AUTOPROCESS ausente/vazio  → PROCESSA (novo default RD-02);
//      - 'true' / '1'                        → PROCESSA;
//      - 'false' / '0' / outro valor         → NÃO processa (kill-switch).
//    Fixture de QA processa sempre.
// 3. Carreira de fixture exercita o caminho completo mesmo com a flag desligada.
//
// GP-COUNTER-01 (30/12/2026) — GUARDA CONTRA FECHAMENTO RETROATIVO:
// A migração 0151 regularizou `official_closed_at` das dez provas já disputadas,
// e essa gravação acorda este hook. Esses encerramentos são RETROATIVOS: o P&D
// daqueles GPs nunca rodou e NÃO deve rodar agora, porque processar dez GPs de
// uma vez concederia de uma vez toda a pesquisa que já deveria ter acontecido —
// efeito econômico que o dono vetou explicitamente ("Não disparar novamente
// premiações, despesas, desgaste ou cobranças de P&D referentes aos GPs
// anteriores"). O fechamento retroativo carrega
// `official_close_origin = 'backfill_gp_counter_0151'`, e este hook ignora
// quando essa marca está presente.
//
// PÓS-COMMIT, NÃO DURANTE A TRANSAÇÃO: com `onRecordUpdate` a chamada interna
// enxergava o evento ainda dentro da transação (sem `official_closed_at`
// visível) e a rota respondia 422. `onRecordAfterUpdateSuccess` roda depois do
// commit.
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

    // GP-COUNTER-01: encerramento retroativo (regularização do contador) não
    // dispara P&D — o efeito econômico retroativo foi vetado pelo dono.
    let origemFechamento = ''
    try {
      origemFechamento = String(ev.get('official_close_origin') || '')
    } catch (_) {
      origemFechamento = ''
    }
    if (origemFechamento === 'backfill_gp_counter_0151') {
      console.log(
        '[RD-M1C-D] evento ' +
          String(ev.get('round') || '?') +
          ': encerramento retroativo (GP-COUNTER-01) — P&D não disparado, por decisão do dono.',
      )
      return e.next()
    }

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

    // Fixture de QA: prova o caminho real com a flag desligada.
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
