// pocketbase/migrations/0053_create_brand_assets.js
// APEX-PERF-03: Coleção para servir os assets otimizados do próprio backend.
//
// MOTIVO: a landing baixa ~10,7 MB do raw.githubusercontent.com (sem CDN, sem cache
// de borda, sem compressão) e a lista de pilotos baixa ~91 MB de retratos.
// Os arquivos otimizados (WebP + sprite sheets) são servidos em /api/files/...
//
// Migração aditiva — não toca em coleção existente.

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('brand_assets')
      console.log('[0053_brand_assets] já existe.')
      return
    } catch (_) {}

    col = new Collection({
      name: 'brand_assets',
      type: 'base',
      // Leitura pública: o navegador do jogador precisa baixar sem token.
      listRule: '',
      viewRule: '',
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
      fields: [
        { name: 'slug', type: 'text', required: true, min: 2, max: 80 },
        { name: 'description', type: 'text', required: false, max: 300 },
        {
          name: 'kind',
          type: 'select',
          required: true,
          values: ['sprite', 'image', 'logo', 'placeholder'],
          maxSelect: 1,
        },
        {
          name: 'file',
          type: 'file',
          required: true,
          maxSelect: 1,
          maxSize: 20971520, // 20 MB
          mimeTypes: ['image/webp', 'image/png', 'image/jpeg', 'image/svg+xml'],
        },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_brand_assets_slug ON brand_assets (slug)'],
    })

    app.save(col)
    console.log('[0053_brand_assets] brand_assets criada.')
  },
  (app) => {
    try {
      app.delete(app.findCollectionByNameOrId('brand_assets'))
    } catch (_) {}
  },
)
