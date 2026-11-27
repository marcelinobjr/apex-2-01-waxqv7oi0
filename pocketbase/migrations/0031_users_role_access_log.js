/**
 * 0031_users_role_access_log.js
 *
 * ADM-USERS-01: Gestão de Usuários com Estatísticas de Acesso.
 * 1. Adicionar campos 'role' (select: admin | user, default 'user') e 'last_login_at' (date) na coleção 'users'.
 * 2. Criar coleção 'access_log' (user relation->users, event select: LOGIN | LOGOUT | SIGNUP, created, updated).
 * 3. Regra de promoção: promove a UM usuário existente a admin (o mais antigo por created).
 * 4. Regras de API (RLS):
 *    - users: list/view: @request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)
 *             update: @request.auth.id != '' && (
 *               @request.auth.role = 'admin' ||
 *               (id = @request.auth.id && @request.body.role:changed = false)
 *             )
 *             create: "" (público para cadastro)
 *    - access_log: list/view: @request.auth.id != '' && @request.auth.role = 'admin'
 *                  create: @request.auth.id != ''
 *                  update: null
 *                  delete: null
 */

migrate(
  (app) => {
    console.log('[0031_USERS] Iniciando migração 0031...')

    const usersCol = app.findCollectionByNameOrId('users')

    // 1. Campos em users
    if (!usersCol.fields.getByName('role')) {
      usersCol.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: ['admin', 'user'],
          maxSelect: 1,
        }),
      )
    }

    if (!usersCol.fields.getByName('last_login_at')) {
      usersCol.fields.add(
        new DateField({
          name: 'last_login_at',
          required: false,
        }),
      )
    }

    if (!usersCol.fields.getByName('is_disabled')) {
      usersCol.fields.add(
        new BoolField({
          name: 'is_disabled',
          required: false,
        }),
      )
    }

    // Regras de API da coleção users:
    // Leitura da lista: admins veem todos, usuário comum vê a si mesmo
    usersCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)"
    usersCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || id = @request.auth.id)"
    usersCol.createRule = ''
    // Usuário só pode atualizar o próprio perfil SEM alterar 'role' ou 'is_disabled'; admin pode alterar
    usersCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'admin' || (id = @request.auth.id && @request.body.role:changed = false && @request.body.is_disabled:changed = false))"
    usersCol.deleteRule = "@request.auth.id != '' && @request.auth.role = 'admin'"

    app.save(usersCol)
    console.log('[0031_USERS] Campos role e last_login_at adicionados a users.')

    // 2. Coleção access_log
    let accessLogCol
    try {
      accessLogCol = app.findCollectionByNameOrId('access_log')
      console.log('[0031_USERS] Coleção access_log já existe.')
    } catch (_) {
      accessLogCol = new Collection({
        name: 'access_log',
        type: 'base',
        listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        createRule: "@request.auth.id != ''",
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'user',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'event',
            type: 'select',
            required: true,
            values: ['LOGIN', 'LOGOUT', 'SIGNUP'],
            maxSelect: 1,
          },
          {
            name: 'ip',
            type: 'text',
            required: false,
          },
          {
            name: 'user_agent',
            type: 'text',
            required: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_access_log_user ON access_log (user)',
          'CREATE INDEX idx_access_log_event ON access_log (event)',
          'CREATE INDEX idx_access_log_created ON access_log (created DESC)',
        ],
      })
      app.save(accessLogCol)
      console.log('[0031_USERS] Coleção access_log criada com sucesso.')
    }

    // 3. Regra de promoção: promove a UM usuário existente a admin (o mais antigo por created)
    const oldestUsers = app.findRecordsByFilter('users', '', 'created', 1, 0)
    if (oldestUsers.length > 0) {
      const oldest = oldestUsers[0]
      oldest.set('role', 'admin')
      app.save(oldest)
      console.log(
        `[0031_USERS] Usuário mais antigo promovido a admin: ${oldest.getString('email')} (${oldest.id})`,
      )
    } else {
      console.log('[0031_USERS] Nenhum usuário encontrado para promoção.')
    }

    // Garantir que todos os outros usuários tenham role='user' se estiver vazio
    const allUsers = app.findRecordsByFilter('users', '', 'created', 100, 0)
    let userRoleSet = 0
    for (let i = 0; i < allUsers.length; i++) {
      const u = allUsers[i]
      const currentRole = u.getString('role')
      if (!currentRole || (currentRole !== 'admin' && currentRole !== 'user')) {
        u.set('role', 'user')
        app.save(u)
        userRoleSet++
      }
    }
    console.log(`[0031_USERS] Usuários normalizados para role=user: ${userRoleSet}`)
  },
  (app) => {
    // down migration
    try {
      const col = app.findCollectionByNameOrId('access_log')
      app.delete(col)
    } catch (_) {}
  },
)
