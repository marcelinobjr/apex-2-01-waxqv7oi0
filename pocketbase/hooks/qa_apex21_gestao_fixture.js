// pocketbase/hooks/qa_apex21_gestao_fixture.js
// APEX_21 / R04 — FIXTURE DE QA DA AGENDA DE GESTÃO (temporário)
//
// POR QUE EXISTE
// A agenda da Central junta três fontes de gestão que medem em RODADAS:
// `rd_projects` (P&D), `facility_projects` (obras) e `driver_contracts`
// (contratos). As carreiras de fixture não têm P&D nem obras, então não havia
// como provar que eles aparecem datados na linha do tempo, no lugar certo e
// com o filtro "Gestão".
//
// SEGURANÇA
// - Exige o token de QA (secret QA_SELFTEST_TOKEN), como as demais /qa/*.
// - Só age em carreira de FIXTURE: e-mail do dono terminando em
//   @apex-test.invalid. Carreira real nunca é tocada.
// - Idempotente: projeto de P&D/obra com o mesmo nome não é criado de novo.
//
// REMOVER quando o teste terminar (ou deixar sem routerAdd).

routerAdd('POST', '/backend/v1/qa/apex21/seed-gestao', (c) => {
  const esperado = $secrets.get('QA_SELFTEST_TOKEN') || ''
  const enviado = c.request.header.get('x-apex-qa-token') || ''
  if (!esperado || enviado !== esperado) throw new ForbiddenError('Token de QA inválido.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  let career = null
  try {
    career = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new BadRequestError('Carreira não encontrada: ' + careerId)
  }
  const userId = career.getString('user_id')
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

  const criados = []

  // ---- P&D: um pronto (compromisso de hoje) e um previsto (daqui a 3 rodadas)
  const pd = [
    {
      name: 'Assoalho de baixo arrasto',
      status: 'READY',
      status_canonical: 'READY',
      rounds: 0,
      peca: 'Assoalho',
    },
    {
      name: 'Pacote aerodinâmico traseiro',
      status: 'RESEARCHING',
      status_canonical: 'RESEARCHING',
      rounds: 3,
      peca: 'Asa traseira',
    },
  ]
  for (let i = 0; i < pd.length; i++) {
    const p = pd[i]
    let existe = false
    try {
      const f = $app.findRecordsByFilter(
        'rd_projects',
        'career_id = "' + careerId + '" && name = "' + p.name + '"',
        '',
        1,
        0,
      )
      existe = f.length > 0
    } catch (_) {
      existe = false
    }
    if (existe) continue

    const col = $app.findCollectionByNameOrId('rd_projects')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('name', p.name)
    rec.set('category', 'Aerodinâmica')
    rec.set('cost', 1500000)
    rec.set('duration_rounds', 4)
    rec.set('rounds_remaining', p.rounds)
    rec.set('status', p.status)
    rec.set('status_canonical', p.status_canonical)
    rec.set('component_name', p.peca)
    rec.set('component_type', 'AERO')
    rec.set('progress_pct', p.rounds === 0 ? 100 : 25)
    $app.save(rec)
    criados.push('PD:' + p.name)
  }

  // ---- Obra de instalação: fábrica nível 2 -> 3, pronta em 5 rodadas
  let obraExiste = false
  try {
    const f = $app.findRecordsByFilter(
      'facility_projects',
      'career_id = "' + careerId + '" && facility_code = "FACTORY"',
      '',
      1,
      0,
    )
    obraExiste = f.length > 0
  } catch (_) {
    obraExiste = false
  }
  if (!obraExiste) {
    const col = $app.findCollectionByNameOrId('facility_projects')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', userId)
    rec.set('facility_code', 'FACTORY')
    rec.set('facility_name', 'Fábrica')
    rec.set('from_level', 2)
    rec.set('to_level', 3)
    rec.set('cost_cash', 8000000)
    rec.set('cost_cap', 1200000)
    rec.set('rounds_remaining', 5)
    rec.set('duration_rounds', 6)
    rec.set('status', 'IN_PROGRESS')
    rec.set('effect_summary', 'Capacidade de produção ampliada')
    $app.save(rec)
    criados.push('OBRA:Fábrica 3')
  }

  return c.json(200, { ok: true, careerId: careerId, criados: criados })
})
