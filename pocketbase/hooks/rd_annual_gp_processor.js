// pocketbase/hooks/rd_annual_gp_processor.js
// APEX 2.01 — RD-UI: processador por GP do programa anual.
//
// POST /backend/v1/rd/v2/annual/process-gp { career_id, event_id }
//
// REGRA DE TEMPO (definida pelo dono do produto):
//   GP 12      contratação (meia temporada)
//   GPs 13-18  desenvolvimento: uma parcela de US$ 1M por GP oficial
//   GP 18      PESQUISA CONCLUÍDA — progresso 100%, reserva zerada, capacidade
//              liberada. Estado RESEARCH_COMPLETE. NÃO é congelamento.
//   GPs 19-23  aguardando o fim da temporada; encerram normalmente, SEM consumo
//   GP 24      CONGELAMENTO DEFINITIVO — estado FROZEN, conceito resolvido
//
// CONCLUIR A PESQUISA NÃO É CONGELAR O ANO. O resultado tecnológico só é
// definitivo depois do último GP oficial, porque o resto da temporada ainda
// pode mudar o cenário competitivo.
//
// GATE: RD_V2_ANNUAL_ENABLED (fail-closed).
// Só registra consumo em GP oficial (sprint não avança).
// Idempotência por chave única em rd_annual_gp_marks.
//
// JSVM: helpers declarados DENTRO do callback.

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

  let evento = null
  try {
    evento = $app.findRecordById('season_events', eventId)
  } catch (_) {
    throw new NotFoundError('Evento não encontrado.')
  }
  if (String(evento.getString('career_id') || '') !== careerId) {
    throw new BadRequestError('O evento não pertence a esta carreira.')
  }

  // Só GP oficial encerrado avança. Sprint não conta.
  const formato = String(evento.getString('weekend_format') || '').toUpperCase()
  if (formato === 'SPRINT') {
    throw new BadRequestError('Sprint não avança a pesquisa do programa anual.')
  }
  const encerrado = String(evento.getString('official_closed_at') || '')
  if (!encerrado) {
    throw new BadRequestError('O GP ainda não foi oficialmente encerrado. Nada foi processado.')
  }

  const rodada = Number(evento.get('round') || 0)

  // nível efetivo das instalações (usado no risco de conceito)
  // RD-FACILITY-SOURCE-01 (27/12/2026): `facilities_state` é JSON dentro de
  // `career_state`, não coleção. Ler a coleção inexistente estourava no try, o
  // catch engolia e o risco de conceito do programa anual era calculado com
  // nível 1 — como se a equipe não tivesse instalação nenhuma.
  let fsNivelEfetivo = 1
  try {
    const stsFac = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
      c: careerId,
    })
    if (stsFac.length > 0) {
      // MEDIDO: `record.get('facilities_state')` devolve ARRAY DE BYTES neste
      // PocketBase; `getString()` é a via que entrega o JSON.
      const bruto = stsFac[0].getString('facilities_state')
      let mapa = {}
      if (bruto && bruto.trim() !== '') {
        const parsed = JSON.parse(bruto)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) mapa = parsed
      }
      let soma = 0
      let qtd = 0
      for (const chave in mapa) {
        const lv = Number(mapa[chave])
        if (Number.isFinite(lv) && lv > 0) {
          soma += Math.min(5, Math.max(1, lv))
          qtd++
        }
      }
      if (qtd > 0) fsNivelEfetivo = soma / qtd
    }
  } catch (_) {}

  let resultado = null
  $app.runInTransaction(function (txApp) {
    const projs = txApp.findRecordsByFilter(
      'rd_annual_projects',
      'career_id = {:c} && (state = "OPEN" || state = "RUNNING" || state = "RESEARCH_COMPLETE")',
      '-created',
      1,
      0,
      { c: careerId },
    )
    if (projs.length === 0) {
      throw new BadRequestError('Não há programa anual em andamento nesta carreira.')
    }
    const proj = projs[0]

    // idempotência: chave única por programa + evento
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
      resultado = {
        ok: true,
        idempotent: true,
        state: proj.getString('state'),
        gp: rodada,
        consumed_total: Number(proj.get('consumed_investment') || 0),
      }
      return
    }

    const prazo = Number(proj.get('duration_gps') || 0)
    const processadosAntes = Number(proj.get('gps_processed') || 0)
    const estadoAtual = String(proj.getString('state') || '')
    const autorizado = Number(proj.get('authorized_investment') || 0)
    const seed = String(proj.getString('seed') || '')

    // ------------------------------------------------------------------
    // Motor M6-BAL v2 — resolve o conceito UMA vez, no congelamento.
    // ------------------------------------------------------------------
    function resolverConceito() {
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
        const n2 = Math.min(5, Math.max(1, fsNivelEfetivo))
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
    }

    // Quantos GPs OFICIAIS ainda existem depois desta rodada
    function gpsOficiaisRestantes() {
      let restantes = 0
      try {
        const todos = txApp.findRecordsByFilter('season_events', 'season_id = {:s}', '', 500, 0, {
          s: evento.getString('season_id'),
        })
        for (let i3 = 0; i3 < todos.length; i3++) {
          const o = todos[i3]
          let fmt2 = ''
          try {
            fmt2 = String(o.getString('weekend_format') || '').toUpperCase()
          } catch (_) {}
          if (fmt2 === 'SPRINT') continue
          if (Number(o.get('round') || 0) > rodada) restantes++
        }
      } catch (_) {}
      return restantes
    }

    function registrarMarca(parcela) {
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
      marca.set('gps_after', Number(proj.get('gps_processed') || 0))
      marca.set('processed_at', new Date().toISOString())
      txApp.save(marca)
    }

    // Devolve ao disponível o que sobrou de reserva (nunca fica presa)
    function liberarReservaRestante() {
      const consumo = Number(proj.get('consumed_investment') || 0)
      const restante = Math.max(0, autorizado - consumo)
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
    }

    // ==================================================================
    // 1) PESQUISA JÁ CONCLUÍDA — sem consumo adicional
    //    Cobre os GPs 19-23 (aguardando) e o GP final (congela).
    // ==================================================================
    if (prazo > 0 && processadosAntes >= prazo) {
      const restantes = gpsOficiaisRestantes()

      if (restantes === 0) {
        // ---------- CONGELAMENTO DEFINITIVO ----------
        registrarMarca(0)
        resolverConceito()
        proj.set('state', 'FROZEN')
        proj.set('progress_pct', 100)
        proj.set('frozen_after_gp', rodada)
        proj.set('frozen_at', new Date().toISOString())
        txApp.save(proj)
        resultado = {
          ok: true,
          frozen_now: true,
          gp: rodada,
          installment: 0,
          consumed_total: Number(proj.get('consumed_investment') || 0),
          authorized_total: autorizado,
          progress_pct: 100,
          gps_processed: processadosAntes,
          duration_gps: prazo,
          state: 'FROZEN',
          frozen: true,
        }
        return
      }

      // ---------- AGUARDANDO O FIM DA TEMPORADA ----------
      // Encerra normalmente: sem consumo, sem erro, estado preservado.
      resultado = {
        ok: true,
        awaiting_season_end: true,
        gp: rodada,
        installment: 0,
        consumed_total: Number(proj.get('consumed_investment') || 0),
        authorized_total: autorizado,
        progress_pct: 100,
        gps_processed: processadosAntes,
        duration_gps: prazo,
        state: estadoAtual,
        frozen: false,
      }
      return
    }

    // ==================================================================
    // 2) DESENVOLVIMENTO — consome uma parcela
    // ==================================================================
    const consumidoAntes = Number(proj.get('consumed_investment') || 0)
    const parcelas = prazo > 0 ? prazo : 1
    // a última parcela consome o resto exato
    const parcela =
      processadosAntes + 1 >= parcelas
        ? Math.max(0, autorizado - consumidoAntes)
        : Math.round((autorizado / parcelas) * 100) / 100
    const consumidoDepois = Math.min(autorizado, consumidoAntes + parcela)
    const processadosDepois = processadosAntes + 1

    proj.set('gps_processed', processadosDepois)
    proj.set('consumed_investment', consumidoDepois)

    registrarMarca(parcela)

    // consumo financeiro: a reserva vira gasto efetivo
    if (parcela > 0) {
      const sts = txApp.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      if (sts.length > 0) {
        const st = sts[0]
        st.set('cash_balance', Number(st.get('cash_balance') || 0) - parcela)
        st.set('reserved_cash', Math.max(0, Number(st.get('reserved_cash') || 0) - parcela))
        st.set('cost_cap_spent', Number(st.get('cost_cap_spent') || 0) + parcela)
        st.set('reserved_cost_cap', Math.max(0, Number(st.get('reserved_cost_cap') || 0) - parcela))
        txApp.save(st)
      }
    }

    // relatório técnico determinístico pela seed
    // ATENÇÃO: campos `json` voltam como ARRAY DE BYTES nesta instância
    // (medido: [] chega como [91,93]). Push de objeto dentro dele produz
    // "technical_reports: Must be a valid json value" e derruba o save.
    // Por isso o valor é SEMPRE reconstruído como array de objetos limpo.
    let relatorios = []
    try {
      const bruto = proj.get('technical_reports')
      let fonte = bruto
      if (Array.isArray(bruto) && bruto.length > 0) {
        let tb = ''
        let ehBytes = true
        for (let i = 0; i < bruto.length; i++) {
          const n = Number(bruto[i])
          if (!(n >= 0 && n <= 255)) {
            ehBytes = false
            break
          }
          tb += String.fromCharCode(n)
        }
        fonte = ehBytes ? JSON.parse(tb) : bruto
      }
      if (Array.isArray(fonte)) {
        for (let i = 0; i < fonte.length; i++) {
          const it = fonte[i]
          if (it && typeof it === 'object' && typeof it.text === 'string') relatorios.push(it)
        }
      }
    } catch (_) {}
    if (!Array.isArray(relatorios)) relatorios = []
    const frases = [
      'Promissora',
      'Dentro das expectativas',
      'Requer validação',
      'Incertezas técnicas',
      'Risco elevado',
    ]
    let hh = 2166136261
    const txt = seed + '::rel::' + processadosDepois
    for (let i = 0; i < txt.length; i++) {
      hh ^= txt.charCodeAt(i)
      hh = Math.imul(hh, 16777619) >>> 0
    }
    relatorios.push({
      at: new Date().toISOString(),
      gp: rodada,
      text: frases[(hh >>> 0) % frases.length],
      precision: 3,
    })
    proj.set('technical_reports', relatorios)

    const progresso = prazo > 0 ? Math.min(100, Math.round((processadosDepois / prazo) * 100)) : 100
    proj.set('progress_pct', progresso)

    // ==================================================================
    // 3) FIM DO DESENVOLVIMENTO
    // ==================================================================
    const pesquisaConcluida = prazo === 0 || processadosDepois >= prazo
    if (pesquisaConcluida) {
      proj.set('progress_pct', 100)
      liberarReservaRestante()

      const restantes = gpsOficiaisRestantes()
      if (restantes === 0) {
        // pesquisa terminou no último GP: pode congelar de imediato
        resolverConceito()
        proj.set('state', 'FROZEN')
        proj.set('frozen_after_gp', rodada)
        proj.set('frozen_at', new Date().toISOString())
      } else {
        // pesquisa terminou, mas a temporada continua: aguarda para congelar
        proj.set('state', 'RESEARCH_COMPLETE')
        proj.set('research_completed_after_gp', rodada)
        proj.set('research_completed_at', new Date().toISOString())
      }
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
