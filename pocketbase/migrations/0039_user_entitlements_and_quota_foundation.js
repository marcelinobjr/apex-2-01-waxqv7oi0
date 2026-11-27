/**
 * 0039_user_entitlements_and_quota_foundation.js
 *
 * APEX-COMMERCIAL-02A — SEGURANÇA DE USUÁRIOS E CONTROLE DE CARREIRAS
 *
 * 1. Cria a coleção 'user_entitlements' para suportar a resolução de benefícios comerciais server-side:
 *    - user_id (relation -> users)
 *    - plan (select: FREE | PREMIUM | FOUNDER)
 *    - status (select: ACTIVE | INACTIVE | EXPIRED | CANCELLED)
 *    - max_careers (number, opcional, para sobrepor cota se necessário)
 *    - expires_at (date, opcional)
 *    - metadata (json, opcional)
 *    - RLS: list/view para o dono ou admin; create/update/delete apenas admin (null para clientes)
 *
 * 2. Atualiza a coleção 'users' para garantir que os campos sensíveis (role, is_disabled)
 *    não possam ser alterados por usuários comuns via API.
 */

migrate(
  (app) => {
    console.log('[0039_ENTITLEMENTS] Iniciando migração 0039...')

    const usersCol = app.findCollectionByNameOrId('users')

    // 1. Garantir RLS robusto em users para impedir escalonamento de privilégios
    usersCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || (id = @request.auth.id && @request.body.role:changed = false && @request.body.is_disabled:changed = false))"
    usersCol.deleteRule = "@request.auth.id != '' && @request.auth.role = 'admin'"
    app.save(usersCol)

    // 2. Criar coleção user_entitlements
    let entitlementsCol
    try {
      entitlementsCol = app.findCollectionByNameOrId('user_entitlements')
      console.log('[0039_ENTITLEMENTS] Coleção user_entitlements já existe.')
    } catch (_) {
      entitlementsCol = new Collection({
        name: 'user_entitlements',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'admin' || user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'admin' || user_id = @request.auth.id)",
        createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        fields: [
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'plan',
            type: 'select',
            required: true,
            values: ['FREE', 'PREMIUM', 'FOUNDER'],
            maxSelect: 1,
          },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['ACTIVE', 'INACTIVE', 'EXPIRED', 'CANCELLED'],
            maxSelect: 1,
          },
          {
            name: 'max_careers',
            type: 'number',
            required: false,
            min: 1,
            max: 50,
            onlyInt: true,
          },
          {
            name: 'expires_at',
            type: 'date',
            required: false,
          },
          {
            name: 'metadata',
            type: 'json',
            required: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_user_entitlements_user ON user_entitlements (user_id)',
          'CREATE INDEX idx_user_entitlements_status ON user_entitlements (status)',
          'CREATE INDEX idx_user_entitlements_created ON user_entitlements (created DESC)',
        ],
      })
      app.save(entitlementsCol)
      console.log('[0039_ENTITLEMENTS] Coleção user_entitlements criada com sucesso.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('user_entitlements')
      app.delete(col)
    } catch (_) {}
  },
)
