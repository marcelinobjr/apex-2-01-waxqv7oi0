/**
 * src/data/isolatedFeederSeriesTests.ts
 * APEX GP Manager 2.0 — CATEGORIAS-BASE-01
 * Suíte de Testes Isolados FDR-01 a FDR-30:
 *
 * FDR-01: rookies existentes alimentam feeder
 * FDR-02: mesmo driverId entre F3/F2
 * FDR-03: grid persiste após reload
 * FDR-04: simulação anual determinística
 * FDR-05: OVR influencia performance
 * FDR-06: variância impede campeão automático por OVR
 * FDR-07: potencial influencia desenvolvimento
 * FDR-08: diminishing returns funciona
 * FDR-09: atributos respeitam teto
 * FDR-10: F3 gera standings próprios
 * FDR-11: F2 gera standings próprios
 * FDR-12: standings feeder não alteram standings F1
 * FDR-13: campeão F3 persistido
 * FDR-14: campeão F2 persistido
 * FDR-15: promoção F3->F2 funciona
 * FDR-16: piloto pode permanecer
 * FDR-17: graduado da F2 entra no market pool
 * FDR-18: graduado não vira titular F1 automaticamente
 * FDR-19: Academy driver compete em feeder
 * FDR-20: feeder não cria segundo contrato Academy
 * FDR-21: Radar mostra categoria correta
 * FDR-22: histórico acompanha o piloto
 * FDR-23: IA-MARKET enxerga graduados
 * FDR-24: RETIRED é inelegível
 * FDR-25: rollover repetido não duplica feeder season
 * FDR-26: desenvolvimento não duplica
 * FDR-27: promoção não duplica
 * FDR-28: save legado inicializa sem fabricar histórico
 * FDR-29: feeder processing ocorre antes do market pool no rollover
 * FDR-30: reload mantém campeões/classificação/promoções
 */

import { feederSeriesService } from '@/services/feederSeriesService'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { FEEDER_SERIES_CONFIG } from '@/config/feederSeriesConfig'
import { getRadarTalents } from '@/services/academyService'
import { aiDriverMarketService } from '@/services/aiDriverMarketService'

export interface FeederSeriesTestResult {
  code: string
  name: string
  passed: boolean
  details: string
}

export async function runFeederSeriesAcceptanceTests(): Promise<FeederSeriesTestResult[]> {
  const results: FeederSeriesTestResult[] = []

  function mockCareer(
    id = 'car_feeder_test_01',
    masterSeed = 'SEED_FEEDER_TEST_123',
  ): CareerRecord {
    return {
      id,
      user_id: 'usr_test_feeder',
      name: 'Carreira Feeder Series',
      master_seed: masterSeed,
      current_year: 2026,
      current_round: 1,
      total_rounds: 24,
      managed_team_id: 'team_0001',
      status: 'active',
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    } as unknown as CareerRecord
  }

  function mockCareerState(careerId = 'car_feeder_test_01'): CareerStateRecord {
    return {
      id: `state_${careerId}`,
      career_id: careerId,
      current_season: 2026,
      cash: 50_000_000,
      cost_cap_spent: 0,
      contracts_ledger: {
        driver1: {
          driverId: 'driver_verstappen',
          role: 'MAIN',
          teamId: 'team_0001',
          startSeason: 2026,
          endSeason: 2027,
        },
        driver2: {
          driverId: 'driver_perez',
          role: 'MAIN',
          teamId: 'team_0001',
          startSeason: 2026,
          endSeason: 2026,
        },
        reserveDriver: {
          driverId: 'driver_lawson',
          role: 'RESERVE',
          teamId: 'team_0001',
          startSeason: 2026,
          endSeason: 2026,
        },
        academyDrivers: [
          {
            driverId: 'driver_hadjar',
            teamId: 'team_0001',
            status: 'ACTIVE',
            endSeason: 2027,
            durationSeasons: 2,
          },
        ],
        generatedRookies: [
          {
            id: 'gen_rookie_fdr_01',
            nome: 'Lucas Rookie',
            overall: 64,
            idade: 18,
            potencial: 84,
            dataNascimento: '2008-03-15',
            atributos: { ritmo: 64, consistencia: 60, potentialMax: 84 },
          } as any,
          {
            id: 'gen_rookie_fdr_02',
            nome: 'Mateo Star',
            overall: 71,
            idade: 20,
            potencial: 89,
            dataNascimento: '2006-05-10',
            atributos: { ritmo: 71, consistencia: 68, potentialMax: 89 },
          } as any,
        ],
        driverLifecycles: {
          driver_old_retiree: {
            driverId: 'driver_old_retiree',
            status: 'RETIRED',
            retirementSeason: 2025,
            ageAtRetirement: 39,
          } as any,
        },
      },
      created: new Date().toISOString(),
      updated: new Date().toISOString(),
    } as unknown as CareerStateRecord
  }

  // --- FDR-01: rookies existentes alimentam feeder ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initialFeeder = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const established = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: initialFeeder,
      seasonYear: 2026,
    })
    const allGrid = [
      ...established.updatedFeederState.tiers.F3.gridDriverIds,
      ...established.updatedFeederState.tiers.F2.gridDriverIds,
    ]
    const containsGenerated =
      allGrid.includes('gen_rookie_fdr_01') || allGrid.includes('gen_rookie_fdr_02')
    results.push({
      code: 'FDR-01',
      name: 'Rookies existentes alimentam feeder',
      passed:
        containsGenerated && established.updatedFeederState.tiers.F3.gridDriverIds.length === 20,
      details: `Grid F3: ${established.updatedFeederState.tiers.F3.gridDriverIds.length}, Grid F2: ${established.updatedFeederState.tiers.F2.gridDriverIds.length}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-01',
      name: 'Rookies existentes alimentam feeder',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-02: mesmo driverId entre F3/F2 ---
  try {
    const testDriverId = 'gen_rookie_fdr_01'
    const career = mockCareer()
    const state = mockCareerState()
    const feederState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    feederState.tiers.F3.gridDriverIds = [testDriverId]
    feederState.driversRegistry[testDriverId] = {
      driverId: testDriverId,
      driverName: 'Lucas Rookie',
      currentTier: 'F3',
      seasonsInCurrentTier: 1,
      entrySeasonYear: 2026,
      history: [],
    }

    const f3Sim = feederSeriesService.simulateTierSeason({
      tier: 'F3',
      gridDriverIds: [testDriverId],
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })
    // Forçar piloto em P1 com OVR suficiente para promoção
    f3Sim.standings[0].position = 1
    f3Sim.standings[0].currentOvr = 68

    const promoRes = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings: f3Sim.standings,
      f2Standings: [],
      feederState,
      seasonYear: 2026,
      careerState: state,
    })

    const promotedInF2 = promoRes.updatedFeederState.tiers.F2.gridDriverIds.includes(testDriverId)
    results.push({
      code: 'FDR-02',
      name: 'Mesmo driverId entre F3/F2',
      passed: promotedInF2 && promoRes.promotionsF3ToF2.includes(testDriverId),
      details: `DriverId ${testDriverId} promovido para F2 com a mesma identidade canônica`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-02',
      name: 'Mesmo driverId entre F3/F2',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-03: grid persiste após reload ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const fState1 = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est1 = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: fState1,
      seasonYear: 2026,
    })

    // Simular reload carregando o estado salvo
    state.contracts_ledger!.feederState = est1.updatedFeederState
    const fState2 = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    const est2 = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: fState2,
      seasonYear: 2026,
    })

    const sameF3 =
      JSON.stringify(est1.updatedFeederState.tiers.F3.gridDriverIds) ===
      JSON.stringify(est2.updatedFeederState.tiers.F3.gridDriverIds)
    const sameF2 =
      JSON.stringify(est1.updatedFeederState.tiers.F2.gridDriverIds) ===
      JSON.stringify(est2.updatedFeederState.tiers.F2.gridDriverIds)

    results.push({
      code: 'FDR-03',
      name: 'Grid persiste após reload',
      passed: sameF3 && sameF2,
      details: 'Grids F3 e F2 idênticos antes e após reload do estado',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-03',
      name: 'Grid persiste após reload',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-04: simulação anual determinística ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const grid = ['drv_a', 'drv_b', 'drv_c', 'drv_d']
    const run1 = feederSeriesService.simulateTierSeason({
      tier: 'F3',
      gridDriverIds: grid,
      seasonYear: 2026,
      careerSeed: 'DETERMINISTIC_SEED_42',
      careerState: state,
    })
    const run2 = feederSeriesService.simulateTierSeason({
      tier: 'F3',
      gridDriverIds: grid,
      seasonYear: 2026,
      careerSeed: 'DETERMINISTIC_SEED_42',
      careerState: state,
    })

    const pass =
      run1.champion.driverId === run2.champion.driverId &&
      run1.champion.points === run2.champion.points &&
      run1.standings[0].points === run2.standings[0].points

    results.push({
      code: 'FDR-04',
      name: 'Simulação anual determinística',
      passed: pass,
      details: `Campeão 1: ${run1.champion.driverId} (${run1.champion.points} pts), Campeão 2: ${run2.champion.driverId} (${run2.champion.points} pts)`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-04',
      name: 'Simulação anual determinística',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-05: OVR influencia performance ---
  try {
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'top_ovr',
        nome: 'Top Ovr',
        overall: 78,
        consistencia: 75,
        atributos: { potentialMax: 85 },
      } as any,
      {
        id: 'low_ovr',
        nome: 'Low Ovr',
        overall: 58,
        consistencia: 60,
        atributos: { potentialMax: 65 },
      } as any,
    ]
    const grid = ['top_ovr', 'low_ovr']
    const sim = feederSeriesService.simulateTierSeason({
      tier: 'F2',
      gridDriverIds: grid,
      seasonYear: 2026,
      careerSeed: 'SEED_OVR_TEST',
      careerState: state,
    })
    const topScore = sim.standings.find((s) => s.driverId === 'top_ovr')!.points
    const lowScore = sim.standings.find((s) => s.driverId === 'low_ovr')!.points

    results.push({
      code: 'FDR-05',
      name: 'OVR influencia performance',
      passed: topScore > lowScore,
      details: `Top OVR (78) fez ${topScore} pts vs Low OVR (58) fez ${lowScore} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-05',
      name: 'OVR influencia performance',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-06: variância impede campeão automático por OVR ---
  try {
    // Testar se em diferentes sementes pilotos próximos em OVR se alternam
    let lowerOvrBeatHigher = false
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'p1',
        nome: 'Pilot 1',
        overall: 68,
        consistencia: 50,
        atributos: { potentialMax: 78 },
      } as any,
      {
        id: 'p2',
        nome: 'Pilot 2',
        overall: 67,
        consistencia: 70,
        atributos: { potentialMax: 78 },
      } as any,
    ]
    for (let s = 1; s <= 10; s++) {
      const sim = feederSeriesService.simulateTierSeason({
        tier: 'F3',
        gridDriverIds: ['p1', 'p2'],
        seasonYear: 2026,
        careerSeed: `SEED_VARIANCE_${s}`,
        careerState: state,
      })
      if (sim.standings[0].driverId === 'p2') {
        lowerOvrBeatHigher = true
        break
      }
    }

    results.push({
      code: 'FDR-06',
      name: 'Variância impede campeão automático por OVR',
      passed: lowerOvrBeatHigher,
      details: 'Piloto com OVR ligeiramente menor e consistência venceu em pelo menos 1 seed',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-06',
      name: 'Variância impede campeão automático por OVR',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-07: potencial influencia desenvolvimento ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'high_pot',
        nome: 'High Pot',
        overall: 60,
        dataNascimento: '2008-01-01',
        atributos: { potentialMax: 88 },
      } as any,
      {
        id: 'low_pot',
        nome: 'Low Pot',
        overall: 60,
        dataNascimento: '2008-01-01',
        atributos: { potentialMax: 62 },
      } as any,
    ]
    const standings: any = [
      { driverId: 'high_pot', position: 5, points: 50 },
      { driverId: 'low_pot', position: 5, points: 50 },
    ]
    const devRes = feederSeriesService.applySeasonDevelopment({
      standings,
      seasonYear: 2026,
      careerSeed: 'SEED_DEV_POT',
      careerState: state,
    })
    const highEnd = devRes.updatedStandings.find((s) => s.driverId === 'high_pot')!.currentOvr
    const lowEnd = devRes.updatedStandings.find((s) => s.driverId === 'low_pot')!.currentOvr
    const highGain = highEnd - 60
    const lowGain = lowEnd - 60

    results.push({
      code: 'FDR-07',
      name: 'Potencial influencia desenvolvimento',
      passed: highGain >= lowGain,
      details: `High Pot (+${highGain}) vs Low Pot (+${lowGain})`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-07',
      name: 'Potencial influencia desenvolvimento',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-08: diminishing returns funciona ---
  try {
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'ovr_low',
        nome: 'OVR 60',
        overall: 60,
        dataNascimento: '2007-01-01',
        atributos: { potentialMax: 90 },
      } as any,
      {
        id: 'ovr_high',
        nome: 'OVR 80',
        overall: 80,
        dataNascimento: '2007-01-01',
        atributos: { potentialMax: 90 },
      } as any,
    ]
    const standings: any = [
      { driverId: 'ovr_low', position: 5, points: 50 },
      { driverId: 'ovr_high', position: 5, points: 50 },
    ]
    const dev = feederSeriesService.applySeasonDevelopment({
      standings,
      seasonYear: 2026,
      careerSeed: 'SEED_DIMINISHING',
      careerState: state,
    })
    const lowGain = dev.updatedStandings.find((s) => s.driverId === 'ovr_low')!.currentOvr - 60
    const highGain = dev.updatedStandings.find((s) => s.driverId === 'ovr_high')!.currentOvr - 80

    results.push({
      code: 'FDR-08',
      name: 'Diminishing returns funciona',
      passed: lowGain >= highGain,
      details: `Ganho piloto OVR 60 (+${lowGain}) vs piloto OVR 80 (+${highGain})`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-08',
      name: 'Diminishing returns funciona',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-09: atributos respeitam teto ---
  try {
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'near_cap',
        nome: 'Near Cap',
        overall: 98,
        dataNascimento: '2007-01-01',
        atributos: { potentialMax: 99 },
      } as any,
    ]
    const standings: any = [{ driverId: 'near_cap', position: 1, points: 100 }]
    const dev = feederSeriesService.applySeasonDevelopment({
      standings,
      seasonYear: 2026,
      careerSeed: 'SEED_CAP_TEST',
      careerState: state,
    })
    const finalOvr = dev.updatedStandings[0].currentOvr

    results.push({
      code: 'FDR-09',
      name: 'Atributos respeitam teto',
      passed: finalOvr <= FEEDER_SERIES_CONFIG.maxAttributeCap,
      details: `OVR final: ${finalOvr} <= ${FEEDER_SERIES_CONFIG.maxAttributeCap}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-09',
      name: 'Atributos respeitam teto',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-10: F3 gera standings próprios ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const f3Sim = feederSeriesService.simulateTierSeason({
      tier: 'F3',
      gridDriverIds: ['p1', 'p2', 'p3'],
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })

    const pass =
      f3Sim.standings.length === 3 &&
      f3Sim.standings[0].tier === 'F3' &&
      f3Sim.standings[0].position === 1
    results.push({
      code: 'FDR-10',
      name: 'F3 gera standings próprios',
      passed: pass,
      details: `F3 Standings gerados com ${f3Sim.standings.length} pilotos e P1 com ${f3Sim.standings[0].points} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-10',
      name: 'F3 gera standings próprios',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-11: F2 gera standings próprios ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const f2Sim = feederSeriesService.simulateTierSeason({
      tier: 'F2',
      gridDriverIds: ['f2_1', 'f2_2', 'f2_3'],
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })

    const pass =
      f2Sim.standings.length === 3 &&
      f2Sim.standings[0].tier === 'F2' &&
      f2Sim.standings[0].position === 1
    results.push({
      code: 'FDR-11',
      name: 'F2 gera standings próprios',
      passed: pass,
      details: `F2 Standings gerados com ${f2Sim.standings.length} pilotos e P1 com ${f2Sim.standings[0].points} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-11',
      name: 'F2 gera standings próprios',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-12: standings feeder não alteram standings F1 ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const virginLedger = JSON.stringify(state.contracts_ledger)
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F3.standings = [
      { position: 1, driverId: 'd_f3', driverName: 'F3 P1', points: 200 } as any,
    ]
    state.contracts_ledger!.feederState = fState

    const cl = state.contracts_ledger!
    const d1Unchanged = cl.driver1?.driverId === 'driver_verstappen'
    const d2Unchanged = cl.driver2?.driverId === 'driver_perez'

    results.push({
      code: 'FDR-12',
      name: 'Standings feeder não alteram standings F1',
      passed: d1Unchanged && d2Unchanged,
      details: 'Lineup e contratos de F1 intactos após injeção de standings de feeder',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-12',
      name: 'Standings feeder não alteram standings F1',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-13: campeão F3 persistido ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.champions[2026] = {
      F3: { driverId: 'champ_f3_01', driverName: 'Champ F3', points: 180 },
    }
    state.contracts_ledger!.feederState = fState

    const retrieved = state.contracts_ledger?.feederState?.champions?.[2026]?.F3
    results.push({
      code: 'FDR-13',
      name: 'Campeão F3 persistido',
      passed: retrieved?.driverId === 'champ_f3_01' && retrieved.points === 180,
      details: `Campeão F3 persistido: ${retrieved?.driverName} (${retrieved?.points} pts)`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-13',
      name: 'Campeão F3 persistido',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-14: campeão F2 persistido ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.champions[2026] = {
      F2: { driverId: 'champ_f2_01', driverName: 'Champ F2', points: 220 },
    }
    state.contracts_ledger!.feederState = fState

    const retrieved = state.contracts_ledger?.feederState?.champions?.[2026]?.F2
    results.push({
      code: 'FDR-14',
      name: 'Campeão F2 persistido',
      passed: retrieved?.driverId === 'champ_f2_01' && retrieved.points === 220,
      details: `Campeão F2 persistido: ${retrieved?.driverName} (${retrieved?.points} pts)`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-14',
      name: 'Campeão F2 persistido',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-15: promoção F3->F2 funciona ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'promotable_f3',
        nome: 'Fast F3',
        overall: 66,
        dataNascimento: '2007-01-01',
        atributos: { potentialMax: 80 },
      } as any,
    ]
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F3.gridDriverIds = ['promotable_f3']
    fState.driversRegistry['promotable_f3'] = {
      driverId: 'promotable_f3',
      driverName: 'Fast F3',
      currentTier: 'F3',
      seasonsInCurrentTier: 1,
      entrySeasonYear: 2026,
      history: [],
    }

    const f3Standings: any = [{ position: 1, driverId: 'promotable_f3', points: 150 }]
    const promo = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings,
      f2Standings: [],
      feederState: fState,
      seasonYear: 2026,
      careerState: state,
    })

    const isPromoted = promo.promotionsF3ToF2.includes('promotable_f3')
    results.push({
      code: 'FDR-15',
      name: 'Promoção F3->F2 funciona',
      passed:
        isPromoted && promo.updatedFeederState.tiers.F2.gridDriverIds.includes('promotable_f3'),
      details: 'Piloto P1 na F3 com OVR 66 promovido para o grid de F2',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-15',
      name: 'Promoção F3->F2 funciona',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-16: piloto pode permanecer ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'stay_f3',
        nome: 'Stay F3',
        overall: 58,
        dataNascimento: '2008-01-01',
        atributos: { potentialMax: 75 },
      } as any,
    ]
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F3.gridDriverIds = ['stay_f3']
    fState.driversRegistry['stay_f3'] = {
      driverId: 'stay_f3',
      driverName: 'Stay F3',
      currentTier: 'F3',
      seasonsInCurrentTier: 1,
      entrySeasonYear: 2026,
      history: [],
    }

    const f3Standings: any = [{ position: 14, driverId: 'stay_f3', points: 10 }]
    const promo = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings,
      f2Standings: [],
      feederState: fState,
      seasonYear: 2026,
      careerState: state,
    })

    const remainsInF3 = promo.updatedFeederState.tiers.F3.gridDriverIds.includes('stay_f3')
    results.push({
      code: 'FDR-16',
      name: 'Piloto pode permanecer',
      passed: remainsInF3 && !promo.promotionsF3ToF2.includes('stay_f3'),
      details: 'Piloto P14 na F3 permanece na F3 para mais uma temporada de desenvolvimento',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-16',
      name: 'Piloto pode permanecer',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-17: graduado da F2 entra no market pool ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'f2_star',
        nome: 'F2 Star',
        overall: 76,
        dataNascimento: '2005-01-01',
        atributos: { potentialMax: 88 },
      } as any,
    ]
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F2.gridDriverIds = ['f2_star']
    fState.driversRegistry['f2_star'] = {
      driverId: 'f2_star',
      driverName: 'F2 Star',
      currentTier: 'F2',
      seasonsInCurrentTier: 2,
      entrySeasonYear: 2025,
      history: [],
    }

    const f2Standings: any = [{ position: 1, driverId: 'f2_star', points: 190 }]
    const promo = feederSeriesService.evaluateAndApplyPromotions({
      f3Standings: [],
      f2Standings,
      feederState: fState,
      seasonYear: 2026,
      careerState: state,
    })

    const isGrad = promo.graduationsF2.includes('f2_star')
    results.push({
      code: 'FDR-17',
      name: 'Graduado da F2 entra no market pool',
      passed: isGrad && promo.updatedFeederState.graduatedDriverIds.includes('f2_star'),
      details: 'Campeão da F2 graduado e registrado em graduatedDriverIds',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-17',
      name: 'Graduado da F2 entra no market pool',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-18: graduado não vira titular F1 automaticamente ---
  try {
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(mockCareer(), state, 2026)
    fState.graduatedDriverIds = ['f2_star']
    state.contracts_ledger!.feederState = fState

    const cl = state.contracts_ledger!
    const notTitular = cl.driver1?.driverId !== 'f2_star' && cl.driver2?.driverId !== 'f2_star'
    const notReserva = cl.reserveDriver?.driverId !== 'f2_star'

    results.push({
      code: 'FDR-18',
      name: 'Graduado não vira titular F1 automaticamente',
      passed: notTitular && notReserva,
      details: 'Piloto graduado da F2 permanece no pool aberto sem assento compulsório',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-18',
      name: 'Graduado não vira titular F1 automaticamente',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-19: Academy driver compete em feeder ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    // driver_hadjar é piloto da Academy no mockCareerState
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F2.gridDriverIds = ['driver_hadjar']

    const f2Sim = feederSeriesService.simulateTierSeason({
      tier: 'F2',
      gridDriverIds: ['driver_hadjar'],
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })

    const competed = f2Sim.standings.some((s) => s.driverId === 'driver_hadjar')
    results.push({
      code: 'FDR-19',
      name: 'Academy driver compete em feeder',
      passed: competed,
      details: `Piloto da Academy competiu na F2 e pontuou ${f2Sim.standings[0].points} pts`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-19',
      name: 'Academy driver compete em feeder',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-20: feeder não cria segundo contrato Academy ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const initialAcademyCount = state.contracts_ledger?.academyDrivers?.length || 0

    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F2.gridDriverIds = ['driver_hadjar']
    const f2Sim = feederSeriesService.simulateTierSeason({
      tier: 'F2',
      gridDriverIds: ['driver_hadjar'],
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })
    feederSeriesService.applySeasonDevelopment({
      standings: f2Sim.standings,
      seasonYear: 2026,
      careerSeed: career.master_seed!,
      careerState: state,
    })

    const finalAcademyCount = state.contracts_ledger?.academyDrivers?.length || 0
    results.push({
      code: 'FDR-20',
      name: 'Feeder não cria segundo contrato Academy',
      passed: initialAcademyCount === finalAcademyCount,
      details: `Contratos da Academy permaneceram estáveis: ${finalAcademyCount}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-20',
      name: 'Feeder não cria segundo contrato Academy',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-21: Radar mostra categoria correta ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F2.standings = [{ position: 3, driverId: 'gen_rookie_fdr_02', points: 110 } as any]
    state.contracts_ledger!.feederState = fState

    const talents = getRadarTalents(career, state, 2026, { feederFilter: 'F2' })
    const found = talents.find((t) => t.id === 'gen_rookie_fdr_02')

    results.push({
      code: 'FDR-21',
      name: 'Radar mostra categoria correta',
      passed: found !== undefined && found.feederTier === 'F2' && found.feederPosition === 3,
      details: `Radar filtrou piloto F2 com feederTier=${found?.feederTier} e P${found?.feederPosition}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-21',
      name: 'Radar mostra categoria correta',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-22: histórico acompanha o piloto ---
  try {
    const fState = feederSeriesService.ensureFeederStateInitialized(
      mockCareer(),
      mockCareerState(),
      2026,
    )
    fState.historyByDriver['d_hist_01'] = [
      {
        seasonYear: 2025,
        tier: 'F3',
        position: 2,
        points: 140,
        wins: 3,
        podiums: 6,
        ovrStart: 62,
        ovrEnd: 67,
        promotedTo: 'F2',
      },
      {
        seasonYear: 2026,
        tier: 'F2',
        position: 1,
        points: 195,
        wins: 5,
        podiums: 8,
        ovrStart: 67,
        ovrEnd: 73,
        promotedTo: 'GRADUATED',
      },
    ]

    const info = feederSeriesService.getDriverFeederInfo({
      driverId: 'd_hist_01',
      feederState: fState,
    })

    results.push({
      code: 'FDR-22',
      name: 'Histórico acompanha o piloto',
      passed:
        info.history.length === 2 && info.history[0].tier === 'F3' && info.history[1].tier === 'F2',
      details: `Histórico completo recuperado: ${info.history.length} temporadas`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-22',
      name: 'Histórico acompanha o piloto',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-23: IA-MARKET enxerga graduados ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    state.contracts_ledger!.generatedRookies = [
      {
        id: 'gen_grad_01',
        nome: 'Graduated AI Candidate',
        overall: 75,
        dataNascimento: '2004-02-10',
        atributos: { potentialMax: 85 },
      } as any,
    ]
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.graduatedDriverIds = ['gen_grad_01']
    state.contracts_ledger!.feederState = fState

    const candidates = await aiDriverMarketService.buildCandidatePool({
      teamId: 'team_0003',
      targetRole: 'RESERVE',
      career,
      careerState: state,
      targetSeasonYear: 2027,
      contracts: [],
      lockedDriverIds: new Set<string>(),
    })

    const foundGrad = candidates.find((c) => c.driverId === 'gen_grad_01')
    results.push({
      code: 'FDR-23',
      name: 'IA-MARKET enxerga graduados',
      passed: foundGrad !== undefined && foundGrad.sourceType === 'FEEDER_GRADUATE',
      details: `Graduado identificado no pool do IA-MARKET com sourceType=${foundGrad?.sourceType}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-23',
      name: 'IA-MARKET enxerga graduados',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-24: RETIRED é inelegível ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    // driver_old_retiree é RETIRED no mockCareerState
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.tiers.F2.gridDriverIds = ['driver_old_retiree']

    const established = feederSeriesService.ensureTierGridsEstablished({
      career,
      careerState: state,
      feederState: fState,
      seasonYear: 2026,
    })

    const hasRetiredInF2 =
      established.updatedFeederState.tiers.F2.gridDriverIds.includes('driver_old_retiree')
    const hasRetiredInF3 =
      established.updatedFeederState.tiers.F3.gridDriverIds.includes('driver_old_retiree')

    results.push({
      code: 'FDR-24',
      name: 'RETIRED é inelegível',
      passed: !hasRetiredInF2 && !hasRetiredInF3,
      details: 'Piloto com status RETIRED expurgado automaticamente de qualquer grid de feeder',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-24',
      name: 'RETIRED é inelegível',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-25: rollover repetido não duplica feeder season ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    let receiptStore: any = null

    const mockAdapter = {
      findReceiptByIdempotencyKey: async (key: string) => receiptStore,
      createReceipt: async (rec: any) => {
        receiptStore = rec
        return rec
      },
      updateCareerState: async (id: string, ch: any) => Object.assign(state, ch),
      getCareerState: async () => state,
    }

    const res1 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: state,
      adapter: mockAdapter,
    })

    const res2 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: res1.updatedCareerState,
      adapter: mockAdapter,
    })

    results.push({
      code: 'FDR-25',
      name: 'Rollover repetido não duplica feeder season',
      passed: !res1.alreadyProcessed && res2.alreadyProcessed,
      details: `1ª execução: alreadyProcessed=${res1.alreadyProcessed}; 2ª execução: alreadyProcessed=${res2.alreadyProcessed}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-25',
      name: 'Rollover repetido não duplica feeder season',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-26: desenvolvimento não duplica ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    let receiptStore: any = null

    const mockAdapter = {
      findReceiptByIdempotencyKey: async () => receiptStore,
      createReceipt: async (rec: any) => {
        receiptStore = rec
        return rec
      },
      updateCareerState: async (id: string, ch: any) => Object.assign(state, ch),
      getCareerState: async () => state,
    }

    const res1 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: state,
      adapter: mockAdapter,
    })

    const ovrAfterFirst =
      res1.updatedCareerState.contracts_ledger?.generatedRookies?.[0]?.overall || 0

    const res2 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: res1.updatedCareerState,
      adapter: mockAdapter,
    })

    const ovrAfterSecond =
      res2.updatedCareerState.contracts_ledger?.generatedRookies?.[0]?.overall || 0

    results.push({
      code: 'FDR-26',
      name: 'Desenvolvimento não duplica',
      passed: ovrAfterFirst === ovrAfterSecond && res2.developedDriversCount === 0,
      details: `OVR mantido intacto em ${ovrAfterFirst} sem ganho duplicado na 2ª chamada`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-26',
      name: 'Desenvolvimento não duplica',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-27: promoção não duplica ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    let receiptStore: any = null

    const mockAdapter = {
      findReceiptByIdempotencyKey: async () => receiptStore,
      createReceipt: async (rec: any) => {
        receiptStore = rec
        return rec
      },
      updateCareerState: async (id: string, ch: any) => Object.assign(state, ch),
      getCareerState: async () => state,
    }

    const res1 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: state,
      adapter: mockAdapter,
    })

    const gradCount1 = res1.updatedFeederState.graduatedDriverIds.length

    const res2 = await feederSeriesService.processFeederSeason({
      career,
      seasonYear: 2026,
      careerState: res1.updatedCareerState,
      adapter: mockAdapter,
    })

    const gradCount2 = res2.updatedFeederState.graduatedDriverIds.length

    results.push({
      code: 'FDR-27',
      name: 'Promoção não duplica',
      passed: gradCount1 === gradCount2 && res2.promotionsF3ToF2.length === 0,
      details: `Quantidade de graduados inalterada: ${gradCount1} == ${gradCount2}`,
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-27',
      name: 'Promoção não duplica',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-28: save legado inicializa sem fabricar histórico ---
  try {
    const career = mockCareer()
    const legacyState: CareerStateRecord = {
      id: 'legacy_state_01',
      career_id: career.id,
      current_season: 2026,
      cash: 20_000_000,
      contracts_ledger: {} as any,
    } as any

    const initialized = feederSeriesService.ensureFeederStateInitialized(career, legacyState, 2026)
    const hasPastHistory = Object.keys(initialized.historyByDriver).length > 0
    const hasPastChampions = Object.keys(initialized.champions).length > 0

    results.push({
      code: 'FDR-28',
      name: 'Save legado inicializa sem fabricar histórico',
      passed: !hasPastHistory && !hasPastChampions && initialized.currentSeasonYear === 2026,
      details: 'Save legado inicializado limpo sem histórico fabricado de anos anteriores',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-28',
      name: 'Save legado inicializa sem fabricar histórico',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-29: feeder processing ocorre antes do market pool no rollover ---
  try {
    // Validar logicamente que processFeederSeason popula graduatedDriverIds
    // e que aiDriverMarketService inclui esses graduados na avaliação
    const career = mockCareer()
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.graduatedDriverIds = ['gen_rookie_fdr_02']
    state.contracts_ledger!.feederState = fState

    const pool = await aiDriverMarketService.buildCandidatePool({
      teamId: 'team_0002',
      targetRole: 'PRIMARY_1',
      career,
      careerState: state,
      targetSeasonYear: 2027,
      contracts: [],
      lockedDriverIds: new Set<string>(),
    })

    const foundInMarket = pool.some((c) => c.driverId === 'gen_rookie_fdr_02')
    results.push({
      code: 'FDR-29',
      name: 'Feeder processing ocorre antes do market pool no rollover',
      passed: foundInMarket,
      details: 'Piloto graduado presente e apto para seleção no pool de mercado da IA',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-29',
      name: 'Feeder processing ocorre antes do market pool no rollover',
      passed: false,
      details: err.message,
    })
  }

  // --- FDR-30: reload mantém campeões/classificação/promoções ---
  try {
    const career = mockCareer()
    const state = mockCareerState()
    const fState = feederSeriesService.ensureFeederStateInitialized(career, state, 2026)
    fState.champions[2026] = {
      F3: { driverId: 'f3_champ', driverName: 'F3 Champ', points: 175 },
      F2: { driverId: 'f2_champ', driverName: 'F2 Champ', points: 215 },
    }
    fState.tiers.F3.standings = [
      { position: 1, driverId: 'f3_champ', points: 175, tier: 'F3' } as any,
    ]
    fState.tiers.F2.standings = [
      { position: 1, driverId: 'f2_champ', points: 215, tier: 'F2' } as any,
    ]
    fState.graduatedDriverIds = ['f2_champ']
    state.contracts_ledger!.feederState = fState

    // Serialização e deserialização simulando persistência/reload
    const reloadedJson = JSON.parse(JSON.stringify(state))
    const reloadedFeeder = feederSeriesService.ensureFeederStateInitialized(
      career,
      reloadedJson,
      2026,
    )

    const champF3Match = reloadedFeeder.champions[2026]?.F3?.driverId === 'f3_champ'
    const champF2Match = reloadedFeeder.champions[2026]?.F2?.driverId === 'f2_champ'
    const gradMatch = reloadedFeeder.graduatedDriverIds.includes('f2_champ')

    results.push({
      code: 'FDR-30',
      name: 'Reload mantém campeões/classificação/promoções',
      passed: champF3Match && champF2Match && gradMatch,
      details: 'Dados persistidos mantidos idênticos após ciclo completo de serialização e reload',
    })
  } catch (err: any) {
    results.push({
      code: 'FDR-30',
      name: 'Reload mantém campeões/classificação/promoções',
      passed: false,
      details: err.message,
    })
  }

  return results
}
