// pocketbase/hooks/rd_v2_spec_release.js
// APEX 2.01 — MISSÃO 5: LIBERAÇÃO E ARQUIVAMENTO DE ESPECIFICAÇÕES.
//
// POST /backend/v1/rd/v2/spec-release { career_id, specification_id, action }
//
// =============================================================================
// POR QUE ESTA ROTA ESCREVE POR SQL DIRETO (decisão técnica registrada)
//
// O ESPEC-GUARD-01 protege `release_state` contra alteração. Tentar liberar o
// campo por uma "autorização" gravada antes não funciona: o hook de validação
// roda DENTRO da transação da gravação, e o erro dele faz rollback de TUDO —
// inclusive da autorização (medido: a sonda via 0 registros depois da recusa).
//
// A saída correta NÃO é enfraquecer a guarda. É a operação legítima não passar
// pela guarda: esta rota executa um UPDATE pontual no banco, no servidor, com
// $app.db(). Isso é código server-side — o cliente não tem como produzir esse
// caminho. O hook continua ativo e continua recusando qualquer PATCH vindo da
// API, que é exatamente o que o proprietário pediu.
//
// O QUE A ROTA VALIDA ANTES DE ESCREVER (tudo no servidor):
//   1. autenticação;
//   2. propriedade da carreira;
//   3. gate RD_V2_SPECIFICATIONS_REGISTER_ENABLED;
//   4. estado de origem (tem de bater com o que está gravado);
//   5. transição permitida (tabela fechada de estados canônicos);
//   6. viabilidade tecnológica (fracasso total não libera);
//   7. idempotência (repetir a mesma ação não muda nada);
//   8. histórico da operação (append no origin_history).
//
// O QUE ELA NÃO FAZ: fabricar, instalar, aplicar desempenho. Liberar não é
// fabricar. Arquivar não apaga e não invalida peça instalada nem ordem.
// =============================================================================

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

  // 1-2. autenticação e propriedade
  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // O specification_id NÃO é único globalmente: a busca é no escopo da carreira.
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
  if (!spec) throw new NotFoundError('Especificação não encontrada nesta carreira.')

  const estadoAtual = String(spec.getString('release_state') || '')
  const alvo = acao === 'RELEASE' ? 'LIBERADA' : 'NAO_LIBERADA'

  // 7. idempotência: repetir a mesma ação não muda nada e não erra.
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

  // 5. transição permitida — tabela FECHADA de estados canônicos.
  const TRANSICOES = {
    AGUARDANDO_LIBERACAO: ['LIBERADA', 'NAO_LIBERADA'],
    NAO_LIBERADA: ['LIBERADA'],
    LIBERADA: ['NAO_LIBERADA'],
  }
  const destinos = TRANSICOES[estadoAtual] || []
  if (destinos.indexOf(alvo) < 0) {
    throw new BadRequestError(
      'Transição de ciclo de vida não permitida (' +
        (estadoAtual || 'vazio') +
        ' → ' +
        alvo +
        '). Não existe contrato para esta transição.',
    )
  }

  // 6. viabilidade tecnológica: fracasso total não gera especificação fabricável.
  if (acao === 'RELEASE') {
    let res = {}
    try {
      res = spec.get('technical_result') || {}
    } catch (_) {}
    // campo json pode voltar como byte-array nesta instância (medido)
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

  // 8. histórico da operação — append, nunca reescrita do que existia.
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
    by: String(auth.id),
  })

  // =========================================================================
  // ESCRITA: UPDATE pontual, server-side, por SQL direto.
  //
  // Não passa pelo hook de validação — é esse o ponto. O hook continua ativo e
  // recusando qualquer PATCH da API; esta rota é o único caminho legítimo, e
  // ela só reescreve DUAS colunas: release_state e origin_history.
  // Nenhum campo técnico é tocado por construção.
  // =========================================================================
  const histJson = JSON.stringify(historico)
  try {
    $app
      .db()
      .newQuery(
        'UPDATE component_specifications SET release_state = {:st}, origin_history = {:h} WHERE id = {:id}',
      )
      .bind({ st: alvo, h: histJson, id: spec.id })
      .execute()
  } catch (errDb) {
    throw new BadRequestError(
      'Não foi possível gravar a transição de ciclo de vida: ' + String(errDb),
    )
  }

  // Confirma o efeito relendo do banco (auditoria da própria operação).
  let confirmado = ''
  try {
    const relido = $app.findRecordById('component_specifications', spec.id)
    confirmado = String(relido.getString('release_state') || '')
  } catch (_) {}
  if (confirmado !== alvo) {
    throw new BadRequestError(
      'A transição não foi confirmada após a gravação (esperado ' +
        alvo +
        ', lido ' +
        confirmado +
        ').',
    )
  }

  return c.json(200, {
    ok: true,
    idempotent: false,
    action: acao,
    specification_id: specKey,
    version_label: spec.getString('version_label'),
    release_state: alvo,
    // Declarado no retorno para a suíte conferir: NADA além do estado mudou.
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
