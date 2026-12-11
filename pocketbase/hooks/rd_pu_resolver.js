/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — RESOLVEDOR DA PU POR EQUIPE.
 *
 * GET /backend/v1/rd/v2/pu-config?career_id=&season_year=
 *
 * ESTE É O ELO QUE FALTAVA. Sem ele, `power_unit_supply_contracts` e
 * `power_unit_specifications` existiam mas o motor esportivo continuava lendo
 * `engines[].potencia` do catálogo global — ou seja, o desenvolvimento da PU
 * não tinha consequência nenhuma na pista.
 *
 * Devolve, por equipe, a potência e a confiabilidade NOMINAIS da especificação
 * efetivamente contratada para a temporada. Quem consome é
 * `buildCompetitorsList` (via `puPerTeam`), e o valor entra onde o motor já
 * usava `catalogEnginePower` / `catalogEngineReliability`.
 *
 * REGRAS:
 *   - sem contrato na temporada → equipe NÃO aparece no retorno, e o motor
 *     mantém o catálogo global (comportamento legado, declarado);
 *   - o valor vem SEMPRE da especificação, nunca de cálculo local;
 *   - works e cliente apontando a mesma spec recebem o mesmo número (§3).
 */
routerAdd('GET', '/backend/v1/rd/v2/pu-config', (c) => {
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

  const careerId = String(c.request.url.query().get('career_id') || '')
  const seasonQuery = Math.floor(Number(c.request.url.query().get('season_year') || 0))
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })

  // Sem o gate a rota informa `disabled` e o motor continua no catálogo global.
  if (!flag('RD_V2_PU_ENABLED')) {
    return c.json(200, {
      ok: true,
      disabled: true,
      career_id: careerId,
      by_team: {},
      note: 'RD_V2_PU_ENABLED=false: o motor usa o catálogo global (legado).',
    })
  }

  const carreira = (() => {
    try {
      return $app.findRecordById('careers', careerId)
    } catch (_) {
      return null
    }
  })()
  if (!carreira) return c.json(404, { ok: false, error: 'Carreira não encontrada.' })

  // A rota é chamada pelo próprio jogo (motor), então aceita também o dono
  // autenticado — mas nunca um anônimo.
  if (c.auth) {
    const dono = carreira.getString('user_id')
    const papel = String(c.auth.get('role') || '').toUpperCase()
    if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
      throw new ForbiddenError('Acesso não autorizado a esta carreira.')
    }
  }

  const ano = seasonQuery > 0 ? seasonQuery : Math.floor(Number(carreira.get('current_year') || 0))

  const contratos = (() => {
    try {
      return $app.findRecordsByFilter(
        'power_unit_supply_contracts',
        'career_id = {:c} && season_year = {:y}',
        '',
        200,
        0,
        { c: careerId, y: ano },
      )
    } catch (_) {
      return []
    }
  })()

  const specs = (() => {
    try {
      return $app.findRecordsByFilter('power_unit_specifications', 'career_id = {:c}', '', 500, 0, {
        c: careerId,
      })
    } catch (_) {
      return []
    }
  })()

  const porId = {}
  for (let i = 0; i < specs.length; i++) {
    const s = specs[i]
    porId[s.id] = {
      power: Number(s.get('power') || 0),
      reliability: Number(s.get('reliability') || 0),
      version_number: Number(s.get('version_number') || 0),
      version_label: s.getString('version_label') || '',
      manufacturer_key: s.getString('manufacturer_key') || '',
      season_year: Number(s.get('season_year') || 0),
    }
  }

  const byTeam = {}
  const inconsistencias = []
  for (let i = 0; i < contratos.length; i++) {
    const ct = contratos[i]
    const tid = ct.getString('team_id')
    const sid = ct.getString('specification_id')
    const s = porId[sid]
    if (!s) {
      inconsistencias.push({
        kind: 'ESPECIFICACAO_AUSENTE',
        team_id: tid,
        specification_id: sid,
      })
      continue
    }
    if (byTeam[tid]) {
      inconsistencias.push({ kind: 'CONTRATO_DUPLICADO', team_id: tid })
      continue
    }
    byTeam[tid] = {
      power: s.power,
      reliability: s.reliability,
      version: s.version_label,
      version_number: s.version_number,
      manufacturer_key: s.manufacturer_key,
      specification_id: sid,
      supply_type: ct.getString('supply_type') || 'CUSTOMER',
    }
  }

  return c.json(200, {
    ok: true,
    disabled: false,
    career_id: careerId,
    season_year: ano,
    by_team: byTeam,
    inconsistencies: inconsistencias,
    composition:
      'potência e confiabilidade lidas da ESPECIFICAÇÃO contratada, nunca calculadas aqui',
  })
})
