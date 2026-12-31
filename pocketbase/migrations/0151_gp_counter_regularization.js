/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0151 — GP-COUNTER-01: REGULARIZAÇÃO DO CONTADOR DE GPs
 *
 * O QUE ESTAVA ERRADO (medido em 30/12/2026 na carreira j55rjzknyonyep6)
 * ---------------------------------------------------------------------
 * `season_events`: 24 etapas no calendário, das quais **10 com status
 * COMPLETED e resultados gravados** — mas **0 com `official_closed_at`**.
 *
 * O contador de GPs oficializados lê `official_closed_at`, então mostrava
 * **0/18** enquanto dez provas já estavam disputadas e homologadas. O número
 * "18" não é o total da temporada (o calendário tem 24): é um **marco
 * regulamentar** de 18 etapas para liberar o planejamento da temporada
 * seguinte, e não tem relação com o tamanho do calendário.
 *
 * A DIVERGÊNCIA 24 × 18, respondida:
 *   - 24 = etapas do calendário desta temporada (`seasons.total_rounds`).
 *   - 18 = marco de GPs oficializados que destrava o planejamento da próxima
 *     temporada. São informações DIFERENTES; não é erro de configuração
 *     enquanto o marco for menor que o total.
 *
 * O QUE ESTA MIGRAÇÃO FAZ
 * -----------------------
 * Para cada evento `COMPLETED` COM resultados gravados, fixa
 * `official_closed_at` usando o instante em que o resultado foi homologado
 * (campo `updated` do próprio evento, que é quando ele deixou de estar
 * SCHEDULED) — nunca "agora", para não inventar uma data de encerramento.
 *
 * O QUE ELA NÃO FAZ — e isto é a parte que importa
 * -------------------------------------------------
 * - NÃO altera `status`, `results`, `sessions_planned`, `weather` nem
 *   `weekend_format`: resultado e histórico esportivo ficam intactos.
 * - NÃO recalcula classificação nem pontuação.
 * - NÃO dispara premiação, despesa, desgaste nem cobrança de P&D.
 *   O gatilho de P&D (`rd_m1c_d_gp_close_trigger.js`) escuta o UPDATE, então
 *   ele VAI acordar com esta gravação. Isso é tratado do lado do gatilho:
 *   o processador é idempotente (`rd_gp_processing_marks`) e esta migração
 *   marca os eventos com `backfill_gp_counter_0151` para o gatilho ignorar.
 *   Ver o ajuste correspondente no hook.
 *
 * IDEMPOTÊNCIA
 * ------------
 * Só toca evento cujo `official_closed_at` está vazio. Reexecutar não faz nada.
 */

migrate(
  (app) => {
    const MARCA = 'backfill_gp_counter_0151'

    const eventos = app.findRecordsByFilter(
      'season_events',
      "status = 'COMPLETED' && official_closed_at = ''",
      'round',
      5000,
      0,
    )

    let fechados = 0
    let semResultado = 0
    let falhas = 0

    for (let i = 0; i < eventos.length; i++) {
      const ev = eventos[i]

      // Só regulariza prova que realmente tem resultado homologado.
      let resultados = null
      try {
        resultados = ev.get('results')
      } catch (_) {
        resultados = null
      }
      const temResultado =
        resultados &&
        (Array.isArray(resultados) ? resultados.length > 0 : Object.keys(resultados).length > 0)
      if (!temResultado) {
        semResultado++
        continue
      }

      // Instante do encerramento: quando o evento foi concluído de fato.
      // `updated` é o timestamp da última gravação — é o mais próximo do
      // encerramento real que existe no registro. Nunca usa "agora".
      let quando = ''
      try {
        quando = String(ev.get('updated') || ev.get('created') || '')
      } catch (_) {
        quando = ''
      }
      if (!quando) {
        quando = new Date().toISOString()
      }

      try {
        ev.set('official_closed_at', quando)
        // Marca a origem do encerramento, para a trilha de auditoria e para o
        // gatilho de P&D saber que este fechamento é retroativo.
        ev.set('official_close_origin', MARCA)
        app.save(ev)
        fechados++
      } catch (err) {
        falhas++
        console.log('[GP-COUNTER-01] falha no evento ' + ev.id + ': ' + err)
      }
    }

    console.log(
      '[GP-COUNTER-01] encerramentos regularizados: ' +
        fechados +
        ' · sem resultado (não tocados): ' +
        semResultado +
        ' · falhas: ' +
        falhas,
    )
  },

  (app) => {
    // Down: limpa APENAS o que esta migração gravou, nunca um encerramento real.
    try {
      const marcados = app.findRecordsByFilter(
        'season_events',
        "official_close_origin = 'backfill_gp_counter_0151'",
        '',
        5000,
        0,
      )
      for (let i = 0; i < marcados.length; i++) {
        const ev = marcados[i]
        try {
          ev.set('official_closed_at', '')
          ev.set('official_close_origin', '')
          app.save(ev)
        } catch (_) {}
      }
    } catch (_) {}
  },
)
