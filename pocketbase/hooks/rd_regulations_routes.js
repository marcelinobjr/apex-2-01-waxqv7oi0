// pocketbase/hooks/rd_regulations_routes.js
// APEX 2.01 — M5: ROTAS do regulamento.
//
//   POST /backend/v1/rd/v2/regulations/current
//     Devolve o regulamento vigente e o alvo de uma temporada, para cada
//     escopo. Somente leitura e sem gate: conhecer a regra nunca é perigoso,
//     e a interface futura precisará disso. Nada é gravado.
//
//   POST /backend/v1/rd/v2/regulations/apply
//     Grava a APLICAÇÃO do regulamento para uma carreira/temporada/escopo
//     (append-only). Idempotente: se já existe aplicação daquela temporada,
//     devolve a existente e NÃO reescreve — a regra que vigorou é imutável.
//
//   POST /backend/v1/rd/v2/regulations/compliance
//     Avalia a compatibilidade de uma especificação contra um regulamento e
//     persiste o veredito. Nenhum desempenho entra no cálculo.
//
// GATE de escrita: RD_V2_CYCLES_ENABLED (desligada por padrão). Leitura livre.
//
// JSVM: cada callback em pool separado — as funções do núcleo são
// RECONSTRUÍDAS aqui, porque função de topo não cruza arquivos de hook
// (medido na M1C-D).

routerAdd('POST', '/backend/v1/rd/v2/regulations/current', (c) => {
  const body = c.requestInfo().body || {}
  const anoAtual = Math.floor(Number(body.season_year || 2026))
  const anoAlvo = Math.floor(Number(body.target_year || anoAtual + 1))

  // ---- tabelas (espelho de rd_regulations_core.js) ----
  const TEMPORADAS_POR_CICLO = 5
  const ANOS_DE_ANTECEDENCIA = 2
  const CICLO_BASE_ANO = 2026
  const AREAS_CHASSI = [
    'aerodinamica',
    'chassi_suspensao',
    'transmissao_freios',
    'gestao_termica',
    'confiabilidade',
  ]
  const AREAS_PU = ['integracao_pu', 'gestao_termica', 'confiabilidade']

  function indiceCiclo(ano) {
    const a = Math.floor(Number(ano))
    if (!Number.isFinite(a) || a < CICLO_BASE_ANO) return null
    return a - ((a - CICLO_BASE_ANO) % TEMPORADAS_POR_CICLO)
  }
  function regulamentoDe(ano, escopo) {
    const inicio = indiceCiclo(ano)
    if (inicio === null) return null
    const e = String(escopo).toUpperCase()
    const ehTransicao =
      inicio === Math.floor(Number(ano)) && Math.floor(Number(ano)) > CICLO_BASE_ANO
    return {
      escopo: e,
      codigo: 'R' + (inicio - 2000),
      ano: Math.floor(Number(ano)),
      natureza: ehTransicao ? 'GRANDE_MUDANCA' : 'ESTABILIDADE',
      areas_afetadas: e === 'PU' ? AREAS_PU : AREAS_CHASSI,
      inicio_vigencia: inicio,
      fim_vigencia: inicio + TEMPORADAS_POR_CICLO - 1,
      anuncio: inicio - ANOS_DE_ANTECEDENCIA,
      exige_conceito_novo: ehTransicao,
    }
  }
  function anunciado(anoAlvoReal, anoAtualReal, escopo) {
    const alvo = regulamentoDe(anoAlvoReal, escopo)
    if (!alvo) return false
    if (alvo.exige_conceito_novo) return anoAtualReal >= alvo.anuncio
    return true
  }

  const resultado = {}
  for (const escopo of ['CHASSI', 'PU']) {
    resultado[escopo] = {
      vigente: regulamentoDe(anoAtual, escopo),
      alvo: regulamentoDe(anoAlvo, escopo),
      anunciado: anunciado(anoAlvo, anoAtual, escopo),
    }
  }

  return c.json(200, { ok: true, ano_atual: anoAtual, ano_alvo: anoAlvo, escopos: resultado })
})

routerAdd('POST', '/backend/v1/rd/v2/regulations/apply', (c) => {
  const auth = c.auth
  if (!auth) throw new UnauthorizedError('Usuário não autenticado.')

  function flagLigada(nome) {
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
  if (!flagLigada('RD_V2_CYCLES_ENABLED')) {
    throw new ForbiddenError(
      'Ciclos regulamentares desligados (RD_V2_CYCLES_ENABLED=false). Nenhum registro foi criado.',
    )
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const ano = Math.floor(Number(body.season_year || 0))
  const escopo = String(body.scope || '').toUpperCase()
  if (!careerId || !ano || ['CHASSI', 'PU'].indexOf(escopo) < 0) {
    throw new BadRequestError('career_id, season_year e scope (CHASSI|PU) são obrigatórios.')
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  if (dono !== auth.id && String(auth.get('role') || '').toUpperCase() !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  const teamId = carreira.getString('managed_team_id') || ''

  // Idempotência: já aplicado nesta temporada/escopo → devolve o existente.
  const ja = $app.findRecordsByFilter(
    'rd_regulation_applications',
    'career_id = {:c} && team_id = {:t} && season_year = {:a} && scope = {:s}',
    '',
    1,
    0,
    { c: careerId, t: teamId, a: ano, s: escopo },
  )
  if (ja.length > 0) {
    return c.json(200, {
      ok: true,
      idempotent: true,
      application: {
        id: ja[0].id,
        regulation_code: ja[0].getString('regulation_code'),
        nature: ja[0].getString('nature'),
      },
    })
  }

  const TEMPORADAS_POR_CICLO = 5
  const CICLO_BASE_ANO = 2026
  const inicio = ano - ((ano - CICLO_BASE_ANO) % TEMPORADAS_POR_CICLO)
  const ehTransicao = inicio === ano && ano > CICLO_BASE_ANO

  const col = $app.findCollectionByNameOrId('rd_regulation_applications')
  const rec = new Record(col)
  rec.set('career_id', careerId)
  rec.set('user_id', dono)
  rec.set('team_id', teamId)
  rec.set('season_year', ano)
  rec.set('scope', escopo)
  rec.set('regulation_code', 'R' + (inicio - 2000))
  rec.set('nature', ehTransicao ? 'GRANDE_MUDANCA' : 'ESTABILIDADE')
  rec.set('valid_from', inicio)
  rec.set('valid_to', inicio + TEMPORADAS_POR_CICLO - 1)
  rec.set('announced_at', inicio - 2)
  rec.set(
    'affected_areas',
    escopo === 'PU'
      ? ['integracao_pu', 'gestao_termica', 'confiabilidade']
      : [
          'aerodinamica',
          'chassi_suspensao',
          'transmissao_freios',
          'gestao_termica',
          'confiabilidade',
        ],
  )
  rec.set('compatibility_requirements', { exige_conceito_novo: ehTransicao })
  rec.set('requires_new_concept', ehTransicao)
  rec.set('config_version', 1)
  $app.save(rec)

  return c.json(200, {
    ok: true,
    idempotent: false,
    application: {
      id: rec.id,
      regulation_code: rec.getString('regulation_code'),
      nature: rec.getString('nature'),
    },
  })
})
