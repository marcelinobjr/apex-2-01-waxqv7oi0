// pocketbase/hooks/component_specifications.js
// APEX 2.01 — guarda de integridade da coleção canônica de especificações.
//
// 1. Blindagem de atualização dos campos técnicos imutáveis.
// 2. Bloqueio de exclusão (histórico append-only), com exceção dupla de QA.
//
// =============================================================================
// EXCEÇÃO DE CICLO DE VIDA — AUTORIZADA PELO PROPRIETÁRIO (10/12/2026, §1)
//
// O ESPEC-GUARD-01 protegia `release_state` junto com os campos TÉCNICOS. Isso
// impedia a operação legítima de liberar/arquivar uma especificação.
//
// A decisão do proprietário foi precisa: liberar `release_state` SOMENTE por
// operação server-side de ciclo de vida — nunca por remoção da proteção, e
// nunca confiando em campo/flag/header arbitrário do cliente.
//
// COMO A EXCEÇÃO É PROVADA (o cliente não consegue forjar):
//   A rota `POST /backend/v1/rd/v2/spec-release` — que roda como hook, com
//   `$app` e portanto fora do alcance do cliente — grava ANTES da mutação um
//   registro em `rd_spec_lifecycle_auth` com:
//       spec_record_id, field='release_state', from_value, to_value, action,
//       actor_user_id, career_id, expires_at (60 s), consumed_at=null
//   e a coleção tem listRule/viewRule/createRule/updateRule/deleteRule = null,
//   então SÓ hook server-side toca nela. O cliente não cria autorização.
//
//   Esta guarda, ao ver `release_state` mudar, procura a autorização ABERTA
//   (consumed_at vazio, não expirada) que corresponda EXATAMENTE a:
//       registro + campo + valor de origem + valor de destino
//   Se achar, consome (grava consumed_at, uso único) e libera SÓ AQUELE campo.
//   Se não achar, recusa como antes.
//
//   Consequência: um PATCH direto do cliente em `release_state` continua
//   rejeitado, porque não existe autorização aberta para ele. E a autorização
//   é de uso único, então replay não duplica efeito.
//
// O QUE CONTINUA 100% IMUTÁVEL (nunca tem exceção):
//   technical_result, version_number, version_label, origin_project_id,
//   unit_fabrication_cost, specification_id, predecessor_specification_id,
//   target_attributes.
//   Esses campos NÃO têm caminho de autorização: mudar qualquer um segue
//   recusado mesmo que exista autorização aberta para release_state.
// =============================================================================
onRecordUpdate((e) => {
  // Campos que NUNCA podem mudar, sem exceção alguma.
  const IMUTAVEIS = [
    'technical_result',
    'version_number',
    'version_label',
    'origin_project_id',
    'unit_fabrication_cost',
    'specification_id',
    'predecessor_specification_id',
    'target_attributes',
  ]

  let releaseState = ''
  try {
    releaseState = String(e.record.getString('release_state') || '')
  } catch (_) {
    releaseState = ''
  }

  // ---- 1. campos técnicos: recusa incondicional ----
  for (const field of IMUTAVEIS) {
    let original = null
    let current = null
    try {
      original = e.record.original().get(field)
    } catch (_) {
      original = null
    }
    try {
      current = e.record.get(field)
    } catch (_) {
      current = null
    }
    const same = JSON.stringify(original ?? null) === JSON.stringify(current ?? null)
    if (!same) {
      throw new BadRequestError(
        'ESPEC-GUARD-01: campo protegido "' +
          field +
          '" é imutável' +
          (releaseState === 'LIBERADA'
            ? ' — especificação liberada preserva seu resultado técnico (evolução cria nova versão).'
            : '.'),
      )
    }
  }

  // ---- 2. release_state: só com autorização server-side aberta ----
  let originalRelease = null
  let currentRelease = null
  try {
    originalRelease = e.record.original().get('release_state')
  } catch (_) {
    originalRelease = null
  }
  try {
    currentRelease = e.record.get('release_state')
  } catch (_) {
    currentRelease = null
  }

  const mudouRelease =
    JSON.stringify(originalRelease ?? null) !== JSON.stringify(currentRelease ?? null)

  if (!mudouRelease) {
    e.next()
    return
  }

  const de = String(originalRelease ?? '')
  const para = String(currentRelease ?? '')

  // Estados canônicos efetivamente existentes na coleção.
  const TRANSICOES_PERMITIDAS = {
    AGUARDANDO_LIBERACAO: ['LIBERADA', 'NAO_LIBERADA'],
    NAO_LIBERADA: ['LIBERADA'],
    LIBERADA: ['NAO_LIBERADA'],
  }
  const destinos = TRANSICOES_PERMITIDAS[de] || []
  if (destinos.indexOf(para) < 0) {
    throw new BadRequestError(
      'ESPEC-GUARD-01: transição de ciclo de vida não permitida (' +
        (de || 'vazio') +
        ' → ' +
        (para || 'vazio') +
        '). Não existe contrato para esta transição.',
    )
  }

  // Procura autorização ABERTA e EXATA. Tudo isto roda no servidor.
  let autorizado = false
  let authId = ''
  let consumer = ''
  try {
    const agora = new Date().toISOString()
    // Filtra SÓ por registro e campo. A data vazia NÃO é comparável por filtro
    // (medido: `consumed_at = ''` não casa com DateField vazio), então a
    // condição de "ainda não consumida" é conferida em JS abaixo.
    // sort vazio de propósito: esta coleção não expõe `created` como campo
    // ordenável no filtro interno (medido: invalid sort field "created").
    const abertas = $app.findRecordsByFilter(
      'rd_spec_lifecycle_auth',
      'spec_record_id = {:r} && field = {:f}',
      '',
      20,
      0,
      { r: e.record.id, f: 'release_state' },
    )
    for (let i = 0; i < abertas.length; i++) {
      const a = abertas[i]
      // já consumida? (uso único)
      const consumida = String(a.getString('consumed_at') || '')
      if (consumida !== '') continue
      const exp = String(a.getString('expires_at') || '')
      if (!exp || exp < agora) continue
      const fromA = String(a.getString('from_value') || '')
      const toA = String(a.getString('to_value') || '')
      if (fromA !== de || toA !== para) continue
      // Vinculo de carreira: `career_id` é RELACAO na autorização e TEXTO na
      // especificação. Comparar String() dos dois lados pode divergir conforme
      // o runtime expanda ou não a relação, então normaliza pelo valor cru.
      let careerAuth = ''
      try {
        careerAuth = String(a.get('career_id') || '')
      } catch (_) {}
      let careerRec = ''
      try {
        careerRec = String(e.record.get('career_id') || '')
      } catch (_) {}
      // aceita também o caso em que a relação vem como objeto/array
      if (careerAuth.indexOf(careerRec) < 0 && careerRec.indexOf(careerAuth) < 0) continue
      autorizado = true
      authId = a.id
      consumer = String(a.getString('action') || '')
      break
    }
  } catch (err) {
    autorizado = false
    console.log('[ESPEC-GUARD-01] erro ao consultar autorização: ' + String(err))
  }

  if (!autorizado) {
    console.log(
      '[ESPEC-GUARD-01] recusa release_state ' +
        de +
        '→' +
        para +
        ' sem autorização server-side aberta (registro ' +
        e.record.id +
        ')',
    )
    throw new BadRequestError(
      'ESPEC-GUARD-01: "release_state" só muda pela operação server-side de ciclo de vida. ' +
        'Não existe autorização aberta e válida para esta transição.',
    )
  }

  // Consome a autorização ANTES de liberar: uso único, sem replay.
  try {
    const authRec = $app.findRecordById('rd_spec_lifecycle_auth', authId)
    if (String(authRec.getString('consumed_at') || '') !== '') {
      throw new BadRequestError('ESPEC-GUARD-01: autorização já consumida.')
    }
    authRec.set('consumed_at', new Date().toISOString())
    authRec.set('consumer_context', 'spec-release-consumed')
    $app.save(authRec)
  } catch (err2) {
    throw new BadRequestError(
      'ESPEC-GUARD-01: falha ao consumir a autorização — nada foi alterado.',
    )
  }

  e.next()
}, 'component_specifications')

// ============================================================
// Guarda de exclusão — histórico append-only, exceção dupla de QA
// ============================================================
onRecordDelete((e) => {
  // ---- condição 1: ambiente autorizado (fail-closed) ----
  let ambienteOk = false
  function ehLigado(nome) {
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
  ambienteOk = ehLigado('RD_QA_FIXTURE_CLEANUP')

  // ---- condição 2: marcador explícito de fixture no próprio registro ----
  // ARMADILHA MEDIDA: `origin_history` pode voltar como ARRAY DE BYTES.
  let marcadoComoFixture = false
  try {
    const bruto = e.record.get('origin_history')
    let texto = ''
    if (typeof bruto === 'string') {
      texto = bruto
    } else if (Object.prototype.toString.call(bruto) === '[object Array]') {
      let pareceBytes = bruto.length > 0
      for (let i = 0; i < bruto.length; i++) {
        const n = Number(bruto[i])
        if (!(n >= 0 && n <= 255)) {
          pareceBytes = false
          break
        }
      }
      if (pareceBytes) {
        let decodificado = ''
        for (let i = 0; i < bruto.length; i++) {
          decodificado += String.fromCharCode(Number(bruto[i]))
        }
        texto = decodificado
      } else {
        texto = JSON.stringify(bruto)
      }
    } else if (bruto === null || bruto === undefined) {
      texto = ''
    } else {
      texto = JSON.stringify(bruto)
    }
    if (texto.indexOf('QA_FIXTURE') >= 0) marcadoComoFixture = true
  } catch (_) {
    marcadoComoFixture = false
  }

  if (ambienteOk && marcadoComoFixture) {
    e.next()
    return
  }

  console.log(
    '[ESPEC-GUARD-02] recusa: ambienteOk=' +
      ambienteOk +
      ' marcadoComoFixture=' +
      marcadoComoFixture +
      ' espec=' +
      String(e.record.getString('specification_id') || ''),
  )

  throw new BadRequestError(
    'ESPEC-GUARD-02: especificações técnicas são histórico permanente e não podem ser excluídas. ' +
      '(Exceção de QA exige RD_QA_FIXTURE_CLEANUP=true E o marcador QA_FIXTURE no histórico de origem.)',
  )
}, 'component_specifications')
