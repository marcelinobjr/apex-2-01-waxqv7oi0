// pocketbase/migrations/0129_industrial_physical_delivery_link.js
// APEX 2.01 — Engenharia V2, Etapa E3-B1: VÍNCULO ESPECIFICAÇÃO ↔ UNIDADE FÍSICA.
//
// Migração ESTRUTURAL ADITIVA sobre car_components (coleção existente do
// inventário físico B2 — NÃO há segunda coleção de inventário). Campos novos,
// TODOS OPCIONAIS: registros legados permanecem intactos — nenhum componente
// antigo recebe especificação V1, versão ou ordem por inferência, e NENHUMA
// migração anteriormente aplicada (0125–0128 e demais) é alterada.
//
// - specification_id (texto): identificador canônico da especificação técnica
//   (buildSpecificationId da D1, coleção component_specifications). Texto
//   (não relation) para preservar a chave canônica estável entre temporadas.
// - industrial_order_id (texto): id PocketBase da ordem industrial de origem.
// - industrial_order_key (texto): chave canônica de idempotência da ordem
//   (idempotency_key da 0128).
// - industrial_unit_position (número): posição da unidade na ordem (1..n).
// - delivery_key (texto): chave determinística de entrega
//   `<chave-da-ordem>#U<n>` — ÚNICA no banco (índice parcial) para entregas
//   originadas por fabricação: uma unidade NUNCA é fabricada duas vezes,
//   mesmo sob requisições concorrentes (idempotência garantida PELO BANCO).
//   Índice parcial (WHERE delivery_key != ''): registros legados, que nunca
//   terão delivery_key, ficam FORA da unicidade.
//
// Nenhum índice existente é removido ou alterado; nenhum dado é preenchido.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('car_components')
    const has = (name) => col.fields.some((f) => f.name === name)

    if (!has('specification_id')) {
      col.fields.add(
        new TextField({
          name: 'specification_id',
          maxSize: 120,
        }),
      )
    }
    if (!has('industrial_order_id')) {
      col.fields.add(
        new TextField({
          name: 'industrial_order_id',
          maxSize: 30,
        }),
      )
    }
    if (!has('industrial_order_key')) {
      col.fields.add(
        new TextField({
          name: 'industrial_order_key',
          maxSize: 200,
        }),
      )
    }
    if (!has('industrial_unit_position')) {
      col.fields.add(
        new NumberField({
          name: 'industrial_unit_position',
          onlyInt: true,
          min: 1,
          max: 24,
        }),
      )
    }
    if (!has('delivery_key')) {
      col.fields.add(
        new TextField({
          name: 'delivery_key',
          maxSize: 220,
        }),
      )
    }

    // Índice ÚNICO parcial das chaves de entrega — idempotência da fabricação
    // PELO BANCO (nunca só no frontend). Adicionado uma única vez.
    const idx =
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_car_comp_delivery_key ON car_components (delivery_key) WHERE delivery_key != ''" // eslint-disable-line quotes
    const existing = Array.isArray(col.indexes) ? col.indexes : []
    if (existing.indexOf(idx) < 0) {
      col.indexes = existing.concat([idx])
    }

    app.save(col)
  },
  (app) => {
    // Reversão: remove apenas o que esta migração adicionou.
    try {
      const col = app.findCollectionByNameOrId('car_components')
      const drop = [
        'specification_id',
        'industrial_order_id',
        'industrial_order_key',
        'industrial_unit_position',
        'delivery_key',
      ]
      for (let i = 0; i < drop.length; i++) {
        try {
          col.fields.removeByName(drop[i])
        } catch (_) {}
      }
      col.indexes = (Array.isArray(col.indexes) ? col.indexes : []).filter(
        (ix) => String(ix).indexOf('idx_car_comp_delivery_key') < 0,
      )
      app.save(col)
    } catch (_) {}
  },
)
