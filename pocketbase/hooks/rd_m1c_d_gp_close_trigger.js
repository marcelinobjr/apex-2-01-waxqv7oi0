// pocketbase/hooks/rd_m1c_d_gp_close_trigger.js
// APEX 2.01 — M1C-D: INTEGRAÇÃO OPERACIONAL DO P&D V2 AO ENCERRAMENTO DO GP.
//
// O QUE FALTAVA: o processador de P&D existia e estava homologado (M1C-B,
// 11/11), mas NADA o chamava quando um GP era encerrado oficialmente. A
// pesquisa só avançava se alguém batesse na rota na mão.
//
// O QUE ESTE HOOK FAZ: ao encerrar oficialmente um GP (primeira fixação de
// `official_closed_at` em season_events), chama o MESMO núcleo já homologado
// (`buildRdGpProcessorCore().processGp`) — sem duplicar lógica, sem segundo
// caminho de avanço.
//
// TRÊS GARANTIAS QUE DEFINEM O DESENHO:
//
// 1. NUNCA invalida nem duplica o resultado esportivo. O processamento é
//    best-effort em relação ao esporte: qualquer falha (transação, dado
//    incompleto, caixa insuficiente) vira log e o evento segue válido. O
//    resultado homologado da corrida não é tocado em nenhum caminho — o núcleo
//    só escreve em career_state, rd_projects, career_receipts e
//    rd_gp_processing_marks.
//
// 2. DESLIGADO POR PADRÃO. `RD_V2_GP_AUTOPROCESS` precisa ser exatamente
//    'true'/'1'. Ausente, vazio, 'false', qualquer outra coisa → não processa
//    nada, e o comportamento é idêntico ao de hoje. Vale a regra da missão:
//    NÃO presumir que variável indefinida seja false por acaso — é verificado
//    explicitamente, e o selftest prova o comportamento de cada valor.
//
// 3. CARREIRA DE FIXTURE pode exercitar o caminho completo mesmo com a flag
//    desligada, via `rules_frozen.qa_dev_env = true` + credencial de QA. Sem
//    esses dois, carreira real com flag desligada não é processada.
//
// ORDEM: este hook roda em onRecordUpdate (DEPOIS da gravação). O hook
// industrial_capacity_capture.js roda antes e já gravou a PROVA REAL de
// encerramento em industrial_event_close_evidence — que o núcleo exige. A
// chamada é feita fora da transação do evento: o núcleo abre a própria
// transação por projeto, então uma falha de P&D não reverte o GP.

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

    // A flag é lida EXATAMENTE, sem coerção frouxa.
    const bruto = $os.getenv('RD_V2_GP_AUTOPROCESS')
    const ehLigada =
      bruto !== undefined &&
      bruto !== null &&
      ['true', '1'].includes(String(bruto).trim().toLowerCase())

    const careerId = String(ev.get('career_id') || '')
    const eventId = String(ev.get('id') || '')

    // Fixture de QA: permite provar o caminho real com a flag desligada, sem
    // jamais tocar carreira real.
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

    if (!ehLigada && !ehFixture) {
      // Nada a fazer. O comportamento é o de hoje.
      return e.next()
    }

    // Não processa Sprint: o núcleo recusa, mas evitamos até a chamada.
    const formato = String(ev.get('weekend_format') || '').toUpperCase()
    if (formato.indexOf('SPRINT') >= 0) return e.next()

    // Chama o núcleo. `$app` (fora da transação do evento): o núcleo abre a
    // própria transação por projeto.
    const core = buildRdGpProcessorCore()
    const resultado = core.processGp($app, { careerId: careerId, eventId: eventId })

    console.log(
      '[RD-M1C-D] encerramento do GP ' +
        String(ev.get('round') || '?') +
        ' (evento ' +
        eventId.substring(0, 8) +
        '): processados=' +
        (resultado.processados || 0) +
        ' recusados=' +
        (resultado.recusados || 0) +
        ' ignorados=' +
        (resultado.ignorados || 0) +
        (resultado.ok ? '' : ' erro=' + (resultado.error || '?')),
    )
  } catch (err) {
    // O ESPORTE NUNCA É AFETADO POR FALHA DE P&D.
    console.warn(
      '[RD-M1C-D] falha no processamento automático de P&D (resultado esportivo preservado):',
      err,
    )
  }
  return e.next()
}, 'season_events')
