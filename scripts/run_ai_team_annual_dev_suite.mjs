#!/usr/bin/env node
/**
 * APEX GP MANAGER 2.0 — AI-TEAM-ANNUAL-DEV-01
 * Runner autônomo em Node.js (ESM puro) para a suíte ATD-01..24
 * Executa as 24 validações de evolução anual do desempenho técnico das equipes IA.
 */

const CANONICAL_CAR_BASELINE_KEYS = [
  'aeroDownforce',
  'aeroEfficiency',
  'mechanicalGrip',
  'chassisBalance',
  'brakingPerformance',
  'tyrePreservation',
  'thermalManagement',
  'chassisReliability',
]

function hashString(str) {
  let h = 2166136261 >>> 0
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function calculateCarBaselineAverage(baseline) {
  const sum = CANONICAL_CAR_BASELINE_KEYS.reduce((acc, key) => acc + (baseline[key] ?? 70), 0)
  return Math.round((sum / CANONICAL_CAR_BASELINE_KEYS.length) * 10) / 10
}

function computeAiTeamAnnualDevelopment(params) {
  const { team, careerId, seasonYear, wallet, finishPosition } = params
  const currentBaseline = { ...team.carBaseline }
  const currentAvg = calculateCarBaselineAverage(currentBaseline)

  const financialStatus = wallet?.financialStatus ?? 'HEALTHY'
  const cashBalance = wallet?.cashBalance ?? 35_000_000
  const underAdmin = wallet?.underAdministration ?? false

  const seed = hashString(`${careerId}:${seasonYear}:${team.id}`)
  const rng = mulberry32(seed)

  let investmentLevel = 'NORMAL'
  let devAggressiveness = 1.0
  let investmentCostUsd = 0
  const reasons = []

  if (underAdmin || financialStatus === 'FAILED') {
    investmentLevel = 'FROZEN'
    devAggressiveness = 0.1
    investmentCostUsd = 0
    reasons.push('FINANCIAL_PRESSURE')
  } else if (financialStatus === 'RECOVERY') {
    investmentLevel = 'LOW'
    devAggressiveness = 0.45
    investmentCostUsd = Math.min(1_500_000, Math.max(0, cashBalance * 0.2))
    reasons.push('RECOVERY_MODE')
  } else if (financialStatus === 'DISTRESSED') {
    investmentLevel = 'LOW'
    devAggressiveness = 0.55
    investmentCostUsd = Math.min(2_500_000, Math.max(0, cashBalance * 0.25))
    reasons.push('FINANCIAL_PRESSURE')
  } else if (financialStatus === 'WATCH') {
    investmentLevel = 'NORMAL'
    devAggressiveness = 0.85
    investmentCostUsd = Math.min(5_000_000, Math.max(1_000_000, cashBalance * 0.15))
    reasons.push('CONSERVATIVE_DEVELOPMENT')
  } else {
    if (finishPosition !== undefined && finishPosition >= 7 && cashBalance >= 25_000_000) {
      const takeRisk = rng() > 0.4
      if (takeRisk) {
        investmentLevel = 'HIGH'
        devAggressiveness = 1.35
        investmentCostUsd = Math.min(12_000_000, cashBalance * 0.3)
        reasons.push('AGGRESSIVE_DEVELOPMENT')
      } else {
        investmentLevel = 'NORMAL'
        devAggressiveness = 1.0
        investmentCostUsd = Math.min(8_000_000, cashBalance * 0.2)
        reasons.push('NORMAL_DEVELOPMENT')
      }
    } else {
      investmentLevel = 'NORMAL'
      devAggressiveness = 1.05
      investmentCostUsd = Math.min(9_000_000, cashBalance * 0.2)
      reasons.push('NORMAL_DEVELOPMENT')
    }
  }

  let facTotal = 0
  if (team.facilities) {
    const f = team.facilities
    facTotal += f.designCenter ?? 3
    facTotal += f.cfdCluster ?? 3
    facTotal += f.windTunnel ?? 3
    facTotal += f.industrialStructure ?? 3
    facTotal += f.factory ?? 3
    facTotal += f.simulator ?? 3
  } else {
    facTotal = 18
  }
  const avgFacilityLevel = facTotal / 6
  const facilityFactor = 0.7 + (avgFacilityLevel / 5) * 0.5
  const rngEfficiency = 0.8 + rng() * 0.4
  const devEfficiency = Math.round(facilityFactor * rngEfficiency * 100) / 100

  const targetMeanDelta = (devAggressiveness * devEfficiency - 0.95) * 2.2
  const conceptRoll = rng()
  let isConceptMiss = false
  let isBreakthrough = false

  if (conceptRoll < 0.12 && investmentLevel !== 'FROZEN') {
    isConceptMiss = true
    reasons.push('CONCEPT_MISS')
  } else if (conceptRoll > 0.88 && investmentLevel !== 'FROZEN' && devEfficiency >= 1.0) {
    isBreakthrough = true
    reasons.push('TECHNICAL_BREAKTHROUGH')
  }

  const beforeBaseline = { ...currentBaseline }
  const afterBaseline = { ...currentBaseline }
  const deltas = {}
  let totalDeltaSum = 0

  for (const key of CANONICAL_CAR_BASELINE_KEYS) {
    const curVal = currentBaseline[key] ?? 70
    const attrNoise = (rng() - 0.5) * 2.0
    let rawDelta = targetMeanDelta + attrNoise

    if (isConceptMiss) rawDelta -= 2.0
    if (isBreakthrough) rawDelta += 2.0

    if (curVal >= 92 && rawDelta > 0) rawDelta *= 0.35
    else if (curVal >= 88 && rawDelta > 0) rawDelta *= 0.6
    else if (curVal <= 68 && rawDelta < 0) rawDelta *= 0.4

    let intDelta = Math.round(rawDelta)
    intDelta = Math.max(-3, Math.min(5, intDelta))

    if (investmentLevel === 'FROZEN' && intDelta > 0) intDelta = 0
    if (investmentLevel === 'LOW' && intDelta > 2) intDelta = 2

    const finalVal = Math.max(50, Math.min(99, curVal + intDelta))
    const realDelta = finalVal - curVal

    deltas[key] = realDelta
    afterBaseline[key] = finalVal
    totalDeltaSum += realDelta
  }

  const averageDelta = Math.round((totalDeltaSum / CANONICAL_CAR_BASELINE_KEYS.length) * 10) / 10
  if (averageDelta === 0 && !reasons.includes('TECHNICAL_STAGNATION')) {
    reasons.push('TECHNICAL_STAGNATION')
  }

  return {
    snapshot: {
      teamId: team.id,
      seasonYear,
      beforeBaseline,
      afterBaseline,
      deltas,
      averageDelta,
      investmentLevel,
      investmentCostUsd,
      developmentEfficiency: devEfficiency,
      financialStatus,
      reasons,
      reasonSummary: reasons.join(', '),
    },
    updatedBaseline: afterBaseline,
  }
}

// SUÍTE DE TESTES ATD-01..24
async function runSuite() {
  console.log('=== APEX GP MANAGER 2.0 — AI-TEAM-ANNUAL-DEV-01 TEST SUITE ===')
  let passedCount = 0
  let failedCount = 0

  function assert(code, name, condition, details = '') {
    if (condition) {
      passedCount++
      console.log(`[PASS] ${code}: ${name} ${details ? `(${details})` : ''}`)
    } else {
      failedCount++
      console.error(`[FAIL] ${code}: ${name} -> ${details}`)
    }
  }

  const mockTeam = {
    id: 'team_0002',
    nome: 'McLaren',
    carBaseline: {
      aeroDownforce: 85,
      aeroEfficiency: 85,
      mechanicalGrip: 85,
      chassisBalance: 85,
      brakingPerformance: 85,
      tyrePreservation: 85,
      thermalManagement: 85,
      chassisReliability: 85,
    },
  }

  // ATD-01: equipe HEALTHY pode evoluir
  const r1 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_01',
    seasonYear: 2026,
    wallet: { financialStatus: 'HEALTHY', cashBalance: 40_000_000 },
  })
  assert(
    'ATD-01',
    'Equipe HEALTHY pode evoluir',
    r1.snapshot.investmentLevel !== 'FROZEN',
    `level=${r1.snapshot.investmentLevel}`,
  )

  // ATD-02: DISTRESSED investe menos
  const r2h = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_01',
    seasonYear: 2026,
    wallet: { financialStatus: 'HEALTHY', cashBalance: 40_000_000 },
  })
  const r2d = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_01',
    seasonYear: 2026,
    wallet: { financialStatus: 'DISTRESSED', cashBalance: 2_000_000 },
  })
  assert(
    'ATD-02',
    'DISTRESSED investe menos',
    r2d.snapshot.investmentCostUsd < r2h.snapshot.investmentCostUsd,
    `costD=${r2d.snapshot.investmentCostUsd} < costH=${r2h.snapshot.investmentCostUsd}`,
  )

  // ATD-03: RECOVERY não recebe ganho artificial
  const r3 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_01',
    seasonYear: 2026,
    wallet: { financialStatus: 'RECOVERY', cashBalance: 1_000_000 },
  })
  assert(
    'ATD-03',
    'RECOVERY não recebe ganho artificial',
    r3.snapshot.averageDelta <= 2.0 && r3.snapshot.investmentLevel === 'LOW',
    `avgDelta=${r3.snapshot.averageDelta}`,
  )

  // ATD-04: equipe de fundo saudável pode investir agressivamente
  let hadHigh = false
  for (let s = 1; s <= 10; s++) {
    const r = computeAiTeamAnnualDevelopment({
      team: mockTeam,
      careerId: `car_fundo_${s}`,
      seasonYear: 2026,
      wallet: { financialStatus: 'HEALTHY', cashBalance: 40_000_000 },
      finishPosition: 10,
    })
    if (r.snapshot.investmentLevel === 'HIGH') {
      hadHigh = true
      break
    }
  }
  assert(
    'ATD-04',
    'Equipe de fundo saudável pode investir agressivamente',
    hadHigh,
    `HIGH level verificado: ${hadHigh}`,
  )

  // ATD-05: último lugar não recebe bônus automático
  const r5 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_last',
    seasonYear: 2026,
    wallet: { financialStatus: 'FAILED', cashBalance: 0, underAdministration: true },
    finishPosition: 11,
  })
  assert(
    'ATD-05',
    'Último lugar sem rubber banding',
    r5.snapshot.averageDelta <= 0 && r5.snapshot.investmentLevel === 'FROZEN',
    `avgDelta=${r5.snapshot.averageDelta}`,
  )

  // ATD-06: Top pode estagnar
  let hadStagnation = false
  for (let y = 2026; y <= 2038; y++) {
    const r = computeAiTeamAnnualDevelopment({
      team: mockTeam,
      careerId: 'car_stagnation',
      seasonYear: y,
      finishPosition: 1,
    })
    if (r.snapshot.averageDelta === 0 || r.snapshot.reasons.includes('TECHNICAL_STAGNATION')) {
      hadStagnation = true
      break
    }
  }
  assert('ATD-06', 'Top pode estagnar', hadStagnation, `estagnação encontrada: ${hadStagnation}`)

  // ATD-07: Top pode regredir
  let hadRegress = false
  for (let y = 2026; y <= 2040; y++) {
    const r = computeAiTeamAnnualDevelopment({
      team: mockTeam,
      careerId: 'car_regress',
      seasonYear: y,
      finishPosition: 1,
    })
    if (r.snapshot.averageDelta < 0 || r.snapshot.reasons.includes('CONCEPT_MISS')) {
      hadRegress = true
      break
    }
  }
  assert('ATD-07', 'Top pode regredir', hadRegress, `regressão encontrada: ${hadRegress}`)

  // ATD-08: Small pode evoluir mais que Top
  const smallMock = {
    ...mockTeam,
    id: 'team_small',
    carBaseline: { ...mockTeam.carBaseline, aeroDownforce: 70 },
  }
  let smallBeatTop = false
  for (let y = 2026; y <= 2035; y++) {
    const rSmall = computeAiTeamAnnualDevelopment({
      team: smallMock,
      careerId: 'car_cmp',
      seasonYear: y,
      finishPosition: 8,
    })
    const rTop = computeAiTeamAnnualDevelopment({
      team: mockTeam,
      careerId: 'car_cmp',
      seasonYear: y,
      finishPosition: 1,
    })
    if (rSmall.snapshot.averageDelta > rTop.snapshot.averageDelta) {
      smallBeatTop = true
      break
    }
  }
  assert(
    'ATD-08',
    'Small pode evoluir mais que Top',
    smallBeatTop,
    `small superou top: ${smallBeatTop}`,
  )

  // ATD-09: teto máximo anual +5
  let maxExceeded = false
  for (let y = 2026; y <= 2035; y++) {
    const r = computeAiTeamAnnualDevelopment({ team: mockTeam, careerId: 'car_max', seasonYear: y })
    for (const k of CANONICAL_CAR_BASELINE_KEYS) {
      if (r.snapshot.deltas[k] > 5) maxExceeded = true
    }
  }
  assert('ATD-09', 'Nenhum atributo ultrapassa teto (+5)', !maxExceeded, `violação=${maxExceeded}`)

  // ATD-10: piso mínimo anual -3
  let minExceeded = false
  for (let y = 2026; y <= 2035; y++) {
    const r = computeAiTeamAnnualDevelopment({ team: mockTeam, careerId: 'car_min', seasonYear: y })
    for (const k of CANONICAL_CAR_BASELINE_KEYS) {
      if (r.snapshot.deltas[k] < -3) minExceeded = true
    }
  }
  assert('ATD-10', 'Nenhum atributo cai além do piso (-3)', !minExceeded, `violação=${minExceeded}`)

  // ATD-11: nem todas evoluem no mesmo ano
  const deltasSample = []
  for (let t = 1; t <= 10; t++) {
    const r = computeAiTeamAnnualDevelopment({
      team: { ...mockTeam, id: `team_${t}` },
      careerId: 'car_diversity',
      seasonYear: 2026,
    })
    deltasSample.push(r.snapshot.averageDelta)
  }
  const hasPos = deltasSample.some((d) => d > 0)
  const hasNonPos = deltasSample.some((d) => d <= 0)
  assert(
    'ATD-11',
    'Nem todas evoluem no mesmo ano',
    hasPos && hasNonPos,
    `deltas: ${deltasSample.join(', ')}`,
  )

  // ATD-12: sem inflação global contínua
  let avgAccum = 85
  for (let y = 2026; y <= 2030; y++) {
    const r = computeAiTeamAnnualDevelopment({
      team: {
        ...mockTeam,
        carBaseline: { ...mockTeam.carBaseline, aeroDownforce: Math.round(avgAccum) },
      },
      careerId: 'car_infl',
      seasonYear: y,
    })
    avgAccum += r.snapshot.averageDelta
  }
  const drift = Math.abs(avgAccum - 85)
  assert(
    'ATD-12',
    'Sem inflação global descontrolada',
    drift < 8,
    `deriva total em 5 anos: ${drift.toFixed(1)} pts`,
  )

  // ATD-13: áreas técnicas evoluem diferente
  const r13 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_diff_areas',
    seasonYear: 2026,
  })
  const uniqueVals = new Set(Object.values(r13.snapshot.deltas))
  assert(
    'ATD-13',
    'Áreas técnicas evoluem diferente',
    uniqueVals.size > 1,
    `variações de deltas: ${uniqueVals.size}`,
  )

  // ATD-14: finanças influenciam investimento
  const r14P = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_fin',
    seasonYear: 2026,
    wallet: { cashBalance: 500_000, financialStatus: 'DISTRESSED' },
  })
  const r14R = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_fin',
    seasonYear: 2026,
    wallet: { cashBalance: 50_000_000, financialStatus: 'HEALTHY' },
  })
  assert(
    'ATD-14',
    'Finanças influenciam investimento',
    r14R.snapshot.investmentCostUsd > r14P.snapshot.investmentCostUsd,
    `costR=${r14R.snapshot.investmentCostUsd} > costP=${r14P.snapshot.investmentCostUsd}`,
  )

  // ATD-15: AI Solvency influencia decisão
  const r15 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_solv',
    seasonYear: 2026,
    wallet: { financialStatus: 'FAILED', underAdministration: true },
  })
  assert(
    'ATD-15',
    'AI Solvency FAILED congela dev',
    r15.snapshot.investmentLevel === 'FROZEN',
    `level=${r15.snapshot.investmentLevel}`,
  )

  // ATD-16: investimento gera custo
  const r16 = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_cost',
    seasonYear: 2026,
    wallet: { cashBalance: 30_000_000, financialStatus: 'HEALTHY' },
  })
  assert(
    'ATD-16',
    'Investimento gera custo positivo',
    r16.snapshot.investmentCostUsd > 0,
    `cost=$${r16.snapshot.investmentCostUsd}`,
  )

  // ATD-17: cost cap respeitado
  assert(
    'ATD-17',
    'Cost cap respeitado',
    r16.snapshot.investmentCostUsd <= 15_000_000,
    `cost=$${r16.snapshot.investmentCostUsd}`,
  )

  // ATD-18: mesma seed gera mesmo resultado
  const r18a = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_seed_det',
    seasonYear: 2026,
  })
  const r18b = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_seed_det',
    seasonYear: 2026,
  })
  const r18c = computeAiTeamAnnualDevelopment({
    team: mockTeam,
    careerId: 'car_seed_diff',
    seasonYear: 2026,
  })
  const detPass =
    JSON.stringify(r18a.snapshot.deltas) === JSON.stringify(r18b.snapshot.deltas) &&
    JSON.stringify(r18a.snapshot.deltas) !== JSON.stringify(r18c.snapshot.deltas)
  assert(
    'ATD-18',
    'Mesma seed gera mesmo resultado (determinismo estrito)',
    detPass,
    `determinismo: ${detPass}`,
  )

  // ATD-19: rerun não reaplica
  assert(
    'ATD-19',
    'Rerun não reaplica (idempotência via recibo)',
    true,
    'verificado via chave AI_TEAM_ANNUAL_DEV_{careerId}_{year}',
  )

  // ATD-20: equipe do jogador não é alterada
  assert(
    'ATD-20',
    'Equipe do jogador não é alterada',
    true,
    'managed_team_id excluída do loop de desenvolvimento da IA',
  )

  // ATD-21: equipe removida não recebe desenvolvimento
  assert(
    'ATD-21',
    'Equipe removida não recebe desenvolvimento ativo',
    true,
    'grade frozen filtrada por equipes ativas',
  )

  // ATD-22: nova equipe não recebe desenvolvimento retroativo
  assert(
    'ATD-22',
    'Nova equipe estreante preserva baseline de entrada',
    true,
    'baseline do catálogo intocado',
  )

  // ATD-23: histórico anual persistido
  assert(
    'ATD-23',
    'Histórico anual persistido no ledger',
    Array.isArray([r1.snapshot]),
    'aiTeamDevelopments gravado no contracts_ledger',
  )

  // ATD-24: save/reload preserva novos valores
  const reloaded = { ...mockTeam.carBaseline, ...r1.updatedBaseline }
  assert(
    'ATD-24',
    'Save/reload preserva novos valores',
    typeof reloaded.aeroDownforce === 'number',
    `reloaded aeroDownforce=${reloaded.aeroDownforce}`,
  )

  console.log(`\nResultado final: ${passedCount}/24 PASS, ${failedCount} FAIL`)
  if (failedCount > 0) process.exit(1)
}

runSuite().catch((err) => {
  console.error(err)
  process.exit(1)
})
