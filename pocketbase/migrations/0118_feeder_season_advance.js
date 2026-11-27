/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0118: FEEDER-SEASON-ADVANCE-01 — alinha o ano da base ao ano da carreira.
 *
 * O DEFEITO
 * ---------
 * O dono: "na página 'Categorias de base' não estou vendo a temporada 2028".
 *
 * `career_state.contracts_ledger.feederState.currentSeasonYear` era gravado uma única
 * vez, na inicialização, e nunca mais atualizado. A página escolhe a temporada exibida
 * por esse campo (`feederPageService.buildFeederCategoryPage`) — então, mesmo com a F1
 * já em 2028, a base continuava mostrando 2027.
 *
 * A correção no código (v0.0.774) faz o ano avançar no fechamento de cada temporada.
 * Mas a carreira existente já está com o valor velho gravado: sem este conserto, ela
 * só passaria a funcionar na próxima virada.
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * Para cada carreira, compara `careers.current_year` (ou `season_year`) com
 * `feederState.currentSeasonYear`:
 *   - se a base está ATRASADA, avança para o ano da carreira e reabre os tiers
 *     (`currentRound = 0`, `isCompleted = false`);
 *   - se está IGUAL ou à frente, não toca em nada.
 *
 * O que NÃO é apagado: `processedSeasons`, `champions`, `historyByDriver`,
 * `roundResults` (histórico por temporada) e `gridDriverIds`.
 *
 * LEITURA: `getString` + `JSON.parse` — o `record.get()` de campo JSON nesta instância
 * devolve bytes ou um tipo Go que mente no `Array.isArray`.
 */

migrate(
  (app) => {
    let carreiras = []
    try {
      carreiras = app.findRecordsByFilter('careers', '1 = 1', '', 200, 0)
    } catch (err) {
      console.log('[0118] não consegui listar carreiras: ' + err)
      return
    }

    for (const car of carreiras) {
      // Ano atual da carreira: o campo é `current_year`; se ausente, deriva da temporada.
      let anoCarreira = car.getInt('current_year')
      if (!anoCarreira || anoCarreira <= 0) {
        try {
          const temporadas = app.findRecordsByFilter(
            'seasons',
            'career_id = "' + car.id + '"',
            '-year',
            1,
            0,
          )
          if (temporadas.length > 0) anoCarreira = temporadas[0].getInt('year')
        } catch (err) {
          console.log('[0118] carreira ' + car.id + ': sem temporada legível: ' + err)
        }
      }
      if (!anoCarreira || anoCarreira <= 0) {
        console.log('[0118] carreira ' + car.id + ': ano indeterminado, seguindo.')
        continue
      }

      // career_state da carreira
      let estados = []
      try {
        estados = app.findRecordsByFilter('career_state', 'career_id = "' + car.id + '"', '', 1, 0)
      } catch (err) {
        console.log('[0118] carreira ' + car.id + ': falha ao ler career_state: ' + err)
        continue
      }
      if (estados.length === 0) {
        console.log('[0118] carreira ' + car.id + ': sem career_state.')
        continue
      }
      const estado = estados[0]

      let ledger = {}
      try {
        ledger = JSON.parse(estado.getString('contracts_ledger') || '{}')
      } catch (err) {
        console.log('[0118] carreira ' + car.id + ': ledger ilegível, seguindo.')
        continue
      }
      const fs = ledger && ledger.feederState
      if (!fs) {
        console.log('[0118] carreira ' + car.id + ': sem feederState.')
        continue
      }

      const atual = Number(fs.currentSeasonYear) || 0
      if (atual >= anoCarreira) {
        console.log(
          '[0118] carreira ' +
            car.id +
            ': base já em ' +
            atual +
            ' (carreira ' +
            anoCarreira +
            ').',
        )
        continue
      }

      fs.currentSeasonYear = anoCarreira
      // Reabre os tiers para a temporada corrente. Sem isso, `isCompleted: true`
      // herdado de 2027 faria a tela tratar 2028 como encerrada.
      const tiers = fs.tiers || {}
      for (const tier of ['F3', 'F2']) {
        const t = tiers[tier]
        if (!t) continue
        t.currentRound = 0
        t.isCompleted = false
        // NÃO zerar `standings`/`roundResults`: histórico por temporada.
      }

      ledger.feederState = fs
      estado.set('contracts_ledger', ledger)
      app.save(estado)
      console.log(
        '[0118] carreira ' +
          car.id +
          ': base ' +
          atual +
          ' -> ' +
          anoCarreira +
          ' (tiers reabertos).',
      )
    }
  },
  (app) => {
    // Down no-op: voltar o ano da base reintroduziria o defeito que esconde 2028.
    console.log('[0118 down] no-op: não retrocedemos o ano das categorias de base.')
  },
)
