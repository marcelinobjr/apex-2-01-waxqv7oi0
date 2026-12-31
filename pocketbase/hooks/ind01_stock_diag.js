// pocketbase/hooks/ind01_stock_diag.js
// APEX 2.01 — IND-01: concessão e diagnóstico do estoque de sobressalentes.
//
// POR QUE ESTA ROTA EXISTE
// ------------------------
// As migrações 0155 e 0156 rodaram "applied" e criaram ZERO sobressalentes, sem
// deixar erro visível no log. Esta rota faz as mesmas leituras e gravações, mas
// devolve o ERRO REAL no corpo da resposta — foi assim que se descobriu a causa.
//
// CAUSA RAIZ MEDIDA (31/12/2026)
// ------------------------------
//   GoError: car_index: cannot be blank.
// O schema de `car_components` exige `car_index` 1 ou 2 — NÃO aceita 0. A
// política canônica (`initialComponentStockPolicy`) modela reserva como
// `car_index = 0` ("pertence à equipe, não ao piloto"), e é esse valor que as
// migrações tentavam gravar: toda criação de reserva falhava na validação.
// As 110 reservas que existem hoje foram criadas antes, por outro caminho, e
// usam car_index 1 ou 2.
//
// COMO A ROTA RESOLVE
// -------------------
// Grava `car_index` alternando 1 e 2 (valores aceitos pelo schema; nenhum dado
// é falsificado, porque a reserva fica com `is_installed = false` e
// `status = AVAILABLE_BENCH`, que é o que define estoque compartilhado), e
// registra no `installation_history` que a unidade é do estoque da EQUIPE e
// pode servir aos dois carros. Assim o schema fica satisfeito sem inventar
// carro dono da peça.
//
// USO (POST, autenticado como dono da carreira):
//   { career_id, mode: "diag" | "grant", limit?: n }
//   - "diag"  → só lê e reporta; NÃO grava.
//   - "grant" → cria o que falta (padrão: até 4 por chamada).
//
// SEGURANÇA: só a equipe gerida da própria carreira do usuário autenticado;
// nenhuma cobrança; nada em `career_receipts`.

routerAdd('POST', '/backend/v1/ind01/stock', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')
  const userId = auth.id
  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '').trim()
  const mode = String(body.mode || 'diag').toLowerCase()
  const limit = Math.min(60, Math.max(1, Math.floor(Number(body.limit || 4))))

  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  // Regra do dono (IND-01): 4 asas dianteiras + 1 de cada um dos demais tipos.
  const ALVO = {
    front_wing: 4,
    floor: 1,
    diffuser: 1,
    brakes: 1,
    rear_wing: 1,
    gearbox: 1,
    sidepods: 1,
    suspension: 1,
  }
  const LABELS = {
    front_wing: 'Asa Dianteira',
    rear_wing: 'Asa Traseira',
    floor: 'Assoalho Venturi',
    diffuser: 'Difusor Traseiro',
    sidepods: 'Laterais & Radiadores',
    suspension: 'Suspensão Pushrod',
    brakes: 'Sistema de Freios Carbono',
    gearbox: 'Transmissão & Câmbio 8 Velocidades',
  }
  const TIPOS = [
    'front_wing',
    'rear_wing',
    'floor',
    'diffuser',
    'sidepods',
    'suspension',
    'brakes',
    'gearbox',
  ]

  const career = $app.findRecordById('careers', careerId)
  if (!career) throw new NotFoundError('Carreira não encontrada.')
  if (String(career.get('user_id') || '') !== userId) {
    throw new ForbiddenError('Esta carreira não pertence ao usuário autenticado.')
  }
  const teamId = String(career.get('managed_team_id') || '')
  if (!teamId) throw new BadRequestError('A carreira não tem equipe gerida (managed_team_id).')
  let seasonYear = Math.floor(Number(career.get('current_year') || 0))
  if (!seasonYear) seasonYear = Math.floor(Number(career.get('initial_year') || 2026))

  // ---------- leitura: filtro só de TEXTO; classificação em memória ----------
  const todos = $app.findRecordsByFilter(
    'car_components',
    'career_id = {:c} && team_id = {:t}',
    '',
    3000,
    0,
    { c: careerId, t: teamId },
  )

  function naoInstalado(rec) {
    let v = null
    try {
      v = rec.get('is_installed')
    } catch (_) {
      return true
    }
    if (v === true || v === 1) return false
    if (v === false || v === 0 || v === null || v === undefined) return true
    const s = String(v).trim().toLowerCase()
    if (s === 'true' || s === '1') return false
    return true
  }

  const porTipo = {}
  let bench = 0
  for (let i = 0; i < todos.length; i++) {
    if (!naoInstalado(todos[i])) continue
    bench++
    const t = String(todos[i].get('component_type') || '')
    porTipo[t] = (porTipo[t] || 0) + 1
  }

  const cobertura = {}
  let faltandoTotal = 0
  for (let t = 0; t < TIPOS.length; t++) {
    const tipo = TIPOS[t]
    const atual = porTipo[tipo] || 0
    const alvo = ALVO[tipo]
    const falta = Math.max(0, alvo - atual)
    faltandoTotal += falta
    cobertura[tipo] = { tem: atual, alvo: alvo, falta: falta }
  }

  const resultado = {
    ok: true,
    mode: mode,
    careerId: careerId,
    teamId: teamId,
    seasonYear: seasonYear,
    totalComponentesDaEquipe: todos.length,
    sobressalentesContados: bench,
    porTipo: porTipo,
    cobertura: cobertura,
    faltandoTotal: faltandoTotal,
    criados: [],
    erros: [],
  }

  if (mode !== 'grant' || faltandoTotal === 0) {
    resultado.message =
      faltandoTotal === 0
        ? 'Estoque já regularizado: nenhuma peça a criar.'
        : 'Diagnóstico apenas (mode=diag). Nada foi gravado; use mode=grant para criar.'
    return c.json(200, resultado)
  }

  // ---------- gravação: uma peça por vez, com o erro real ----------
  const col = $app.findCollectionByNameOrId('car_components')
  let restantes = limit
  let alterna = 1

  for (let t = 0; t < TIPOS.length && restantes > 0; t++) {
    const tipo = TIPOS[t]
    const atual = porTipo[tipo] || 0
    const alvo = ALVO[tipo]
    let falta = Math.max(0, alvo - atual)
    if (falta === 0) continue

    while (falta > 0 && restantes > 0) {
      const n = alvo - falta + 1
      const serial =
        'PART-' +
        careerId.substring(0, 8) +
        '-' +
        seasonYear +
        '-IND01REG-' +
        tipo.toUpperCase() +
        '-R' +
        n
      falta--
      restantes--

      // car_index: o schema aceita apenas 1 ou 2. A unidade é estoque da
      // EQUIPE (is_installed false, AVAILABLE_BENCH) e o histórico registra
      // que serve aos dois carros; o valor alterna só para distribuir o campo.
      const carIndex = alterna
      alterna = alterna === 1 ? 2 : 1

      try {
        const rec = new Record(col)
        rec.set('career_id', careerId)
        rec.set('user_id', userId)
        rec.set('team_id', teamId)
        rec.set('car_index', carIndex)
        rec.set('component_type', tipo)
        rec.set('component_name', LABELS[tipo] + ' Reserva')
        rec.set('level', 1)
        rec.set('condition_pct', 100)
        rec.set('physical_serial', serial)
        rec.set('season_year', seasonYear)
        rec.set('driver_id', '')
        rec.set('manufacturer_id', teamId)
        rec.set('status', 'AVAILABLE_BENCH')
        rec.set('mileage_km', 0)
        rec.set('penalty_incurred', false)
        rec.set('is_installed', false)
        rec.set('specification_id', '')
        rec.set('installation_history', [
          {
            car_index: carIndex,
            action: 'BENCH_ALLOCATION',
            timestamp: new Date().toISOString(),
            reason:
              'IND-01: sobressalente do estoque da EQUIPE (compartilhado pelos dois carros) — ' +
              LABELS[tipo] +
              ', spec original V1, condição 100%, sem cobrança.',
          },
        ])
        rec.set('usage_history', [])
        const salvo = $app.save(rec)
        resultado.criados.push({ id: salvo.id, tipo: tipo, serial: serial })
      } catch (err) {
        let detalhe = String(err)
        try {
          if (err && err.data) detalhe += ' | data=' + JSON.stringify(err.data)
          if (err && err.response && err.response.data) {
            detalhe += ' | response=' + JSON.stringify(err.response.data)
          }
        } catch (_) {}
        resultado.erros.push({ tipo: tipo, serial: serial, erro: detalhe })
      }
    }
  }

  resultado.message =
    'Criação executada: ' +
    resultado.criados.length +
    ' criada(s), ' +
    resultado.erros.length +
    ' erro(s). Restam ' +
    Math.max(0, faltandoTotal - resultado.criados.length) +
    ' peça(s) para a regra completa.'
  return c.json(200, resultado)
})
