/// <reference path="../pb_data/types.d.ts" />

/**
 * APEX 2.01 — MISSÃO 6 / M8 — NÚCLEO DE DESENVOLVIMENTO DA PU.
 *
 * DELIBERADAMENTE DENTRO DO CALLBACK (padrão comprovado nas missões anteriores):
 * funções de topo de arquivo e globalThis NÃO atravessam os contextos isolados
 * do JSVM. Cada hook que precisa do núcleo declara a própria cópia.
 *
 * O QUE ESTE NÚCLEO GARANTE:
 *   1. UMA evolução por versão-alvo, não uma por equipe cliente (§3).
 *      A chave do programa é <carreira>:<fabricante>:<anoAlvo>:v<n> — se o
 *      programa já existe, ele NÃO é re-sorteado.
 *   2. Determinismo por seed: a mesma carreira/fabricante/versão produz sempre
 *      o mesmo resultado, inclusive depois de recarregar ou reprocessar (§6).
 *   3. Resultado pode ser NEGATIVO (fracasso de conceito), respeitando envelope.
 *   4. Retornos decrescentes: quanto maior o nível atual, menos ganho esperado.
 *   5. Atributos nominais: quem usa a especificação recebe os MESMOS valores.
 */
routerAdd('POST', '/backend/v1/engineering/pu/program', (c) => {
  // ------------------------------------------------ gate (fail-closed)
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
  if (!flag('RD_V2_PU_ENABLED')) {
    return c.json(403, {
      ok: false,
      disabled: true,
      error: 'Desenvolvimento de PU desligado (RD_V2_PU_ENABLED=false). Nada foi gravado.',
    })
  }

  if (!c.auth) throw new UnauthorizedError('Usuário não autenticado.')
  const body = c.requestInfo().body || {}

  // ------------------------------------------------ decodificador JSON
  // Campos json chegam ao goja como ARRAY DE BYTES e Array.isArray responde
  // true para ele (aprendizado medido nas missões anteriores).
  function ehByteArray(v) {
    if (!Array.isArray(v) || v.length === 0) return false
    for (let i = 0; i < v.length; i++) {
      const n = Number(v[i])
      if (!(n >= 0 && n <= 255)) return false
    }
    return true
  }
  function decodificarJson(v, padrao, rotulo) {
    if (v === null || v === undefined) return padrao
    if (typeof v === 'object' && !Array.isArray(v)) return v
    if (ehByteArray(v)) {
      let txt = ''
      for (let i = 0; i < v.length; i++) txt += String.fromCharCode(Number(v[i]))
      try {
        return JSON.parse(txt)
      } catch (e) {
        console.warn('[PU-JSON] ' + String(rotulo) + ': byte-array ilegível. NÃO é vazio.')
        return padrao
      }
    }
    if (typeof v === 'string') {
      const s = v.trim()
      if (!s) return padrao
      try {
        return JSON.parse(s)
      } catch (e) {
        console.warn('[PU-JSON] ' + String(rotulo) + ': string ilegível. NÃO é vazio.')
        return padrao
      }
    }
    return padrao
  }

  // ------------------------------------------------ RNG determinístico
  // Mulberry32 com semente derivada de string — mesma família usada no motor
  // esportivo. Determinístico: mesma seed => mesma sequência.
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

  // ------------------------------------------------ amostragem triangular
  function triangular(rng, min, modo, max) {
    const u = rng()
    if (max <= min) return min
    const Fc = (modo - min) / (max - min)
    if (u < Fc) return min + Math.sqrt(u * (max - min) * (modo - min))
    return max - Math.sqrt((1 - u) * (max - min) * (max - modo))
  }
  function arred(x) {
    return Math.round(x * 100) / 100
  }

  // ------------------------------------------------ estratégias de PU
  // Coeficientes PRÓPRIOS da PU — NÃO são os de chassi transplantados.
  // Justificativa: uma PU é um conceito termodinâmico; o risco de um erro de
  // conceito é mais concentrado (ou funciona ou não) que o de um chassi, e o
  // retorno é mais estreito (a potência tem teto regulamentar de fluxo).
  const ESTRATEGIAS = {
    CONSERVADORA: {
      investimento: 4000000,
      gps: 4,
      env: [-1, 1, 2.5],
      erro: [-2, -1, 0],
      risco: 0.08,
    },
    EQUILIBRADA: {
      investimento: 7000000,
      gps: 5,
      env: [-2, 1.6, 4.5],
      erro: [-3.5, -1.8, 0],
      risco: 0.18,
    },
    AGRESSIVA: {
      investimento: 12000000,
      gps: 6,
      env: [-5, 2.6, 7],
      erro: [-6, -3, 0],
      risco: 0.34,
    },
  }

  function estrategiaDe(nome) {
    const k = String(nome || 'EQUILIBRADA').toUpperCase()
    return ESTRATEGIAS[k] || ESTRATEGIAS.EQUILIBRADA
  }

  // ------------------------------------------------ validação da entrada
  const careerId = String(body.career_id || '')
  const manufacturerKey = String(body.manufacturer_key || '')
  const targetYear = Math.floor(Number(body.target_season_year || 0))
  const fromYear = Math.floor(Number(body.from_season_year || 0))
  const strategyName = String(body.strategy || 'EQUILIBRADA').toUpperCase()
  const puRegulationId = String(body.pu_regulation_id || '')
  if (!careerId) return c.json(400, { ok: false, error: 'career_id é obrigatório.' })
  if (!manufacturerKey) return c.json(400, { ok: false, error: 'manufacturer_key é obrigatório.' })
  if (!(targetYear > 0)) return c.json(400, { ok: false, error: 'target_season_year inválido.' })
  if (!(fromYear > 0)) return c.json(400, { ok: false, error: 'from_season_year inválido.' })
  if (targetYear <= fromYear) {
    return c.json(400, { ok: false, error: 'A versão-alvo tem de ser de uma temporada futura.' })
  }

  // ------------------------------------------------ carreira e dono
  const carreira = $app.findRecordById('careers', careerId)
  if (!carreira) return c.json(404, { ok: false, error: 'Carreira não encontrada.' })
  const dono = carreira.getString('user_id')
  const papel = String(c.auth.get('role') || '').toUpperCase()
  if (dono !== c.auth.id && papel !== 'SUPERADMIN' && papel !== 'ADMIN') {
    throw new ForbiddenError('Acesso não autorizado a esta carreira.')
  }

  try {
    // --------------------------------------- fabricante (identidade da carreira)
    let fabricante = null
    const fs = $app.findRecordsByFilter(
      'power_unit_manufacturers',
      'career_id = {:c} && manufacturer_key = {:k}',
      '',
      1,
      0,
      { c: careerId, k: manufacturerKey },
    )
    if (fs.length > 0) {
      fabricante = fs[0]
    } else {
      const col = $app.findCollectionByNameOrId('power_unit_manufacturers')
      fabricante = new Record(col)
      fabricante.set('career_id', careerId)
      fabricante.set('user_id', dono)
      fabricante.set('manufacturer_key', manufacturerKey)
      fabricante.set('display_name', String(body.display_name || manufacturerKey))
      fabricante.set('nominal_power', Math.floor(Number(body.base_power || 85)))
      fabricante.set('nominal_reliability', Math.floor(Number(body.base_reliability || 90)))
      fabricante.set('engineering_level', Math.floor(Number(body.engineering_level || 3)))
      fabricante.set('history', [])
      $app.save(fabricante)
    }

    // --------------------------------------- versão atual = ponto de partida
    const specsExistentes = $app.findRecordsByFilter(
      'power_unit_specifications',
      'career_id = {:c} && manufacturer_key = {:k}',
      '-version_number',
      1,
      0,
      { c: careerId, k: manufacturerKey },
    )
    let versaoBase = 0
    let potenciaBase = Number(fabricante.get('nominal_power') || 85)
    let confiabilidadeBase = Number(fabricante.get('nominal_reliability') || 90)
    if (specsExistentes.length > 0) {
      const s = specsExistentes[0]
      versaoBase = Number(s.get('version_number') || 0)
      potenciaBase = Number(s.get('power') || potenciaBase)
      confiabilidadeBase = Number(s.get('reliability') || confiabilidadeBase)
    }
    const alvoVersao = versaoBase + 1

    // --------------------------------------- chave do programa (UMA por versão)
    // Esta é a peça central do §3: se existir uma equipe de fábrica e três
    // clientes, todos apontam para ESTE programa. Não há sorteio por cliente.
    // DEFEITO CORRIGIDO (medido no M8-05): a chave incluía o número da próxima
    // versão, que AVANÇA depois que o programa roda. Com isso, repetir a mesma
    // chamada gerava uma chave diferente e um programa novo a cada vez —
    // idempotência quebrada e evolução tecnológica infinita. A chave agora é
    // <carreira>:<fabricante>:<ano-alvo>: o programa de uma temporada existe
    // UMA vez por fabricante, e o número de versão é atribuído na criação.
    const programKey = careerId + ':' + manufacturerKey + ':' + String(targetYear)

    const existentes = $app.findRecordsByFilter(
      'power_unit_programs',
      'career_id = {:c} && program_key = {:k}',
      '',
      1,
      0,
      { c: careerId, k: programKey },
    )
    if (existentes.length > 0) {
      const p = existentes[0]
      return c.json(200, {
        ok: true,
        idempotent: true,
        program_id: p.id,
        program_key: programKey,
        status: p.getString('status'),
        result_specification_id: p.getString('result_specification_id') || null,
        message: 'Programa já existente — nenhum novo sorteio foi executado.',
      })
    }

    // --------------------------------------- sorteio determinístico
    const est = estrategiaDe(strategyName)
    const rng = criarRng(programKey)

    // RETORNOS DECRESCENTES: o nível de engenharia do fabricante e a potência
    // já alcançada reduzem o ganho esperado. Um fabricante no teto ganha menos.
    const nivel = Math.max(1, Math.min(5, Number(fabricante.get('engineering_level') || 3)))
    const fatorNivel = 1 + (nivel - 3) * 0.12 // 0.76 .. 1.24
    const saturacao = potenciaBase >= 92 ? 0.45 : potenciaBase >= 88 ? 0.7 : 1.0

    const erroConceito = rng() < est.risco
    const ganhoPotencia = erroConceito
      ? triangular(rng, est.erro[0], est.erro[1], est.erro[2])
      : triangular(rng, est.env[0], est.env[1], est.env[2])
    const deltaPotencia = arred(ganhoPotencia * fatorNivel * saturacao)
    // Confiabilidade anda em direção oposta ao ganho de potência: subir potência
    // tende a custar confiabilidade (trade-off termodinâmico real), mas nunca
    // abaixo de um piso utilizável.
    const deltaConfiabilidade = arred(-deltaPotencia * 0.35 + (rng() - 0.5) * 0.6)

    const novaPotencia = Math.max(60, Math.min(99, Math.round(potenciaBase + deltaPotencia)))
    const novaConfiabilidade = Math.max(
      55,
      Math.min(99, Math.round(confiabilidadeBase + deltaConfiabilidade)),
    )

    // --------------------------------------- persiste o programa
    const colProg = $app.findCollectionByNameOrId('power_unit_programs')
    const prog = new Record(colProg)
    prog.set('career_id', careerId)
    prog.set('user_id', dono)
    prog.set('manufacturer_key', manufacturerKey)
    prog.set('program_key', programKey)
    prog.set('from_season_year', fromYear)
    prog.set('target_season_year', targetYear)
    prog.set('target_version_number', alvoVersao)
    prog.set('pu_regulation_id', puRegulationId)
    prog.set('strategy', strategyName)
    prog.set('investment', est.investimento)
    prog.set('duration_gps', est.gps)
    prog.set('gps_elapsed', 0)
    prog.set('status', erroConceito ? 'FAILED_ABORTED' : 'COMPLETED')
    prog.set('outcome', {
      erro_conceito: erroConceito,
      delta_potencia: deltaPotencia,
      delta_confiabilidade: deltaConfiabilidade,
      potencia_resultante: novaPotencia,
      confiabilidade_resultante: novaConfiabilidade,
      fator_nivel: fatorNivel,
      saturacao: saturacao,
      seed: programKey,
    })
    prog.set('state_history', [
      { at: new Date().toISOString(), state: 'CREATED', strategy: strategyName },
      {
        at: new Date().toISOString(),
        state: erroConceito ? 'CONCEPT_FAILED' : 'CONCEPT_ACCEPTED',
        delta: deltaPotencia,
      },
    ])
    prog.set('completed_at', new Date().toISOString())
    $app.save(prog)

    // --------------------------------------- fracasso NÃO gera especificação
    if (erroConceito) {
      return c.json(200, {
        ok: true,
        idempotent: false,
        program_id: prog.id,
        program_key: programKey,
        status: 'FAILED_ABORTED',
        outcome: {
          erro_conceito: true,
          delta_potencia: deltaPotencia,
          delta_confiabilidade: deltaConfiabilidade,
        },
        message:
          'Erro de conceito: o programa foi encerrado sem gerar especificação. ' +
          'O investimento é perdido, exatamente como um fracasso real de P&D.',
      })
    }

    // --------------------------------------- especificação resultante
    const colSpec = $app.findCollectionByNameOrId('power_unit_specifications')
    const spec = new Record(colSpec)
    spec.set('career_id', careerId)
    spec.set('user_id', dono)
    spec.set('manufacturer_key', manufacturerKey)
    spec.set('season_year', targetYear)
    spec.set('version_number', alvoVersao)
    spec.set('version_label', 'V' + String(alvoVersao))
    spec.set('power', novaPotencia)
    spec.set('reliability', novaConfiabilidade)
    spec.set('pu_regulation_id', puRegulationId)
    spec.set('regulatory_status', 'VIGENTE')
    spec.set('program_key', programKey)
    spec.set('deltas', { power: deltaPotencia, reliability: deltaConfiabilidade })
    spec.set('origin_history', [
      {
        kind: 'PU_PROGRAM',
        program_key: programKey,
        at: new Date().toISOString(),
        strategy: strategyName,
      },
    ])
    spec.set('released_at', new Date().toISOString())
    spec.set('is_homologated', true)
    $app.save(spec)

    // --------------------------------------- programa aponta o resultado
    prog.set('result_specification_id', spec.id)
    $app.save(prog)

    // --------------------------------------- fabricante avança a tecnologia
    fabricante.set('nominal_power', novaPotencia)
    fabricante.set('nominal_reliability', novaConfiabilidade)
    fabricante.set('current_specification_id', spec.id)
    const hist = decodificarJson(fabricante.get('history'), [], 'manufacturers.history')
    hist.push({
      at: new Date().toISOString(),
      program_key: programKey,
      from_power: potenciaBase,
      to_power: novaPotencia,
      from_reliability: confiabilidadeBase,
      to_reliability: novaConfiabilidade,
      version: alvoVersao,
    })
    fabricante.set('history', hist)
    $app.save(fabricante)

    return c.json(200, {
      ok: true,
      idempotent: false,
      program_id: prog.id,
      program_key: programKey,
      specification_id: spec.id,
      version_number: alvoVersao,
      power: novaPotencia,
      reliability: novaConfiabilidade,
      delta_power: deltaPotencia,
      delta_reliability: deltaConfiabilidade,
      strategy: strategyName,
      outcome: 'CONCEPT_ACCEPTED',
    })
  } catch (e) {
    return c.json(500, {
      ok: false,
      error: String(e),
      stage: 'pu-program',
    })
  }
})
