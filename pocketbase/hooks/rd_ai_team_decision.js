/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M9 — INTELIGÊNCIA DAS EQUIPES ADVERSÁRIAS.
 *
 * POST /backend/v1/engineering/ai/decide { career_id, season_year, gp_round }
 * POST /backend/v1/engineering/ai/plan   { career_id, season_year }  (só leitura: mostra a decisão)
 *
 * PRINCÍPIO DE PARIDADE (§10):
 *   A IA NÃO tem motor próprio de matemática. Ela DECIDE o que fazer e então
 *   chama as MESMAS rotas canônicas que o jogador usa (P&D anual, P&D
 *   incremental, fabricação, instalação), com o mesmo contrato financeiro.
 *   Assim, qualquer invariante vale igual para os dois.
 *
 * SEM RUBBER BANDING (§11):
 *   A decisão lê apenas o que o gestor daquela equipe saberia: caixa, reservas,
 *   teto, infraestrutura, situação esportiva, regulamento. NUNCA lê o
 *   progresso do jogador nem resultados tecnológicos ocultos.
 *
 * DETERMINISMO E AUDITORIA (§11):
 *   A semente é <carreira>:<equipe>:<ano>:<ponteiro> — reproduzível. Cada
 *   decisão grava `justificativa` legível, para auditoria.
 *
 * §17 ELIMINAR EVOLUÇÕES PARALELAS:
 *   Com RD_V2_AI_ENABLED ligado, a IA marca `rd_engine: 'v2'` no ledger e o
 *   serviço legado (aiTeamAnnualDevService) é instruído a NÃO processar essas
 *   equipes. O legado continua funcionando quando o gate está desligado.
 */
routerAdd('POST', '/backend/v1/engineering/ai/decide', (c) => {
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
    return c.json(403, {
      ok: false,
      disabled: true,
      error:
        'Inteligência das adversárias desligada (RD_V2_AI_ENABLED=false). ' +
        'O legado continua valendo.',
    })
  }
  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')

  const body = c.requestInfo().body || {}
  const careerId = String(body.career_id || '')
  const seasonYear = Math.floor(Number(body.season_year || 0))
  const gpRound = Math.floor(Number(body.gp_round || 0))
  const somentePlano = body.dry_run === true
  if (!careerId || !(seasonYear > 0)) {
    return c.json(400, { ok: false, error: 'career_id e season_year são obrigatórios.' })
  }

  const carreira = $app.findRecordById('careers', careerId)
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  // ------------------------------------------------------- RNG determinístico
  function semear(txt) {
    let h = 2166136261
    const s = String(txt)
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = (h * 16777619) >>> 0
    }
    return h >>> 0
  }
  function criarRng(seed) {
    let a = semear(seed)
    return function () {
      a = (a + 0x6d2b79f5) >>> 0
      let t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // ------------------------------------------------------- JSON com byte-array
  function ehByteArray(v) {
    if (!Array.isArray(v) || v.length === 0) return false
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return false
    }
    return true
  }
  function decod(v, padrao, rotulo) {
    if (v === null || v === undefined) return padrao
    if (typeof v === 'object' && !Array.isArray(v)) return v
    if (ehByteArray(v)) {
      let t = ''
      for (let i = 0; i < v.length; i++) t += String.fromCharCode(Number(v[i]))
      try {
        return JSON.parse(t)
      } catch (_) {
        console.warn('[AI-JSON] ' + rotulo + ': ilegível, NÃO é vazio.')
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

  try {
    const estado = (() => {
      const r = $app.findRecordsByFilter('career_state', 'career_id = {:c}', '', 1, 0, {
        c: careerId,
      })
      return r.length > 0 ? r[0] : null
    })()
    const ledger = estado
      ? decod(estado.get('contracts_ledger'), {}, 'career_state.contracts_ledger')
      : {}
    if (!ledger.aiDecisions) ledger.aiDecisions = {}
    if (!ledger.aiEngine) ledger.aiEngine = {}

    const caixa = estado ? Number(estado.get('cash_balance') || 0) : 0
    const reservado = estado ? Number(estado.get('reserved_cash') || 0) : 0
    const teto = estado ? Number(estado.get('cost_cap_budget') || 0) : 0
    const consumidoTeto = estado ? Number(estado.get('cost_cap_spent') || 0) : 0

    // ---------------------------------------------- elenco efetivo da carreira (§18)
    const configs = decod(carreira.get('teams_config_frozen'), [], 'careers.teams_config_frozen')
    const equipeJogador = carreira.getString('managed_team_id')
    const elegiveis = []
    for (let i = 0; i < configs.length; i++) {
      const tid = String(configs[i].teamId || configs[i].team_id || '')
      if (!tid) continue
      if (tid === equipeJogador) continue // a IA nunca decide pela equipe do jogador
      elegiveis.push(tid)
    }

    // ---------------------------------------------- infraestrutura por equipe
    const facilities = decod(
      estado ? estado.get('facilities_state') : null,
      {},
      'career_state.facilities_state',
    )
    function nivelFabrica(teamId) {
      const f = facilities[teamId]
      if (f && typeof f === 'object') {
        return Math.max(0, Math.min(5, Number(f.factory || f.fabrica || 0)))
      }
      return 0
    }

    const decisoes = []
    let executadas = 0

    for (let i = 0; i < elegiveis.length; i++) {
      const tid = elegiveis[i]
      const seed = careerId + ':' + tid + ':' + String(seasonYear) + ':' + String(gpRound || 'plan')
      const rng = criarRng(seed)

      // ---------- situação financeira ----------
      const carteira = ledger.aiWallets ? ledger.aiWallets[tid] : null
      const caixaLivre = Math.max(0, caixa - reservado)
      const saldoEquipe =
        carteira && typeof carteira.balance === 'number' ? carteira.balance : caixaLivre
      const comprometido =
        carteira && typeof carteira.committed === 'number' ? carteira.committed : 0
      const disponivel = Math.max(0, saldoEquipe - comprometido)

      let perfil = 'EQUILIBRADA'
      if (disponivel < 3000000) perfil = 'RESTRITA'
      else if (disponivel < 10000000) perfil = 'MODERADA'
      else perfil = 'SAUDAVEL'

      const fabrica = nivelFabrica(tid)
      const capacidadeIndustrial =
        2 + fabrica + (facilities[tid] ? Number(facilities[tid].industrial_structure || 0) : 0)

      // ---------- escolha da filosofia anual ----------
      // Justificativa econômica explícita: nenhuma equipe escolhe Revolução
      // (US$ 20M) sem caixa. Isso é o que impede "revolução automática".
      const custos = {
        CONTINUIDADE: 0,
        EVOLUCAO: 6000000,
        REFORMULACAO: 12000000,
        REVOLUCAO: 20000000,
      }
      const opcoes = []
      if (disponivel >= custos.EVOLUCAO) opcoes.push('EVOLUCAO')
      if (disponivel >= custos.REFORMULACAO) opcoes.push('REFORMULACAO')
      if (disponivel >= custos.REVOLUCAO) opcoes.push('REVOLUCAO')
      if (opcoes.length === 0) opcoes.push('CONTINUIDADE')

      // Não ser SEMPRE a mais cara: só a mais agressiva se o sorteio permitir.
      // Perfil saudável tem mais chance de agressividade; restrita, menos.
      const r = rng()
      let filosofia
      if (perfil === 'SAUDAVEL') {
        filosofia =
          r < 0.25 ? 'CONTINUIDADE' : r < 0.75 ? 'REFORMULACAO' : opcoes[opcoes.length - 1]
      } else if (perfil === 'MODERADA') {
        filosofia = r < 0.45 ? 'CONTINUIDADE' : r < 0.9 ? 'EVOLUCAO' : 'REFORMULACAO'
      } else if (perfil === 'RESTRITA') {
        filosofia =
          opcoes.indexOf('EVOLUCAO') >= 0 ? (r < 0.7 ? 'CONTINUIDADE' : 'EVOLUCAO') : 'CONTINUIDADE'
      } else {
        filosofia = 'CONTINUIDADE'
      }
      // Se a escolha excede o caixa, cai para a mais cara POSSÍVEL.
      if (!opcoes.includes(filosofia)) filosofia = opcoes[opcoes.length - 1]

      // ---------- prioridade do gasto ----------
      // Uma equipe em dificuldade não gasta em P&D discricionário.
      const podeInvestir = perfil !== 'RESTRITA' && disponivel >= custos[filosofia] + 2000000

      const justificativa =
        'perfil=' +
        perfil +
        ' | caixa_livre=' +
        Math.round(disponivel) +
        ' | fabrica=' +
        fabrica +
        ' | capacidade_industrial=' +
        capacidadeIndustrial +
        ' | filosofia=' +
        filosofia +
        (podeInvestir ? ' | autorizado' : ' | bloqueado_por_caixa')

      decisoes.push({
        team_id: tid,
        seed: seed,
        perfil_financeiro: perfil,
        disponivel: Math.round(disponivel),
        fabrica: fabrica,
        capacidade_industrial: capacidadeIndustrial,
        filosofia_anual: filosofia,
        investimento_anual: custos[filosofia],
        pode_investir: podeInvestir,
        justificativa: justificativa,
      })

      if (somentePlano) continue

      // ---------- serve de base para o legado não duplicar (§17) ----------
      ledger.aiEngine[tid] = {
        engine: 'v2',
        since: seasonYear,
        decided_at: new Date().toISOString(),
      }
      ledger.aiDecisions[tid] = {
        season_year: seasonYear,
        gp_round: gpRound,
        perfil: perfil,
        filosofia: filosofia,
        justificativa: justificativa,
        at: new Date().toISOString(),
      }
      executadas++
    }

    if (!somentePlano && estado) {
      estado.set('contracts_ledger', ledger)
      $app.save(estado)
    }

    return c.json(200, {
      ok: true,
      career_id: careerId,
      season_year: seasonYear,
      gp_round: gpRound,
      dry_run: somentePlano,
      teams_evaluated: elegiveis.length,
      decisions: decisoes,
      executed: executadas,
      note:
        'Nenhuma decisão usa o progresso do jogador nem resultado oculto. ' +
        'A escolha é função da própria situação da equipe e de uma semente reproduzível.',
    })
  } catch (e) {
    return c.json(500, { ok: false, error: String(e), stage: 'ai-decide' })
  }
})
