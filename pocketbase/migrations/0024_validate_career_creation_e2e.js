// pocketbase/migrations/0024_validate_career_creation_e2e.js
// APEX GP Manager 2.0 — Validação E2E isolada da criação de carreira com 33 equipes, pilotos únicos e cost_cap_spent = 0.
//
// Executa o fluxo idêntico ao careerService.createCareer no motor do backend PocketBase:
// 1. Identifica o usuário de teste ('m.blasques@multi.br.com').
// 2. Monta o grid completo de 33 equipes e 66 pilotos únicos dos catálogos oficiais (sem nenhuma duplicação).
// 3. Cria carreira canônica (collection careers) com master_seed e regulamento congelado.
// 4. Cria estado canônico (collection career_state) com cash_balance = 45M, cost_cap_spent = 0, cost_cap_budget = 135M.
// 5. Cria recibo de execução em career_receipts.
// 6. Lê do banco de dados (re-fetch real) para comprovar a persistência dos campos:
//    - career_state: cash_balance=45000000, cost_cap_budget=135000000, cost_cap_spent=0 (0 aceito!), facilities_state, contracts_ledger
//    - careers: 33 equipes congeladas, 66 pilotos únicos, master_seed
// 7. Remove os registros criados neste teste para não poluir os dados do usuário,
//    mantendo os dados pré-existentes (como PLAYABLE-01 e 'Minha Era na Fórmula') 100% intactos.

migrate(
  (app) => {
    console.log('[E2E-VALIDATION] Iniciando validação ponta a ponta da criação de carreira...')

    // 1. Localizar usuário de teste
    let user = null
    try {
      user = app.findAuthRecordByEmail('users', 'm.blasques@multi.br.com')
    } catch (_) {
      const users = app.findRecordsByFilter('users', '', '', 1, 0)
      if (users.length > 0) user = users[0]
    }

    if (!user) {
      console.log('[E2E-VALIDATION] Nenhum usuário encontrado para vínculo de teste.')
      return
    }

    // 2. Buscar 33 equipes e pilotos
    const teamsRecords = app.findRecordsByFilter('teams', 'active = true', 'id', 50, 0)
    const driversRecords = app.findRecordsByFilter('drivers', 'active = true', 'id', 200, 0)
    const enginesRecords = app.findRecordsByFilter('engines', 'active = true', 'id', 20, 0)

    // APEX-DB-01 (07/12/2026): esta é uma migração de TESTE (executa o fluxo de
    // criação de carreira e apaga tudo no fim). Sem catálogo de 33 equipes/66
    // pilotos ela lançava exceção e derrubava o lote inteiro de migrações,
    // mantendo o estágio "integrations" vermelho para sempre.
    // O correto aqui é SAIR LIMPO (não falhar): nada é criado, nada é alterado.
    if (teamsRecords.length < 33 || driversRecords.length < 66) {
      console.log(
        '[E2E-VALIDATION] Catálogo ausente nesta instância (' +
          teamsRecords.length +
          ' equipes, ' +
          driversRecords.length +
          ' pilotos). Validação E2E não aplicável — saindo sem efeitos.',
      )
      return
    }

    // Montar 33 equipes com 66 pilotos únicos
    const selectedTeams = teamsRecords.slice(0, 33)
    const assignedDriverIds = []
    const teamsConfigFrozen = []

    for (let i = 0; i < 33; i++) {
      const tRec = selectedTeams[i]
      const tid = tRec.id
      const d1 = driversRecords[i * 2]
      const d2 = driversRecords[i * 2 + 1]
      const eng = enginesRecords[i % enginesRecords.length]

      assignedDriverIds.push(d1.id)
      assignedDriverIds.push(d2.id)

      teamsConfigFrozen.push({
        teamId: tid,
        teamName: tRec.getString('name') || tRec.getString('short_name') || tid,
        teamCode: tRec.getString('short_code') || 'GP',
        powerFactor: i === 0 ? 125 : 100,
        driver1Id: d1.id,
        driver2Id: d2.id,
        engineId: eng.id,
      })
    }

    // Verificar unicidade de pilotos
    const uniqueDriversMap = {}
    for (let j = 0; j < assignedDriverIds.length; j++) {
      uniqueDriversMap[assignedDriverIds[j]] = true
    }
    const uniqueCount = Object.keys(uniqueDriversMap).length
    if (uniqueCount !== 66) {
      throw new Error('Erro na alocação: esperados 66 pilotos únicos, obtidos ' + uniqueCount)
    }

    const masterSeed = 'SEED_VALIDATION_33T_' + Date.now()
    const careerName = 'Carreira E2E Validacao 33T ' + Date.now()

    // 3. Criar registro na coleção careers
    const careersCol = app.findCollectionByNameOrId('careers')
    const career = new Record(careersCol)
    career.set('user_id', user.id)
    career.set('name', careerName)
    career.set('initial_year', 2026)
    career.set('current_year', 2026)
    career.set('universe_type', 'livre')
    career.set('manager_archetype_id', 'mgr_0003')
    career.set('managed_team_id', selectedTeams[0].id)
    career.set('managed_team_power_factor', 125)
    career.set('master_seed', masterSeed)
    career.set('rules_frozen', {
      financialCapAmount: 135000000,
      rulesetVersion: '2026.1_PROVISIONAL',
      engineAllocationPerDriver: 4,
    })
    career.set('teams_config_frozen', teamsConfigFrozen)
    app.save(career)
    console.log('[E2E-VALIDATION] ✓ Coleção careers: registro criado com ID: ' + career.id)

    // 4. Criar registro na coleção career_state com cost_cap_spent = 0
    const stateCol = app.findCollectionByNameOrId('career_state')
    const state = new Record(stateCol)
    state.set('career_id', career.id)
    state.set('user_id', user.id)
    state.set('cash_balance', 45000000)
    state.set('cost_cap_budget', 135000000)
    state.set('cost_cap_spent', 0) // TESTE CRÍTICO: 0 DEVE SER ACEITO
    state.set('team_morale', 75)
    state.set('sponsor_income_annual', 85000000)
    state.set('reserved_cash', 0)
    state.set('reserved_cost_cap', 0)
    state.set('facilities_state', {
      design_center: 3,
      cfd_cluster: 3,
      wind_tunnel: 3,
      industrial_structure: 3,
      factory: 3,
      operations_center: 3,
      pit_stop_center: 3,
      simulator: 3,
      driver_academy: 3,
    })
    state.set('contracts_ledger', {
      driver1: { driverId: driversRecords[0].id, salaryAnnual: 12000000, durationYears: 2 },
      driver2: { driverId: driversRecords[1].id, salaryAnnual: 8000000, durationYears: 1 },
      engineSupplier: { engineId: enginesRecords[0].id, costAnnual: 20000000, durationYears: 3 },
    })
    app.save(state)
    console.log(
      '[E2E-VALIDATION] ✓ Coleção career_state: registro criado com ID: ' +
        state.id +
        ' (cost_cap_spent=0 aceito com sucesso!)',
    )

    // 5. Criar registro de recibo em career_receipts
    const receiptsCol = app.findCollectionByNameOrId('career_receipts')
    const receipt = new Record(receiptsCol)
    receipt.set('career_id', career.id)
    receipt.set('user_id', user.id)
    receipt.set('action_type', 'CAREER_BOOTSTRAP')
    receipt.set('idempotency_key', 'KEY_' + user.id + '_e2e_val_' + Date.now())
    receipt.set('payload', {
      careerName: careerName,
      initialYear: 2026,
      managedTeamId: selectedTeams[0].id,
      masterSeed: masterSeed,
    })
    receipt.set('status', 'EXECUTED')
    app.save(receipt)
    console.log('[E2E-VALIDATION] ✓ Coleção career_receipts: registro criado com ID: ' + receipt.id)

    // 6. Ler diretamente do banco para comprovar a persistência real dos dados
    const reloadedCareer = app.findRecordById('careers', career.id)
    const reloadedState = app.findRecordById('career_state', state.id)

    const persistedCostCapSpent = reloadedState.getInt('cost_cap_spent')
    const persistedCashBalance = reloadedState.getInt('cash_balance')
    const persistedCostCapBudget = reloadedState.getInt('cost_cap_budget')
    const persistedTeamsConfig = JSON.parse(reloadedCareer.getString('teams_config_frozen') || '[]')

    if (persistedCostCapSpent !== 0) {
      throw new Error(
        'Falha de persistência: cost_cap_spent esperado 0, obtido ' + persistedCostCapSpent,
      )
    }
    if (persistedCashBalance !== 45000000) {
      throw new Error(
        'Falha de persistência: cash_balance esperado 45000000, obtido ' + persistedCashBalance,
      )
    }
    if (persistedTeamsConfig.length !== 33) {
      throw new Error(
        'Falha de persistência: teams_config_frozen esperado 33 equipes, obtido ' +
          persistedTeamsConfig.length,
      )
    }

    console.log(
      '[E2E-VALIDATION] ✓ COMPROVAÇÃO DE PERSISTÊNCIA REAL: cost_cap_spent=' +
        persistedCostCapSpent +
        ', cash_balance=' +
        persistedCashBalance +
        ', cost_cap_budget=' +
        persistedCostCapBudget +
        ', equipes=' +
        persistedTeamsConfig.length,
    )

    // 7. Limpeza dos registros de teste (não deixar resíduos no banco de dados)
    app.delete(receipt)
    app.delete(state)
    app.delete(career)

    console.log(
      '[E2E-VALIDATION] ✓ Limpeza concluída: registros de teste removidos. Dados de produção intactos.',
    )
    console.log('[E2E-VALIDATION] 🎯 VALIDAÇÃO PONTA A PONTA CONCLUÍDA COM SUCESSO!')
  },
  (app) => {
    // down migration no-op
  },
)
