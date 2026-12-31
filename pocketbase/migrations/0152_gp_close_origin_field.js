/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0152 — GP-COUNTER-02: campo de origem do encerramento oficial
 *
 * POR QUE
 * -------
 * A 0151 regularizou `official_closed_at` das dez provas já disputadas, e o
 * gatilho de P&D precisa distinguir ENCERRAMENTO REAL de RETROATIVO — o dono
 * vetou efeito econômico retroativo ("Não disparar novamente premiações,
 * despesas, desgaste ou cobranças de P&D referentes aos GPs anteriores").
 *
 * A 0151 tentou gravar `official_close_origin`, mas o campo não existia: o
 * PocketBase descartou o valor em silêncio (medido: vazio em 10 de 10). Sem a
 * marca, os dez GPs ficariam prontos para processar P&D de uma vez.
 *
 * DUAS CORREÇÕES APRENDIDAS AQUI (as duas primeiras versões falharam):
 *  1. O filtro que citava `official_close_origin` era validado contra o schema
 *     do INÍCIO da migração — criar o campo e salvar não bastou. Por isso esta
 *     versão NÃO USA FILTRO: lê os eventos e compara em código.
 *  2. `findRecordsByFilter` com campo recém-criado é frágil por natureza; a
 *     comparação em memória não depende do parser de regras.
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

    // ---- FASE 2: sem filtro; compara em memória. -------------------------
    // `findRecordsByFilter` com campo recém-criado é validado contra o schema
    // de entrada da migração e falha com "unknown field". Ler tudo e comparar
    // aqui não depende do parser de regras.
    let todos = []
    try {
      todos = app.findRecordsByFilter('season_events', 'id != ""', 'round', 5000, 0)
    } catch (_) {
      todos = []
    }

    let marcados = 0
    let candidatos = 0
    for (let i = 0; i < todos.length; i++) {
      const ev = todos[i]
      let fechado = ''
      let origem = ''
      try {
        fechado = String(ev.get('official_closed_at') || '')
        origem = String(ev.get('official_close_origin') || '')
      } catch (_) {
        continue
      }
      if (!fechado) continue
      if (origem) continue
      candidatos++
      try {
        ev.set('official_close_origin', 'backfill_gp_counter_0151')
        app.save(ev)
        marcados++
      } catch (err) {
        console.log('[GP-COUNTER-02] falha ao marcar evento ' + ev.id + ': ' + err)
      }
    }
    console.log(
      '[GP-COUNTER-02] eventos lidos: ' +
        todos.length +
        ' · com encerramento e sem origem: ' +
        candidatos +
        ' · marcados como retroativos: ' +
        marcados,
    )
  },

  (app) => {
    try {
      const todos = app.findRecordsByFilter('season_events', 'id != ""', '', 5000, 0)
      for (let i = 0; i < todos.length; i++) {
        const ev = todos[i]
        let origem = ''
        try {
          origem = String(ev.get('official_close_origin') || '')
        } catch (_) {
          continue
        }
        if (origem !== 'backfill_gp_counter_0151') continue
        try {
          ev.set('official_close_origin', '')
          app.save(ev)
        } catch (_) {}
      }
    } catch (_) {}
  },
)
