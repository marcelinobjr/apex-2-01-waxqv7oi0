/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0148: APEX_21 / R03 — RELÓGIO DO JOGO (fonte temporal única por carreira)
 *
 * POR QUE
 * -------
 * A missão APEX_21 exige uma Central de Carreira que saiba em que DIA do jogo o
 * jogador está e que avance cronologicamente. Antes desta migração o projeto
 * NÃO tinha data de jogo: o calendário guarda rodada e circuito sem datas, e
 * `seasons` guarda apenas `current_round`. A fase esportiva podia ser derivada
 * de `season_events.results.weekendProgress`, mas não havia eixo temporal
 * contínuo nem como "avançar um dia".
 *
 * DESENHO
 * -------
 * Uma única fonte de verdade por carreira, na própria `career_state` (1 registro
 * por carreira, índice único já existente). Nada de coleção paralela de tempo.
 *
 * - `game_date`      data corrente do jogo (AAAA-MM-DD, monotônica).
 * - `game_clock`     JSON com o resto do estado temporal.
 *
 * O calendário de datas é GERADO a partir do calendário real da carreira
 * (`careers.calendar_frozen`), nunca fixo em código. Carreira sem calendário
 * congelado recebe agenda vazia e a Central mostra estado indisponível — não
 * inventamos GP.
 *
 * SEGURANÇA
 * ---------
 * - Campos novos, sem tocar em campo existente.
 * - Backfill apenas PREENCHE o que está vazio; nunca sobrescreve data gravada.
 * - Nenhum dado esportivo é recalculado: pontos, resultados, finanças e
 *   desgaste continuam pertencendo aos serviços que já os processam.
 */

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('career_state')

    // --- 1. data corrente do jogo (texto AAAA-MM-DD: ordena como data e é
    //        imune a fuso horário, o defeito clássico de `date` aqui: um jogo
    //        gravado 23h em Brasília não pode "voltar" um dia).
    if (!collection.fields.getByName('game_date')) {
      collection.fields.add(
        new TextField({
          name: 'game_date',
          required: false,
          min: 0,
          max: 10,
          pattern: '^$|^\\d{4}-\\d{2}-\\d{2}$',
        }),
      )
    }

    // --- 2. estado temporal e agenda projetada
    if (!collection.fields.getByName('game_clock')) {
      collection.fields.add(
        new JSONField({
          name: 'game_clock',
          required: false,
          maxSize: 1048576,
        }),
      )
    }

    app.save(collection)

    // --- 3. Backfill: só preenche carreiras sem data.
    const states = app.findRecordsByFilter(
      'career_state',
      "game_date = '' || game_date = null",
      '',
      0,
      0,
    )
    let preenchidos = 0

    for (const state of states) {
      const careerId = state.getString('career_id')
      if (!careerId) continue

      let career = null
      try {
        career = app.findRecordById('careers', careerId)
      } catch (_) {
        continue
      }

      const currentYear = career.getInt('current_year') || career.getInt('initial_year') || 2026

      // Rodada corrente: temporada do ano.
      let currentRound = 1
      let totalRounds = 24
      try {
        // IDs do PocketBase são [a-z0-9]{15}: interpolação segura, sem bind.
        const seasons = app.findRecordsByFilter(
          'seasons',
          'career_id = "' + careerId + '" && year = ' + currentYear,
          '-created',
          1,
          0,
        )
        if (seasons.length > 0) {
          currentRound = seasons[0].getInt('current_round') || 1
          totalRounds = seasons[0].getInt('total_rounds') || 24
        }
      } catch (_) {
        /* sem temporada: mantém o padrão, sem inventar */
      }

      // Data derivada: o calendário começa em meados de março do ano corrente e
      // cada rodada ocupa uma semana. É PROJEÇÃO da agenda, não fato esportivo:
      // os resultados continuam vindo de season_events.
      const start = new Date(Date.UTC(currentYear, 2, 8)) // 8 de março
      const roundDate = new Date(start.getTime() + (currentRound - 1) * 7 * 86400000)
      const between = new Date(roundDate.getTime() - 4 * 86400000)
      const iso = between.toISOString().slice(0, 10)

      state.set('game_date', iso)
      state.set('game_clock', {
        version: 1,
        seasonYear: currentYear,
        currentRound: currentRound,
        totalRounds: totalRounds,
        lastAdvanceAt: '',
        lastAdvanceKind: '',
        lastReceiptKey: '',
        agenda: [],
        backfilledAt: new Date().toISOString(),
      })

      app.save(state)
      preenchidos = preenchidos + 1
    }

    console.log(
      '[APEX_21/R03] career_state: game_date + game_clock criados; carreiras preenchidas: ' +
        preenchidos,
    )
  },

  (app) => {
    // Down: remove apenas os campos criados aqui. Nenhum dado esportivo é tocado.
    const collection = app.findCollectionByNameOrId('career_state')
    collection.fields.removeByName('game_date')
    collection.fields.removeByName('game_clock')
    app.save(collection)
  },
)
