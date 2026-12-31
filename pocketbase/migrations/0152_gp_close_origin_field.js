/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0152 — GP-COUNTER-02: campo de origem do encerramento oficial
 *
 * POR QUE
 * -------
 * A 0151 regularizou `official_closed_at` das dez provas já disputadas, e o
 * gatilho de P&D precisa distinguir um ENCERRAMENTO REAL de um RETROATIVO —
 * o dono vetou efeito econômico retroativo ("Não disparar novamente premiações,
 * despesas, desgaste ou cobranças de P&D referentes aos GPs anteriores").
 *
 * A 0151 tentou gravar `official_close_origin`, mas **o campo não existia**:
 * o PocketBase descartou o valor em silêncio. Medido depois de publicar:
 * vazio em 10 de 10. Sem a marca, os dez GPs ficariam prontos para processar
 * P&D de uma vez.
 *
 * ORDEM DAS OPERAÇÕES (erro real da primeira versão desta migração):
 * o filtro `official_close_origin = ''` rodava ANTES de o campo existir, e o
 * PocketBase recusou com "unknown field". Agora o campo é criado primeiro e
 * SALVO; só então os registros são lidos pelo filtro que já o enxerga.
 *
 * IDEMPOTÊNCIA: criar o campo ignora quando já existe; a marcação só toca
 * evento cujo campo está vazio.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('season_events')

    // ------- FASE 1: cria o campo, se ainda não existir, e SALVA. ----------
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

    // ------- FASE 2: só agora o filtro pode citar o campo. -----------------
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
