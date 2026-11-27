// pocketbase/hooks/user_security_and_career_limits.js
// APEX GP Manager 2.0 — ADMIN-SUPERUSER-01 & APEX-COMMERCIAL-02A
// Regras obrigatórias:
// 1. Constante central PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'.
// 2. Bootstrap seguro / auto-restauração no login e refresh: se e-mail for a conta principal, garante role = 'SUPERADMIN' e is_disabled = false.
// 3. Bloqueio server-side de novos logins e de renovação de sessão quando is_disabled = true (exceto conta principal restaurada).
// 4. Bloqueio global de requisições autenticadas de usuários suspensos (routerUse).
// 5. Controle server-side de cota de carreiras: SUPERADMIN possui acesso/cota irrestrita (ignora cotas de plano FREE).
//    Para PLAYER / user: FREE = 1, PREMIUM = 5, FOUNDER = 5.
// 6. Bloqueio estrito de reatribuição de propriedade (user_id imutável em careers e criação bloqueada para terceiros, exceto superuser interno).
// 7. Proteção contra auto-bloqueio / remoção de role da conta principal m.blasques@multi.br.com e auto-destituição na coleção users.
//
// Observação de plataforma PocketBase JSVM:
// A JSVM executa cada callback em pool separado, logo funções auxiliares e variáveis
// DEVEM ser declaradas DENTRO de cada callback para evitar ReferenceError / Hook scoping error.

// ============================================================
// 1. Bloqueio de Login para Usuários Suspensos & Auto-restauração da Conta Principal
// ============================================================
onRecordAuthRequest((e) => {
  const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'

  if (e.record) {
    const email = e.record.getString('email').toLowerCase().trim()
    if (email === PRIMARY_SUPERADMIN_EMAIL) {
      let needsSave = false
      if (e.record.getString('role') !== 'SUPERADMIN') {
        e.record.set('role', 'SUPERADMIN')
        needsSave = true
      }
      if (e.record.getBool('is_disabled')) {
        e.record.set('is_disabled', false)
        needsSave = true
      }
      if (needsSave) {
        $app.save(e.record)
        console.log('[auth_request] Conta principal restaurada para SUPERADMIN e reativada.')
      }
    } else if (e.record.getBool('is_disabled')) {
      throw new ForbiddenError(
        'Acesso suspenso. Sua conta foi desativada pela administração do APEX GP Manager.',
      )
    }
  }
  e.next()
}, 'users')

// ============================================================
// 2. Bloqueio de Renovação de Sessão (Auth Refresh) para Usuários Suspensos & Restauração
// ============================================================
onRecordAuthRefreshRequest((e) => {
  const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'

  if (e.record) {
    const email = e.record.getString('email').toLowerCase().trim()
    if (email === PRIMARY_SUPERADMIN_EMAIL) {
      let needsSave = false
      if (e.record.getString('role') !== 'SUPERADMIN') {
        e.record.set('role', 'SUPERADMIN')
        needsSave = true
      }
      if (e.record.getBool('is_disabled')) {
        e.record.set('is_disabled', false)
        needsSave = true
      }
      if (needsSave) {
        $app.save(e.record)
        console.log('[auth_refresh] Conta principal restaurada para SUPERADMIN.')
      }
    } else if (e.record.getBool('is_disabled')) {
      throw new ForbiddenError('Acesso suspenso. Sessão invalidada pela administração.')
    }
  }
  e.next()
}, 'users')

// ============================================================
// 3. Interceptador Global de Sessões Suspensas
// Impede que tokens já emitidos antes da suspensão continuem realizando operações
// ============================================================
routerUse((e) => {
  const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'
  const authRecord = e.auth
  if (authRecord && authRecord.collection().name === 'users') {
    const email = authRecord.getString('email').toLowerCase().trim()

    // A conta principal m.blasques@multi.br.com é imune a suspensão acidental
    if (email === PRIMARY_SUPERADMIN_EMAIL) {
      return e.next()
    }

    // 1. Checagem direta no authRecord do token
    if (authRecord.getBool('is_disabled')) {
      throw new ForbiddenError('Acesso suspenso. Esta conta está desativada pela administração.')
    }

    // 2. Consulta defensiva em tempo real ao banco:
    try {
      const freshUser = $app.findRecordById('users', authRecord.id)
      if (freshUser && freshUser.getBool('is_disabled')) {
        throw new ForbiddenError('Acesso suspenso. Esta conta está desativada pela administração.')
      }
    } catch (err) {
      // Se não encontrar o usuário ou erro de banco, não mascara
    }
  }
  return e.next()
})

// ============================================================
// 4. Proteção contra auto-bloqueio, remoção de papel SUPERADMIN e exclusão da Conta Principal
// ============================================================
onRecordUpdateRequest((e) => {
  const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'
  const recordEmail = e.record.getString('email').toLowerCase().trim()
  const callerAuth = e.auth

  // Proteção da Conta Principal:
  // Não pode ser suspensa, nem ter o role SUPERADMIN alterado para algo inferior
  if (recordEmail === PRIMARY_SUPERADMIN_EMAIL) {
    if (e.record.getBool('is_disabled')) {
      throw new ForbiddenError('A conta de SUPERADMIN principal não pode ser suspensa.')
    }
    const newRole = e.record.getString('role')
    if (newRole && newRole !== 'SUPERADMIN') {
      throw new ForbiddenError(
        'O papel da conta de SUPERADMIN principal não pode ser removido ou alterado.',
      )
    }
  }

  // Proteção contra auto-bloqueio para qualquer admin logado:
  if (callerAuth && callerAuth.id === e.record.id) {
    if (e.record.getBool('is_disabled') && !callerAuth.getBool('is_disabled')) {
      throw new ForbiddenError('Você não pode desativar o seu próprio acesso.')
    }
    const origRole = e.record.original().getString('role')
    const nextRole = e.record.getString('role')
    if (
      (origRole === 'SUPERADMIN' || origRole === 'admin') &&
      nextRole !== origRole &&
      (nextRole === 'PLAYER' || nextRole === 'user')
    ) {
      throw new ForbiddenError('Você não pode remover seu próprio privilégio de Administrador.')
    }
  }

  e.next()
}, 'users')

onRecordDeleteRequest((e) => {
  const PRIMARY_SUPERADMIN_EMAIL = 'm.blasques@multi.br.com'
  const recordEmail = e.record.getString('email').toLowerCase().trim()

  if (recordEmail === PRIMARY_SUPERADMIN_EMAIL) {
    throw new ForbiddenError(
      'A conta de SUPERADMIN principal é protegida contra exclusão pelo sistema.',
    )
  }

  const callerAuth = e.auth
  if (callerAuth && callerAuth.id === e.record.id) {
    throw new ForbiddenError('Não é permitido excluir sua própria conta administrativa.')
  }

  e.next()
}, 'users')

// ============================================================
// 5. Guarda de Criação de Carreiras (onRecordCreateRequest)
// Validação obrigatória de cota, concorrência e autorização de user_id
// SUPERADMIN possui cota ilimitada!
// ============================================================
onRecordCreateRequest((e) => {
  function resolveUserQuota(appInstance, uid, userRec) {
    // 1. Se o usuário for SUPERADMIN, cota é ilimitada (retorna valor alto como 999999)
    const role = userRec ? userRec.getString('role') : ''
    if (role === 'SUPERADMIN') {
      return 999999
    }

    let quota = 1 // Cota padrão Free: 1 carreira
    try {
      const nowIso = new Date().toISOString()

      // 2. Verificar administrative_grants ativas e vigentes
      try {
        const activeGrants = appInstance.findRecordsByFilter(
          'administrative_grants',
          'user_id = {:userId} && status = "ACTIVE"',
          '-created',
          20,
          0,
          { userId: uid },
        )

        for (let g = 0; g < activeGrants.length; g++) {
          const grant = activeGrants[g]
          const startsAt = grant.getString('starts_at')
          const expiresAt = grant.getString('expires_at')
          const hasNoExp = grant.getBool('has_no_expiration')

          if (startsAt && startsAt > nowIso) {
            continue // Concessão com início futuro ainda não vigente
          }
          if (!hasNoExp && expiresAt && expiresAt < nowIso) {
            continue // Concessão expirada pelo tempo
          }

          const targetPlan = grant.getString('target_plan')
          if (targetPlan === 'PREMIUM' || targetPlan === 'FOUNDER') {
            if (5 > quota) quota = 5
          }
        }
      } catch (gErr) {
        console.warn('[career_limits] Falha ao consultar administrative_grants:', gErr)
      }

      // 3. Verificar user_entitlements
      try {
        const entitlements = appInstance.findRecordsByFilter(
          'user_entitlements',
          'user_id = {:userId} && status = "ACTIVE"',
          '-created',
          10,
          0,
          { userId: uid },
        )

        for (let i = 0; i < entitlements.length; i++) {
          const ent = entitlements[i]
          const expiresAt = ent.getString('expires_at')
          if (expiresAt && expiresAt < nowIso) {
            continue // Expirado
          }

          const explicitMax = ent.getInt('max_careers')
          if (explicitMax > 0 && explicitMax > quota) {
            quota = explicitMax
          }

          const plan = ent.getString('plan')
          if (plan === 'PREMIUM' || plan === 'FOUNDER') {
            if (5 > quota) quota = 5
          }
        }
      } catch (entErr) {
        console.warn('[career_limits] Falha ao consultar user_entitlements:', entErr)
      }
    } catch (err) {
      console.warn('[career_limits] Falha geral ao resolver cota do usuário:', err)
    }
    return quota
  }

  const authRecord = e.auth
  if (!authRecord) {
    throw new UnauthorizedError('Usuário não autenticado para criar carreira.')
  }

  if (authRecord.getBool('is_disabled')) {
    throw new ForbiddenError('Acesso suspenso. Usuário desativado não pode criar carreiras.')
  }

  const authenticatedUserId = authRecord.id
  const targetUserId = e.record.getString('user_id')

  // Não permitir que o cliente atribua user_id de terceiros sem privilégio SUPERADMIN ou superuser interno
  const isSuperAdmin =
    authRecord.getString('role') === 'SUPERADMIN' ||
    authRecord.getString('email').toLowerCase() === 'm.blasques@multi.br.com'

  let finalUserId = authenticatedUserId
  if (targetUserId && targetUserId !== authenticatedUserId) {
    if (!isSuperAdmin && !e.hasSuperuserAuth()) {
      throw new ForbiddenError(
        'Violação de segurança: Não é permitido criar carreiras para outros usuários.',
      )
    }
    finalUserId = targetUserId
  }

  e.record.set('user_id', finalUserId)

  // Executar a contagem e verificação sob proteção transacional
  $app.runInTransaction((txApp) => {
    const userRec = txApp.findRecordById('users', finalUserId)
    if (userRec.getBool('is_disabled')) {
      throw new ForbiddenError('Acesso suspenso. Usuário desativado.')
    }

    const maxAllowed = resolveUserQuota(txApp, finalUserId, userRec)
    if (maxAllowed >= 999999) {
      // SUPERADMIN ilimitado
      return
    }

    const existingCareers = txApp.findRecordsByFilter('careers', 'user_id = {:uid}', '', 100, 0, {
      uid: finalUserId,
    })

    const currentCount = existingCareers.length
    if (currentCount >= maxAllowed) {
      throw new BadRequestError(
        'Limite de carreiras atingido. Seu plano atual permite no máximo ' +
          maxAllowed +
          ' carreira(s) simultânea(s). Você já possui ' +
          currentCount +
          ' cadastrada(s).',
      )
    }
  })

  e.next()
}, 'careers')

// ============================================================
// 6. Guarda de Atualização de Carreiras (onRecordUpdateRequest)
// Impede alteração maliciosa de user_id em updates
// Ownership estritamente preservado: nunca transferir career.user_id
// ============================================================
onRecordUpdateRequest((e) => {
  const originalUserId = e.record.original().getString('user_id')
  const newUserId = e.record.getString('user_id')

  if (originalUserId && newUserId && originalUserId !== newUserId && !e.hasSuperuserAuth()) {
    throw new ForbiddenError(
      'Violação de segurança: Ownership preservado. Não é permitido transferir a propriedade de uma carreira.',
    )
  }

  e.next()
}, 'careers')
