// pocketbase/hooks/rd_annual_gp_processor.js
// APEX 2.01 — RD-UI: PROCESSADOR DO PROGRAMA ANUAL POR GP OFICIAL.
//
// POST /backend/v1/rd/v2/annual/process-gp
//   Avança UM GP oficial no programa anual ativo da carreira:
//     consumo proporcional → progresso → relatório parcial → congelamento.
//
// REGRAS (todas server-side):
//   - só processa GP OFICIAL: o evento precisa existir, ter official_closed_at
//     preenchido e NÃO ser sprint. Sprint não avança pesquisa.
//   - cada evento avança UMA única vez: a marca em rd_annual_gp_marks tem
//     processing_key única (índice UNIQUE), então reprocessar não duplica.
//   - consumo = authorized_investment / duration_gps, uma parcela por GP.
//   - ao completar duration_gps: consome o resto exato, zera a reserva e
//     CONGELA (state=FROZEN, frozen_at). Não promove nada ao carro atual.
//   - o resultado do conceito é resolvido UMA vez, no congelamento, com a seed
//     persistida — nunca antes, e nunca de novo.
//
// GATE: RD_V2_ANNUAL_ENABLED.
// JSVM: helpers dentro do callback.

routerAdd('POST', '/backend/v1/rd/v2/annual/process-gp', (c) => {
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
  if (!flag('RD_V2_ANNUAL_ENABLED')) {
    throw new ForbiddenError(
      'O programa anual ainda não está ativo (RD_V2_ANNUAL_ENABLED=false). Nada foi processado.',
    )
  }

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const eventId = String(body.event_id || '')
  if (!careerId || !eventId) throw new BadRequestError('career_id e event_id são obrigatórios.')

  let carreira = null
  try {
    carreira = $app.findRecordById('careers', careerId)
  } catch (_) {
    throw new NotFoundError('Carreira não encontrada.')
  }
  const dono = carreira.getString('user_id')
  const papel = String(auth.get('role') || '').toUpperCase()
  if (dono !== auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // ---------------- o evento é um GP oficial já encerrado? ----------------
  let evento = null
  try {
    evento = $app.findRecordById('season_events', eventId)
  } catch (_) {
    throw new NotFoundError('Evento não encontrado.')
  }
  if (evento.getString('career_id') !== careerId) {
    throw new BadRequestError('O evento não pertence a esta carreira.')
  }
  let formato = ''
  try {
    formato = String(evento.getString('weekend_format') || '').toUpperCase()
  } catch (_) {}
  if (formato === 'SPRINT') {
    throw new BadRequestError('Sprint não avança a pesquisa do programa anual.')
  }
  let fechado = ''
  try {
    fechado = String(evento.getString('official_closed_at') || '')
  } catch (_) {}
  if (!fechado) {
    throw new BadRequestError('O GP ainda não foi oficialmente encerrado. Nada foi processado.')
  }

  const rodada = Number(evento.get('round') || 0)

  // ---------------- nível efetivo das instalações (para o risco de conceito) ----------------
  let fsNivelEfetivo = 1
  try {
    const facs = $app.findRecordsByFilter('facilities_state', 'career_id = {:c}', '', 100, 0, {
      c: careerId,
    })
    let soma = 0
    let qtd = 0
    for (let i = 0; i < facs.length; i++) {
      const lv = Number(facs[i].get('level') || 0)
      if (Number.isFinite(lv) && lv > 0) {
        soma += Math.min(5, Math.max(1, lv))
        qtd++
      }
    }
    if (qtd > 0) fsNivelEfetivo = soma / qtd
  } catch (_) {}

  // ---------------- programa ativo ----------------
  let resultado = null
  $app.runInTransaction(function (txApp) {
    const projs = txApp.findRecordsByFilter(
      'rd_annual_projects',
      'career_id = {:c} && (state = "OPEN" || state = "RUNNING")',
      '-created',
      1,
      0,
      { c: careerId },
    )
    if (projs.length === 0) {
      throw new BadRequestError('Não há programa anual ativo nesta carreira.')
    }
    const proj = projs[0]

    // idempotência: a chave é única por programa + evento
    const chave = 'RDAGP_' + proj.id + '_' + eventId
    const jaFeito = txApp.findRecordsByFilter(
      'rd_annual_gp_marks',
      'processing_key = {:k}',
      '',
      1,
      0,
      { k: chave },
    )
    if (jaFeito.length > 0) {
      resultado = { ok: true, idempotent: true, state: proj.getString('state') }
      return
    }

    const prazo = Number(proj.get('duration_gps') || 0)
    const processadosAntes = Number(proj.get('gps_processed') || 0)
    if (prazo > 0 && processadosAntes >= prazo) {
      // já concluiu a pesquisa; só falta congelar (feito abaixo)
      resultado = { ok: true, already_complete: true }
      return
    }

    const autorizado = Number(proj.get('authorized_investment') || 0)
    const consumidoAntes = Number(proj.get('consumed_investment') || 0)
    const parcelas = prazo > 0 ? prazo : 1
    // última parcela consome o resto exato — nunca sobra nem falta centavo
    const parcela =
      processadosAntes + 1 >= parcelas
        ? Math.max(0, autorizado - consumidoAntes)
        : Math.round((autorizado / parcelas) * 100) / 100
    const consumidoDepois = Math.min(autorizado, consumidoAntes + parcela)
    const processadosDepois = processadosAntes + 1

    // (a) marca de processamento (proteção contra reprocessar)
    const mc = txApp.findCollectionByNameOrId('rd_annual_gp_marks')
    const marca = new Record(mc)
    marca.set('career_id', careerId)
    marca.set('user_id', dono)
    marca.set('annual_project_id', proj.id)
    marca.set('event_id', eventId)
    marca.set(
      'season_year',
      Number(evento.get('season_year') || 0) || Number(carreira.get('current_year') || 0),
    )
    marca.set('round', rodada)
    marca.set('processing_key', chave)
    marca.set('installment', parcela)
    marca.set('gps_after', processadosDepois)
    marca.set('processed_at', new Date().toISOString())
    txApp.save(marca)

    // (b) consumo financeiro: a reserva vira gasto efetivo
    if (parcela > 0) {
      const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      if (sts.length > 0) {
        const st = sts[0]
        const caixa = Number(st.get('cash_balance') || 0)
        const resCash = Number(st.get('reserved_cash') || 0)
        const capSpent = Number(st.get('cost_cap_spent') || 0)
        const resCap = Number(st.get('reserved_cost_cap') || 0)
        st.set('cash_balance', caixa - parcela)
        st.set('reserved_cash', Math.max(0, resCash - parcela))
        st.set('cost_cap_spent', capSpent + parcela)
        st.set('reserved_cost_cap', Math.max(0, resCap - parcela))
        txApp.save(st)
      }
    }

    // (c) progresso e relatório parcial (determinístico pela seed)
    const progresso = prazo > 0 ? Math.min(100, Math.round((processadosDepois / prazo) * 100)) : 100
    proj.set('gps_processed', processadosDepois)
    proj.set('consumed_investment', consumidoDepois)
    proj.set('progress_pct', progresso)

    const seed = String(proj.getString('seed') || '')
    let relatorios = []
    try {
      relatorios = proj.get('technical_reports') || []
    } catch (_) {}
    // O campo é `json` e o PocketBase RECUSA valor vazio/null neste tipo
    // (medido: "Must be a valid json value"). Por isso o relatório é
    // construído ANTES do set e gravado sempre como array com conteúdo.
    // OBSERVAÇÃO MEDIDA: o registro gravado pela rota de contratação tem
    // technical_reports = null, e o PocketBase recusa salvar o registro
    // enquanto o campo estiver null. Por isso o array é sempre atribuído,
    // mesmo vazio, ANTES de qualquer outro set.
    // ARMADILHA JÁ MEDIDA nesta instância: campo `json` pode voltar como ARRAY
    // DE BYTES (ex.: [91,123,...]). Se for o caso, decodifica para o objeto
    // real ANTES de usar; empurrar um objeto dentro de um array de bytes gera
    // JSON inválido e a gravação falha com "Must be a valid json value".
    // PRIMEIRO SET: garante JSON válido no campo antes de qualquer outra coisa.
    // O registro pode ter vindo com null (gravado por versão anterior), e o
    // PocketBase recusa o save inteiro enquanto o campo for null.
    proj.set('technical_reports', relatorios)
    if (!Array.isArray(relatorios)) {
      relatorios = []
    } else if (relatorios.length > 0) {
      let pareceBytes = true
      for (let i = 0; i < relatorios.length; i++) {
        const n = Number(relatorios[i])
        if (!(n >= 0 && n <= 255)) {
          pareceBytes = false
          break
        }
      }
      if (pareceBytes) {
        let texto = ''
        for (let i = 0; i < relatorios.length; i++) {
          texto += String.fromCharCode(Number(relatorios[i]))
        }
        try {
          const decodificado = JSON.parse(texto)
          relatorios = Array.isArray(decodificado) ? decodificado : []
        } catch (_) {
          relatorios = []
        }
      }
    }
    let frases = [
      'Promissora',
      'Dentro das expectativas',
      'Requer validação',
      'Incertezas técnicas',
      'Risco elevado',
    ]
    let h2 = 2166136261
    const txt2 = seed + '::rel::' + processadosDepois
    for (let i = 0; i < txt2.length; i++) {
      h2 ^= txt2.charCodeAt(i)
      h2 = Math.imul(h2, 16777619) >>> 0
    }
    const idxFrase = (h2 >>> 0) % frases.length
    if (relatorios.length < 40) {
      relatorios.push({
        at: new Date().toISOString(),
        gp: rodada,
        text: frases[idxFrase],
        precision: 3,
      })
    }
    proj.set('technical_reports', relatorios)
    if (false) {
      const frases = [
        'Promissora',
        'Dentro das expectativas',
        'Requer validação',
        'Incertezas técnicas',
        'Risco elevado',
      ]
      // hash simples e determinístico da seed + GP
      let h = 2166136261
      const txt = seed + '::rel::' + processadosDepois
      for (let i = 0; i < txt.length; i++) {
        h ^= txt.charCodeAt(i)
        h = Math.imul(h, 16777619) >>> 0
      }
      const idx = (h >>> 0) % frases.length
      relatorios.push({
        at: new Date().toISOString(),
        gp: rodada,
        text: frases[idx],
        precision: 3,
      })
      proj.set('technical_reports', relatorios)
    }

    // (d) congelamento após a última parcela
    const concluiu = prazo === 0 || processadosDepois >= prazo
    if (concluiu) {
      // RESULTADO DO CONCEITO: resolvido UMA única vez, aqui, no congelamento,
      // com a seed persistida do projeto. Reproduz o motor M6-BAL v2:
      //   - ocorrência do erro: UM sorteio global pela probabilidade do nível
      //   - magnitude: triangular normal ou de erro, UM sorteio por atributo
      //   - oito atributos canônicos
      //   - eventos de conceito correlacionados
      //   - envelope nunca ultrapassado
      // Nada disto é exposto antes do congelamento.
      const filosofiaProj = String(proj.getString('philosophy') || '').toUpperCase()
      const ATRIB = [
        'aeroDownforce',
        'aeroEfficiency',
        'mechanicalGrip',
        'chassisBalance',
        'brakingPerformance',
        'tyrePreservation',
        'thermalManagement',
        'chassisReliability',
      ]
      const FILO = {
        CONTINUIDADE: { min: 0, mode: 0, max: 0, eMin: 0, eMode: 0, eMax: 0, risco: null },
        EVOLUCAO: {
          min: 0,
          mode: 1.5,
          max: 3,
          eMin: -1,
          eMode: -0.5,
          eMax: 0,
          risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
        },
        REFORMULACAO: {
          min: 0,
          mode: 3,
          max: 6,
          eMin: -4,
          eMode: -2,
          eMax: 0,
          risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
        },
        REVOLUCAO: {
          min: 0,
          mode: 7,
          max: 10,
          eMin: -8,
          eMode: -4,
          eMax: 0,
          risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
        },
      }
      const EVTS = [
        { id: 'INTEGRACAO_PU', areas: ['integracao_pu', 'gestao_termica', 'confiabilidade'] },
        { id: 'PLATAFORMA_AERO', areas: ['aerodinamica', 'gestao_termica'] },
        { id: 'CINEMATICA', areas: ['chassi_suspensao', 'transmissao_freios', 'pneus'] },
        { id: 'ESTRUTURA', areas: ['confiabilidade', 'chassi_suspensao'] },
      ]
      const AREAS_ATR = {
        aerodinamica: ['aeroDownforce', 'aeroEfficiency'],
        chassi_suspensao: ['mechanicalGrip', 'chassisBalance'],
        transmissao_freios: ['brakingPerformance', 'chassisBalance'],
        pneus: ['tyrePreservation', 'mechanicalGrip'],
        integracao_pu: ['thermalManagement', 'chassisReliability'],
        gestao_termica: ['thermalManagement', 'aeroEfficiency'],
        confiabilidade: ['chassisReliability', 'mechanicalGrip'],
      }
      function h1(t) {
        let h = 2166136261
        const s2 = String(t)
        for (let i = 0; i < s2.length; i++) {
          h ^= s2.charCodeAt(i)
          h = Math.imul(h, 16777619) >>> 0
        }
        h ^= h >>> 13
        h = Math.imul(h, 0x5bd1e995) >>> 0
        h ^= h >>> 15
        return (h >>> 0) / 4294967296
      }
      function tri(u2, a, cmp, b) {
        if (b === a) return a
        const c2 = Math.min(b, Math.max(a, cmp))
        const Fc = (c2 - a) / (b - a)
        const x =
          u2 < Fc
            ? a + Math.sqrt(u2 * (b - a) * (c2 - a))
            : b - Math.sqrt((1 - u2) * (b - a) * (b - c2))
        return Math.min(b, Math.max(a, x))
      }
      if (FILO[filosofiaProj] && filosofiaProj !== 'CONTINUIDADE') {
        const F2 = FILO[filosofiaProj]
        const nivel2 = fsNivelEfetivo
        const n2 = Math.min(5, Math.max(1, nivel2))
        const b2 = Math.floor(n2)
        const a2 = Math.ceil(n2)
        const pE =
          b2 === a2 ? F2.risco[b2] : F2.risco[b2] * (1 - (n2 - b2)) + F2.risco[a2] * (n2 - b2)
        const erro2 = h1(seed + '::erro') < pE
        const evt = EVTS[Math.floor(h1(seed + '::evento') * EVTS.length) % EVTS.length]
        const ating = {}
        if (erro2) {
          for (let i = 0; i < evt.areas.length; i++) {
            const ats = AREAS_ATR[evt.areas[i]] || []
            for (let j = 0; j < ats.length; j++) ating[ats[j]] = true
          }
        }
        const deltas2 = {}
        for (let i = 0; i < ATRIB.length; i++) {
          const at = ATRIB[i]
          const afetado = erro2 && ating[at] === true
          const v2 = afetado
            ? tri(h1(seed + '::mag::' + at), F2.eMin, F2.eMode, F2.eMax)
            : tri(h1(seed + '::mag::' + at), F2.min, F2.mode, F2.max)
          deltas2[at] = Math.round(v2 * 100) / 100
        }
        proj.set('concept_result', {
          filosofia: filosofiaProj,
          erro_conceito: erro2,
          evento: erro2 ? evt.id : null,
          probabilidade: Math.round(pE * 10000) / 10000,
          atributos_afetados: erro2 ? Object.keys(ating).sort() : [],
          deltas: deltas2,
          config_version: 2,
        })
      } else {
        proj.set('concept_result', {
          filosofia: 'CONTINUIDADE',
          erro_conceito: false,
          evento: null,
          atributos_afetados: [],
          deltas: {},
          config_version: 2,
        })
      }

      // zera a reserva remanescente, se houver resíduo de arredondamento
      const restante = Math.max(0, autorizado - consumidoDepois)
      if (restante > 0) {
        const sts2 = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
          c: careerId,
        })
        if (sts2.length > 0) {
          const st2 = sts2[0]
          st2.set('reserved_cash', Math.max(0, Number(st2.get('reserved_cash') || 0) - restante))
          st2.set(
            'reserved_cost_cap',
            Math.max(0, Number(st2.get('reserved_cost_cap') || 0) - restante),
          )
          txApp.save(st2)
        }
        proj.set('consumed_investment', autorizado)
      }
      proj.set('state', 'FROZEN')
      proj.set('frozen_after_gp', rodada)
      proj.set('frozen_at', new Date().toISOString())
    }

    txApp.save(proj)

    resultado = {
      ok: true,
      idempotent: false,
      gp: rodada,
      installment: parcela,
      consumed_total: Number(proj.get('consumed_investment') || 0),
      authorized_total: autorizado,
      progress_pct: Number(proj.get('progress_pct') || 0),
      gps_processed: processadosDepois,
      duration_gps: prazo,
      state: proj.getString('state'),
      frozen: proj.getString('state') === 'FROZEN',
    }
  })

  return c.json(200, resultado || { ok: true })
})
