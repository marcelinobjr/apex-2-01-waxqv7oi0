/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0079: SAVE-PERF-03 — Campo de rollup do histórico de uso das peças.
 *
 * POR QUE (medido em 11/11/2026 na carreira dz6x70tw5ce3vbr):
 *   `car_components.usage_history` acumulava sem teto: 825.301 entradas /
 *   2,75 MB em 253 peças instaladas. Cada salvamento relia e regravava o array
 *   inteiro, e a poda por migração (0070) era remédio temporário — a escrita
 *   voltava a encher o histórico na sessão seguinte.
 *
 * O QUE ESTA MIGRAÇÃO FAZ:
 *   Cria o campo `usage_rollup` (JSON) em `car_components`. A partir daqui o
 *   histórico fica limitado às 40 entradas mais recentes, e o que sai dele é
 *   acumulado neste campo: total de eventos, km, desgaste, sessões por tipo,
 *   primeira e última sessão. O dado antigo não se perde, só deixa de ocupar
 *   espaço no array que é lido e regravado a cada save.
 *
 * O QUE NÃO É TOCADO:
 *   `condition_pct`, `mileage_km` (o desgaste real), `installation_history`
 *   (permanece completo), e nenhum resultado ou classificação.
 *
 * ADITIVA E REVERSÍVEL: o `down` remove só o campo criado aqui.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('car_components')

    let existe = false
    try {
      col.fields.getByName('usage_rollup')
      existe = true
    } catch (_) {
      existe = false
    }

    if (existe) {
      console.log('[0079] campo usage_rollup já existe — nada a fazer.')
      return
    }

    col.fields.add(
      new JSONField({
        name: 'usage_rollup',
        maxSize: 200000,
      }),
    )
    app.save(col)

    console.log('[0079] campo usage_rollup criado em car_components.')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('car_components')
      col.fields.removeByName('usage_rollup')
      app.save(col)
      console.log('[0079] down: campo usage_rollup removido.')
    } catch (err) {
      console.log('[0079] down: nada a remover (' + err + ')')
    }
  },
)
