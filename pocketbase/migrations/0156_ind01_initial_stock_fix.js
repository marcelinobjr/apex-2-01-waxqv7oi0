// pocketbase/migrations/0156_ind01_initial_stock_fix.js
// APEX 2.01 — IND-01 (v2): REGULARIZAÇÃO DO ESTOQUE INICIAL DE SOBRESSALENTES.
//
// POR QUE UMA SEGUNDA MIGRAÇÃO
// ----------------------------
// A 0155 aplicou sem erro e criou ZERO peças. O filtro
//   `career_id = {:c} && team_id = {:t} && is_installed = false`
// devolveu vazio para todas as 11 equipes, mesmo havendo 110 registros com
// `is_installed = false` no banco. Filtrar por campo booleano é frágil aqui;
// a própria 0150 (que funcionou) evitou o problema filtrando por campos de
// texto (career_id/team_id/component_type) — e mesmo assim só funcionou porque
// o campo do filtro era de texto.
//
// O que muda nesta versão:
//   1. A lista é feita por FILTRO DE TEXTO apenas (career_id e team_id);
//   2. `is_installed` é avaliado EM MEMÓRIA, com comparação tolerante — o valor
//      pode chegar como `true`/`false`, `"true"`/`"false"`, `1`/`0`. O que
//      importa para contar sobressalente é NÃO estar instalado.
//   3. A criação usa `set()` campo a campo, nunca `new Record(col)` com tudo de
//      uma vez, porque a 0155 não deixou rastro de erro no log (o save
//      provavelmente falhou em silêncio no cast de algum campo).
//
// REGRA (do dono) — por equipe, compartilhado pelos dois carros (car_index 0):
//   front_wing 4 · floor 1 · diffuser 1 · brakes 1
//   rear_wing 1 · gearbox 1 · sidepods 1 · suspension 1
//   ⇒ 11 sobressalentes, condição 100%, spec original V1, sem cobrança.
//
// IDEMPOTÊNCIA: cálculo por DIFERENÇA. Se já existem N sobressalentes da
// família, cria só (alvo - N). Reexecutar com o alvo atingido não cria nada.

migrate(
  (app) => {
    const ALVO = {
      front_wing: 4,
      floor: 1,
      diffuser: 1,
      brakes: 1,
      rear_wing: 1,
      gearbox: 1,
      sidepods: 1,
      suspension: 1,
    }
    const LABELS = {
      front_wing: 'Asa Dianteira',
      rear_wing: 'Asa Traseira',
      floor: 'Assoalho Venturi',
      diffuser: 'Difusor Traseiro',
      sidepods: 'Laterais & Radiadores',
      suspension: 'Suspensão Pushrod',
      brakes: 'Sistema de Freios Carbono',
      gearbox: 'Transmissão & Câmbio 8 Velocidades',
    }
    const TIPOS = [
      'front_wing',
      'rear_wing',
      'floor',
      'diffuser',
      'sidepods',
      'suspension',
      'brakes',
      'gearbox',
    ]

    // Comparação tolerante de booleano que chega do banco em formas variadas.
    function naoInstalado(rec) {
      let v = null
      try {
        v = rec.get('is_installed')
      } catch (_) {
        return true
      }
      if (v === true || v === 1) return false
      if (v === false || v === 0 || v === null || v === undefined) return true
      const s = String(v).trim().toLowerCase()
      if (s === 'true' || s === '1') return false
      return true
    }

    const col = app.findCollectionByNameOrId('car_components')
    const carreiras = app.findRecordsByFilter('careers', 'id != ""', '-created', 500, 0)

    let criadas = 0
    let equipes = 0
    let detalhe = ''

    for (let i = 0; i < carreiras.length; i++) {
      const carreira = carreiras[i]
      const careerId = String(carreira.id || '')
      const teamId = String(carreira.getString('managed_team_id') || '')
      const dono = String(carreira.getString('user_id') || '')
      if (!careerId || !teamId || !dono) continue
      let seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
      if (!seasonYear) seasonYear = Math.floor(Number(carreira.get('initial_year') || 2026))

      equipes++

      // Lista por TEXTO apenas (campos de texto são os únicos que o parser desta
      // instalação aceita com segurança), e classifica em memória.
      let existentes = []
      try {
        existentes = app.findRecordsByFilter(
          'car_components',
          'career_id = {:c} && team_id = {:t}',
          '',
          3000,
          0,
          { c: careerId, t: teamId },
        )
      } catch (err) {
        detalhe += ' [' + teamId + ': falha ao listar ' + err + ']'
        continue
      }

      const porTipo = {}
      let benchEncontrados = 0
      for (let e = 0; e < existentes.length; e++) {
        if (!naoInstalado(existentes[e])) continue
        const tipo = String(existentes[e].get('component_type') || '')
        porTipo[tipo] = (porTipo[tipo] || 0) + 1
        benchEncontrados++
      }

      for (let t = 0; t < TIPOS.length; t++) {
        const tipo = TIPOS[t]
        const alvo = ALVO[tipo]
        const atual = porTipo[tipo] || 0
        const faltam = alvo - atual
        if (faltam <= 0) continue

        for (let n = 1; n <= faltam; n++) {
          const serial =
            'PART-' +
            careerId.substring(0, 8) +
            '-' +
            seasonYear +
            '-IND01REG-' +
            tipo.toUpperCase() +
            '-R' +
            (atual + n)

          let jaExiste = false
          try {
            const achado = app.findRecordsByFilter(
              'car_components',
              'physical_serial = {:s}',
              '',
              1,
              0,
              { s: serial },
            )
            jaExiste = achado.length > 0
          } catch (_) {
            jaExiste = false
          }
          if (jaExiste) continue

          const agora = new Date().toISOString()
          try {
            const rec = new Record(col)
            rec.set('career_id', careerId)
            rec.set('user_id', dono)
            rec.set('team_id', teamId)
            rec.set('car_index', 0)
            rec.set('component_type', tipo)
            rec.set('component_name', LABELS[tipo] + ' Reserva')
            rec.set('level', 1)
            rec.set('condition_pct', 100)
            rec.set('physical_serial', serial)
            rec.set('season_year', seasonYear)
            rec.set('driver_id', '')
            rec.set('manufacturer_id', teamId)
            rec.set('status', 'AVAILABLE_BENCH')
            rec.set('mileage_km', 0)
            rec.set('penalty_incurred', false)
            rec.set('is_installed', false)
            rec.set('specification_id', '')
            rec.set('installation_history', [
              {
                car_index: 0,
                action: 'BENCH_ALLOCATION',
                timestamp: agora,
                reason:
                  'IND-01: estoque inicial de sobressalentes — ' +
                  LABELS[tipo] +
                  ' (spec original V1, 100%, sem cobrança, compartilhada pelos dois carros).',
              },
            ])
            rec.set('usage_history', [])
            app.save(rec)
            criadas++
          } catch (err) {
            detalhe += ' [' + tipo + ' ' + serial + ': ' + err + ']'
          }
        }
      }
    }

    console.log(
      '[IND-01-v2] sobressalentes criados: ' +
        criadas +
        ' · equipes: ' +
        equipes +
        ' · ocorrências: ' +
        (detalhe || 'nenhuma'),
    )
  },

  (app) => {
    try {
      const criados = app.findRecordsByFilter(
        'car_components',
        "physical_serial ~ 'IND01REG'",
        '',
        5000,
        0,
      )
      for (let i = 0; i < criados.length; i++) {
        try {
          app.delete(criados[i])
        } catch (_) {}
      }
    } catch (_) {}
  },
)
