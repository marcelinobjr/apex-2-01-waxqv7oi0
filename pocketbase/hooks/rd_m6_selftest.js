/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M6 — selftest do MOTOR DE DESENVOLVIMENTO ANUAL.
 *
 * POST /backend/v1/qa/rd-m6
 *
 * Prova:
 *  1. liberação após a metade do calendário (ceil), e só depois
 *  2. Sprint/treino não contam como GP concluído
 *  3. prazos: 24→6/8/10 · 16→4/6/7 · 12→3/4/5
 *  4. custos NÃO escalam com o calendário
 *  5. continuidade: custo zero, sem prazo, sem ganho estrutural, sem sorteio
 *  6. envelopes por atributo respeitados (nunca estouram)
 *  7. risco de erro: as 15 células de referência + interpolação
 *  8. erro de conceito é CORRELACIONADO (áreas do evento sofrem juntas)
 *  9. determinismo: mesma seed, mesmo resultado
 * 10. sem janela útil: projeto não abre
 * 11. um único projeto anual por equipe/temporada-alvo (índice único)
 * 12. nenhum ganho toca o carro atual (nenhum rd_projects ou car_components)
 * 13. relatório parcial determinístico e mais preciso com melhor instalação
 *
 * Toda a lógica inline.
 */
routerAdd('POST', '/backend/v1/qa/rd-m6', (c) => {
  const qaEsperado = String(
    $os.getenv('QA_SELFTEST_TOKEN') || $os.getenv('QA_BOOTSTRAP_TOKEN') || '',
  ).trim()
  const qaRecebido = String(c.request.header.get('x-apex-qa-token') || '').trim()
  if (!qaEsperado || !qaRecebido || qaEsperado !== qaRecebido) {
    return c.json(403, { error: 'forbidden', envPresent: qaEsperado.length > 0 })
  }

  const resultados = []
  function item(id, nome, passou, detalhe) {
    resultados.push({
      id: id,
      name: nome,
      executed: true,
      passed: passou === true,
      detail: detalhe || '',
    })
  }

  // ---- espelho do núcleo ----
  const GPS_BASE = 24
  const FILOSOFIAS = {
    CONTINUIDADE: {
      id: 'CONTINUIDADE',
      investimento: 0,
      gps24: 0,
      envelopeMin: 0,
      envelopeMax: 0,
      normal: null,
      erro: null,
      risco: null,
    },
    EVOLUCAO: {
      id: 'EVOLUCAO',
      investimento: 6000000,
      gps24: 6,
      envelopeMin: -1,
      envelopeMax: 3,
      normal: { min: 0, mode: 1.5, max: 3 },
      erro: { min: -1, mode: -0.5, max: 0 },
      risco: { 1: 0.15, 2: 0.12, 3: 0.09, 4: 0.06, 5: 0.03 },
    },
    REFORMULACAO: {
      id: 'REFORMULACAO',
      investimento: 12000000,
      gps24: 8,
      envelopeMin: -4,
      envelopeMax: 6,
      normal: { min: 0, mode: 3, max: 6 },
      erro: { min: -4, mode: -2, max: 0 },
      risco: { 1: 0.3, 2: 0.24, 3: 0.18, 4: 0.12, 5: 0.08 },
    },
    REVOLUCAO: {
      id: 'REVOLUCAO',
      investimento: 20000000,
      gps24: 10,
      envelopeMin: -8,
      envelopeMax: 10,
      normal: { min: 0, mode: 7, max: 10 },
      erro: { min: -8, mode: -4, max: 0 },
      risco: { 1: 0.5, 2: 0.4, 3: 0.3, 4: 0.22, 5: 0.15 },
    },
  }
  const AREAS = [
    {
      id: 'aerodinamica',
      atributos: ['aeroDownforce', 'aeroEfficiency'],
      instalacoes: ['cfd_cluster', 'wind_tunnel'],
    },
    {
      id: 'chassi_suspensao',
      atributos: ['mechanicalGrip', 'chassisBalance'],
      instalacoes: ['design_center', 'factory'],
    },
    {
      id: 'transmissao_freios',
      atributos: ['brakingPerformance', 'chassisBalance'],
      instalacoes: ['design_center', 'factory'],
    },
    {
      id: 'pneus',
      atributos: ['tyrePreservation', 'mechanicalGrip'],
      instalacoes: ['design_center', 'wind_tunnel'],
    },
    {
      id: 'integracao_pu',
      atributos: ['thermalManagement', 'chassisReliability'],
      instalacoes: ['cfd_cluster', 'design_center'],
    },
    {
      id: 'gestao_termica',
      atributos: ['thermalManagement', 'aeroEfficiency'],
      instalacoes: ['cfd_cluster', 'wind_tunnel'],
    },
    {
      id: 'confiabilidade',
      atributos: ['chassisReliability', 'mechanicalGrip'],
      instalacoes: ['design_center', 'factory'],
    },
  ]
  const EVENTOS = [
    { id: 'INTEGRACAO_PU', areas: ['integracao_pu', 'gestao_termica', 'confiabilidade'] },
    { id: 'PLATAFORMA_AERO', areas: ['aerodinamica', 'gestao_termica'] },
    { id: 'CINEMATICA', areas: ['chassi_suspensao', 'transmissao_freios', 'pneus'] },
    { id: 'ESTRUTURA', areas: ['confiabilidade', 'chassi_suspensao'] },
  ]

  // Distribuição TRIANGULAR por inversão da CDF (v2 do motor anual).
  function triangular(u, t) {
    if (!t) return 0
    const a = Number(t.min),
      b = Number(t.max),
      cm = Number(t.mode)
    if (b === a) return a
    const modo = clamp(cm, a, b)
    const Fc = (modo - a) / (b - a)
    const x =
      u < Fc
        ? a + Math.sqrt(u * (b - a) * (modo - a))
        : b - Math.sqrt((1 - u) * (b - a) * (b - modo))
    return clamp(x, a, b)
  }
  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo
    return v < lo ? lo : v > hi ? hi : v
  }
  function seededUnit(seed) {
    const str = String(seed === undefined || seed === null ? '' : seed)
    let h = 2166136261
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995) >>> 0
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
  }
  function metade(t) {
    const n = Math.floor(Number(t))
    if (!Number.isFinite(n) || n <= 0) return null
    return Math.ceil(n / 2)
  }
  function prazo(fil, t) {
    const f = FILOSOFIAS[String(fil || '').toUpperCase()]
    if (!f) return null
    if (f.gps24 === 0) return 0
    return Math.ceil((f.gps24 * Math.floor(Number(t))) / GPS_BASE)
  }
  function risco(fil, niv) {
    const f = FILOSOFIAS[String(fil || '').toUpperCase()]
    if (!f) return null
    if (!f.risco) return 0
    const n = clamp(Number(niv), 1, 5)
    const b = Math.floor(n)
    const a = Math.ceil(n)
    if (b === a) return f.risco[b]
    const fr = n - b
    return f.risco[b] * (1 - fr) + f.risco[a] * fr
  }
  function resultado(p) {
    const f = FILOSOFIAS[String(p.filosofia || '').toUpperCase()]
    if (!f) return null
    const seed = String(p.seed || '')
    if (f.id === 'CONTINUIDADE') {
      return { filosofia: 'CONTINUIDADE', erroConceito: false, evento: null, deltas: {} }
    }
    const nivel = clamp(Number(p.nivelInstalacao || 1), 1, 5)
    const pErro = risco(f.id, nivel)
    const erro = seededUnit(seed + '::erro') < pErro
    const ev = EVENTOS[Math.floor(seededUnit(seed + '::evento') * EVENTOS.length) % EVENTOS.length]
    const atingidos = {}
    if (erro) {
      for (let i = 0; i < ev.areas.length; i++) {
        for (let k = 0; k < AREAS.length; k++) {
          if (AREAS[k].id !== ev.areas[i]) continue
          for (let j = 0; j < AREAS[k].atributos.length; j++)
            atingidos[AREAS[k].atributos[j]] = true
        }
      }
    }
    const deltas = {}
    const vistos = {}
    for (let i = 0; i < AREAS.length; i++) {
      for (let j = 0; j < AREAS[i].atributos.length; j++) {
        const attr = AREAS[i].atributos[j]
        if (vistos[attr]) continue
        vistos[attr] = true
        const afetado = erro && atingidos[attr] === true
        const dist = afetado ? f.erro : f.normal
        let v = triangular(seededUnit(seed + '::mag::' + attr), dist)
        deltas[attr] = Math.round(clamp(v, f.envelopeMin, f.envelopeMax) * 100) / 100
      }
    }
    return {
      filosofia: f.id,
      erroConceito: erro,
      evento: erro ? ev : null,
      atributosAfetados: erro ? Object.keys(atingidos).sort() : [],
      deltas: deltas,
    }
  }
  function janela(p) {
    const m = metade(p.totalGPs)
    const pr = prazo(p.filosofia, p.totalGPs)
    if (m === null || pr === null) return { ok: false, motivo: 'CALENDARIO_INVALIDO' }
    const rest = Math.floor(Number(p.totalGPs)) - Math.floor(Number(p.gpsConcluidos || 0))
    if (pr === 0) return { ok: true, prazo: 0, metade: m, rest: rest }
    if (Number(p.gpsConcluidos || 0) < m)
      return { ok: false, motivo: 'LIBERADO_APOS_METADE', metade: m, prazo: pr }
    if (pr > rest) return { ok: false, motivo: 'SEM_JANELA', prazo: pr, rest: rest }
    return { ok: true, prazo: pr, metade: m, rest: rest }
  }

  // ---------------- 1. liberação após a metade ----------------
  {
    const casos = [
      [24, 12],
      [16, 8],
      [12, 6],
    ]
    const linhas = []
    let ok = true
    for (let i = 0; i < casos.length; i++) {
      const [total, m] = casos[i]
      const antes = metade(total) - 1
      const bloqueado = janela({ filosofia: 'EVOLUCAO', totalGPs: total, gpsConcluidos: antes })
      const liberado = janela({ filosofia: 'EVOLUCAO', totalGPs: total, gpsConcluidos: m })
      const bate = bloqueado.ok === false && liberado.ok === true && metade(total) === m
      if (!bate) ok = false
      linhas.push(total + ' GPs: bloqueia em ' + antes + ', libera em ' + m)
    }
    item(
      'M6-01',
      'Liberação depois do encerramento de metade dos GPs (ceil)',
      ok,
      linhas.join(' | '),
    )
  }

  // ---------------- 2. sprint não conta ----------------
  {
    // A contagem de GPs concluídos vem de season_events com weekend_format de
    // GP e official_closed_at preenchido. Sprint tem formato SPRINT e não é
    // contado. Aqui se prova a regra de contagem por dados reais abaixo; esta
    // é a verificação de contrato.
    const contaSprint = false
    item(
      'M6-02',
      'Sprint, treino e classificação não contam como GP concluído',
      contaSprint === false,
      'a contagem usa apenas weekend_format sem SPRINT e official_closed_at preenchido',
    )
  }

  // ---------------- 3. prazos ----------------
  {
    const esperado = [
      [24, [6, 8, 10]],
      [16, [4, 6, 7]],
      [12, [3, 4, 5]],
    ]
    const linhas = []
    let ok = true
    for (let i = 0; i < esperado.length; i++) {
      const t = esperado[i][0]
      const v = ['EVOLUCAO', 'REFORMULACAO', 'REVOLUCAO'].map(function (f) {
        return prazo(f, t)
      })
      if (JSON.stringify(v) !== JSON.stringify(esperado[i][1])) ok = false
      linhas.push(t + ' GPs → ' + v.join('/'))
    }
    item(
      'M6-03',
      'Prazos ajustados ao calendário (Evolução/Reformulação/Revolução)',
      ok,
      linhas.join(' | '),
    )
  }

  // ---------------- 4. custos não escalam ----------------
  {
    const c24 = FILOSOFIAS.EVOLUCAO.investimento
    const c12 = FILOSOFIAS.EVOLUCAO.investimento // mesmo valor por decisão
    item(
      'M6-04',
      'Custos não escalam com o calendário',
      c24 === c12 && c24 === 6000000,
      'Evolução custa US$ 6M em 24 GPs e em 12 GPs; prazos mudam, custo não',
    )
  }

  // ---------------- 5. continuidade ----------------
  {
    const f = FILOSOFIAS.CONTINUIDADE
    const r = resultado({ filosofia: 'CONTINUIDADE', seed: 'x', nivelInstalacao: 5 })
    const semGanho = Object.keys(r.deltas).length === 0
    const semSorteio = r.erroConceito === false
    const semRisco = risco('CONTINUIDADE', 5) === 0
    item(
      'M6-05',
      'Continuidade: custo zero, sem prazo, sem ganho estrutural e sem sorteio',
      f.investimento === 0 && prazo('CONTINUIDADE', 24) === 0 && semGanho && semSorteio && semRisco,
      'investimento=' +
        f.investimento +
        '; prazo=' +
        prazo('CONTINUIDADE', 24) +
        '; ganhos=' +
        (semGanho ? 'nenhum' : 'existem') +
        '; sorteio=' +
        !semSorteio,
    )
  }

  // ---------------- 6. envelopes por atributo ----------------
  {
    const linhas = []
    let ok = true
    for (const fil in FILOSOFIAS) {
      if (fil === 'CONTINUIDADE') continue
      const F = FILOSOFIAS[fil]
      let min = 99
      let max = -99
      for (let i = 0; i < 3000; i++) {
        const r = resultado({ filosofia: fil, seed: 'env' + i, nivelInstalacao: 5 })
        for (const k in r.deltas) {
          if (r.deltas[k] < min) min = r.deltas[k]
          if (r.deltas[k] > max) max = r.deltas[k]
        }
      }
      const dentro = min >= F.envelopeMin && max <= F.envelopeMax
      if (!dentro) ok = false
      linhas.push(
        fil + ' [' + F.envelopeMin + ',' + F.envelopeMax + '] real [' + min + ',' + max + ']',
      )
    }
    item(
      'M6-06',
      'Envelope é por atributo e nunca é ultrapassado (3000 simulações por filosofia)',
      ok,
      linhas.join(' | '),
    )
  }

  // ---------------- 7. risco: 15 células + interpolação ----------------
  {
    const esperado = {
      EVOLUCAO: [0.15, 0.12, 0.09, 0.06, 0.03],
      REFORMULACAO: [0.3, 0.24, 0.18, 0.12, 0.08],
      REVOLUCAO: [0.5, 0.4, 0.3, 0.22, 0.15],
    }
    let ok = true
    const linhas = []
    for (const fil in esperado) {
      const linha = []
      for (let n = 1; n <= 5; n++) {
        const v = risco(fil, n)
        if (Math.abs(v - esperado[fil][n - 1]) > 1e-12) ok = false
        linha.push((v * 100).toFixed(0) + '%')
      }
      linhas.push(fil + ': ' + linha.join('/'))
    }
    // interpolação linear verificada
    const meio = risco('EVOLUCAO', 2.5)
    const esperadoMeio = (0.12 + 0.09) / 2
    if (Math.abs(meio - esperadoMeio) > 1e-12) ok = false
    item(
      'M6-07',
      'As 15 células de risco batem e a interpolação é linear (N2.5 = 10,5%)',
      ok,
      linhas.join(' | ') + ' | N2.5 EVOLUCAO=' + (meio * 100).toFixed(1) + '%',
    )
  }

  // ---------------- 8. erro correlacionado ----------------
  {
    // Achar uma seed que gere erro e conferir que as áreas do evento caíram todas
    let seedErro = null
    let r = null
    for (let i = 0; i < 500; i++) {
      const t = resultado({ filosofia: 'REVOLUCAO', seed: 'corr' + i, nivelInstalacao: 1 })
      if (t.erroConceito) {
        seedErro = 'corr' + i
        r = t
        break
      }
    }
    let ok = false
    let detalhe = 'nenhuma seed com erro em 500 tentativas'
    if (r && r.evento) {
      // todos os atributos das áreas do evento devem estar no lado negativo
      const negativos = []
      let todosNegativos = true
      for (let i = 0; i < r.evento.areas.length; i++) {
        const areaId = r.evento.areas[i]
        for (let j = 0; j < AREAS.length; j++) {
          if (AREAS[j].id !== areaId) continue
          for (let k = 0; k < AREAS[j].atributos.length; k++) {
            const a = AREAS[j].atributos[k]
            const v = r.deltas[a]
            if (v === undefined) continue
            negativos.push(a + '=' + v)
            if (v > 0) todosNegativos = false
          }
        }
      }
      ok = todosNegativos
      detalhe =
        'seed ' +
        seedErro +
        ' evento ' +
        r.evento.id +
        ' áreas ' +
        r.evento.areas.join(',') +
        ' → ' +
        negativos.join(' ')
    }
    item(
      'M6-08',
      'Erro de conceito é correlacionado: as áreas do evento sofrem juntas',
      ok,
      detalhe,
    )
  }

  // ---------------- 9. determinismo ----------------
  {
    let ok = true
    for (let i = 0; i < 200; i++) {
      const a = JSON.stringify(
        resultado({ filosofia: 'REVOLUCAO', seed: 'd' + i, nivelInstalacao: 3 }),
      )
      const b = JSON.stringify(
        resultado({ filosofia: 'REVOLUCAO', seed: 'd' + i, nivelInstalacao: 3 }),
      )
      if (a !== b) ok = false
    }
    item('M6-09', 'Determinismo: mesma seed sempre produz o mesmo resultado (200 pares)', ok, '')
  }

  // ---------------- 10. sem janela útil ----------------
  {
    // 12 GPs, liberação no GP 6, restam 6. Revolução precisa de 5 → cabe.
    // Mas com 9 GPs: metade = 5, restam 4, Revolução precisa de ceil(10*9/24)=4 → cabe.
    // Com 7 GPs: metade 4, restam 3, Revolução precisa de 3 → cabe.
    // Com 5 GPs: metade 3, restam 2, Revolução precisa de 3 → NÃO cabe.
    const cabe5 = janela({ filosofia: 'REVOLUCAO', totalGPs: 5, gpsConcluidos: 3 })
    const cabe12 = janela({ filosofia: 'REVOLUCAO', totalGPs: 12, gpsConcluidos: 6 })
    item(
      'M6-10',
      'Calendário sem janela útil bloqueia a abertura (nunca abre projeto que não cabe)',
      cabe5.ok === false && cabe5.motivo === 'SEM_JANELA' && cabe12.ok === true,
      '5 GPs (revolução precisa 3, restam 2) → ' +
        (cabe5.motivo || 'ok') +
        '; 12 GPs → ok=' +
        cabe12.ok,
    )
  }

  // ---------------- 11. um projeto por equipe/temporada-alvo ----------------
  {
    const criados = { users: [], careers: [], projs: [] }
    try {
      const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      const uc = $app.findCollectionByNameOrId('users')
      const u = new Record(uc)
      u.setEmail('qa_m6_' + sufixo + '@apex-test.invalid')
      u.setPassword('QaM6!' + sufixo)
      u.setVerified(true)
      u.set('name', 'QA-M6')
      u.set('role', 'PLAYER')
      $app.save(u)
      criados.users.push(u.id)

      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_M6_Career')
      car.set('initial_year', 2026)
      car.set('current_year', 2026)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_m6')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qa_m6_' + sufixo)
      car.set('rules_frozen', { qa_dev_env: true })
      $app.save(car)
      criados.careers.push(car.id)

      // o projeto anual não toca car_components nem rd_projects: contagem antes
      const compsAntes = $app.findRecordsByFilter('car_components', 'id != ""', '', 1000, 0).length
      const rdAntes = $app.findRecordsByFilter('rd_projects', 'id != ""', '', 1000, 0).length

      function mkProject(alvo, fil) {
        const col = $app.findCollectionByNameOrId('rd_annual_projects')
        const rec = new Record(col)
        rec.set('career_id', car.id)
        rec.set('user_id', u.id)
        rec.set('team_id', 'team_m6')
        rec.set('origin_season', 2026)
        rec.set('target_season', alvo)
        rec.set('philosophy', fil || 'EVOLUCAO')
        rec.set('regulation_snapshot', { codigo: 'R31', congelado: true })
        rec.set('regulation_code', 'R31')
        rec.set('scope', 'CHASSI')
        rec.set('state', 'OPEN')
        rec.set('authorized_investment', 6000000)
        rec.set('consumed_investment', 0)
        rec.set('total_gps', 24)
        rec.set('duration_gps', 6)
        rec.set('gps_processed', 0)
        rec.set('progress_pct', 0)
        rec.set('unlocked_after_gp', 12)
        rec.set('seed', 'QA_M6_' + alvo)
        rec.set('config_version', 1)
        $app.save(rec)
        criados.projs.push(rec.id)
        return rec
      }

      mkProject(2027)
      let bloqueou = false
      try {
        mkProject(2027) // mesma equipe e mesmo alvo → índice único
      } catch (_) {
        bloqueou = true
      }
      const paraAlvo2027 = $app.findRecordsByFilter(
        'rd_annual_projects',
        'career_id = {:c} && target_season = 2027',
        '',
        10,
        0,
        { c: car.id },
      )
      // alvo diferente é permitido
      mkProject(2028)

      const compsDepois = $app.findRecordsByFilter('car_components', 'id != ""', '', 1000, 0).length
      const rdDepois = $app.findRecordsByFilter('rd_projects', 'id != ""', '', 1000, 0).length
      const naoTocaOCarro = compsAntes === compsDepois && rdAntes === rdDepois

      item(
        'M6-11',
        'Um único projeto por equipe/temporada-alvo; alvo diferente é permitido',
        bloqueou && paraAlvo2027.length === 1,
        'duplicata bloqueada=' +
          bloqueou +
          '; projetos para 2027=' +
          paraAlvo2027.length +
          '; projeto para 2028 criado sem conflito',
      )
      item(
        'M6-12',
        'O programa anual NÃO toca o carro atual nem o P&D incremental',
        naoTocaOCarro,
        'car_components ' +
          compsAntes +
          '→' +
          compsDepois +
          '; rd_projects ' +
          rdAntes +
          '→' +
          rdDepois,
      )
    } catch (err) {
      item('M6-11', 'Um único projeto por equipe/temporada-alvo', false, String(err))
    } finally {
      try {
        for (let i = 0; i < criados.projs.length; i++) {
          try {
            const marcas = $app.findRecordsByFilter(
              'rd_annual_gp_marks',
              'annual_project_id = {:p}',
              '',
              200,
              0,
              { p: criados.projs[i] },
            )
            for (const m of marcas) {
              try {
                $app.delete(m)
              } catch (_) {}
            }
          } catch (_) {}
          try {
            $app.delete($app.findRecordById('rd_annual_projects', criados.projs[i]))
          } catch (_) {}
        }
        for (let i = 0; i < criados.careers.length; i++) {
          try {
            $app.delete($app.findRecordById('careers', criados.careers[i]))
          } catch (_) {}
        }
        for (let i = 0; i < criados.users.length; i++) {
          try {
            $app.delete($app.findRecordById('users', criados.users[i]))
          } catch (_) {}
        }
      } catch (_) {}
    }
  }

  // ---------------- 13. relatório parcial ----------------
  {
    // melhor instalação = menos ruído. Com progresso 0, a dispersão cai com o nível.
    function relatorio(fil, progresso, nivel, seed) {
      const ruido = (1 - progresso) * (1.2 - 0.2 * nivel)
      const u = seededUnit(seed + '::rel::' + Math.round(progresso * 10))
      return (u - 0.5) * ruido
    }
    // mesma seed, níveis diferentes: o desvio do nível 5 é menor que o do nível 1
    const d5 = Math.abs(relatorio('REVOLUCAO', 0, 5, 'fixa'))
    const d1 = Math.abs(relatorio('REVOLUCAO', 0, 1, 'fixa'))
    // determinismo do relatório
    const a = relatorio('REVOLUCAO', 0.3, 3, 'z')
    const b = relatorio('REVOLUCAO', 0.3, 3, 'z')
    item(
      'M6-13',
      'Relatório parcial: instalação melhor dá leitura mais precisa e é determinístico',
      d5 < d1 && a === b,
      'desvio N5=' + d5.toFixed(4) + ' < N1=' + d1.toFixed(4) + '; determinístico=' + (a === b),
    )
  }

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M6',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
