// pocketbase/migrations/0043_beta_invites_foundation.js
// APEX GP Manager 2.0 — BETA-ACCESS-01: Controle de Acesso Beta com Feature Flag e Convites Administrativos
//
// Escopo do Schema:
// 1. Coleção `beta_invites`:
//    - email: text/email, obrigatório, índice único
//    - invite_code: text, obrigatório, índice único (ex: APEX-BETA-XXXXX)
//    - status: select ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'), obrigatório
//    - target_grant: select ('PREMIUM_BETA_TESTER', 'PREMIUM_COMPLETE', 'NONE'), default 'PREMIUM_BETA_TESTER'
//    - invited_by: relation -> users (opcional)
//    - accepted_at: date (opcional)
//    - accepted_by_user_id: relation -> users (opcional)
//    - expires_at: date (opcional)
//    - notes: text (opcional)
//    - created / updated: autodates obrigatórios
//
// Regras de RLS:
// - list / view: SUPERADMIN ou admin OU se o usuário logado for o convidado (email = @request.auth.email || accepted_by_user_id = @request.auth.id)
// - create / update / delete: SUPERADMIN ou admin (ou via hooks/service interno)

migrate(
  (app) => {
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    let invitesCol
    try {
      invitesCol = app.findCollectionByNameOrId('beta_invites')
      console.log('[0043_BETA_ACCESS] Coleção beta_invites já existe.')
    } catch (_) {
      invitesCol = new Collection({
        name: 'beta_invites',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || email = @request.auth.email || accepted_by_user_id = @request.auth.id)",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || email = @request.auth.email || accepted_by_user_id = @request.auth.id)",
        createRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        updateRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || email = @request.auth.email)",
        deleteRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        fields: [
          {
            name: 'email',
            type: 'email',
            required: true,
          },
          {
            name: 'invite_code',
            type: 'text',
            required: true,
          },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'],
            maxSelect: 1,
          },
          {
            name: 'target_grant',
            type: 'select',
            required: true,
            values: ['PREMIUM_BETA_TESTER', 'PREMIUM_COMPLETE', 'NONE'],
            maxSelect: 1,
          },
          {
            name: 'invited_by',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'accepted_at',
            type: 'date',
            required: false,
          },
          {
            name: 'accepted_by_user_id',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'expires_at',
            type: 'date',
            required: false,
          },
          {
            name: 'notes',
            type: 'text',
            required: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_beta_invites_email ON beta_invites (email)',
          'CREATE UNIQUE INDEX idx_beta_invites_code ON beta_invites (invite_code)',
          'CREATE INDEX idx_beta_invites_status ON beta_invites (status)',
          'CREATE INDEX idx_beta_invites_created ON beta_invites (created DESC)',
        ],
      })
      app.save(invitesCol)
      console.log('[0043_BETA_ACCESS] Coleção beta_invites criada com sucesso.')
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('beta_invites')
      app.delete(col)
      console.log('[0043_BETA_ACCESS] Coleção beta_invites revertida.')
    } catch (_) {}
  },
)
