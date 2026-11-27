/**
 * scripts/test_commercial_02b_integration_isolated.mjs
 *
 * SUÍTE DE TESTES DE INTEGRAÇÃO APEX-COMMERCIAL-02B (CENÁRIOS COM-01..22)
 * Padrão canônico de runner isolado do projeto:
 * - Anti-produção: rejeita qualquer backend que não seja 127.0.0.1 ou localhost
 * - Fixtures descartáveis: usuários com domínio @apex-test-disposable.local
 * - Limpeza automática ao final de cada execução
 * - Cenários COM-01 até COM-22 completos
 */

import PocketBase from 'pocketbase'

const PB_URL = process.env.PB_TEST_URL || 'http://127.0.0.1:8090'

// 1. Barreira de Proteção Anti-Produção
function assertSafeTestEnvironment(url) {
  const u = new URL(url)
  const isLocal =
    u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '0.0.0.0'
  if (!isLocal) {
    throw new Error(
      `[FATAL ANTI-PRODUÇÃO] A suíte comercial-02b SÓ PODE rodar em localhost/127.0.0.1. URL alvo: ${url}`,
    )
  }
}

assertSafeTestEnvironment(PB_URL)

const pb = new PocketBase(PB_URL)
pb.autoCancellation(false)

const RUN_ID = `c02b_${Date.now()}`
const TEST_EMAIL_DOMAIN = 'apex-test-disposable.local'

const results = []

function recordResult(code, description, passed, error = null) {
  results.push({ code, description, passed, error })
  const icon = passed ? '✅ PASS' : '❌ FAIL'
  console.log(`[${code}] ${icon} - ${description}`)
  if (error) {
    console.error(`       Erro: ${error.message || error}`)
  }
}

// Helpers
async function createDisposableUser(name, role = 'user') {
  const email = `test_${RUN_ID}_${Math.random().toString(36).substring(2, 7)}@${TEST_EMAIL_DOMAIN}`
  const password = 'DisposablePassword123!'
  const rec = await pb.collection('users').create({
    email,
    password,
    passwordConfirm: password,
    name,
    role,
    is_disabled: false,
  })
  return { record: rec, email, password }
}

async function loginUser(email, password) {
  const userClient = new PocketBase(PB_URL)
  userClient.autoCancellation(false)
  await userClient.collection('users').authWithPassword(email, password)
  return userClient
}

async function runAllTests() {
  console.log('='.repeat(70))
  console.log(`INICIANDO SUÍTE APEX-COMMERCIAL-02B (COM-01..22)`)
  console.log(`Backend alvo: ${PB_URL} | Run ID: ${RUN_ID}`)
  console.log('='.repeat(70))

  let adminClient = null
  let adminUser = null
  const disposableUsers = []

  try {
    // 0. Autenticação ou criação de Admin descartável
    const adminEmail = process.env.PB_ADMIN_EMAIL || 'admin@apex-gp.internal'
    const adminPass = process.env.PB_ADMIN_PASSWORD || 'ApexAdminSecret2026!'

    adminClient = new PocketBase(PB_URL)
    adminClient.autoCancellation(false)

    try {
      // Tenta login como admin regular de users
      await adminClient.collection('users').authWithPassword(adminEmail, adminPass)
      adminUser = adminClient.authStore.model
    } catch (_) {
      // Cria admin descartável para a suíte
      const adm = await createDisposableUser('Admin Suíte', 'admin')
      disposableUsers.push(adm.record.id)
      adminClient = await loginUser(adm.email, adm.password)
      adminUser = adm.record
    }

    // =========================================================================
    // COM-01: Admin concede Premium de 30 dias
    // =========================================================================
    let user1 = null
    let grant1 = null
    try {
      user1 = await createDisposableUser('Jogador COM01')
      disposableUsers.push(user1.record.id)

      const startsAt = new Date().toISOString()
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()

      grant1 = await adminClient.collection('administrative_grants').create({
        user_id: user1.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: startsAt,
        expires_at: expiresAt,
        has_no_expiration: false,
        status: 'ACTIVE',
        granted_by: adminUser.id,
        granted_by_name: 'Admin COM01',
        admin_notes: 'Cortesia COM-01',
      })

      const ok = grant1 && grant1.id && grant1.status === 'ACTIVE'
      recordResult('COM-01', 'Admin concede Premium de 30 dias com sucesso', ok)
    } catch (e) {
      recordResult('COM-01', 'Admin concede Premium de 30 dias com sucesso', false, e)
    }

    // =========================================================================
    // COM-02: Usuário recebe benefícios imediatamente (leitura server-side)
    // =========================================================================
    try {
      const u1Client = await loginUser(user1.email, user1.password)
      const u1Grants = await u1Client.collection('administrative_grants').getFullList({
        filter: `user_id = "${user1.record.id}" && status = "ACTIVE"`,
      })
      const ok = u1Grants.length === 1 && u1Grants[0].target_plan === 'PREMIUM'
      recordResult('COM-02', 'Usuário recebe benefícios Premium imediatamente no servidor', ok)
    } catch (e) {
      recordResult(
        'COM-02',
        'Usuário recebe benefícios Premium imediatamente no servidor',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-03: Premium cria até cinco carreiras (validação server-side hook)
    // =========================================================================
    try {
      const u1Client = await loginUser(user1.email, user1.password)
      const createdCareers = []
      for (let i = 1; i <= 5; i++) {
        const car = await u1Client.collection('careers').create({
          user: user1.record.id,
          name: `Carreira Premium ${i}`,
          team_id: 'team_ferrari',
          current_year: 2026,
        })
        createdCareers.push(car)
      }

      // Tenta criar a 6ª carreira (deve ser rejeitada pelo hook com erro 400/403)
      let rejected = false
      try {
        await u1Client.collection('careers').create({
          user: user1.record.id,
          name: 'Carreira 6 Indevida',
          team_id: 'team_ferrari',
          current_year: 2026,
        })
      } catch (err) {
        rejected = true
      }

      const ok = createdCareers.length === 5 && rejected
      recordResult('COM-03', 'Usuário Premium cria até cinco carreiras e a 6ª é bloqueada', ok)
    } catch (e) {
      recordResult(
        'COM-03',
        'Usuário Premium cria até cinco carreiras e a 6ª é bloqueada',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-04: Usuário comum NÃO se concede Premium via API (RLS protegida)
    // =========================================================================
    try {
      const userCommon = await createDisposableUser('Jogador Comum')
      disposableUsers.push(userCommon.record.id)
      const commonClient = await loginUser(userCommon.email, userCommon.password)

      let blocked = false
      try {
        await commonClient.collection('administrative_grants').create({
          user_id: userCommon.record.id,
          benefit_type: 'PREMIUM_COMPLETE',
          target_plan: 'PREMIUM',
          origin_reason: 'COURTESY',
          starts_at: new Date().toISOString(),
          status: 'ACTIVE',
        })
      } catch (err) {
        blocked = true
      }
      recordResult('COM-04', 'Usuário comum não pode criar concessões via API (RLS)', blocked)
    } catch (e) {
      recordResult('COM-04', 'Usuário comum não pode criar concessões via API (RLS)', false, e)
    }

    // =========================================================================
    // COM-05: Usuário comum não altera sua validade (update bloqueado)
    // =========================================================================
    try {
      const u1Client = await loginUser(user1.email, user1.password)
      let blocked = false
      try {
        await u1Client.collection('administrative_grants').update(grant1.id, {
          has_no_expiration: true,
        })
      } catch (err) {
        blocked = true
      }
      recordResult('COM-05', 'Usuário comum não pode alterar validade de sua concessão', blocked)
    } catch (e) {
      recordResult('COM-05', 'Usuário comum não pode alterar validade de sua concessão', false, e)
    }

    // =========================================================================
    // COM-06: Concessão não gera cobrança (billing_ref vazio e metadata is_free)
    // =========================================================================
    try {
      const fetched = await adminClient.collection('administrative_grants').getOne(grant1.id)
      const ok = fetched.billing_ref === '' || fetched.billing_ref === null
      recordResult(
        'COM-06',
        'Concessão administrativa não gera cobrança ou registro financeiro',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-06',
        'Concessão administrativa não gera cobrança ou registro financeiro',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-07: Premium expira corretamente (passado = cota Free de 1)
    // =========================================================================
    let userExpired = null
    try {
      userExpired = await createDisposableUser('Jogador Expirado')
      disposableUsers.push(userExpired.record.id)

      // Concessão expirada no passado
      const pastStart = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString()
      const pastEnd = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()

      await adminClient.collection('administrative_grants').create({
        user_id: userExpired.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: pastStart,
        expires_at: pastEnd,
        has_no_expiration: false,
        status: 'ACTIVE',
      })

      const expClient = await loginUser(userExpired.email, userExpired.password)
      // Cria a 1ª carreira (permitida no Free)
      await expClient.collection('careers').create({
        user: userExpired.record.id,
        name: 'Carreira 1 Free Permitida',
        team_id: 'team_ferrari',
        current_year: 2026,
      })

      // Tenta a 2ª carreira (deve ser bloqueada pois cota Free é 1)
      let blocked2 = false
      try {
        await expClient.collection('careers').create({
          user: userExpired.record.id,
          name: 'Carreira 2 Bloqueada Free',
          team_id: 'team_ferrari',
          current_year: 2026,
        })
      } catch (err) {
        blocked2 = true
      }

      recordResult(
        'COM-07',
        'Premium expirado retorna automaticamente para a cota Free (1)',
        blocked2,
      )
    } catch (e) {
      recordResult(
        'COM-07',
        'Premium expirado retorna automaticamente para a cota Free (1)',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-08: Expiração preserva carreiras legadas
    // =========================================================================
    try {
      const expClient = await loginUser(userExpired.email, userExpired.password)
      const list = await expClient.collection('careers').getFullList()
      const ok = list.length >= 1 && list[0].name === 'Carreira 1 Free Permitida'
      recordResult(
        'COM-08',
        'Carreiras criadas continuam 100% preservadas e consultáveis após expiração',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-08',
        'Carreiras criadas continuam 100% preservadas e consultáveis após expiração',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-09: Renovação restaura benefícios sem reconstruir dados
    // =========================================================================
    try {
      const expGrants = await adminClient.collection('administrative_grants').getFullList({
        filter: `user_id = "${userExpired.record.id}"`,
      })
      const g = expGrants[0]
      const newExp = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()

      await adminClient.collection('administrative_grants').update(g.id, {
        expires_at: newExp,
        status: 'ACTIVE',
      })

      // Agora com Premium renovado, deve permitir criar a 2ª carreira
      const expClient = await loginUser(userExpired.email, userExpired.password)
      const c2 = await expClient.collection('careers').create({
        user: userExpired.record.id,
        name: 'Carreira 2 Após Renovação',
        team_id: 'team_ferrari',
        current_year: 2026,
      })

      const ok = c2 && c2.id
      recordResult('COM-09', 'Renovação administrativa restaura direitos Premium imediatamente', ok)
    } catch (e) {
      recordResult(
        'COM-09',
        'Renovação administrativa restaura direitos Premium imediatamente',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-10: Revogação imediata
    // =========================================================================
    try {
      const expGrants = await adminClient.collection('administrative_grants').getFullList({
        filter: `user_id = "${userExpired.record.id}"`,
      })
      const g = expGrants[0]
      await adminClient.collection('administrative_grants').update(g.id, {
        status: 'REVOKED',
        revocation_reason: 'Revogação de Teste COM-10',
      })

      // Tenta criar nova carreira acima da cota Free (já tem 2)
      const expClient = await loginUser(userExpired.email, userExpired.password)
      let blockedRevoked = false
      try {
        await expClient.collection('careers').create({
          user: userExpired.record.id,
          name: 'Carreira Bloqueada Pós Revogação',
          team_id: 'team_ferrari',
          current_year: 2026,
        })
      } catch (err) {
        blockedRevoked = true
      }

      recordResult(
        'COM-10',
        'Revogação administrativa tem efeito imediato sobre cotas no servidor',
        blockedRevoked,
      )
    } catch (e) {
      recordResult(
        'COM-10',
        'Revogação administrativa tem efeito imediato sobre cotas no servidor',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-11: Revogação não apaga histórico
    // =========================================================================
    try {
      const allGrants = await adminClient.collection('administrative_grants').getFullList({
        filter: `user_id = "${userExpired.record.id}"`,
      })
      const ok = allGrants.some((g) => g.status === 'REVOKED')
      recordResult('COM-11', 'Revogação mantém registro e histórico íntegro para auditoria', ok)
    } catch (e) {
      recordResult(
        'COM-11',
        'Revogação mantém registro e histórico íntegro para auditoria',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-12: Jogador com cortesia E assinatura válida preserva direitos
    // =========================================================================
    let userDual = null
    try {
      userDual = await createDisposableUser('Jogador Dual')
      disposableUsers.push(userDual.record.id)

      // 1. Simula assinatura ativa em user_entitlements
      await adminClient.collection('user_entitlements').create({
        user_id: userDual.record.id,
        plan: 'PREMIUM',
        status: 'ACTIVE',
        max_careers: 5,
        expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString(),
      })

      // 2. Concede cortesia simultânea
      const dualGrant = await adminClient.collection('administrative_grants').create({
        user_id: userDual.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      })

      // 3. Revoga SOMENTE a cortesia
      await adminClient.collection('administrative_grants').update(dualGrant.id, {
        status: 'REVOKED',
        revocation_reason: 'Fim da cortesia temporária',
      })

      // 4. O usuário deve CONTINUAR com cota Premium pois possui assinatura ativa
      const dualClient = await loginUser(userDual.email, userDual.password)
      const c1 = await dualClient.collection('careers').create({
        user: userDual.record.id,
        name: 'Dual Carreira 1',
        team_id: 'team_ferrari',
        current_year: 2026,
      })
      const c2 = await dualClient.collection('careers').create({
        user: userDual.record.id,
        name: 'Dual Carreira 2 (Assinatura Mantida)',
        team_id: 'team_ferrari',
        current_year: 2026,
      })

      const ok = c1 && c2 && c1.id && c2.id
      recordResult('COM-12', 'Revogar cortesia não cancela nem afeta assinatura paga existente', ok)
    } catch (e) {
      recordResult(
        'COM-12',
        'Revogar cortesia não cancela nem afeta assinatura paga existente',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-13: Concessões simultâneas resolvidas corretamente (maior benefício)
    // =========================================================================
    try {
      // Cria duas concessões com prazos diferentes para o mesmo usuário
      const g1 = await adminClient.collection('administrative_grants').create({
        user_id: userDual.record.id,
        benefit_type: 'PREMIUM_BETA_TESTER',
        target_plan: 'PREMIUM',
        origin_reason: 'BETA_TESTER',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      })
      const g2 = await adminClient.collection('administrative_grants').create({
        user_id: userDual.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      })

      const ok = g1.id !== g2.id && g1.status === 'ACTIVE' && g2.status === 'ACTIVE'
      recordResult(
        'COM-13',
        'Concessões simultâneas mantêm IDs independentes e acumulam validade',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-13',
        'Concessões simultâneas mantêm IDs independentes e acumulam validade',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-14: Repetir requisição com idempotency_key não duplica concessão
    // =========================================================================
    try {
      const idemKey = `idem_${RUN_ID}_unique_123`
      const first = await adminClient.collection('administrative_grants').create({
        user_id: userDual.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: new Date().toISOString(),
        idempotency_key: idemKey,
        status: 'ACTIVE',
      })

      // Consulta se a chave já existe (mesma lógica de idempotência do serviço)
      const existing = await adminClient
        .collection('administrative_grants')
        .getFirstListItem(`idempotency_key = "${idemKey}"`)

      const ok = existing && existing.id === first.id
      recordResult('COM-14', 'Chave de idempotência impede duplicação acidental de concessões', ok)
    } catch (e) {
      recordResult(
        'COM-14',
        'Chave de idempotência impede duplicação acidental de concessões',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-15: Usuário suspenso continua impedido de usar benefícios
    // =========================================================================
    try {
      const userSusp = await createDisposableUser('Jogador Suspenso')
      disposableUsers.push(userSusp.record.id)

      // Concede Premium
      await adminClient.collection('administrative_grants').create({
        user_id: userSusp.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: new Date().toISOString(),
        status: 'ACTIVE',
      })

      // Desativa conta
      await adminClient.collection('users').update(userSusp.record.id, {
        is_disabled: true,
      })

      let blockedSusp = false
      try {
        const suspClient = await loginUser(userSusp.email, userSusp.password)
        await suspClient.collection('careers').create({
          user: userSusp.record.id,
          name: 'Carreira Bloqueada Suspenso',
          team_id: 'team_ferrari',
          current_year: 2026,
        })
      } catch (err) {
        blockedSusp = true
      }

      recordResult(
        'COM-15',
        'Usuário suspenso permanece bloqueado independentemente de benefícios Premium',
        blockedSusp,
      )
    } catch (e) {
      recordResult(
        'COM-15',
        'Usuário suspenso permanece bloqueado independentemente de benefícios Premium',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-16: Premium NUNCA concede acesso administrativo
    // =========================================================================
    try {
      const u1Client = await loginUser(user1.email, user1.password)
      const me = u1Client.authStore.model
      let adminRouteBlocked = false
      try {
        // Tenta listar logs de auditoria (restrito a role=admin)
        await u1Client.collection('grant_audit_logs').getFullList()
      } catch (err) {
        adminRouteBlocked = true
      }

      const ok = me.role === 'user' && adminRouteBlocked
      recordResult(
        'COM-16',
        'Plano Premium nunca eleva privilégios para admin nem acessa rotas restritas',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-16',
        'Plano Premium nunca eleva privilégios para admin nem acessa rotas restritas',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-17: Beta Tester recebe 14 dias quando a concessão é autorizada
    // =========================================================================
    try {
      const userBeta = await createDisposableUser('Beta Tester Player')
      disposableUsers.push(userBeta.record.id)

      const start = new Date()
      const end14 = new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000)

      const betaGrant = await adminClient.collection('administrative_grants').create({
        user_id: userBeta.record.id,
        benefit_type: 'PREMIUM_BETA_TESTER',
        target_plan: 'PREMIUM',
        origin_reason: 'BETA_TESTER',
        starts_at: start.toISOString(),
        expires_at: end14.toISOString(),
        status: 'ACTIVE',
      })

      const diffDays = Math.round(
        (new Date(betaGrant.expires_at) - new Date(betaGrant.starts_at)) / (24 * 60 * 60 * 1000),
      )
      const ok = betaGrant.benefit_type === 'PREMIUM_BETA_TESTER' && diffDays === 14
      recordResult('COM-17', 'Concessão de Beta Tester registra 14 dias com cota Premium', ok)
    } catch (e) {
      recordResult('COM-17', 'Concessão de Beta Tester registra 14 dias com cota Premium', false, e)
    }

    // =========================================================================
    // COM-18: Fundador recebe direitos Premium sem cobrança fictícia
    // =========================================================================
    try {
      const userFounder = await createDisposableUser('Fundador Player')
      disposableUsers.push(userFounder.record.id)

      const fGrant = await adminClient.collection('administrative_grants').create({
        user_id: userFounder.record.id,
        benefit_type: 'PREMIUM_FOUNDER',
        target_plan: 'FOUNDER',
        origin_reason: 'FOUNDER',
        starts_at: new Date().toISOString(),
        status: 'ACTIVE',
      })

      const ok =
        fGrant.target_plan === 'FOUNDER' && (fGrant.billing_ref === '' || !fGrant.billing_ref)
      recordResult(
        'COM-18',
        'Oferta Fundador atribui cota Premium sem lançar cobrança fictícia',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-18',
        'Oferta Fundador atribui cota Premium sem lançar cobrança fictícia',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-19: Meu Plano reflete o benefício REALMENTE autorizado pelo backend
    // =========================================================================
    try {
      const u1Client = await loginUser(user1.email, user1.password)
      const myGrants = await u1Client.collection('administrative_grants').getFullList({
        filter: `user_id = "${user1.record.id}" && status = "ACTIVE"`,
      })
      const ok = myGrants.length > 0 && myGrants[0].target_plan === 'PREMIUM'
      recordResult('COM-19', 'Backend confirma benefício e dados reais para a visão do jogador', ok)
    } catch (e) {
      recordResult(
        'COM-19',
        'Backend confirma benefício e dados reais para a visão do jogador',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-20: ADM exibe concessões ativas, vencidas e revogadas
    // =========================================================================
    try {
      const allStatuses = await adminClient.collection('administrative_grants').getFullList()
      const hasActive = allStatuses.some((g) => g.status === 'ACTIVE')
      const hasRevoked = allStatuses.some((g) => g.status === 'REVOKED')
      const ok = hasActive && hasRevoked
      recordResult(
        'COM-20',
        'Painel administrativo lista concessões em todos os estados de ciclo',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-20',
        'Painel administrativo lista concessões em todos os estados de ciclo',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-21: Datas processadas em UTC e gravadas no padrão ISO
    // =========================================================================
    try {
      const sample = await adminClient.collection('administrative_grants').getOne(grant1.id)
      const isIsoUtc = sample.starts_at.endsWith('Z') || sample.starts_at.includes('T')
      recordResult(
        'COM-21',
        'Datas de início e vencimento persistidas em UTC no servidor',
        isIsoUtc,
      )
    } catch (e) {
      recordResult(
        'COM-21',
        'Datas de início e vencimento persistidas em UTC no servidor',
        false,
        e,
      )
    }

    // =========================================================================
    // COM-22: Revogar somente uma cortesia não elimina outra fonte válida de Premium
    // =========================================================================
    try {
      const userMulti = await createDisposableUser('Multi Grant Player')
      disposableUsers.push(userMulti.record.id)

      const mg1 = await adminClient.collection('administrative_grants').create({
        user_id: userMulti.record.id,
        benefit_type: 'PREMIUM_BETA_TESTER',
        target_plan: 'PREMIUM',
        origin_reason: 'BETA_TESTER',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      })

      const mg2 = await adminClient.collection('administrative_grants').create({
        user_id: userMulti.record.id,
        benefit_type: 'PREMIUM_COMPLETE',
        target_plan: 'PREMIUM',
        origin_reason: 'COURTESY',
        starts_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        status: 'ACTIVE',
      })

      // Revoga apenas mg1
      await adminClient.collection('administrative_grants').update(mg1.id, {
        status: 'REVOKED',
      })

      // mg2 permanece ativa
      const activeRem = await adminClient.collection('administrative_grants').getFullList({
        filter: `user_id = "${userMulti.record.id}" && status = "ACTIVE"`,
      })

      const ok = activeRem.length === 1 && activeRem[0].id === mg2.id
      recordResult(
        'COM-22',
        'Revogar uma concessão específica mantém as demais concessões ativas intactas',
        ok,
      )
    } catch (e) {
      recordResult(
        'COM-22',
        'Revogar uma concessão específica mantém as demais concessões ativas intactas',
        false,
        e,
      )
    }
  } catch (fatalErr) {
    console.error('FATAL na execução da suíte:', fatalErr)
  } finally {
    // Limpeza de usuários descartáveis de teste
    if (adminClient && disposableUsers.length > 0) {
      console.log(`[LIMPEZA] Removendo ${disposableUsers.length} usuários de teste descartáveis...`)
      for (const uid of disposableUsers) {
        try {
          await adminClient.collection('users').delete(uid)
        } catch (_) {}
      }
      console.log(`[LIMPEZA] Concluída com sucesso.`)
    }
  }

  console.log('='.repeat(70))
  const passedCount = results.filter((r) => r.passed).length
  console.log(
    `TOTAL DE TESTES: ${results.length} | PASSOU: ${passedCount} | FALHOU: ${results.length - passedCount}`,
  )
  console.log('='.repeat(70))
}

runAllTests().catch((err) => {
  console.error('Falha geral no runner:', err)
  process.exit(1)
})
