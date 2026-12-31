/**
 * LIV-02 FIX CARRO 2 (01/01/2027) — COLEÇÃO DAS LIVERIES ESCOLHIDAS POR CARRO.
 *
 * Bug reportado: na /garagem-2d, aplicar livery no carro 2 (Bortoleto, nº 5) não
 * mudava nada — o card do carro 2 exibia "nº 27", número do CARRO 1. E a escolha
 * vivia só em useState, sumindo ao recarregar.
 *
 * Esta migração cria a coleção que guarda a ESCOLHA do jogador: UMA linha por
 * carro da carreira (car_slot 1 ou 2), com a livery aplicada. O catálogo de
 * liveries continua no repositório oficial (APEX-ASSET-CANON-01) — aqui é só a
 * escolha, nunca uma cópia da arte.
 *
 * Regras (padrão 0149): leitura apenas do dono da carreira (ou staff); escrita
 * SOMENTE pelo backend — o app grava via API com as regras abaixo liberadas para
 * o dono autenticado, então create/update/delete ficam com o dono em vez de null.
 */

migrate(
  (app) => {
    // Idempotente: se já existe (replay de snapshot), sair sem erro.
    try {
      app.findCollectionByNameOrId('career_car_liveries')
      return
    } catch {
      // não existe: criar abaixo
    }

    const collection = new Collection({
      name: 'career_car_liveries',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || @request.body.user_id = @request.auth.id) && @request.body.career_id.user_id = @request.auth.id",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      deleteRule:
        "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)",
      fields: [
        {
          name: 'career_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: app.findCollectionByNameOrId('careers').id,
          cascadeDelete: true,
        },
        {
          name: 'user_id',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: '_pb_users_auth_',
          cascadeDelete: true,
        },
        // Carro dentro da carreira: 1 = titular, 2 = pareado.
        { name: 'car_slot', type: 'number', required: true, onlyInt: true, min: 1, max: 2 },
        // Identidade da livery NO CATÁLOGO CANÔNICO (livery_id do CAR_catalogo.csv).
        { name: 'livery_id', type: 'text', required: true, max: 80 },
        // Número estampado na livery no momento da escolha (diagnóstico do nº errado).
        { name: 'livery_numero', type: 'text', required: false, max: 8 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_car_livery_slot ON career_car_liveries (career_id, car_slot)',
        'CREATE INDEX idx_car_livery_career ON career_car_liveries (career_id)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    // Revert: só remove se existir (idempotente).
    try {
      const collection = app.findCollectionByNameOrId('career_car_liveries')
      app.delete(collection)
    } catch {
      // nada a reverter
    }
  },
)
