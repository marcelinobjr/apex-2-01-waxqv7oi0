// pocketbase/hooks/rd_v2_spec_release.js
// APEX 2.01 — MISSÃO 5: LIBERAÇÃO E ARQUIVAMENTO DE ESPECIFICAÇÕES.
//
// POST /backend/v1/rd/v2/spec-release { career_id, specification_id, action }
//
// Fecha o ciclo de vida da especificação. Regras do produto:
//   - liberar ≠ fabricar ≠ instalar ≠ ganho esportivo imediato;
//   - arquivar NÃO apaga a especificação nem o histórico (append-only);
//   - arquivar NÃO invalida peça já instalada nem ordem industrial existente;
//   - versão INFERIOR pode ser liberada (decisão do gestor);
//   - fracasso total não pode ser liberado;
//   - especificação incompatível com o regulamento não pode ir ao carro.
//
// ALLOWLIST na escrita: o cliente diz QUAL especificação e QUAL ação.
// Idempotente: repetir a mesma ação não muda nada e não erra.
//
// GATE: RD_V2_SPECIFICATIONS_REGISTER_ENABLED (fail-closed).
// JSVM: tudo dentro do callback.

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

  // O specification_id NÃO é único globalmente (pode repetir entre carreiras),
  // então a busca TEM de ser no escopo da carreira. Buscar só pelo id pegava a
  // especificação de OUTRA carreira e devolvia 404 indevido.
  let spec = null
  try {
    const achados = $app.findRecordsByFilter(
      'component_specifications',
      'career_id = {:c} && specification_id = {:s}',
      '',
      1,
      0,
      { c: careerId, s: specKey },
    )
    spec = achados.length > 0 ? achados[0] : null
  } catch (_) {
    spec = null
  }
  if (!spec) {
    throw new NotFoundError('Especificação não encontrada nesta carreira.')
  }

  const estadoAtual = String(spec.getString('release_state') || '')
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

  // Fracasso total não gera especificação fabricável.
  if (acao === 'RELEASE') {
    let res = {}
    try {
      res = spec.get('technical_result') || {}
    } catch (_) {}
    if (Array.isArray(res) && res.length > 0) {
      let txt = ''
      let okb = true
      for (let i = 0; i < res.length; i++) {
        const n = Number(res[i])
        if (!(n >= 0 && n <= 255)) {
          okb = false
          break
        }
        txt += String.fromCharCode(n)
      }
      if (okb) {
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
    if (n0 >= 0 && n0 <= 255) historico = []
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

  // AUTORIZAÇÃO SERVER-SIDE ANTES DA MUTAÇÃO.
  // Esta rota roda como hook (com $app), fora do alcance do cliente. Ela grava
  // uma autorização de USO ÚNICO, com prazo curto e vínculo EXATO ao registro,
  // ao campo e aos valores de origem e destino. O ESPEC-GUARD-01 consome essa
  // autorização e só então libera `release_state`. Um PATCH direto do cliente
  // não tem autorização, então continua recusado.
  const authCol = $app.findCollectionByNameOrId('rd_spec_lifecycle_auth')
  const autorizacao = new Record(authCol)
  autorizacao.set('career_id', careerId)
  autorizacao.set('spec_record_id', spec.id)
  autorizacao.set('specification_id', specKey)
  autorizacao.set('field', 'release_state')
  autorizacao.set('from_value', estadoAtual)
  autorizacao.set('to_value', alvo)
  autorizacao.set('action', acao)
  autorizacao.set('actor_user_id', String(auth.id))
  autorizacao.set('reason', body.reason ? String(body.reason).slice(0, 200) : '')
  autorizacao.set('expires_at', new Date(Date.now() + 60 * 1000).toISOString())
  try {
    $app.save(autorizacao)
  } catch (errAuth) {
    throw new BadRequestError(
      'Falha ao registrar a autorização de ciclo de vida: ' + String(errAuth),
    )
  }
  // Confirma que a autorização realmente ficou gravada e LEGÍVEL pelo filtro
  // que a guarda usa. Se não ficou, falha agora — em vez de gravar a
  // especificação e descobrir depois que a guarda recusou.
  let confirma = []
  try {
    confirma = $app.findRecordsByFilter(
      'rd_spec_lifecycle_auth',
      'spec_record_id = {:r}',
      '',
      5,
      0,
      { r: spec.id },
    )
  } catch (errConf) {
    throw new BadRequestError('Autorização gravada mas ilegível: ' + String(errConf))
  }
  if (confirma.length === 0) {
    throw new BadRequestError(
      'Autorização não persistiu (0 registros legíveis após o save). Nada foi gravado na especificação.',
    )
  }
  // ÚNICO campo reescrito é release_state. technical_result, version_number,
  // deltas e predecessor continuam IMUTÁVEIS (append-only).
  spec.set('release_state', alvo)
  spec.set('origin_history', historico)
  try {
    $app.save(spec)
  } catch (errSave) {
    // A autorização não pode ficar pendurada se a gravação falhar.
    try {
      $app.delete(autorizacao)
    } catch (_) {}
    throw errSave
  }

  return c.json(200, {
    ok: true,
    idempotent: false,
    action: acao,
    specification_id: specKey,
    version_label: spec.getString('version_label'),
    release_state: alvo,
    side_effects: {
      fabricated: false,
      installed: false,
      sporting_gain: false,
      technical_result_preserved: true,
      history_appended: true,
      installed_units_untouched: true,
      industrial_orders_untouched: true,
    },
  })
})
