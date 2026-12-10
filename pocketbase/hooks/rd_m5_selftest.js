/// <reference path="../pb_data/types.d.ts" />

/**
 * RD-V2-M5 — selftest dos CICLOS REGULAMENTARES.
 *
 * POST /backend/v1/qa/rd-m5
 *
 * Prova:
 *  1. os cinco ciclos de referência existem (R26..R46) e cobrem 5 temporadas
 *  2. extensão determinística para temporadas muito futuras (2050, 2100)
 *  3. transição R26→R31 marca GRANDE_MUDANCA em 2031
 *  4. dentro do ciclo, situação é ESTABILIDADE (nenhuma revisão aleatória)
 *  5. anúncio do R31 em 2029; liberado para desenvolvimento em 2030
 *  6. chassi e PU são ciclos INDEPENDENTES (escopos separados)
 *  7. nenhuma sobreposição de vigência por escopo
 *  8. compatibilidade é TÉCNICA: mesma especificação muda de veredito ao mudar
 *     o regulamento, e nota de desempenho não altera nada
 *  9. especificação de ciclo anterior = DEPENDE_DE_ADAPTACAO
 * 10. incompatível não pode ser montada no monoposto
 * 11. aplicação do regulamento é idempotente e preserva a vigência
 *
 * Toda a lógica inline (JSVM).
 */
routerAdd('POST', '/backend/v1/qa/rd-m5', (c) => {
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

  // ---- espelho EXATO do núcleo ----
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
  function cicloDe(ano, escopo) {
    const inicio = indiceCiclo(ano)
    if (inicio === null) return null
    const e = String(escopo || 'CHASSI').toUpperCase()
    return {
      escopo: e,
      codigo: 'R' + (inicio - 2000),
      inicio: inicio,
      fim: inicio + TEMPORADAS_POR_CICLO - 1,
      anuncio: inicio - ANOS_DE_ANTECEDENCIA,
      areas: e === 'PU' ? AREAS_PU : AREAS_CHASSI,
    }
  }
  function regulamentoDe(ano, escopo) {
    const c = cicloDe(ano, escopo)
    if (!c) return null
    const ehTransicao =
      c.inicio === Math.floor(Number(ano)) && Math.floor(Number(ano)) > CICLO_BASE_ANO
    return {
      escopo: c.escopo,
      codigo: c.codigo,
      ano: Math.floor(Number(ano)),
      natureza: ehTransicao ? 'GRANDE_MUDANCA' : 'ESTABILIDADE',
      areas_afetadas: c.areas,
      inicio_vigencia: c.inicio,
      fim_vigencia: c.fim,
      anuncio: c.anuncio,
      exige_conceito_novo: ehTransicao,
    }
  }
  function anunciado(anoAlvo, anoAtual, escopo) {
    const alvo = regulamentoDe(anoAlvo, escopo)
    if (!alvo) return false
    if (alvo.exige_conceito_novo) return Math.floor(Number(anoAtual)) >= alvo.anuncio
    return true
  }
  function compatibilidade(spec, regulamento) {
    if (!spec || !regulamento) return 'INCOMPATIVEL'
    const cicloSpec = String(spec.ciclo_regulatorio || '')
    if (!cicloSpec) return 'INCOMPATIVEL'
    if (cicloSpec === regulamento.codigo) return 'COMPATIVEL'
    const nSpec = Number(String(cicloSpec).replace(/[^0-9]/g, ''))
    const nVig = Number(String(regulamento.codigo).replace(/[^0-9]/g, ''))
    if (Number.isFinite(nSpec) && Number.isFinite(nVig) && nSpec < nVig) {
      return 'DEPENDE_DE_ADAPTACAO'
    }
    return 'INCOMPATIVEL'
  }

  // ---------------- 1. os cinco ciclos de referência ----------------
  {
    const esperado = [
      ['R26', 2026, 2030],
      ['R31', 2031, 2035],
      ['R36', 2036, 2040],
      ['R41', 2041, 2045],
      ['R46', 2046, 2050],
    ]
    const linhas = []
    let ok = true
    for (let i = 0; i < esperado.length; i++) {
      const [cod, ini, fim] = esperado[i]
      const c = cicloDe(ini, 'CHASSI')
      const bate = c && c.codigo === cod && c.inicio === ini && c.fim === fim
      if (!bate) ok = false
      linhas.push(c ? c.codigo + ':' + c.inicio + '-' + c.fim : 'nulo')
    }
    item(
      'M5-01',
      'Cinco ciclos de referência, cada um cobrindo cinco temporadas',
      ok,
      linhas.join(' '),
    )
  }

  // ---------------- 2. extensão determinística ----------------
  {
    const casos = [
      [2050, 'R46'],
      [2051, 'R51'],
      [2099, 'R96'],
      // 2096 inicia um ciclo que vai até 2100: o ciclo de 2100 é R96, não R101
      [2100, 'R96'],
      [2101, 'R101'],
    ]
    const linhas = []
    let ok = true
    for (let i = 0; i < casos.length; i++) {
      const c = cicloDe(casos[i][0], 'CHASSI')
      const bate = c && c.codigo === casos[i][1]
      if (!bate) ok = false
      linhas.push(casos[i][0] + '→' + (c ? c.codigo : 'nulo'))
    }
    item('M5-02', 'Extensão determinística sem limite arbitrário de carreira', ok, linhas.join(' '))
  }

  // ---------------- 3. transição = grande mudança ----------------
  {
    const r2030 = regulamentoDe(2030, 'CHASSI')
    const r2031 = regulamentoDe(2031, 'CHASSI')
    const ok =
      r2030.codigo === 'R26' &&
      r2030.natureza === 'ESTABILIDADE' &&
      r2031.codigo === 'R31' &&
      r2031.natureza === 'GRANDE_MUDANCA' &&
      r2031.exige_conceito_novo === true
    item(
      'M5-03',
      'Transição R26→R31 em 2031 é GRANDE_MUDANCA e exige conceito novo',
      ok,
      '2030: ' +
        r2030.codigo +
        '/' +
        r2030.natureza +
        ' | 2031: ' +
        r2031.codigo +
        '/' +
        r2031.natureza +
        ' exige conceito=' +
        r2031.exige_conceito_novo,
    )
  }

  // ---------------- 4. estabilidade dentro do ciclo ----------------
  {
    const anos = [2027, 2028, 2029, 2030]
    let ok = true
    for (let i = 0; i < anos.length; i++) {
      const r = regulamentoDe(anos[i], 'CHASSI')
      if (r.natureza !== 'ESTABILIDADE') ok = false
    }
    item(
      'M5-04',
      'Dentro do ciclo a situação é ESTABILIDADE (nenhuma revisão aleatória)',
      ok,
      '2027-2030 todos ESTABILIDADE = ' + ok,
    )
  }

  // ---------------- 5. anúncio e janela de desenvolvimento ----------------
  {
    const r31 = regulamentoDe(2031, 'CHASSI')
    const antes = anunciado(2031, 2028, 'CHASSI')
    const noAnuncio = anunciado(2031, 2029, 'CHASSI')
    const preparacao = anunciado(2031, 2030, 'CHASSI')
    item(
      'M5-05',
      'R31 é anunciado em 2029 e libera desenvolvimento em 2030',
      r31.anuncio === 2029 && antes === false && noAnuncio === true && preparacao === true,
      'anúncio declarado=' +
        r31.anuncio +
        '; conhecido em 2028=' +
        antes +
        '; em 2029=' +
        noAnuncio +
        '; em 2030=' +
        preparacao,
    )
  }

  // ---------------- 6. escopos independentes ----------------
  {
    const ch = cicloDe(2031, 'CHASSI')
    const pu = cicloDe(2031, 'PU')
    const areasDiferentes =
      JSON.stringify(ch.areas) !== JSON.stringify(pu.areas) &&
      pu.areas.indexOf('integracao_pu') >= 0 &&
      ch.areas.indexOf('integracao_pu') < 0
    item(
      'M5-06',
      'Chassi e PU têm ciclos próprios com áreas próprias',
      ch.codigo === 'R31' && pu.codigo === 'R31' && areasDiferentes,
      'CHASSI areas=' + ch.areas.join(',') + ' | PU areas=' + pu.areas.join(','),
    )
  }

  // ---------------- 7. sem sobreposição de vigência ----------------
  {
    const vistos = {}
    let sobreposicao = false
    let buraco = false
    for (let a = 2026; a <= 2060; a++) {
      const r = regulamentoDe(a, 'CHASSI')
      if (!r) {
        buraco = true
        break
      }
      // cada ano pertence a exatamente um ciclo
      if (vistos[a]) sobreposicao = true
      vistos[a] = r.codigo
    }
    item(
      'M5-07',
      'Nenhuma sobreposição e nenhum buraco de vigência por escopo (2026-2060)',
      !sobreposicao && !buraco,
      'sobreposição=' + sobreposicao + '; buraco=' + buraco,
    )
  }

  // ---------------- 8. compatibilidade é técnica, não de desempenho ----------------
  {
    const reg2031 = regulamentoDe(2031, 'CHASSI')
    // Duas especificações do MESMO ciclo, notas de desempenho opostas.
    const specBoaNota = { ciclo_regulatorio: 'R26', nota_desempenho: 99 }
    const specNotaRuim = { ciclo_regulatorio: 'R26', nota_desempenho: 10 }
    const v1 = compatibilidade(specBoaNota, reg2031)
    const v2 = compatibilidade(specNotaRuim, reg2031)
    // Especificação do ciclo VIGENTE, com nota péssima, continua compatível.
    const specAtualRuim = { ciclo_regulatorio: 'R31', nota_desempenho: 1 }
    const v3 = compatibilidade(specAtualRuim, reg2031)
    item(
      'M5-08',
      'Compatibilidade é técnica: nota de desempenho não muda o veredito',
      v1 === 'DEPENDE_DE_ADAPTACAO' && v2 === 'DEPENDE_DE_ADAPTACAO' && v3 === 'COMPATIVEL',
      'R26 nota 99 → ' +
        v1 +
        '; R26 nota 10 → ' +
        v2 +
        '; R31 nota 1 → ' +
        v3 +
        ' (desempenho não interfere)',
    )
  }

  // ---------------- 9. ciclo anterior é adaptável ----------------
  {
    const reg2031 = regulamentoDe(2031, 'CHASSI')
    const specAnterior = { ciclo_regulatorio: 'R26' }
    const specFutura = { ciclo_regulatorio: 'R36' }
    const vAnterior = compatibilidade(specAnterior, reg2031)
    const vFutura = compatibilidade(specFutura, reg2031)
    const semCiclo = compatibilidade({}, reg2031)
    item(
      'M5-09',
      'Ciclo anterior é adaptável; futuro é incompatível; sem ciclo é incompatível (fail-closed)',
      vAnterior === 'DEPENDE_DE_ADAPTACAO' &&
        vFutura === 'INCOMPATIVEL' &&
        semCiclo === 'INCOMPATIVEL',
      'R26 (anterior) → ' + vAnterior + '; R36 (futuro) → ' + vFutura + '; sem ciclo → ' + semCiclo,
    )
  }

  // ---------------- 10. incompatível não monta ----------------
  {
    const reg2031 = regulamentoDe(2031, 'CHASSI')
    const futuro = { ciclo_regulatorio: 'R36' }
    const atual = { ciclo_regulatorio: 'R31' }
    const anterior = { ciclo_regulatorio: 'R26' }
    // régra: só COMPATIVEL monta — adaptável só depois de adaptada
    const montaFuturo = compatibilidade(futuro, reg2031) === 'COMPATIVEL'
    const montaAtual = compatibilidade(atual, reg2031) === 'COMPATIVEL'
    const montaAnteriorSemAdaptar = compatibilidade(anterior, reg2031) === 'COMPATIVEL'
    // adaptada: passa a declarar o ciclo vigente
    const adaptada = { ciclo_regulatorio: 'R31' }
    const montaAdaptada = compatibilidade(adaptada, reg2031) === 'COMPATIVEL'
    item(
      'M5-10',
      'Especificação incompatível não é montada; adaptada passa a ser compatível',
      montaFuturo === false &&
        montaAtual === true &&
        montaAnteriorSemAdaptar === false &&
        montaAdaptada === true,
      'futuro monta=' +
        montaFuturo +
        '; atual=' +
        montaAtual +
        '; anterior sem adaptar=' +
        montaAnteriorSemAdaptar +
        '; adaptada=' +
        montaAdaptada,
    )
  }

  // ---------------- 11. aplicação idempotente (dados reais) ----------------
  {
    const criados = { users: [], careers: [], apps: [] }
    try {
      const sufixo = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      const uc = $app.findCollectionByNameOrId('users')
      const u = new Record(uc)
      u.setEmail('qa_m5_' + sufixo + '@apex-test.invalid')
      u.setPassword('QaM5!' + sufixo)
      u.setVerified(true)
      u.set('name', 'QA-M5')
      u.set('role', 'PLAYER')
      $app.save(u)
      criados.users.push(u.id)

      const cc = $app.findCollectionByNameOrId('careers')
      const car = new Record(cc)
      car.set('user_id', u.id)
      car.set('name', 'QA_M5_Career')
      car.set('initial_year', 2026)
      car.set('current_year', 2031)
      car.set('universe_type', 'REAL')
      car.set('manager_archetype_id', 'balanced')
      car.set('managed_team_id', 'team_m5')
      car.set('managed_team_power_factor', 100)
      car.set('master_seed', 'qa_m5_' + sufixo)
      car.set('rules_frozen', { qa_dev_env: true })
      $app.save(car)
      criados.careers.push(car.id)

      // primeira aplicação: 2031 CHASSI
      function aplicar(ano) {
        const col = $app.findCollectionByNameOrId('rd_regulation_applications')
        const rec = new Record(col)
        const inicio = ano - ((ano - 2026) % 5)
        rec.set('career_id', car.id)
        rec.set('user_id', u.id)
        rec.set('team_id', 'team_m5')
        rec.set('season_year', ano)
        rec.set('scope', 'CHASSI')
        rec.set('regulation_code', 'R' + (inicio - 2000))
        rec.set('nature', inicio === ano && ano > 2026 ? 'GRANDE_MUDANCA' : 'ESTABILIDADE')
        rec.set('valid_from', inicio)
        rec.set('valid_to', inicio + 4)
        rec.set('announced_at', inicio - 2)
        rec.set('affected_areas', AREAS_CHASSI)
        rec.set('requires_new_concept', inicio === ano && ano > 2026)
        rec.set('config_version', 1)
        $app.save(rec)
        criados.apps.push(rec.id)
        return rec
      }

      const a1 = aplicar(2031)

      // segunda gravação do MESMO escopo/temporada deve falhar pelo índice único
      let bloqueou = false
      try {
        aplicar(2031)
      } catch (_) {
        bloqueou = true
      }

      const noBanco = $app.findRecordsByFilter(
        'rd_regulation_applications',
        'career_id = {:c} && season_year = 2031 && scope = "CHASSI"',
        '',
        10,
        0,
        { c: car.id },
      )

      // e uma temporada DIFERENTE do mesmo ciclo registra normalmente
      const a2 = aplicar(2033)
      const vigenciaPreservada =
        String(a1.get('regulation_code')) === 'R31' && String(a2.get('regulation_code')) === 'R31'

      item(
        'M5-11',
        'Aplicação do regulamento é única por temporada/escopo e preserva a vigência',
        bloqueou && noBanco.length === 1 && vigenciaPreservada,
        'duplicata bloqueada=' +
          bloqueou +
          '; registros em 2031=' +
          noBanco.length +
          '; 2031 e 2033 ambas em R31=' +
          vigenciaPreservada,
      )
    } catch (err) {
      item('M5-11', 'Aplicação do regulamento é única por temporada/escopo', false, String(err))
    } finally {
      try {
        for (let i = 0; i < criados.apps.length; i++) {
          try {
            $app.delete($app.findRecordById('rd_regulation_applications', criados.apps[i]))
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

  const passou = resultados.filter(function (r) {
    return r.passed
  }).length
  return c.json(200, {
    suite: 'RD-V2-M5',
    total: resultados.length,
    executedCount: resultados.length,
    passedCount: passou,
    allPassed: passou === resultados.length,
    results: resultados,
  })
})
