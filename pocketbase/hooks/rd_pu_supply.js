/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — FORNECIMENTO (contrato esportivo).
 *
 * POST /backend/v1/engineering/pu/supply  { career_id, team_id, season_year, ... }
 * GET  /backend/v1/engineering/pu/supply?career_id=&season_year=
 *
 * §3: uma equipe de fábrica e uma cliente usando a MESMA especificação
 * recebem os MESMOS atributos nominais. Esta rota é o que garante isso: ela
 * lê `power`/`reliability` da especificação e não calcula nada por conta.
 *
 * §8: registra inequivocamente qual versão cada equipe usa em cada temporada,
 * e NÃO altera especificações usadas em sessões já realizadas.
 */
routerAdd('POST', '/backend/v1/engineering/pu/supply', (c) => {
  function flag(nome) {
    let v = null
    try {
      const a = $os.getenv(nome)
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get(nome)
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  }
  if (!flag('RD_V2_PU_ENABLED')) {
    return c.json(403, { ok: false, disabled: true, error: 'RD_V2_PU_ENABLED=false.' })
  }
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const teamId = String(body.team_id || '')
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const specificationId = String(body.specification_id || '')
  if (!careerId || !teamId || !(seasonYear > 0)) {
    return c.json(400, { ok: false, error: 'career_id, team_id e season_year são obrigatórios.' })
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  try {
    // Resolve a especificação: explícita, ou a vigente do fabricante da equipe.
    let spec = null
    if (specificationId) {
      const achou = $app.findRecordsByFilter(
        'power_unit_specifications',
        'career_id = {:c} && id = {:i}',
        '',
        1,
        0,
        { c: careerId, i: specificationId },
      )
      if (achou.length === 0) {
        return c.json(404, {
          ok: false,
          error: 'Especificação de PU não encontrada nesta carreira.',
        })
      }
      spec = achou[0]
    } else {
      // usa o fornecimento anterior da equipe como default
      const anterior = $app.findRecordsByFilter(
        'power_unit_supply_contracts',
        'career_id = {:c} && team_id = {:t}',
        '-season_year',
        1,
        0,
        { c: careerId, t: teamId },
      )
      if (anterior.length === 0) {
        return c.json(400, {
          ok: false,
          error: 'Nenhum fornecimento anterior para herdar; informe specification_id.',
        })
      }
      const specs = $app.findRecordsByFilter(
        'power_unit_specifications',
        'career_id = {:c} && id = {:i}',
        '',
        1,
        0,
        { c: careerId, i: anterior[0].getString('specification_id') },
      )
      spec = specs.length > 0 ? specs[0] : null
    }
    if (!spec) return c.json(404, { ok: false, error: 'Especificação indisponível.' })

    const fabricanteKey = spec.getString('manufacturer_key')
    const pot = Number(spec.get('power') || 0)
    const conf = Number(spec.get('reliability') || 0)

    // Contrato único por (carreira, equipe, temporada).
    const existentes = $app.findRecordsByFilter(
      'power_unit_supply_contracts',
      'career_id = {:c} && team_id = {:t} && season_year = {:y}',
      '',
      1,
      0,
      { c: careerId, t: teamId, y: seasonYear },
    )

    if (existentes.length > 0) {
      const atual = existentes[0]
      const mesmaSpec = atual.getString('specification_id') === spec.id
      const permiteTroca =
        atual.get('allows_midseason_upgrade') === true ||
        String(atual.get('allows_midseason_upgrade')) === 'true'
      if (!mesmaSpec && !permiteTroca) {
        return c.json(409, {
          ok: false,
          error:
            'A equipe já tem fornecimento nesta temporada e o contrato ' +
            'NÃO permite evolução intra-temporada. A especificação usada em ' +
            'sessões já realizadas não é alterada retroativamente (§8).',
          contract_id: atual.id,
          specification_id: atual.getString('specification_id'),
        })
      }
      if (mesmaSpec) {
        return c.json(200, {
          ok: true,
          idempotent: true,
          contract_id: atual.id,
          specification_id: spec.id,
          power: pot,
          reliability: conf,
          manufacturer_key: fabricanteKey,
        })
      }
      const hist = (() => {
        const h = atual.get('contract_history')
        try {
          if (Array.isArray(h) && h.length > 0 && typeof h[0] === 'number') {
            let t = ''
            for (let i = 0; i < h.length; i++) t += String.fromCharCode(Number(h[i]))
            return JSON.parse(t)
          }
          return Array.isArray(h) ? h : []
        } catch (_) {
          return []
        }
      })()
      hist.push({
        at: new Date().toISOString(),
        from: atual.getString('specification_id'),
        to: spec.id,
        reason: 'midseason_upgrade',
      })
      atual.set('specification_id', spec.id)
      atual.set('manufacturer_key', fabricanteKey)
      atual.set('contract_history', hist)
      $app.save(atual)
      return c.json(200, {
        ok: true,
        idempotent: false,
        contract_id: atual.id,
        specification_id: spec.id,
        power: pot,
        reliability: conf,
        manufacturer_key: fabricanteKey,
        upgraded: true,
      })
    }

    const col = $app.findCollectionByNameOrId('power_unit_supply_contracts')
    const rec = new Record(col)
    rec.set('career_id', careerId)
    rec.set('user_id', dono)
    rec.set('team_id', teamId)
    rec.set('season_year', seasonYear)
    rec.set('manufacturer_key', fabricanteKey)
    rec.set('specification_id', spec.id)
    rec.set('supply_type', String(body.supply_type || 'CUSTOMER'))
    rec.set('allows_midseason_upgrade', body.allows_midseason_upgrade === true)
    rec.set('supply_fee', Math.floor(Number(body.supply_fee || 0)))
    rec.set('contract_history', [
      { at: new Date().toISOString(), from: null, to: spec.id, reason: 'initial' },
    ])
    $app.save(rec)

    return c.json(200, {
      ok: true,
      idempotent: false,
      contract_id: rec.id,
      specification_id: spec.id,
      power: pot,
      reliability: conf,
      manufacturer_key: fabricanteKey,
      supply_type: String(body.supply_type || 'CUSTOMER'),
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e) })
  }
})

routerAdd('GET', '/backend/v1/engineering/pu/supply', (c) => {
  function flag(nome) {
    let v = null
    try {
      const a = $os.getenv(nome)
      if (a !== undefined && a !== null && String(a).trim() !== '') v = String(a)
    } catch (_) {}
    if (v === null) {
      try {
        const b = $secrets.get(nome)
        if (b !== undefined && b !== null && String(b).trim() !== '') v = String(b)
      } catch (_) {}
    }
    if (v === null) return false
    const n = v.trim().toLowerCase()
    return n === 'true' || n === '1'
  }
  if (!flag('RD_V2_PU_ENABLED')) {
    return c.json(403, { ok: false, disabled: true, error: 'RD_V2_PU_ENABLED=false.' })
  }
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')
  const careerId = String(c.request.url.query().get('career_id') || '')
  const ano = Math.floor(Number(c.request.url.query().get('season_year') || 0))
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const filtro = ano > 0 ? 'career_id = {:c} && season_year = {:y}' : 'career_id = {:c}'
  const params = ano > 0 ? { c: careerId, y: ano } : { c: careerId }
  const contratos = $app.findRecordsByFilter(
    'power_unit_supply_contracts',
    filtro,
    '',
    200,
    0,
    params,
  )

  // atributos nominais vêm da especificação, nunca de cálculo local
  const specs = $app.findRecordsByFilter(
    'power_unit_specifications',
    'career_id = {:c}',
    '',
    500,
    0,
    { c: careerId },
  )
  const porId = {}
  for (let i = 0; i < specs.length; i++) {
    porId[specs[i].id] = {
      power: Number(specs[i].get('power') || 0),
      reliability: Number(specs[i].get('reliability') || 0),
      version_number: Number(specs[i].get('version_number') || 0),
      manufacturer_key: specs[i].getString('manufacturer_key'),
      season_year: Number(specs[i].get('season_year') || 0),
    }
  }

  const itens = []
  for (let i = 0; i < contratos.length; i++) {
    const ct = contratos[i]
    const sid = ct.getString('specification_id')
    const s = porId[sid] || {}
    itens.push({
      team_id: ct.getString('team_id'),
      season_year: Number(ct.get('season_year') || 0),
      manufacturer_key: ct.getString('manufacturer_key'),
      specification_id: sid,
      supply_type: ct.getString('supply_type'),
      power: s.power,
      reliability: s.reliability,
      version_number: s.version_number,
    })
  }

  return c.json(200, { ok: true, career_id: careerId, season_year: ano || null, contracts: itens })
})
