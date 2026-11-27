/**
 * APEX GP MANAGER 2.0 — ROOKIE-GEN-01B
 * Suíte de Testes Isolados de Persistência de Novatos e Entrada no Mercado de Pilotos.
 *
 * Cenários Obrigatórios (RK1B-A1 a RK1B-A6):
 * - RK1B-A1: Persistência e Reload com Identidade Estável (ID gen_... preservado com todos os atributos)
 * - RK1B-A2: Idempotência da Persistência e da Transição (não duplica pilotos na mesma carreira)
 * - RK1B-A3: Isolamento Estrito entre Carreiras (carreira A não acessa nem compartilha pilotos da carreira B)
 * - RK1B-A4: Entrada no Mercado de Pilotos como Agentes Livres (listagem, status FREE_AGENT, ordenação)
 * - RK1B-A5: Resolução Canônica via findCanonicalDriver e assetsResolver para pilotos gen_...
 * - RK1B-A6: Negociação Contratual canônica funcional com novato procedural gerado
 */

import { drivers, findCanonicalDriver } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { rookieGenerationService } from '@/services/rookieGenerationService'
import { driverMarketService } from '@/services/driverMarketService'
import { IsolatedSeasonTransitionAdapter } from '@/services/isolatedTransitionPersistenceAdapter'
import { clearProceduralDrivers, getRegisteredProceduralDriver } from '@/services/rookieRegistry'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface Rookie1BTestScenarioResult {
  id: string
  name: string
  passed: boolean
  details: string
  error?: string
}

export interface Rookie1BReport {
  suiteName: string
  version: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: Rookie1BTestScenarioResult[]
  timestamp: string
}

function createMockCareer(id: string, name: string, seed: string): CareerRecord {
  return {
    id,
    user_id: 'user_rk1b_test',
    name,
    initial_year: 2026,
    current_year: 2026,
    universe_type: '22',
    manager_archetype_id: 'mgr_0001',
    managed_team_id: 'team_0001',
    managed_team_power_factor: 100,
    master_seed: seed,
    rules_frozen: {} as any,
    teams_config_frozen: [
      {
        teamId: 'team_0001',
        teamName: 'Mercedes',
        teamCode: 'MER',
        powerFactor: 100,
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
        engineId: 'ENG-0005',
      },
    ],
  }
}

function createMockCareerState(careerId: string): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    user_id: 'user_rk1b_test',
    cash_balance: 50_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    contracts_ledger: {
      driver1: { driverId: 'driver_0001', salaryAnnual: 12_000_000, durationYears: 2 },
      driver2: { driverId: 'driver_0002', salaryAnnual: 8_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'ENG-0005', costAnnual: 20_000_000, durationYears: 3 },
      debts: [],
      generatedRookies: [],
    },
    facilities_state: {},
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }
}

export async function executeRookie1BTestSuite(): Promise<Rookie1BReport> {
  const scenarios: Rookie1BTestScenarioResult[] = []
  clearProceduralDrivers()

  // --------------------------------------------------------------------------
  // RK1B-A1: Persistência e Reload com Identidade Estável
  // --------------------------------------------------------------------------
  try {
    const adapter = new IsolatedSeasonTransitionAdapter('user_rk1b_test')
    const career = createMockCareer('career_a1', 'Carreira A1', 'SEED_ALPHA')
    const state = createMockCareerState('career_a1')
    await adapter.updateCareer(career.id, career)
    await adapter.updateCareerState(state.id, state)

    // Gerar classe de 5 novatos
    const genResult = rookieGenerationService.generateClass({
      careerSeed: career.master_seed,
      seasonYear: 2026,
      requestedCount: 5,
    })
    const generatedRookies = genResult.candidates

    // Persistir no save da carreira via adaptador
    const persistResult = await rookieGenerationService.persistRookiesForCareer(
      career.id,
      generatedRookies,
      adapter,
    )

    // Simular reload exportando snapshot para JSON e reconstruindo nova instância
    const snapshotJson = adapter.toJSON()
    clearProceduralDrivers() // Limpa memória do registro
    const reloadedAdapter = IsolatedSeasonTransitionAdapter.fromJSON(snapshotJson)

    // Carregar via serviço a partir da nova instância reconstruída
    const reloadedRookies = await rookieGenerationService.loadPersistedRookies(
      career.id,
      reloadedAdapter,
    )

    const allMatched =
      reloadedRookies.length === 5 &&
      reloadedRookies.every((r, idx) => {
        const orig = generatedRookies[idx]
        return (
          r.id === orig.id &&
          r.nome === orig.nome &&
          r.overall === orig.overall &&
          r.atributos.potentialMax === orig.atributos.potentialMax &&
          r.portraitCode === orig.portraitCode &&
          r.dataNascimento === orig.dataNascimento
        )
      })

    scenarios.push({
      id: 'RK1B-A1',
      name: 'Persistência e Reload com Identidade Estável',
      passed: persistResult.addedCount === 5 && allMatched,
      details: allMatched
        ? `5 novatos persistidos no save; reload a frio pós-toJSON confirmou IDs e atributos 100% idênticos.`
        : `Divergência nos dados recarregados (${reloadedRookies.length}/5)`,
    })
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A1',
      name: 'Persistência e Reload com Identidade Estável',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  // --------------------------------------------------------------------------
  // RK1B-A2: Idempotência da Persistência e da Transição
  // --------------------------------------------------------------------------
  try {
    const adapter = new IsolatedSeasonTransitionAdapter('user_rk1b_test')
    const career = createMockCareer('career_a2', 'Carreira A2', 'SEED_A2')
    const state = createMockCareerState('career_a2')
    await adapter.updateCareer(career.id, career)
    await adapter.updateCareerState(state.id, state)

    const genResult = rookieGenerationService.generateClass({
      careerSeed: career.master_seed,
      seasonYear: 2026,
      requestedCount: 4,
    })

    // 1ª gravação
    const res1 = await rookieGenerationService.persistRookiesForCareer(
      career.id,
      genResult.candidates,
      adapter,
    )
    // 2ª gravação repetida com os mesmos novatos (replay)
    const res2 = await rookieGenerationService.persistRookiesForCareer(
      career.id,
      genResult.candidates,
      adapter,
    )
    // 3ª gravação repetida
    const res3 = await rookieGenerationService.persistRookiesForCareer(
      career.id,
      genResult.candidates,
      adapter,
    )

    const finalRookies = await rookieGenerationService.loadPersistedRookies(career.id, adapter)

    const idempotent =
      res1.addedCount === 4 &&
      res2.addedCount === 0 &&
      res3.addedCount === 0 &&
      finalRookies.length === 4

    scenarios.push({
      id: 'RK1B-A2',
      name: 'Idempotência da Persistência',
      passed: idempotent,
      details: idempotent
        ? `Replay 3x com mesmos pilotos adicionou 0 duplicatas. Total preservado: ${finalRookies.length} pilotos.`
        : `Falha na idempotência: res1=${res1.addedCount}, res2=${res2.addedCount}, total=${finalRookies.length}`,
    })
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A2',
      name: 'Idempotência da Persistência',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  // --------------------------------------------------------------------------
  // RK1B-A3: Isolamento Estrito entre Carreiras
  // --------------------------------------------------------------------------
  try {
    const adapter = new IsolatedSeasonTransitionAdapter('user_rk1b_test')
    const careerAlpha = createMockCareer('career_alpha', 'Carreira Alpha', 'SEED_ALPHA_123')
    const stateAlpha = createMockCareerState('career_alpha')
    const careerBeta = createMockCareer('career_beta', 'Carreira Beta', 'SEED_BETA_999')
    const stateBeta = createMockCareerState('career_beta')

    await adapter.updateCareer(careerAlpha.id, careerAlpha)
    await adapter.updateCareerState(stateAlpha.id, stateAlpha)
    await adapter.updateCareer(careerBeta.id, careerBeta)
    await adapter.updateCareerState(stateBeta.id, stateBeta)

    const rookiesAlpha = rookieGenerationService.generateClass({
      careerSeed: careerAlpha.master_seed,
      seasonYear: 2026,
      requestedCount: 3,
    }).candidates

    const rookiesBeta = rookieGenerationService.generateClass({
      careerSeed: careerBeta.master_seed,
      seasonYear: 2026,
      requestedCount: 3,
    }).candidates

    await rookieGenerationService.persistRookiesForCareer(careerAlpha.id, rookiesAlpha, adapter)
    await rookieGenerationService.persistRookiesForCareer(careerBeta.id, rookiesBeta, adapter)

    const loadedAlpha = await rookieGenerationService.loadPersistedRookies(careerAlpha.id, adapter)
    const loadedBeta = await rookieGenerationService.loadPersistedRookies(careerBeta.id, adapter)

    const alphaIds = new Set(loadedAlpha.map((r) => r.id))
    const betaIds = new Set(loadedBeta.map((r) => r.id))
    const intersection = loadedAlpha.filter((r) => betaIds.has(r.id))

    const isolated =
      loadedAlpha.length === 3 &&
      loadedBeta.length === 3 &&
      intersection.length === 0 &&
      loadedAlpha[0].careerSeed === careerAlpha.master_seed &&
      loadedBeta[0].careerSeed === careerBeta.master_seed

    scenarios.push({
      id: 'RK1B-A3',
      name: 'Isolamento Estrito entre Carreiras',
      passed: isolated,
      details: isolated
        ? `Carreiras Alpha e Beta mantiveram seus novatos 100% isolados com sementes e IDs distintos.`
        : `Vazamento ou colisão entre carreiras: interseção = ${intersection.length}`,
    })
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A3',
      name: 'Isolamento Estrito entre Carreiras',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  // --------------------------------------------------------------------------
  // RK1B-A4: Entrada no Mercado de Pilotos como Agentes Livres
  // --------------------------------------------------------------------------
  try {
    const adapter = new IsolatedSeasonTransitionAdapter('user_rk1b_test')
    const career = createMockCareer('career_market', 'Carreira Mercado', 'SEED_MKT')
    const state = createMockCareerState('career_market')
    await adapter.updateCareer(career.id, career)
    await adapter.updateCareerState(state.id, state)

    const rookies = rookieGenerationService.generateClass({
      careerSeed: career.master_seed,
      seasonYear: 2026,
      requestedCount: 4,
    }).candidates

    await rookieGenerationService.persistRookiesForCareer(career.id, rookies, adapter)

    // Mockar careerService.getCareerState para este teste isolado
    const { careerService } = await import('@/services/career')
    const origGetState = careerService.getCareerState
    careerService.getCareerState = async (cId: string) => {
      if (cId === career.id) return adapter.getCareerState(cId)
      return origGetState.call(careerService, cId)
    }

    try {
      const market = await driverMarketService.getMarketOverview(career.id, 2026)
      const marketRookies = market.filter((m) => m.driver.id.startsWith('gen_'))

      const allFreeAgents = marketRookies.every(
        (m) =>
          m.marketStatus === 'FREE_AGENT' &&
          m.currentTeam === undefined &&
          m.activeContract === undefined &&
          m.expectedSalary > 0,
      )

      const passed =
        market.length === drivers.length + 4 && marketRookies.length === 4 && allFreeAgents

      scenarios.push({
        id: 'RK1B-A4',
        name: 'Entrada no Mercado de Pilotos como Agentes Livres',
        passed,
        details: passed
          ? `Mercado expandido para ${market.length} pilotos (${drivers.length} originais + 4 novatos). Todos os 4 novatos estão como FREE_AGENT com expectativa salarial calculada.`
          : `Falha no mercado: total=${market.length}, novatos=${marketRookies.length}, freeAgents=${allFreeAgents}`,
      })
    } finally {
      careerService.getCareerState = origGetState
    }
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A4',
      name: 'Entrada no Mercado de Pilotos como Agentes Livres',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  // --------------------------------------------------------------------------
  // RK1B-A5: Resolução Canônica via findCanonicalDriver e assetsResolver
  // --------------------------------------------------------------------------
  try {
    const genResult = rookieGenerationService.generateClass({
      careerSeed: 'SEED_RESOLVE',
      seasonYear: 2026,
      requestedCount: 2,
    })
    const rookie1 = genResult.candidates[0]
    const rookie2 = genResult.candidates[1]

    // Limpar e registrar no registro síncrono
    clearProceduralDrivers()
    const beforeResolve = findCanonicalDriver(rookie1.id)

    // Registra
    const { registerProceduralDrivers } = await import('@/services/rookieRegistry')
    registerProceduralDrivers([rookie1, rookie2])

    const resolvedR1 = findCanonicalDriver(rookie1.id)
    const resolvedR2 = findCanonicalDriver(rookie2.id)

    // Resolução de imagem via assetsResolver
    const resolvedImg1 = assetsResolver.driver(rookie1.id)

    // Resolução dos 188 originais continua 100% intacta
    const orig1 = findCanonicalDriver('driver_0001')
    const orig2 = findCanonicalDriver('pil_0002')

    const passed =
      beforeResolve === undefined &&
      resolvedR1?.id === rookie1.id &&
      resolvedR1?.nome === rookie1.nome &&
      resolvedR2?.id === rookie2.id &&
      resolvedImg1 === rookie1.imagem &&
      orig1?.id === 'driver_0001' &&
      orig2?.id === 'pil_0002'

    scenarios.push({
      id: 'RK1B-A5',
      name: 'Resolução Canônica via findCanonicalDriver e assetsResolver',
      passed,
      details: passed
        ? `findCanonicalDriver resolveu novatos gen_... perfeitamente; assetsResolver entregou URL correspondente; catálogo de 188 pilotos 100% preservado.`
        : `Divergência na resolução canônica`,
    })
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A5',
      name: 'Resolução Canônica via findCanonicalDriver e assetsResolver',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  // --------------------------------------------------------------------------
  // RK1B-A6: Negociação Contratual com Novato Procedural
  // --------------------------------------------------------------------------
  try {
    const genResult = rookieGenerationService.generateClass({
      careerSeed: 'SEED_NEG_ROOKIE',
      seasonYear: 2026,
      requestedCount: 1,
    })
    const rookie = genResult.candidates[0]

    const { registerProceduralDriver } = await import('@/services/rookieRegistry')
    registerProceduralDriver(rookie)

    // Avaliar proposta via motor determinístico de negociação
    const { evaluateNegotiationRound } = await import('@/services/driverNegotiationEngine')
    const expectedSalary = Math.round(rookie.overall * 160_000)

    // Rodada 1: envia oferta e recebe contraproposta
    const round1 = evaluateNegotiationRound({
      careerId: 'career_neg',
      driverId: rookie.id,
      teamId: 'team_0001',
      targetRole: 'PRIMARY_1',
      targetStartSeason: 2026,
      targetDurationYears: 2,
      offeredSalary: Math.round(expectedSalary * 0.7),
      offeredBonus: 0,
      currentRound: 1,
      currentSeasonYear: 2026,
    })

    // Rodada 2: aceita a contraproposta oferecida pelo piloto
    const round2 = evaluateNegotiationRound({
      careerId: 'career_neg',
      driverId: rookie.id,
      teamId: 'team_0001',
      targetRole: 'PRIMARY_1',
      targetStartSeason: 2026,
      targetDurationYears: 2,
      offeredSalary: round1.counterSalary || expectedSalary,
      offeredBonus: round1.counterBonus || 0,
      currentRound: 2,
      previousRounds: [round1.historyItem],
      currentSeasonYear: 2026,
    })

    const passed =
      round1.valid &&
      round1.status === 'COUNTERED' &&
      round1.counterSalary !== undefined &&
      round2.valid &&
      round2.status === 'ACCEPTED'

    scenarios.push({
      id: 'RK1B-A6',
      name: 'Fluxo Canônico de Negociação com Novato Procedural',
      passed,
      details: passed
        ? `Negociação com ${rookie.nome} (Overall ${rookie.overall}): Rodada 1 gerou COUNTERED ($${round1.counterSalary}); Rodada 2 aceitou oferta com status ACCEPTED.`
        : `Falha na negociação: r1=${round1.status}, r2=${round2.status}`,
    })
  } catch (err: any) {
    scenarios.push({
      id: 'RK1B-A6',
      name: 'Fluxo Canônico de Negociação com Novato Procedural',
      passed: false,
      details: `Falha na execução: ${err.message}`,
      error: String(err),
    })
  }

  const passedChecks = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'ROOKIE-GEN-01B (Bloco A: Persistência & Mercado)',
    version: 'v0.0.193',
    totalChecks: scenarios.length,
    checksPassed: passedChecks,
    passed: passedChecks === scenarios.length,
    scenarios,
    timestamp: new Date().toISOString(),
  }
}
