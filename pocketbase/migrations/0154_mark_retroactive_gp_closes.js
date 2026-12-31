// pocketbase/migrations/0154_mark_retroactive_gp_closes.js
// APEX 2.01 — GP-COUNTER-04: marca os encerramentos RETROATIVOS da regularização.
//
// CONTEXTO
// --------
// A 0151 fixou `official_closed_at` nas dez provas já disputadas da carreira
// ativa (0 -> 10 no contador de GPs). O gatilho de P&D escuta essa gravação e
// precisa saber que estes encerramentos são RETROATIVOS: o dono vetou efeito
// econômico retroativo ("Não disparar novamente premiações, despesas, desgaste
// ou cobranças de P&D referentes aos GPs anteriores").
//
// Um encerramento retroativo recebe `official_close_origin =
// 'backfill_gp_counter_0151'`, e o gatilho ignora a marca. Encerramentos de GPs
// disputados de agora em diante nascem com o campo vazio e seguem o caminho
// normal — nada muda para eles.
//
// ESTA MIGRAÇÃO DEPENDE DO CAMPO DA 0153
// --------------------------------------
// O campo existe a partir da 0153, e esta roda depois — o schema já o conhece.
// Mesmo assim, a leitura é feita em memória (via findRecordsByFilter com um
// filtro neutro) para não depender do parser: já custou duas tentativas.
//
// IDEMPOTÊNCIA
// ------------
// Só marca evento cujo `official_close_origin` está vazio. Reexecutar não faz
// nada. Não toca `status`, `results`, `sessions_planned`, `weather` nem
// `weekend_format`: o resultado homologado fica intacto.

migrate(
  (app) => {
    const MARCA = 'backfill_gp_counter_0151'

    let todos = []
    try {
      todos = app.findRecordsByFilter('season_events', 'id != ""', 'round', 5000, 0)
    } catch (err) {
      console.log('[GP-COUNTER-04] falha ao listar eventos: ' + err)
      return
    }

    let marcados = 0
    let jaMarcados = 0
    let semEncerramento = 0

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

      if (!fechado) {
        semEncerramento++
        continue
      }
      if (origem) {
        jaMarcados++
        continue
      }

      try {
        ev.set('official_close_origin', MARCA)
        app.save(ev)
        marcados++
      } catch (err) {
        console.log('[GP-COUNTER-04] falha ao marcar evento ' + ev.id + ': ' + err)
      }
    }

    console.log(
      '[GP-COUNTER-04] eventos lidos: ' +
        todos.length +
        ' · sem encerramento: ' +
        semEncerramento +
        ' · já marcados: ' +
        jaMarcados +
        ' · marcados agora como retroativos: ' +
        marcados,
    )
  },

  (app) => {
    let todos = []
    try {
      todos = app.findRecordsByFilter('season_events', 'id != ""', '', 5000, 0)
    } catch (_) {
      return
    }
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
  },
)
