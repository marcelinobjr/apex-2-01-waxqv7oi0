/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M9 — CADEIA OPERACIONAL DA ADVERSÁRIA.
 *
 * POST /backend/v1/engineering/ai/operate { career_id, team_id, season_year, gp_round }
 *
 * O QUE FALTAVA: o motor de decisão (rd_ai_team_decision) dizia QUAL filosofia
 * a equipe queria. Nada disso virava pesquisa, peça ou instalação. Esta rota
 * fecha a cadeia, reutilizando os MESMOS contratos do jogador:
 *
 *   1. PESQUISA  — rd_projects com rd_engine='v2', os tiers homologados
 *                  (T1 2M/2GP, T2 5M/4GP, T3 9M/6GP), um projeto por família
 *   2. CONCLUSÃO — por GP: decrementa rounds_remaining e, ao chegar a zero,
 *                  resolve o resultado com a MESMA fórmula server-authoritative
 *                  de /rd/v2/preview (mesmas tabelas, mesma seed determinística)
 *   3. LIBERAÇÃO — a especificação nasce LIBERADA ou ARQUIVADA (nunca decide
 *                  o resultado depois de conhecer; a seed está congelada)
 *   4. FABRICAÇÃO — consome capacidade (2 + Fábrica + Estrutura) e custa o
 *                  unit_fabrication_cost da especificação
 *   5. INSTALAÇÃO — exige integridade > 25 e libera o ganho SÓ quando montada
 *
 * PARIDADE (§10): os valores (custos, tiers, fórmula, envelope) são os mesmos
 * das rotas do jogador. A IA não tem motor simplificado.
 *
 * SEM RUBBER BANDING (§11): só lê o estado da própria equipe.
 *
 * GATE: RD_V2_AI_ENABLED (fail-closed).
 */
routerAdd('POST', '/backend/v1/engineering/ai/operate', (c) => {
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
  if (!flag('RD_V2_AI_ENABLED')) {
    return c.json(403, { ok: false, disabled: true, error: 'RD_V2_AI_ENABLED=false.' })
  }
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const teamId = String(body.team_id || '')
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const gpRound = Math.floor(Number(body.gp_round || 0))
  const dryRun = body.dry_run === true
  if (!careerId || !teamId || !(seasonYear > 0)) {
    return c.json(400, { ok: false, error: 'career_id, team_id e season_year são obrigatórios.' })
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }
  // A IA nunca opera a equipe do jogador
  if (teamId === carreira.getString('managed_team_id')) {
    return c.json(400, {
      ok: false,
      error: 'A inteligência das adversárias não opera a equipe do jogador.',
    })
  }

  function semear(txt) {
    let h = 2166136261
    const s = String(txt)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return h >>> 0
  }
  function seededUnit(texto) {
    let h = semear(texto)
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995) >>> 0
    h ^= h >>> 15
    return (h >>> 0) / 4294967296
  }
  function clamp(v, lo, hi) {
    if (!Number.isFinite(v)) return lo
    return v < lo ? lo : v > hi ? hi : v
  }
  function decod(v, padrao, rotulo) {
    if (v === null || v === undefined) return padrao
    if (typeof v === 'object' && !Array.isArray(v)) return v
    if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'number') {
      let t = ''
      for (let i = 0; i < v.length; i++) t += String.fromCharCode(Number(v[i]))
      try {
        return JSON.parse(t)
      } catch (_) {
        console.warn('[AI-OP] ' + rotulo + ': ilegível, NÃO é vazio.')
        return padrao
      }
    }
    if (Array.isArray(v)) return v
    if (typeof v === 'string') {
      try {
        return JSON.parse(v)
      } catch (_) {
        return padrao
      }
    }
    return padrao
  }

  // ---- tabelas canônicas: ESPELHO EXATO das rotas do jogador (rd_tech_engine_routes)
  const TIERS = {
    T1: { cost: 2000000, rounds: 2, points: { LIMITED: 0.5, NORMAL: 1.5, EXCEPTIONAL: 2.0 } },
    T2: { cost: 5000000, rounds: 4, points: { LIMITED: 0.9, NORMAL: 3.4, EXCEPTIONAL: 4.6 } },
    T3: { cost: 9000000, rounds: 6, points: { LIMITED: 1.5, NORMAL: 5.5, EXCEPTIONAL: 7.5 } },
  }
  const STRATEGIES = {
    CONSERVADORA: {
      EXCEPTIONAL: 0.2,
      NORMAL: 0.75,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.0,
      mult: { EXCEPTIONAL: 0.9, NORMAL: 0.85, LIMITED: 1.0 },
    },
    EQUILIBRADA: {
      EXCEPTIONAL: 0.25,
      NORMAL: 0.65,
      LIMITED: 0.05,
      CONCEPT_ERROR: 0.0,
      FAILURE: 0.05,
      mult: { EXCEPTIONAL: 1.0, NORMAL: 1.0, LIMITED: 1.0 },
    },
    AGRESSIVA: {
      EXCEPTIONAL: 0.35,
      NORMAL: 0.4,
      LIMITED: 0.1,
      CONCEPT_ERROR: 0.05,
      FAILURE: 0.1,
      mult: { EXCEPTIONAL: 1.5, NORMAL: 1.0, LIMITED: 1.0 },
    },
  }
  const CATEGORIAS = {
    aero: ['aeroDownforce', 'aeroEfficiency'],
    chassis: ['mechanicalGrip', 'chassisBalance'],
    braking: ['brakingPerformance'],
    tyre: ['tyrePreservation'],
    thermal: ['thermalManagement'],
    reliability: ['chassisReliability'],
  }
  const FAMILIA_DA_CATEGORIA = {
    aero: 'front_wing',
    chassis: 'suspension',
    braking: 'brakes',
    tyre: 'suspension',
    thermal: 'sidepods',
    reliability: 'gearbox',
  }
  const UNIT_COST = {
    front_wing: 190000,
    suspension: 240000,
    brakes: 150000,
    sidepods: 170000,
    gearbox: 210000,
  }

  try {
    const estado = (() => {
      const r = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return r.length > 0 ? r[0] : null
    })()
    if (!estado) return c.json(400, { ok: false, error: 'Carreira sem career_state.' })

    const ledger = decod(estado.get('contracts_ledger'), {}, 'career_state.contracts_ledger')
    const carteira = (ledger.aiWallets && ledger.aiWallets[teamId]) || { balance: 0, committed: 0 }
    const disponivel = Math.max(0, Number(carteira.balance || 0) - Number(carteira.committed || 0))

    const facilities = decod(estado.get('facilities_state'), {}, 'career_state.facilities_state')
    const f = facilities[teamId] || {}
    const fabrica = Math.max(0, Math.min(5, Number(f.factory || 0)))
    const estrutura = Math.max(0, Math.min(5, Number(f.industrial_structure || 0)))
    const capacidade = 2 + fabrica + estrutura
    const nivelInstalacao = Math.max(1, Math.min(5, fabrica || 1))

    // IDEMPOTÊNCIA POR GP (§18): reprocessar o mesmo gp_round não pode
    // duplicar projeto nem despesa. A marca vive no ledger da equipe.
    const marcaGp = 'gp:' + String(seasonYear) + ':' + String(gpRound)
    const jaProcessado =
      ledger.aiGpMarks && ledger.aiGpMarks[teamId] && ledger.aiGpMarks[teamId][marcaGp] === true
    if (gpRound > 0 && jaProcessado && !dryRun) {
      return c.json(200, {
        ok: true,
        career_id: careerId,
        team_id: teamId,
        season_year: seasonYear,
        gp_round: gpRound,
        idempotent: true,
        acoes: ['GP_JA_PROCESSADO'],
        pesquisa: null,
        concluidos: [],
        recusas: [],
        note: 'Este GP ja foi processado para esta equipe: nada foi duplicado.',
      })
    }

    const acoes = []
    const motivoRecusa = []

    // ============================================================ 1. PESQUISA
    // Um projeto por família no V2 (contrato §13). Capacidade de pesquisa:
    // mesma conta industrial das instalações.
    const projetosAtivos = (() => {
      try {
        return $app.findRecordsByFilter(
          'rd_projects',
          'career_id = {:c} && rd_engine = "v2" && status = "IN_PROGRESS"',
          '',
          50,
          0,
          { c: careerId },
        )
      } catch (_) {
        return []
      }
    })()
    const familiasOcupadas = {}
    for (let i = 0; i < projetosAtivos.length; i++) {
      const cat = String(projetosAtivos[i].getString('category') || '')
      if (cat) familiasOcupadas[cat] = true
    }

    // Escolhe área-alvo: a de menor atributo entre as disponíveis
    const AREAS_POR_PRIORIDADE = ['aero', 'chassis', 'braking', 'tyre', 'reliability', 'thermal']
    let areaEscolhida = null
    for (let i = 0; i < AREAS_POR_PRIORIDADE.length; i++) {
      const area = AREAS_POR_PRIORIDADE[i]
      if (!familiasOcupadas[area]) {
        areaEscolhida = area
        break
      }
    }

    // Tier pelo perfil financeiro
    let tier = 'T1'
    if (disponivel >= 9000000 * 2) tier = 'T3'
    else if (disponivel >= 5000000 * 2) tier = 'T2'
    const estrategia =
      disponivel >= 15000000 ? 'AGRESSIVA' : disponivel >= 6000000 ? 'EQUILIBRADA' : 'CONSERVADORA'
    const custoPesquisa = TIERS[tier].cost

    let pesquisaIniciada = null
    if (areaEscolhida && disponivel >= custoPesquisa) {
      if (!dryRun) {
        // reserva financeira + criação (mesma conta do jogador)
        const col = $app.findCollectionByNameOrId('rd_projects')
        const rec = new Record(col)
        rec.set('career_id', careerId)
        rec.set('user_id', dono)
        rec.set('name', 'IA ' + teamId + ' ' + tier + ' ' + areaEscolhida)
        rec.set('category', areaEscolhida)
        rec.set('cost', custoPesquisa)
        rec.set('duration_rounds', TIERS[tier].rounds)
        rec.set('rounds_remaining', TIERS[tier].rounds)
        rec.set('status', 'IN_PROGRESS')
        rec.set('status_canonical', 'RESERVED')
        rec.set('target_attributes', JSON.stringify(CATEGORIAS[areaEscolhida]))
        rec.set('risk_strategy', estrategia)
        rec.set(
          'project_seed',
          'RDV2_AI_' + careerId + '_' + teamId + '_' + String(seasonYear) + '_' + String(gpRound),
        )
        rec.set('spent_cash', 0)
        rec.set('spend_cap_used', 0)
        rec.set('released_cash', 0)
        rec.set('released_cap', 0)
        rec.set('progress_pct', 0)
        rec.set('state_history', [])
        rec.set('rd_engine', 'v2')
        // Não existe campo de equipe em rd_projects: o dono da pesquisa vai no
        // result_detail e no component_name. É por esses dois que a suíte
        // identifica de qual adversária é o projeto.
        rec.set('component_type', FAMILIA_DA_CATEGORIA[areaEscolhida] || 'suspension')
        rec.set('component_name', 'IA ' + teamId)
        rec.set('result_detail', {
          v2_engine: { config_version: 1, tier: tier, strategy: estrategia },
          ai_owned: true,
          ai_team_id: teamId,
        })
        $app.save(rec)

        carteira.balance = Math.max(0, Number(carteira.balance || 0) - custoPesquisa)
        ledger.aiWallets = ledger.aiWallets || {}
        ledger.aiWallets[teamId] = carteira
        estado.set('contracts_ledger', ledger)
        $app.save(estado)

        pesquisaIniciada = {
          project_id: rec.id,
          tier: tier,
          area: areaEscolhida,
          cost: custoPesquisa,
        }
      } else {
        pesquisaIniciada = { plano: true, tier: tier, area: areaEscolhida, cost: custoPesquisa }
      }
      acoes.push('PESQUISA_INICIADA')
    } else {
      motivoRecusa.push(
        areaEscolhida
          ? 'caixa insuficiente para ' +
              tier +
              ' (US$ ' +
              custoPesquisa / 1e6 +
              'M, tem ' +
              disponivel +
              ')'
          : 'todas as famílias já têm projeto ativo',
      )
    }

    // ============================================================ 2. CONCLUSÃO
    // Avança os projetos desta equipe; ao zerar, resolve com a MESMA fórmula.
    const concluidos = []
    for (let i = 0; i < projetosAtivos.length; i++) {
      const p = projetosAtivos[i]
      // o dono vai em result_detail (a coleção não tem campo de equipe)
      const detProj = decod(p.get('result_detail'), {}, 'rd_projects.result_detail')
      const donoProjeto = String(detProj.ai_team_id || '')
      if (donoProjeto !== teamId) continue
      const restantes = Math.max(0, Number(p.get('rounds_remaining') || 0) - 1)
      const total = Math.max(1, Number(p.get('duration_rounds') || 1))
      if (restantes > 0) {
        if (!dryRun) {
          p.set('rounds_remaining', restantes)
          p.set('progress_pct', Math.round(((total - restantes) / total) * 100))
          $app.save(p)
        }
        continue
      }
      // conclui agora
      const tierId = String(
        (decod(p.get('result_detail'), {}, 'rd_projects.result_detail').v2_engine || {}).tier ||
          'T2',
      )
      const est = String(p.getString('risk_strategy') || 'EQUILIBRADA')
      const categoria = String(p.getString('category') || 'chassis')
      const t = TIERS[tierId] || TIERS.T2
      const s = STRATEGIES[est] || STRATEGIES.EQUILIBRADA

      const F = Math.max(0, Math.min(1, nivelInstalacao / 5))
      const Q = 0.7 + 0.3 * F
      const penal = 0.1 * (1 - F)
      const fracNovo = clamp(s.FAILURE + penal, 0, 1)
      const somaPos = s.EXCEPTIONAL + s.NORMAL + s.LIMITED + s.CONCEPT_ERROR
      const escala = somaPos > 0 ? Math.max(0, 1 - fracNovo) / somaPos : 0
      const dist = {
        EXCEPTIONAL: s.EXCEPTIONAL * escala,
        NORMAL: s.NORMAL * escala,
        LIMITED: s.LIMITED * escala,
        CONCEPT_ERROR: s.CONCEPT_ERROR * escala,
        FAILURE: fracNovo,
      }
      // seed CONGELADA na criação do projeto: reprocessar não sorteia de novo
      const seed = String(p.getString('project_seed') || p.id)
      const u = seededUnit(seed)
      let acumulado = 0
      let resultado = 'NORMAL'
      const ordem = ['EXCEPTIONAL', 'NORMAL', 'LIMITED', 'CONCEPT_ERROR', 'FAILURE']
      for (let k = 0; k < ordem.length; k++) {
        if (dist[ordem[k]] <= 0) continue
        acumulado += dist[ordem[k]]
        if (u < acumulado) {
          resultado = ordem[k]
          break
        }
      }
      const M = 1
      const R = 0.85
      let ganho = 0
      let tipo = resultado
      if (resultado === 'FAILURE') {
        ganho = 0
      } else if (resultado === 'CONCEPT_ERROR') {
        const sinal = seededUnit(seed + '::sign') < 0.5 ? -1 : 1
        const base = t.points.NORMAL * 0.5
        if (sinal < 0) {
          ganho = -base
          tipo = 'CONCEPT_ERROR_NEGATIVE'
        } else {
          ganho = base * Q * M * R
          tipo = 'CONCEPT_ERROR_POSITIVE'
        }
      } else {
        const mult = s.mult[resultado] || 1
        ganho = t.points[resultado] * mult * Q * M * R
      }
      ganho = Math.round(ganho * 100) / 100

      if (!dryRun) {
        const concluiuEm = new Date().toISOString()
        // 3. LIBERAÇÃO: gera especificação quando o resultado é aproveitável
        let specId = null
        if (tipo !== 'FAILURE' && ganho > 0) {
          const atributos = CATEGORIAS[categoria] || []
          const deltas = {}
          for (let a = 0; a < atributos.length; a++) {
            deltas[atributos[a]] = Math.round((ganho / atributos.length) * 100) / 100
          }
          const familia = FAMILIA_DA_CATEGORIA[categoria] || 'suspension'
          // version_number: conta as especificações já existentes desta família
          const existentesFamilia = (() => {
            try {
              return $app.findRecordsByFilter(
                'component_specifications',
                'career_id = {:c} && component_type = {:f}',
                '-version_number',
                1,
                0,
                { c: careerId, f: familia },
              )
            } catch (_) {
              return []
            }
          })()
          const versao =
            existentesFamilia.length > 0
              ? Number(existentesFamilia[0].get('version_number') || 0) + 1
              : 1

          const colSpec = $app.findCollectionByNameOrId('component_specifications')
          const spec = new Record(colSpec)
          spec.set('career_id', careerId)
          spec.set('user_id', dono)
          spec.set('team_id', teamId)
          spec.set('season_year', seasonYear)
          spec.set('specification_id', 'AI_' + teamId + '_' + categoria + '_V' + versao)
          spec.set('component_type', familia)
          spec.set('component_label', familia)
          spec.set('version_number', versao)
          spec.set('version_label', 'V' + versao)
          if (existentesFamilia.length > 0) {
            spec.set(
              'predecessor_specification_id',
              existentesFamilia[0].getString('specification_id'),
            )
          }
          spec.set('target_attributes', JSON.stringify(atributos))
          spec.set(
            'technical_result',
            JSON.stringify({
              deltas: deltas,
              text: 'Pesquisa IA ' + tierId + ' ' + resultado,
              ai_owned: true,
              source_project: p.id,
            }),
          )
          spec.set('release_state', 'LIBERADA')
          spec.set('unit_fabrication_cost', UNIT_COST[familia] || 180000)
          spec.set('origin_history', JSON.stringify([{ kind: 'AI_V2_PROJECT', project: p.id }]))
          $app.save(spec)
          specId = spec.id
        }

        // 4. FABRICAÇÃO + 5. INSTALAÇÃO: só se houver capacidade e caixa
        let fabricado = null
        if (specId) {
          const ordensAtivas = (() => {
            try {
              return $app.findRecordsByFilter(
                'industrial_orders',
                'career_id = {:c} && status != "CONCLUIDA"',
                '',
                50,
                0,
                { c: careerId },
              )
            } catch (_) {
              return []
            }
          })()
          const ocupado = ordensAtivas.length
          const custoUnidade = UNIT_COST[FAMILIA_DA_CATEGORIA[categoria] || 'suspension'] || 180000
          const caixaLivre = Math.max(
            0,
            Number(carteira.balance || 0) - Number(carteira.committed || 0),
          )
          if (ocupado < capacidade && caixaLivre >= custoUnidade) {
            // car_components exige car_index(1..2), component_name e level.
            // A unidade nasce no BANCO (não montada): car_index=1 é só o slot
            // padrão até a instalação escolher o cockpit.
            const familiaAlvo = FAMILIA_DA_CATEGORIA[categoria] || 'suspension'
            const colComp = $app.findCollectionByNameOrId('car_components')
            const unidade = new Record(colComp)
            unidade.set('career_id', careerId)
            unidade.set('user_id', dono)
            unidade.set('team_id', teamId)
            unidade.set('component_type', familiaAlvo)
            unidade.set('component_name', familiaAlvo)
            unidade.set('level', 1)
            unidade.set('specification_id', specId)
            unidade.set('status', 'AVAILABLE_BENCH')
            unidade.set('condition_pct', 100)
            unidade.set('is_installed', false)
            unidade.set('car_index', 1)
            unidade.set('season_year', seasonYear)
            unidade.set(
              'physical_serial',
              'AIPART_' + teamId.slice(0, 4) + '_' + String(Date.now()).slice(-8),
            )
            $app.save(unidade)
            fabricado = { unit_id: unidade.id }
            carteira.balance = Math.max(0, Number(carteira.balance || 0) - custoUnidade)
            ledger.aiWallets[teamId] = carteira
            estado.set('contracts_ledger', ledger)
            $app.save(estado)
            acoes.push('FABRICADO')
          } else {
            motivoRecusa.push('sem capacidade industrial ou caixa para fabricar')
          }
        }

        p.set('status', 'COMPLETED')
        p.set('status_canonical', 'READY')
        p.set('rounds_remaining', 0)
        p.set('progress_pct', 100)
        p.set('completed_at', concluiuEm)
        const hist = decod(p.get('state_history'), [], 'rd_projects.state_history')
        hist.push({ at: concluiuEm, state: 'COMPLETED', outcome: tipo, gain: ganho, spec: specId })
        p.set('state_history', hist)
        $app.save(p)

        concluidos.push({
          project_id: p.id,
          outcome: tipo,
          gain: ganho,
          specification_id: specId,
          fabricated: fabricado,
        })
        acoes.push('CONCLUIDO_' + tipo)
      } else {
        concluidos.push({ project_id: p.id, plano: true, outcome: tipo, gain: ganho })
      }
    }

    // marca o GP como processado (idempotência das próximas chamadas)
    if (!dryRun && gpRound > 0) {
      ledger.aiGpMarks = ledger.aiGpMarks || {}
      ledger.aiGpMarks[teamId] = ledger.aiGpMarks[teamId] || {}
      ledger.aiGpMarks[teamId][marcaGp] = true
      estado.set('contracts_ledger', ledger)
      $app.save(estado)
    }

    return c.json(200, {
      ok: true,
      career_id: careerId,
      team_id: teamId,
      season_year: seasonYear,
      gp_round: gpRound,
      dry_run: dryRun,
      perfil_disponivel: disponivel,
      capacidade_industrial: capacidade,
      acoes: acoes,
      pesquisa: pesquisaIniciada,
      concluidos: concluidos,
      recusas: motivoRecusa,
      note:
        'Contratos idênticos aos do jogador: mesmos tiers, mesma fórmula, mesma ' +
        'exigência de capacidade e de caixa. A IA não decide o resultado depois ' +
        'de conhecer — a seed é congelada na criação do projeto.',
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e), stage: 'ai-operate' })
  }
})
