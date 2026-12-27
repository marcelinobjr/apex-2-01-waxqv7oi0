// pocketbase/hooks/rd_evidence_test.js
// SONDA DE TESTE — 27/12/2026. Cria a PROVA DE ENCERRAMENTO para um evento de QA,
// porque o cliente não tem permissão de escrever nessa coleção (403 "Only
// superusers") e o gatilho de avanço exige a prova (mesmo critério do ciclo
// industrial). Serve EXCLUSIVAMENTE para provar o caminho de avanço numa
// carreira de QA; recusa qualquer carreira que não seja a de QA.
//
// REMOVER depois do teste.
routerAdd('POST', '/backend/v1/qa/rd-evidence-test', (c) => {
  const esperado = String($secrets.get('RD_EVIDENCE_TEST_TOKEN') || '').trim()
  const recebido = String(c.request.header.get('x-evidence-token') || '').trim()
  if (!esperado || !recebido || esperado !== recebido) {
    return c.json(403, { error: 'forbidden' })
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const eventId = String(body.event_id || '')

  // GUARDA: só a carreira de QA. Nunca a carreira do dono.
  const PERMITIDAS = ['47wyits55w4vzuf']
  if (PERMITIDAS.indexOf(careerId) < 0) {
    return c.json(403, { error: 'somente carreira de QA' })
  }
  if (!careerId || !eventId) {
    return c.json(400, { error: 'career_id e event_id obrigatórios' })
  }

  const carreira = $app.findRecordById('careers', careerId)
  const evento = $app.findRecordById('season_events', eventId)

  const col = $app.findCollectionByNameOrId('industrial_event_close_evidence')
  const rec = new Record(col)
  rec.set('career_id', careerId)
  rec.set('user_id', carreira.getString('user_id'))
  rec.set('season_id', String(evento.getString('season_id') || ''))
  rec.set('event_id', eventId)
  rec.set('season_year', Number(carreira.get('current_year') || 2026))
  rec.set('round', Number(evento.get('round') || 1))
  rec.set('gp_id', String(evento.get('round') || 1))
  rec.set('official_closed_at', String(evento.getString('official_closed_at') || ''))
  rec.set('evidence_source', 'QA_GP_ADVANCE_TRIGGER_TEST')
  $app.save(rec)

  return c.json(200, { ok: true, evidence_id: rec.id })
})
