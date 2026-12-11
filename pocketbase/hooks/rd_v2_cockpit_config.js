// pocketbase/hooks/rd_v2_cockpit_config.js
// APEX 2.01 — MISSÃO 5: RESOLVEDOR CANÔNICO POR COCKPIT.
//
// GET /backend/v1/rd/v2/cockpit-config?career_id=...
//
// Devolve, para cada carro (1 e 2), a configuração tecnológica EFETIVA:
// qual unidade física está INSTALADA, de qual especificação, com qual
// contribuição e integridade. É a fonte única que o motor esportivo consome.
//
// COMPOSIÇÃO (inequívoca, sem dupla contagem):
//   base da família = referência do chassi (baseline da equipe)
//   contribuição    = deltas da especificação da peça INSTALADA
//   efetivo         = clamp(base + contribuição, 1, 99)
//
// A V1 de fábrica contribui 0: instalar a configuração original NÃO dá ganho.
// NÃO se somam todas as versões da família — só a instalada.
// Deltas negativos são preservados (downgrade real).
// Peça só no estoque ou especificação sem unidade NÃO aparece aqui.
// Integridade abaixo de 25% não contribui.
//
// O retorno NÃO depende de piloto: a configuração pertence ao MONOPOSTO.

routerAdd('GET', '/backend/v1/rd/v2/cockpit-config', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const careerId = String(c.request.url.query().get('career_id') || '')
  if (!careerId) throw new BadRequestError('career_id é obrigatório.')

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  const teamId = carreira.getString('managed_team_id') || ''
  const ano = Math.floor(Number(carreira.get('current_year') || 0))

  const decod = (v) => {
    if (v === null || v === undefined) return null
    if (!Array.isArray(v)) return typeof v === 'object' ? v : null
    if (v.length === 0) return null
    let txt = ''
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return null
      txt += String.fromCharCode(n)
    }
    try {
      return JSON.parse(txt)
    } catch (_) {
      return null
    }
  }

  const ATRIBUTOS = [
    'aeroDownforce',
    'aeroEfficiency',
    'mechanicalGrip',
    'chassisBalance',
    'brakingPerformance',
    'tyrePreservation',
    'thermalManagement',
    'chassisReliability',
  ]

  // Atributos que cada família PODE influenciar.
  const FAMILIA_ATRIBUTOS = {
    floor: ['aeroDownforce', 'aeroEfficiency'],
    diffuser: ['aeroDownforce', 'aeroEfficiency'],
    front_wing: ['aeroDownforce', 'aeroEfficiency'],
    rear_wing: ['aeroDownforce', 'aeroEfficiency'],
    sidepods: ['aeroDownforce', 'thermalManagement'],
    brakes: ['brakingPerformance'],
    gearbox: ['mechanicalGrip', 'chassisReliability'],
    suspension: ['mechanicalGrip', 'chassisBalance', 'tyrePreservation'],
    assoalho: ['aeroDownforce', 'aeroEfficiency'],
    difusor_traseiro: ['aeroDownforce', 'aeroEfficiency'],
    asa_dianteira: ['aeroDownforce', 'aeroEfficiency'],
    asa_traseira: ['aeroDownforce', 'aeroEfficiency'],
    freios: ['brakingPerformance', 'thermalManagement'],
    transmissao: ['chassisReliability', 'brakingPerformance'],
    laterais_radiadores: ['thermalManagement', 'aeroEfficiency'],
    suspensao: ['mechanicalGrip', 'chassisBalance'],
  }

  // índice das especificações
  const specPorId = {}
  try {
    const specs = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c}',
      '',
      500,
      0,
      { c: careerId },
    )
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i]
      const tr = decod(s.get('technical_result')) || {}
      let deltas = tr.deltas || tr.attribute_deltas || {}
      if (!deltas || typeof deltas !== 'object') deltas = {}
      const limpo = {}
      let total = 0
      for (const k in deltas) {
        const v2 = Number(deltas[k])
        if (Number.isFinite(v2)) {
          limpo[k] = v2
          total += v2
        }
      }
      specPorId[s.getString('specification_id')] = {
        version_number: Number(s.get('version_number') || 0),
        version_label: s.getString('version_label'),
        family: s.getString('component_type'),
        release_state: s.getString('release_state'),
        deltas: limpo,
        accumulated: Math.round(total * 100) / 100,
      }
    }
  } catch (_) {}

  // unidades INSTALADAS
  const porCarro = { 1: [], 2: [] }
  const inconsistencias = []
  try {
    const todas = $app.findRecordsByFilter('car_components', 'career_id = {:c}', '', 500, 0, {
      c: careerId,
    })
    for (let i = 0; i < todas.length; i++) {
      const u = todas[i]
      // o filtro booleano do PocketBase não é confiável aqui: decide em JS
      const instalada = u.get('is_installed') === true || String(u.get('is_installed')) === 'true'
      if (!instalada) continue
      const idx = Number(u.get('car_index') || 0)
      const tipo = String(u.getString('component_type') || '')
      if (tipo === 'engine') continue
      if (idx !== 1 && idx !== 2) {
        inconsistencias.push({ kind: 'CAR_INDEX_INVALIDO', unit: u.id, car_index: idx })
        continue
      }
      porCarro[idx].push({
        unit_id: u.id,
        family: tipo,
        specification_id: u.getString('specification_id') || null,
        serial: u.getString('physical_serial') || null,
        integrity_pct:
          u.get('condition_pct') === undefined || u.get('condition_pct') === null
            ? 100
            : Number(u.get('condition_pct')),
        status: u.getString('status') || null,
      })
    }
  } catch (_) {}

  for (const idx of [1, 2]) {
    const vistos = {}
    for (const u of porCarro[idx]) {
      if (vistos[u.family]) {
        inconsistencias.push({
          kind: 'FAMILIA_DUPLICADA_NO_COCKPIT',
          car_index: idx,
          family: u.family,
          units: [vistos[u.family], u.unit_id],
        })
      } else {
        vistos[u.family] = u.unit_id
      }
    }
  }

  const contribuicao = { 1: {}, 2: {} }
  const detalhe = { 1: [], 2: [] }
  for (const idx of [1, 2]) {
    for (const a of ATRIBUTOS) contribuicao[idx][a] = 0
    for (const u of porCarro[idx]) {
      let deltas = {}
      let versao = null
      let estadoLib = null
      if (u.specification_id && specPorId[u.specification_id]) {
        const s = specPorId[u.specification_id]
        deltas = s.deltas
        versao = s.version_label
        estadoLib = s.release_state
      } else if (u.specification_id) {
        inconsistencias.push({
          kind: 'ESPECIFICACAO_AUSENTE',
          car_index: idx,
          unit: u.unit_id,
          specification_id: u.specification_id,
        })
      }
      const integridade = Number.isFinite(u.integrity_pct) ? u.integrity_pct : 100
      const operacional = integridade >= 25
      const permitidos = FAMILIA_ATRIBUTOS[u.family] || []
      // INTEG-GAP-01: uma unidade JÁ INSTALADA abaixo do limiar perde o BENEFÍCIO,
      // mas NÃO pode virar "V1" e melhorar o carro. Antes, ao cruzar 24%, uma peça
      // com delta NEGATIVO perdia a penalidade e o carro GANHAVA ritmo por ter
      // quebrado. Agora, abaixo do limiar o delta é limitado a no máximo 0: pode
      // PREJUDICAR, nunca beneficiar. A regra de INSTALAÇÃO (> 25) permanece
      // intacta e separada — esta é a regra de OPERAÇÃO da unidade instalada.
      const aplicados = {}
      for (const k in deltas) {
        if (permitidos.indexOf(k) < 0) continue
        const v3 = Number(deltas[k])
        if (!Number.isFinite(v3)) continue
        const aplicavel = operacional ? v3 : Math.min(0, v3)
        if (aplicavel === 0) continue
        contribuicao[idx][k] += aplicavel
        aplicados[k] = aplicavel
      }
      detalhe[idx].push({
        family: u.family,
        unit_id: u.unit_id,
        serial: u.serial,
        specification_id: u.specification_id,
        version: versao,
        release_state: estadoLib,
        integrity_pct: integridade,
        operational: operacional,
        applied: aplicados,
      })
    }
    for (const a of ATRIBUTOS) {
      contribuicao[idx][a] = Math.round(contribuicao[idx][a] * 100) / 100
    }
  }

  return c.json(200, {
    success: true,
    career_id: careerId,
    team_id: teamId,
    season_year: ano,
    attributes: ATRIBUTOS,
    contribution: contribuicao,
    installed: detalhe,
    inconsistencies: inconsistencias,
    composition: 'efetivo = clamp(baseline_da_familia + contribuicao_da_unidade_INSTALADA, 1, 99)',
  })
})
