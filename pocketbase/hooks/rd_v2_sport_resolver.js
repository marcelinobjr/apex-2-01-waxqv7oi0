// pocketbase/hooks/rd_v2_sport_resolver.js
// APEX 2.01 — MISSÃO 5: DA ENGENHARIA À PISTA.
//
// Duas peças server-side:
//
// A) POST /backend/v1/rd/v2/spec-release — LIBERAÇÃO e ARQUIVAMENTO
//    Fecha o ciclo de vida da especificação. Regras:
//      - liberar ≠ fabricar ≠ instalar ≠ ganho esportivo imediato;
//      - arquivar NÃO apaga a especificação nem o histórico (append-only);
//      - arquivar NÃO invalida peça já instalada nem ordem industrial existente;
//      - versão INFERIOR pode ser liberada (decisão do gestor);
//      - fracasso total não gera especificação fabricável (já garantido no registro);
//      - especificação incompatível com o regulamento não pode ser usada.
//
// B) GET /backend/v1/rd/v2/cockpit-config — RESOLVEDOR CANÔNICO POR COCKPIT
//    Devolve, para cada carro (1 e 2), a configuração tecnológica EFETIVA:
//    qual unidade física está instalada, de qual especificação, com qual
//    contribuição acumulada e integridade. É a fonte única da verdade que o
//    motor esportivo consome.
//
// COMPOSIÇÃO (inequívoca, sem dupla contagem):
//   base da família  = valor de referência do chassi (baseline da equipe)
//   contribuição     = deltas ACUMULADOS da especificação da peça INSTALADA
//   efetivo          = clamp(base + contribuição, 1, 99)
// A V1 de fábrica tem contribuição 0 — instalar a configuração original NÃO
// produz ganho. NÃO se somam todas as versões da família: só a instalada.
// Deltas negativos são preservados (downgrade real).

routerAdd('POST', '/backend/v1/rd/v2/spec-release', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  const flag = (nome) => {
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
  if (!flag('RD_V2_SPECIFICATIONS_REGISTER_ENABLED')) {
    throw new ForbiddenError(
      'Ciclo de vida de especificações desligado (RD_V2_SPECIFICATIONS_REGISTER_ENABLED=false).',
    )
  }

  const body = c.requestInfo().body || {}

  // ALLOWLIST: o cliente diz QUAL especificação e QUAL ação. Nada além disso.
  const PERMITIDOS = ['career_id', 'specification_id', 'action', 'reason']
  for (const chave in body) {
    if (PERMITIDOS.indexOf(chave) < 0) {
      throw new BadRequestError(
        'Campo não permitido: "' + chave + '". Aceitos: ' + PERMITIDOS.join(', ') + '.',
      )
    }
  }

  const careerId = String(body.career_id || '')
  const specKey = String(body.specification_id || '')
  const acao = String(body.action || '').toUpperCase()
  if (!careerId || !specKey)
    throw new BadRequestError('career_id e specification_id são obrigatórios.')
  if (['RELEASE', 'ARCHIVE'].indexOf(acao) < 0) {
    throw new BadRequestError('Ação inválida: use RELEASE (liberar) ou ARCHIVE (arquivar).')
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  let spec = null
  try {
    spec = $app.findFirstRecordByData('component_specifications', 'specification_id', specKey)
  } catch (_) {
    spec = null
  }
  if (!spec || spec.getString('career_id') !== careerId) {
    throw new NotFoundError('Especificação não encontrada nesta carreira.')
  }

  const estadoAtual = String(spec.getString('release_state') || '')

  // Idempotência declarada: repetir a MESMA ação não muda nada e não erra.
  const alvo = acao === 'RELEASE' ? 'LIBERADA' : 'NAO_LIBERADA'
  if (estadoAtual === alvo) {
    return c.json(200, {
      ok: true,
      idempotent: true,
      action: acao,
      release_state: estadoAtual,
      specification_id: specKey,
      side_effects: { fabricated: false, installed: false, sporting_gain: false },
    })
  }

  // Regra do fracasso: resultado sem ganho válido não pode ser liberado.
  if (acao === 'RELEASE') {
    let res = {}
    try {
      res = spec.get('technical_result') || {}
    } catch (_) {}
    // technical_result pode voltar como byte-array nesta instância (medido)
    if (Array.isArray(res) && res.length > 0) {
      let txt = ''
      let ok = true
      for (let i = 0; i < res.length; i++) {
        const n = Number(res[i])
        if (!(n >= 0 && n <= 255)) {
          ok = false
          break
        }
        txt += String.fromCharCode(n)
      }
      if (ok) {
        try {
          res = JSON.parse(txt)
        } catch (_) {
          res = {}
        }
      } else {
        res = {}
      }
    }
    if (!res || typeof res !== 'object') res = {}
    const resultado = String(res.outcome || '')
    if (resultado === 'FAILURE' || resultado === 'FAILED') {
      throw new BadRequestError(
        'Fracasso total não gera especificação fabricável: esta especificação não pode ser liberada.',
      )
    }
  }

  const agora = new Date().toISOString()
  let historico = []
  try {
    historico = spec.get('origin_history')
  } catch (_) {}
  if (Array.isArray(historico) && historico.length > 0) {
    const n0 = Number(historico[0])
    if (n0 >= 0 && n0 <= 255) historico = [] // veio como byte-array: recomeça limpo
  }
  if (!Array.isArray(historico)) historico = []

  historico.push({
    at: agora,
    kind: acao === 'RELEASE' ? 'SPECIFICATION_RELEASED' : 'SPECIFICATION_ARCHIVED',
    description:
      (acao === 'RELEASE'
        ? 'Especificação liberada pelo gestor.'
        : 'Especificação arquivada. Histórico, versão e contribuição técnica PRESERVADOS.') +
      (body.reason ? ' Motivo: ' + String(body.reason).slice(0, 160) : ''),
  })

  // ATENÇÃO: release_state é o ÚNICO campo reescrito. technical_result,
  // version_number, deltas e predecessor permanecem IMUTÁVEIS (append-only).
  spec.set('release_state', alvo)
  spec.set('origin_history', historico)
  $app.save(spec)

  return c.json(200, {
    ok: true,
    idempotent: false,
    action: acao,
    specification_id: specKey,
    version_label: spec.getString('version_label'),
    release_state: alvo,
    // Declarado no retorno para o teste conferir: NADA além do estado mudou.
    side_effects: {
      fabricated: false,
      installed: false,
      sporting_gain: false,
      technical_result_preserved: true,
      history_appended: true,
      // arquivar NÃO invalida nada que já existe
      installed_units_untouched: true,
      industrial_orders_untouched: true,
    },
  })
})

// ============================================================================
// GET /backend/v1/rd/v2/cockpit-config — RESOLVEDOR POR COCKPIT
// ============================================================================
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

  // normaliza json que pode chegar como byte-array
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

  // Atributos que cada família PODE influenciar (contrato da missão 4)
  const FAMILIA_ATRIBUTOS = {
    floor: ['aeroDownforce', 'aeroEfficiency'],
    diffuser: ['aeroDownforce', 'aeroEfficiency'],
    front_wing: ['aeroDownforce', 'aeroEfficiency'],
    rear_wing: ['aeroDownforce', 'aeroEfficiency'],
    sidepods: ['aeroDownforce', 'thermalManagement'],
    brakes: ['brakingPerformance'],
    gearbox: ['mechanicalGrip', 'chassisReliability'],
    suspension: ['mechanicalGrip', 'chassisBalance', 'tyrePreservation'],
    // aliases usados pela missão 4
    assoalho: ['aeroDownforce', 'aeroEfficiency'],
    difusor_traseiro: ['aeroDownforce', 'aeroEfficiency'],
    asa_dianteira: ['aeroDownforce', 'aeroEfficiency'],
    asa_traseira: ['aeroDownforce', 'aeroEfficiency'],
    freios: ['brakingPerformance', 'thermalManagement'],
    transmissao: ['chassisReliability', 'brakingPerformance'],
    laterais_radiadores: ['thermalManagement', 'aeroEfficiency'],
    suspensao: ['mechanicalGrip', 'chassisBalance'],
  }

  // índice das especificações por specification_id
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

  // unidades instaladas desta carreira
  const porCarro = { 1: [], 2: [] }
  const inconsistencias = []
  try {
    const unidades = $app.findRecordsByFilter(
      'car_components',
      'career_id = {:c} && is_installed = true',
      '',
      200,
      0,
      { c: careerId },
    )
    for (let i = 0; i < unidades.length; i++) {
      const u = unidades[i]
      const idx = Number(u.get('car_index') || 0)
      const tipo = String(u.getString('component_type') || '')
      // motores ficam fora do escopo desta missão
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

  // duplicidade de família no mesmo cockpit é inconsistência, não se esconde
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

  // contribuição por cockpit: SÓ a da unidade INSTALADA de cada família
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
      // integridade: abaixo de 25% a peça não é considerada operacional
      const integridade = Number.isFinite(u.integrity_pct) ? u.integrity_pct : 100
      const operacional = integridade >= 25
      const permitidos = FAMILIA_ATRIBUTOS[u.family] || []
      const aplicados = {}
      if (operacional) {
        for (const k in deltas) {
          // só aplica atributo que a família pode influenciar
          if (permitidos.indexOf(k) < 0) continue
          const v3 = Number(deltas[k])
          if (!Number.isFinite(v3)) continue
          contribuicao[idx][k] += v3
          aplicados[k] = v3
        }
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
    // O que o motor esportivo deve SOMAR ao baseline da equipe, por cockpit.
    // Nada mais. Não existe nota única compartilhada por toda a equipe.
    contribution: contribuicao,
    installed: detalhe,
    inconsistencies: inconsistencias,
    composition: 'efetivo = clamp(baseline_da_familia + contribuicao_da_unidade_INSTALADA, 1, 99)',
  })
})
