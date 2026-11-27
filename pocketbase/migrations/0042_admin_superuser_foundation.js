// pocketbase/migrations/0042_admin_superuser_foundation.js
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01
// Estende o modelo de papéis para SUPERADMIN e PLAYER (mantendo retrocompatibilidade com admin e user).
// Cria a coleção admin_audit_logs para auditoria de ações administrativas globais.
// Atualiza regras RLS de users, careers e coleções de estado para permitir acesso do SUPERADMIN / admin.
// Realiza o bootstrap seguro de m.blasques@multi.br.com como SUPERADMIN se já existir no banco.

migrate(
  (app) => {
    console.log('[0042_ADMIN_SUPERUSER] Iniciando migração 0042...')

    const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'

    // 1. Atualizar campos da coleção users para aceitar 'SUPERADMIN', 'PLAYER', 'admin', 'user'
    const usersCol = app.findCollectionByNameOrId('users')
    const roleField = usersCol.fields.getByName('role')

    if (roleField) {
      // No PocketBase v0.36 JSVM, podemos atualizar os valores permitidos do SelectField
      roleField.values = ['SUPERADMIN', 'PLAYER', 'admin', 'user']
    } else {
      usersCol.fields.add(
        new SelectField({
          name: 'role',
          required: false,
          values: ['SUPERADMIN', 'PLAYER', 'admin', 'user'],
          maxSelect: 1,
        }),
      )
    }

    // Regras de API da coleção users:
    // SUPERADMIN e admin veem todos os usuários; usuários comuns veem apenas a si mesmos
    usersCol.listRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || id = @request.auth.id)"
    usersCol.viewRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || id = @request.auth.id)"
    usersCol.createRule = ''
    // Atualização: SUPERADMIN e admin podem atualizar outros usuários (com restrições tratadas em hooks);
    // usuários comuns só atualizam o próprio perfil sem alterar role nem is_disabled.
    usersCol.updateRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || (id = @request.auth.id && @request.body.role:changed = false && @request.body.is_disabled:changed = false))"
    usersCol.deleteRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')"

    app.save(usersCol)
    console.log('[0042_ADMIN_SUPERUSER] Coleção users atualizada com novos papéis e regras RLS.')

    // 2. Criar coleção admin_audit_logs
    let auditCol
    try {
      auditCol = app.findCollectionByNameOrId('admin_audit_logs')
      console.log('[0042_ADMIN_SUPERUSER] Coleção admin_audit_logs já existe.')
    } catch (_) {
      auditCol = new Collection({
        name: 'admin_audit_logs',
        type: 'base',
        listRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        viewRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        createRule:
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')",
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'admin_id',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'admin_email',
            type: 'text',
            required: false,
          },
          {
            name: 'action',
            type: 'text',
            required: true,
          },
          {
            name: 'target_user_id',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'target_user_email',
            type: 'text',
            required: false,
          },
          {
            name: 'career_id',
            type: 'text',
            required: false,
          },
          {
            name: 'before_state',
            type: 'json',
            required: false,
          },
          {
            name: 'after_state',
            type: 'json',
            required: false,
          },
          {
            name: 'reason',
            type: 'text',
            required: false,
          },
          {
            name: 'ip',
            type: 'text',
            required: false,
          },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_admin_audit_admin ON admin_audit_logs (admin_id)',
          'CREATE INDEX idx_admin_audit_target ON admin_audit_logs (target_user_id)',
          'CREATE INDEX idx_admin_audit_career ON admin_audit_logs (career_id)',
          'CREATE INDEX idx_admin_audit_action ON admin_audit_logs (action)',
          'CREATE INDEX idx_admin_audit_created ON admin_audit_logs (created DESC)',
        ],
      })
      app.save(auditCol)
      console.log('[0042_ADMIN_SUPERUSER] Coleção admin_audit_logs criada com sucesso.')
    }

    // 3. Atualizar regras RLS das coleções de Carreira para permitir leitura do SUPERADMIN e admin
    // Mantendo que PLAYER / user só acessa as próprias carreiras (user_id = @request.auth.id)
    const careerCollections = [
      'careers',
      'career_state',
      'career_receipts',
      'seasons',
      'season_events',
      'car_components',
      'rd_projects',
      'facility_projects',
      'team_technical_state',
      'driver_contracts',
      'driver_negotiations',
      'driver_career_records',
      'academy_contracts',
    ]

    const adminOrOwnerReadRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"
    const adminOrOwnerWriteRule =
      "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"

    for (const name of careerCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        let changed = false

        if (col.listRule !== adminOrOwnerReadRule) {
          col.listRule = adminOrOwnerReadRule
          changed = true
        }
        if (col.viewRule !== adminOrOwnerReadRule) {
          col.viewRule = adminOrOwnerReadRule
          changed = true
        }
        if (col.updateRule !== adminOrOwnerWriteRule) {
          col.updateRule = adminOrOwnerWriteRule
          changed = true
        }
        if (col.deleteRule !== adminOrOwnerWriteRule) {
          col.deleteRule = adminOrOwnerWriteRule
          changed = true
        }

        if (changed) {
          app.save(col)
        }
      } catch (err) {
        console.warn(`[0042_ADMIN_SUPERUSER] Aviso na coleção ${name}:`, err)
      }
    }

    // 4. Atualizar regras RLS de user_entitlements, commercial_plans e administrative_grants
    const adminCollections = ['user_entitlements', 'commercial_plans', 'administrative_grants']
    for (const name of adminCollections) {
      try {
        const col = app.findCollectionByNameOrId(name)
        // Regra de list e view
        if (name === 'user_entitlements' || name === 'administrative_grants') {
          col.listRule =
            "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"
          col.viewRule =
            "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin' || user_id = @request.auth.id)"
        }
        col.createRule =
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')"
        col.updateRule =
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')"
        col.deleteRule =
          "@request.auth.id != '' && (@request.auth.role = 'SUPERADMIN' || @request.auth.role = 'admin')"
        app.save(col)
      } catch (err) {
        console.warn(`[0042_ADMIN_SUPERUSER] Aviso na coleção administrativa ${name}:`, err)
      }
    }

    // 5. Bootstrap seguro da conta principal m.blasques@multi.br.com
    // SE existir usuário com esse e-mail, garantir role = 'SUPERADMIN'
    // SE NÃO existir, NÃO criar usuário automaticamente!
    try {
      const primaryUser = app.findAuthRecordByEmail('users', PRIMARY_SUPERADMIN_EMAIL)
      if (primaryUser) {
        const currentRole = primaryUser.getString('role')
        if (currentRole !== 'SUPERADMIN') {
          primaryUser.set('role', 'SUPERADMIN')
          primaryUser.set('is_disabled', false)
          app.save(primaryUser)
          console.log(
            `[0042_ADMIN_SUPERUSER] Conta principal ${PRIMARY_SUPERADMIN_EMAIL} promovida a SUPERADMIN com sucesso.`,
          )
        } else {
          console.log(
            `[0042_ADMIN_SUPERUSER] Conta principal ${PRIMARY_SUPERADMIN_EMAIL} já possui role SUPERADMIN.`,
          )
        }
      }
    } catch (_) {
      console.log(
        `[0042_ADMIN_SUPERUSER] Usuário ${PRIMARY_SUPERADMIN_EMAIL} ainda não existe no banco. Será promovido a SUPERADMIN no primeiro login/cadastro legítimo.`,
      )
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('admin_audit_logs')
      app.delete(col)
    } catch (_) {}
  },
)
