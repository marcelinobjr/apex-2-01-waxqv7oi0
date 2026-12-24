// pocketbase/hooks/qa_apex21_contract_fixture.js
// APEX_21 — FIXTURE DE QA DOS CONTRATOS (temporário, só para teste)
//
// POR QUE EXISTE
// O resumo da Central mostra os pilotos da equipe e as decisões de contrato
// vencendo. As carreiras de fixture criadas por /qa/rd-session NÃO têm
// contratos, então não havia como provar que os NOMES aparecem (em vez do
// código técnico "pil_0069") nem que as decisões saem certas.
//
// SEGURANÇA
// - Exige o token de QA (secret APEX_QA_TOKEN), igual às outras rotas /qa/*.
// - Só cria contrato em carreira de FIXTURE: o e-mail do dono precisa terminar
//   em @apex-test.invalid. Carreira real do proprietário nunca é tocada.
// - Idempotente: se já existe contrato ACTIVE do mesmo piloto na equipe, não
//   cria outro.
// - Não mexe em dinheiro, pontos, desgaste nem homologação.
//
// REMOVER quando o teste terminar.

routerAdd('POST', '/backend/v1/qa/apex21/seed-contracts', (c) => {
  // ---- token de QA (mesmo padrão das demais rotas de fixture, que usam
  //      o secret QA_SELFTEST_TOKEN lido pelo helper de testes)
  const esperado = $secrets.get('QA_SELFTEST_TOKEN') || ''
  const enviado = c.request.header.get('x-apex-qa-token') || ''
  if (!esperado || enviado !== esperado) {
    throw new ForbiddenError('Token de QA inválido.')
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // ---- carreira precisa ser de FIXTURE
  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const userId = career.getString('user_id')
  const teamId = career.getString('managed_team_id')
  if (!userId || !teamId) throw new BadRequestError('Carreira sem dono ou sem equipe gerenciada.')

  let user = null
  try {
    user = $app.findRecordById('users', userId)
  } catch (_) {
    throw new BadRequestError('Usuário da carreira não encontrado.')
  }
  const email = String(user.getString('email') || '')
  if (email.indexOf('@apex-test.invalid') === -1) {
    throw new ForbiddenError('Rota de fixture: só carreiras de teste (@apex-test.invalid).')
  }

  const ano = career.getInt('current_year') || 2026
  const pilotos = body.drivers || [
    { driver_id: 'pil_0069', role: 'PRIMARY_1', end_season: ano + 1 },
    { driver_id: 'pil_0003', role: 'PRIMARY_2', end_season: ano },
    { driver_id: 'pil_0100', role: 'RESERVE', end_season: ano },
  ]

  const criados = []
  const existentes = []

  for (let i = 0; i < pilotos.length; i++) {
    const p = pilotos[i]
    const driverId = String(p.driver_id || '')
    const role = String(p.role || 'PRIMARY_1')
    if (!driverId) continue

    // Idempotência: mesmo piloto + mesma equipe + ACTIVE já existe?
    let jaExiste = false
    try {
      const found = $app.findRecordsByFilter(
        'driver_contracts',
        'career_id = "' +
          careerId +
          '" && team_id = "' +
          teamId +
          '" && driver_id = "' +
          driverId +
          '" && contract_status = "ACTIVE"',
        '',
        1,
        0,
      )
      if (found.length > 0) jaExiste = true
    } catch (_) {
      /* segue para criar */
    }

    if (jaExiste) {
      existentes.push(driverId)
      continue
    }

    const col = $app.findCollectionByNameOrId('driver_contracts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('driver_id', driverId)
    rec.set('team_id', teamId)
    rec.set('role', role)
    rec.set('start_season', ano)
    rec.set('end_season', Number(p.end_season) || ano)
    rec.set('salary_annual', 1000000)
    rec.set('contract_status', 'ACTIVE')
    rec.set('source', 'INITIAL_SETUP')
    $app.save(rec)
    criados.push(driverId + ':' + role)
  }

  return c.json(200, {
    ok: true,
    careerId: careerId,
    teamId: teamId,
    criados: criados,
    jaExistiam: existentes,
  })
})
