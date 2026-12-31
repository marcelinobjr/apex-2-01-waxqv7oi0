/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0152 — GP-COUNTER-02: campo de origem do encerramento oficial
 *
 * POR QUE
 * -------
 * A 0151 regularizou `official_closed_at` das dez provas já disputadas, e o
 * gatilho de P&D (`rd_m1c_d_gp_close_trigger.js`) precisa distinguir um
 * ENCERRAMENTO REAL de um ENCERRAMENTO RETROATIVO de regularização — porque o
 * dono vetou explicitamente efeito econômico retroativo ("Não disparar
 * novamente premiações, despesas, desgaste ou cobranças de P&D referentes aos
 * GPs anteriores").
 *
 * A 0151 tentou gravar `official_close_origin`, mas **o campo não existia na
 * coleção**: o PocketBase descartou o valor em silêncio e a guarda do gatilho
 * ficaria sem efeito, deixando os dez GPs prontos para processar P&D de uma
 * vez. Medido depois de publicar: `official_close_origin` vazio em 10 de 10.
 *
 * Esta migração CRIA o campo e MARCA os dez encerramentos da regularização.
 *
 * IDEMPOTÊNCIA: criar o campo é idempotente (ignora se já existe) e a marcação
 * só toca evento cujo campo está vazio e cujo encerramento veio da 0151.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('season_events')

    // 1. Cria o campo, se ainda não existir.
    let jaTem = false
    try {
      col.fields.getByName('official_close_origin')
      jaTem = true
    } catch (_) {
      jaTem = false
    }
    if (!jaTem) {
      col.fields.add(
        new TextField({
          name: 'official_close_origin',
          max: 64,
        }),
      )
      app.save(col)
      console.log('[GP-COUNTER-02] campo official_close_origin criado.')
    }

    // 2. Marca os encerramentos que vieram da regularização do contador.
    //    Critério: TEM encerramento e ele é anterior a esta migração — os dez
    //    da 0151. Encerramentos futuros nascem vazios e são reais.
    const eventos = app.findRecordsByFilter(
      'season_events',
      "official_closed_at != '' && official_close_origin = ''",
      'round',
      5000,
      0,
    )
    let marcados = 0
    for (let i = 0; i < eventos.length; i++) {
      const ev = eventos[i]
      try {
        ev.set('official_close_origin', 'backfill_gp_counter_0151')
        app.save(ev)
        marcados++
      } catch (err) {
        console.log('[GP-COUNTER-02] falha ao marcar evento ' + ev.id + ': ' + err)
      }
    }
    console.log(
      '[GP-COUNTER-02] encerramentos marcados como retroativos: ' +
        marcados +
        ' de ' +
        eventos.length,
    )
  },

  (app) => {
    try {
      const eventos = app.findRecordsByFilter(
        'season_events',
        "official_close_origin = 'backfill_gp_counter_0151'",
        '',
        5000,
        0,
      )
      for (let i = 0; i < eventos.length; i++) {
        const ev = eventos[i]
        try {
          ev.set('official_close_origin', '')
          app.save(ev)
        } catch (_) {}
      }
    } catch (_) {}
  },
)
