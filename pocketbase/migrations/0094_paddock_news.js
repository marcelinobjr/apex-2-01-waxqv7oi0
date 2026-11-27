/// <reference path="../pb_data/types.d.ts" />
/**
 * Migração 0094: NEWS-01 — coleção de notícias do paddock
 *
 * PEDIDO DO DONO (13/11/2026): "cadê as notícias, não achei" e "toda temporada nova tem que
 * surgir novos pilotos e isto tem que aparecer nas notícias, assim como aposentadorias e
 * transferências".
 *
 * Não existia nenhuma coleção de notícias no projeto — verificado nas 41 coleções do backend.
 * Esta migração cria a coleção `paddock_news`.
 *
 * MODELO
 * ------
 * Uma notícia é um REGISTRO GRAVADO, não um texto calculado na tela. Motivo: notícia de
 * aposentadoria ou de novato precisa sobreviver ao ano em que aconteceu. Se fosse derivada de
 * `driverLifecycles` e `generatedRookies`, ela mudaria de conteúdo (ou desapareceria) quando o
 * dado mudasse — uma nota de "Fulano se aposentou" sumiria no dia em que outro processo
 * mexesse no registro dele.
 *
 * TIPOS (select)
 *   ROOKIE_BATCH      safra de novatos da temporada
 *   RETIREMENT        aposentadoria
 *   TRANSFER          troca de equipe
 *   ACADEMY_PROMOTION piloto promovido da base
 *   RACE_RESULT       resultado de GP (vencedor, pódio, abandono)
 *   FEEDER_RESULT     resultado de F2/F3/Academy
 *   SPRINT            resultado de sprint
 *   GENERAL           nota geral
 *
 * RLS: leitura restrita ao dono da carreira (o paddock é daquela carreira, não do mundo).
 * Escrita: só servidor/hook (createRule null) — nenhum usuário inventa notícia pelo cliente.
 */

migrate(
  (app) => {
    const careersId = app.findCollectionByNameOrId('careers').id

    const collection = new Collection({
      name: 'paddock_news',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'career_id',
          type: 'relation',
          required: true,
          collectionId: careersId,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'user_id',
          type: 'relation',
          required: true,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'season_year',
          type: 'number',
          required: true,
          min: 1950,
          max: 2100,
          onlyInt: true,
        },
        {
          name: 'category',
          type: 'select',
          required: true,
          values: ['F1', 'F2', 'F3', 'ACADEMY', 'GERAL'],
          maxSelect: 1,
        },
        {
          name: 'news_type',
          type: 'select',
          required: true,
          values: [
            'ROOKIE_BATCH',
            'RETIREMENT',
            'TRANSFER',
            'ACADEMY_PROMOTION',
            'RACE_RESULT',
            'FEEDER_RESULT',
            'SPRINT',
            'GENERAL',
          ],
          maxSelect: 1,
        },
        { name: 'headline', type: 'text', required: true, max: 200 },
        { name: 'body', type: 'text', required: false, max: 2000 },
        { name: 'round_number', type: 'number', required: false, min: 0, max: 50, onlyInt: true },
        { name: 'track_name', type: 'text', required: false, max: 120 },
        { name: 'driver_id', type: 'text', required: false, max: 40 },
        { name: 'driver_name', type: 'text', required: false, max: 80 },
        { name: 'team_id', type: 'text', required: false, max: 40 },
        { name: 'team_name', type: 'text', required: false, max: 80 },
        { name: 'position', type: 'number', required: false, min: 0, max: 40, onlyInt: true },
        {
          name: 'severity',
          type: 'select',
          required: false,
          values: ['DESTAQUE', 'NORMAL', 'NOTA'],
          maxSelect: 1,
        },
        {
          name: 'source_key',
          type: 'text',
          required: true,
          max: 160,
        },
        { name: 'payload', type: 'json', required: false, maxSize: 20000 },
        {
          name: 'published_at',
          type: 'date',
          required: false,
        },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_paddock_news_source ON paddock_news (career_id, source_key)',
        'CREATE INDEX idx_paddock_news_feed ON paddock_news (career_id, published_at DESC)',
        'CREATE INDEX idx_paddock_news_season ON paddock_news (career_id, season_year, category)',
      ],
    })

    app.save(collection)
    console.log('[0094] Coleção paddock_news criada.')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('paddock_news')
      if (col) app.delete(col)
    } catch (_) {}
  },
)
