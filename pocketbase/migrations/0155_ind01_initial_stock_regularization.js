/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0155 — IND-01: REGULARIZAÇÃO DO ESTOQUE INICIAL DE SOBRESSALENTES
 *
 * O QUE ESTAVA ERRADO (medido em 31/12/2026, carreira j55rjzknyonyep6)
 * ---------------------------------------------------------------------
 * As 11 equipes tinham 28 peças cada (2 instaladas de cada uma das 8 famílias
 * não-PU + 2 asas traseiras e assoalho/difusor extras + 6 motores), e **zero
 * sobressalentes de asa dianteira, traseira, laterais, suspensão, freios e
 * transmissão**. O estoque de reserva simplesmente não existia: qualquer peça
 * danificada deixava o carro sem reposição, e o jogador era obrigado a parar.
 *
 * A REGRA DO DONO (IND-01)
 * ------------------------
 * Por equipe:
 *   - **4 asas dianteiras** de sobressalente — que é o TOTAL inicial desse
 *     tipo, não 4 unidades adicionais sobre uma unidade padrão;
 *   - **1 sobressalente de cada um dos demais tipos** elegíveis;
 *   - estoque **compartilhado pelos dois carros** da equipe (car_index 0);
 *   - condição **100%**, especificação **original V1** da equipe;
 *   - **identificadores individuais**;
 *   - disponíveis para instalação (AVAILABLE_BENCH, is_installed false);
 *   - registradas no inventário;
 *   - **sem cobrança retroativa**;
 *   - concedidas **uma única vez por carreira e equipe**.
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * Para cada carreira com equipe, para cada uma das 8 famílias não-PU, confere
 * quantos sobressalentes da família já existem (**is_installed = false**) e
 * cria apenas a DIFERENÇA até o alvo da regra acima. Nada de peça instalada é
 * tocado; nenhuma peça existente é alterada.
 *
 * IDEMPOTÊNCIA — a prova que importa
 * ----------------------------------
 * O cálculo é por DIFERENÇA, não por "já concedeu?". Rodar duas vezes:
 *   1ª vez: cria 11 sobressalentes por equipe;
 *   2ª vez: encontra 11, faltam 0, não cria nada.
 * Carreira que já tenha sobressalentes (por exemplo, comprados depois desta
 * migração) também não é duplicada — só completa o que faltar.
 *
 * O QUE ELA NÃO FAZ
 * -----------------
 * - Não cobra: nada toca `career_receipts`, `cash_balance`, `reserved_cash`
 *   nem `cost_cap_spent`. As peças iniciais são concedidas, não compradas.
 * - Não altera peças existentes (condição, quilometragem, histórico).
 * - Não mexe em motores (PU tem cota própria, fora deste estoque).
 * - Não cria ordem industrial: a peça nasce pronta, com condição 100%.
 *
 * MARCA DE ORIGEM
 * ---------------
 * O serial carrega `IND01REG` para que a concessão seja reconhecível e nunca
 * confundida com uma peça fabricada pelo jogador:
 *   `PART-<carreira8>-<ano>-IND01REG-<TIPO>-R<n>`
 */

migrate(
  (app) => {
    // Alvo de sobressalentes por família (regra IND-01 do dono).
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

    const col = app.findCollectionByNameOrId('car_components')
    const carreiras = app.findRecordsByFilter('careers', 'id != ""', '-created', 500, 0)

    let criadas = 0
    let equipes = 0
    let puladas = 0

    for (let i = 0; i < carreiras.length; i++) {
      const carreira = carreiras[i]
      const careerId = String(carreira.id || '')
      const teamId = String(carreira.getString('managed_team_id') || '')
      const dono = String(carreira.getString('user_id') || '')
      if (!careerId || !teamId || !dono) {
        puladas++
        continue
      }
      let seasonYear = Math.floor(Number(carreira.get('current_year') || 0))
      if (!seasonYear) seasonYear = Math.floor(Number(carreira.get('initial_year') || 2026))

      // Só a equipe do jogador recebe regularização: é a que ele opera.
      equipes++

      // Conta os sobressalentes que já existem, por família, nesta carreira+equipe.
      const existentes = app.findRecordsByFilter(
        'car_components',
        'career_id = {:c} && team_id = {:t} && is_installed = false',
        '',
        2000,
        0,
        { c: careerId, t: teamId },
      )
      const porTipo = {}
      for (let e = 0; e < existentes.length; e++) {
        const tipo = String(existentes[e].get('component_type') || '')
        porTipo[tipo] = (porTipo[tipo] || 0) + 1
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

          // Guarda extra: serial já existe? (carreira regularizada antes)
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
                ' de reserva vinculada à equipe (spec original V1, 100%, sem cobrança).',
            },
          ])
          rec.set('usage_history', [])

          try {
            app.save(rec)
            criadas++
          } catch (err) {
            console.log(
              '[IND-01] falha ao criar sobressalente ' + tipo + ' (' + serial + '): ' + err,
            )
          }
        }
      }
    }

    console.log(
      '[IND-01] regularização do estoque inicial: ' +
        criadas +
        ' sobressalentes criados · ' +
        equipes +
        ' equipes de jogador processadas · ' +
        puladas +
        ' carreiras sem equipe/dono ignoradas.',
    )
  },

  (app) => {
    // Down: remove APENAS os sobressalentes que esta migração criou, pelo serial.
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
