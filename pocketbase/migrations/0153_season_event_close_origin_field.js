// pocketbase/migrations/0153_season_event_close_origin_field.js
// APEX 2.01 — GP-COUNTER-03: campo `official_close_origin` em season_events.
//
// SÓ O SCHEMA. Esta migração não toca nenhum registro.
//
// POR QUE ESTA MIGRAÇÃO EXISTE SEPARADA
// -------------------------------------
// A 0152 tentou criar o campo e marcar os eventos no mesmo migrate(). Ela
// consta como `applied` e o campo NÃO existe — verificado pela API depois de
// publicar. Duas causas somadas:
//   1. o campo era declarado com `max: 64`; o TextField desta instalação usa
//      `maxSize` (padrão usado na 0127, que funcionou);
//   2. filtrar por um campo criado no mesmo migrate() falha com "unknown
//      field", porque o parser de filtros valida contra o schema de ENTRADA.
// Por isso: aqui só se cria o campo, com o padrão homologado da 0127; a
// marcação dos eventos vem numa migração seguinte, quando o campo já existe
// de fato no banco.
//
// PARA QUE SERVE O CAMPO
// ----------------------
// O gatilho de P&D (`rd_m1c_d_gp_close_trigger.js`) precisa distinguir um
// encerramento REAL de um RETROATIVO de regularização. O dono vetou efeito
// econômico retroativo ("Não disparar novamente premiações, despesas,
// desgaste ou cobranças de P&D referentes aos GPs anteriores"). Sem a marca,
// um fechamento retroativo seria indistinguível de um GP recém-disputado.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('season_events')
    const hasField = col.fields.some((f) => f.name === 'official_close_origin')
    if (!hasField) {
      col.fields.add(
        new TextField({
          name: 'official_close_origin',
          maxSize: 64,
        }),
      )
      app.save(col)
      console.log('[GP-COUNTER-03] campo official_close_origin criado em season_events.')
    } else {
      console.log('[GP-COUNTER-03] campo official_close_origin já existia — nada a fazer.')
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('season_events')
    try {
      col.fields.removeByName('official_close_origin')
      app.save(col)
    } catch (_) {}
  },
)
