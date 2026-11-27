/**
 * 0040_commercial_plans_and_grants.js
 *
 * APEX-COMMERCIAL-02B — BENEFÍCIOS ADMINISTRATIVOS E PLANOS COMERCIAIS
 *
 * Cria as coleções canônicas para:
 * 1. commercial_plans: Catálogo oficial de planos comerciais (Free, Premium, Fundador)
 * 2. administrative_grants: Concessões administrativas gratuitas (histórico, auditoria e idempotência)
 * 3. grant_audit_logs: Log de auditoria para intervenções administrativas em benefícios
 *
 * RLS:
 * - commercial_plans: Leitura pública (list/view ""), escrita só admin
 * - administrative_grants: Leitura admin ou dono (user_id = @request.auth.id), escrita só admin
 * - grant_audit_logs: Leitura só admin, criação só admin ou hooks
 */

migrate(
  (app) => {
    console.log('[0040_COMMERCIAL] Iniciando migração 0040...')

    const usersCol = app.findCollectionByNameOrId('users')

    // 1. Coleção commercial_plans
    let plansCol
    try {
      plansCol = app.findCollectionByNameOrId('commercial_plans')
      console.log('[0040_COMMERCIAL] commercial_plans já existe.')
    } catch (_) {
      plansCol = new Collection({
        name: 'commercial_plans',
        type: 'base',
        listRule: '',
        viewRule: '',
        createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        updateRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        deleteRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        fields: [
          { name: 'code', type: 'text', required: true },
          { name: 'name', type: 'text', required: true },
          { name: 'description', type: 'text', required: false },
          { name: 'monthly_price_brl', type: 'number', required: false },
          { name: 'annual_price_brl', type: 'number', required: false },
          { name: 'max_careers', type: 'number', required: true, min: 1, max: 50, onlyInt: true },
          { name: 'features', type: 'json', required: false },
          { name: 'is_active', type: 'bool', required: false },
          { name: 'sort_order', type: 'number', required: false, onlyInt: true },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_commercial_plans_code ON commercial_plans (code)',
          'CREATE INDEX idx_commercial_plans_active ON commercial_plans (is_active)',
        ],
      })
      app.save(plansCol)
      console.log('[0040_COMMERCIAL] Coleção commercial_plans criada.')
    }

    // 2. Coleção administrative_grants
    let grantsCol
    try {
      grantsCol = app.findCollectionByNameOrId('administrative_grants')
      console.log('[0040_COMMERCIAL] administrative_grants já existe.')
    } catch (_) {
      grantsCol = new Collection({
        name: 'administrative_grants',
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
            name: 'benefit_type',
            type: 'select',
            required: true,
            values: ['PREMIUM_COMPLETE', 'PREMIUM_FOUNDER', 'PREMIUM_BETA_TESTER'],
            maxSelect: 1,
          },
          {
            name: 'target_plan',
            type: 'select',
            required: true,
            values: ['FREE', 'PREMIUM', 'FOUNDER'],
            maxSelect: 1,
          },
          {
            name: 'origin_reason',
            type: 'select',
            required: true,
            values: [
              'BETA_TESTER',
              'COURTESY',
              'MARKETING',
              'PARTNERSHIP',
              'FOUNDER',
              'INTERNAL_TEST',
              'OTHER',
            ],
            maxSelect: 1,
          },
          { name: 'origin_description', type: 'text', required: false },
          { name: 'starts_at', type: 'date', required: true },
          { name: 'expires_at', type: 'date', required: false }, // Vazio = sem vencimento
          { name: 'has_no_expiration', type: 'bool', required: false },
          {
            name: 'status',
            type: 'select',
            required: true,
            values: ['ACTIVE', 'REVOKED', 'EXPIRED'],
            maxSelect: 1,
          },
          {
            name: 'granted_by',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'granted_by_name', type: 'text', required: false },
          { name: 'revoked_at', type: 'date', required: false },
          {
            name: 'revoked_by',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'revocation_reason', type: 'text', required: false },
          { name: 'admin_notes', type: 'text', required: false },
          { name: 'idempotency_key', type: 'text', required: false },
          { name: 'billing_ref', type: 'text', required: false }, // Sempre vazio em cortesia
          { name: 'metadata', type: 'json', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_admin_grants_user ON administrative_grants (user_id)',
          'CREATE INDEX idx_admin_grants_status ON administrative_grants (status)',
          'CREATE INDEX idx_admin_grants_idem ON administrative_grants (idempotency_key)',
          'CREATE INDEX idx_admin_grants_created ON administrative_grants (created DESC)',
        ],
      })
      app.save(grantsCol)
      console.log('[0040_COMMERCIAL] Coleção administrative_grants criada.')
    }

    // 3. Coleção grant_audit_logs (Auditoria detalhada)
    let auditCol
    try {
      auditCol = app.findCollectionByNameOrId('grant_audit_logs')
      console.log('[0040_COMMERCIAL] grant_audit_logs já existe.')
    } catch (_) {
      auditCol = new Collection({
        name: 'grant_audit_logs',
        type: 'base',
        listRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        viewRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        createRule: "@request.auth.id != '' && @request.auth.role = 'admin'",
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'grant_id',
            type: 'relation',
            required: false,
            collectionId: grantsCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'user_id',
            type: 'relation',
            required: true,
            collectionId: usersCol.id,
            cascadeDelete: true,
            maxSelect: 1,
          },
          {
            name: 'action',
            type: 'select',
            required: true,
            values: ['GRANT', 'EXTEND', 'RENEW', 'REVOKE', 'EXPIRE_SYNC'],
            maxSelect: 1,
          },
          {
            name: 'performed_by',
            type: 'relation',
            required: false,
            collectionId: usersCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          { name: 'performed_by_name', type: 'text', required: false },
          { name: 'previous_state', type: 'json', required: false },
          { name: 'new_state', type: 'json', required: false },
          { name: 'reason', type: 'text', required: false },
          { name: 'ip', type: 'text', required: false },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE INDEX idx_grant_audit_user ON grant_audit_logs (user_id)',
          'CREATE INDEX idx_grant_audit_grant ON grant_audit_logs (grant_id)',
          'CREATE INDEX idx_grant_audit_created ON grant_audit_logs (created DESC)',
        ],
      })
      app.save(auditCol)
      console.log('[0040_COMMERCIAL] Coleção grant_audit_logs criada.')
    }

    // 4. Seed dos Planos Comerciais padrão (idempotente)
    const seedPlans = [
      {
        code: 'FREE',
        name: 'APEX Free',
        description: 'Comece sua carreira e construa sua história no automobilismo.',
        monthly_price_brl: 0,
        annual_price_brl: 0,
        max_careers: 1,
        features: [
          '1 carreira ativa para novas criações',
          'Temporadas ilimitadas e salvamento contínuo',
          'Universo oficial padrão com todas as 33 equipes',
          'Gestão integral de equipe, pilotos e contratos',
          'Academia de pilotos e categorias de base (F2/F3)',
          'P&D, fábrica, túnel de vento e infraestrutura',
          'Controle financeiro, teto de gastos e patrocinadores',
          'Treinos Livres, Qualificação, Sprint e GP completo',
          'Estratégias de corrida, rádios e telemetria',
        ],
        is_active: true,
        sort_order: 1,
      },
      {
        code: 'PREMIUM',
        name: 'APEX Premium',
        description: 'Crie seu próprio universo e tenha liberdade para viver diferentes carreiras.',
        monthly_price_brl: 12.9,
        annual_price_brl: 99.9,
        max_careers: 5,
        features: [
          'Todos os recursos do plano Free',
          'Até 5 carreiras ativas simultâneas',
          'Criação de universos personalizados',
          'Renomeação de equipes e pilotos',
          'Escolha de equipes participantes e distribuição de pilotos',
          'Calendário e formatos de fim de semana customizados',
          'Personalização visual do universo',
          'Ajuste de força técnica inicial dentro dos limites esportivos',
          'Cenários alternativos e futuros pilotos históricos',
        ],
        is_active: true,
        sort_order: 2,
      },
      {
        code: 'FOUNDER',
        name: 'Oferta Fundador',
        description:
          'Oferta especial de lançamento para apoiadores do primeiro ano do APEX GP Manager.',
        monthly_price_brl: 0,
        annual_price_brl: 79.9,
        max_careers: 5,
        features: [
          'Todos os benefícios funcionais do plano Premium anual',
          'Até 5 carreiras ativas simultâneas',
          'Preço promocional exclusivo de R$ 79,90 no primeiro ano',
          'Identificação especial de Fundador em campanhas futuras',
          'Mesmo motor esportivo sem vantagens injustas de desempenho',
        ],
        is_active: true,
        sort_order: 3,
      },
    ]

    for (const p of seedPlans) {
      try {
        app.findFirstRecordByFilter('commercial_plans', 'code = {:code}', { code: p.code })
      } catch (_) {
        const rec = new Record(plansCol)
        rec.set('code', p.code)
        rec.set('name', p.name)
        rec.set('description', p.description)
        rec.set('monthly_price_brl', p.monthly_price_brl)
        rec.set('annual_price_brl', p.annual_price_brl)
        rec.set('max_careers', p.max_careers)
        rec.set('features', p.features)
        rec.set('is_active', p.is_active)
        rec.set('sort_order', p.sort_order)
        app.save(rec)
        console.log(`[0040_COMMERCIAL] Plano ${p.code} inserido no catálogo.`)
      }
    }
  },
  (app) => {
    try {
      const audit = app.findCollectionByNameOrId('grant_audit_logs')
      app.delete(audit)
    } catch (_) {}
    try {
      const grants = app.findCollectionByNameOrId('administrative_grants')
      app.delete(grants)
    } catch (_) {}
    try {
      const plans = app.findCollectionByNameOrId('commercial_plans')
      app.delete(plans)
    } catch (_) {}
  },
)
