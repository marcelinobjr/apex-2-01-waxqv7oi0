/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-QA — DIAGNÓSTICO das especificações que travam a exclusão de usuário.
 *
 * POST /backend/v1/qa/rd-spec-diag
 *
 * Por que este arquivo existe: a rota de limpeza falhava ao apagar usuários de
 * fixture com "part of a required reference in component_specifications", mas
 * o filtro por user_id/career_id não encontrava o registro culpado. Em vez de
 * ampliar o filtro e apagar por aproximação, é preciso VER o registro real.
 *
 * Esta rota só LÊ. Não apaga nada. Devolve, para cada especificação do banco,
 * o par exato (id, user_id, career_id, origin_project_id) e um marcador de
 * quantas não têm carreira existente — para que a limpeza possa agir sobre ids
 * comprovados, e não sobre um prefixo de nome.
 */
routerAdd('POST', '/backend/v1/qa/rd-spec-diag', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  let specs = []
  try {
    specs = $app.findRecordsByFilter('component_specifications', '', '', 2000, 0)
  } catch (e) {
    return c.json(500, { error: String(e) })
  }

  const linhas = []
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]
    const uid = String(s.getString('user_id') || '')
    const cid = String(s.getString('career_id') || '')
    // A carreira existe de fato?
    let carreiraExiste = false
    try {
      $app.findRecordById('careers', cid)
      carreiraExiste = true
    } catch (_) {
      carreiraExiste = false
    }
    // O usuário existe de fato?
    let userExiste = false
    try {
      $app.findRecordById('users', uid)
      userExiste = true
    } catch (_) {
      userExiste = false
    }
    linhas.push({
      id: s.id,
      specification_id: String(s.getString('specification_id') || ''),
      component_type: String(s.getString('component_type') || ''),
      version_number: Number(s.get('version_number') || 0),
      user_id: uid,
      career_id: cid,
      origin_project_id: String(s.getString('origin_project_id') || ''),
      carreira_existe: carreiraExiste,
      usuario_existe: userExiste,
    })
  }

  // Usuários de fixture e quantas specs cada um segura
  let usuarios = []
  try {
    usuarios = $app.findRecordsByFilter('users', 'email ~ "@apex-test.invalid"', '', 500, 0)
  } catch (e) {
    usuarios = []
  }
  const porUsuario = []
  for (let i = 0; i < usuarios.length; i++) {
    const u = usuarios[i]
    let n = 0
    for (let j = 0; j < linhas.length; j++) {
      if (linhas[j].user_id === u.id) n++
    }
    porUsuario.push({ id: u.id, email: String(u.getString('email') || ''), specs: n })
  }

  return c.json(200, {
    ok: true,
    total_specs: linhas.length,
    specs_sem_carreira: linhas.filter(function (l) {
      return l.carreira_existe === false
    }).length,
    usuarios_fixture: porUsuario,
    specs: linhas,
  })
})
