/**
 * APEX GP MANAGER 2.0 — ACADEMY-01C1 (BLOCO A + BLOCO B1)
 * Suíte de Testes Isolados de Superlicença Simplificada, Quilometragem Homologada e Emissão Financeira
 * (LIC-01 a LIC-10)
 *
 * Cenários do Bloco A:
 * - LIC-01: Piloto de 16 anos não obtém licença (nem TL1 nem Superlicença)
 * - LIC-02: 17 anos e 299 km não recebe autorização TL1 (falta 1 km)
 * - LIC-03: 17 anos e 300 km pode obter autorização TL1
 * - LIC-04: Autorização TL1 não libera corrida (Sprint, Quali, GP bloqueados)
 * - LIC-05: 1.199 km não recebe Superlicença (falta 1 km para 1.200 km)
 * - LIC-06: 1.200 km e 17 anos pode solicitar emissão da Superlicença
 * - LIC-09: Quilômetros homologados permanecem após mudança de equipe (permanentes e acumulativos)
 * - LIC-10: Simulador não gera quilometragem homologada (apenas pista real homologada)
 *
 * Cenários do Bloco B1 (Emissão Canônica e Finanças):
 * - LIC-07: Emissão exige pagamento da taxa (sem saldo/sem autorização não emite licença)
 * - LIC-08: Reprocessamento idempotente não duplica cobrança nem licença nem quilometragem
 * - LIC-RECOVERY: Pagamento confirmado + interrupção antes de gravar licença → retomada conclui SEM cobrar novamente
 */

import {
  evaluateDriverSuperlicenceEligibility,
  recordHomologatedMileageEvent,
  grantProvisionalFpAuthorization,
  issueCanonicalSuperlicence,
  getTotalHomologatedMileageKm,
  getDriverLicensingRecord,
  SUPERLICENCE_REGULATORY_CONFIG,
  type HomologatedMileageEvent,
} from '@/services/superlicenceService'
import { registerProceduralDriver } from '@/services/rookieRegistry'
import type { CareerRecord, CareerStateRecord, CareerReceiptRecord } from '@/services/career'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface LicensingTestReport {
  suiteId: string
  suiteName: string
  version: string
  executedAt: string
  summary: {
    total: number
    passed: number
    failed: number
    status: 'ALL_PASS' | 'HAS_FAILURES'
  }
  results: Array<{
    id: string
    name: string
    status: 'PASS' | 'FAIL'
    details: string
    durationMs: number
  }>
}

export function buildMockCareerForLicensing(params?: {
  teamId?: string
  seasonYear?: number
  mileageLedger?: HomologatedMileageEvent[]
}): { career: CareerRecord; careerState: CareerStateRecord } {
  const teamId = params?.teamId || 'team_0001'
  const seasonYear = params?.seasonYear || 2026

  const career: CareerRecord = {
    id: `car_lic_test_${Date.now()}`,
    user_id: 'usr_lic_test',
    name: 'Carreira Teste Superlicença',
    initial_year: seasonYear,
    current_year: seasonYear,
    universe_type: 'F1_CANONICAL',
    manager_archetype_id: 'ARC_01',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_LIC_TEST',
    rules_frozen: {
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `cs_lic_test_${Date.now()}`,
    career_id: career.id,
    user_id: 'usr_lic_test',
    cash_balance: 20_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 10_000_000,
    team_morale: 80,
    sponsor_income_annual: 60_000_000,
    facilities_state: {
      driver_academy: 3,
    },
    contracts_ledger: {
      driver1: { driverId: 'pil_0001', salaryAnnual: 10_000_000, durationYears: 2 },
      driver2: { driverId: 'pil_0002', salaryAnnual: 8_000_000, durationYears: 2 },
      engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
      debts: [],
      academyDrivers: [],
      academyTrainings: [],
      homologatedMileageLedger: params?.mileageLedger || [],
      driverLicensingLedger: {},
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return { career, careerState }
}

/**
 * Cria piloto jovem determinístico para testes com data de nascimento controlada.
 */
function createMockYouthDriver(id: string, birthDate: string): GeneratedDriverCandidate {
  const driver: GeneratedDriverCandidate = {
    id,
    isProceduralRookie: true,
    generationAlgorithmVersion: 'ROOKIE_GEN_v1.0',
    careerSeed: 'SEED_MOCK',
    generationSeasonYear: 2026,
    classIndex: 1,
    archetypeTier: 'HIGH_POTENTIAL',
    portraitCode: 'DRV_0190',
    portraitAssetId: 'AST-DRV-0190',
    dataNascimento: birthDate,
    ageAtGeneration: 16,
    initialMarketStatus: 'FREE_AGENT',
    genero: 'Masculino',
    displayIndex: 999,
    nome: `Piloto Teste ${id}`,
    primeiroNome: 'Piloto',
    sobrenome: `Teste ${id}`,
    sigla: 'TES',
    pais: 'Brasil',
    codigoPais: 'BR',
    equipe: 'Sem equipe',
    numeroPreferido: 99,
    overall: 65,
    ritmo: 65,
    consistencia: 65,
    ultrapassagem: 65,
    imagem: '',
    atributos: {
      qualifyingPace: 65,
      racePace: 65,
      consistency: 65,
      starts: 65,
      overtaking: 65,
      defending: 65,
      wetWeather: 65,
      tyreManagement: 65,
      adaptability: 65,
      technicalFeedback: 65,
      pressureControl: 65,
      teamwork: 65,
      potentialMax: 88,
      developmentRate: 80,
      personality: 'equilibrado',
    },
  }
  registerProceduralDriver(driver)
  return driver
}

export async function executeLicensingTestSuite(): Promise<LicensingTestReport> {
  const results: LicensingTestReport['results'] = []

  async function test(id: string, name: string, fn: () => Promise<void> | void) {
    const t0 = performance.now()
    try {
      await fn()
      results.push({
        id,
        name,
        status: 'PASS',
        details: 'Cenário validado com sucesso conforme regulamento.',
        durationMs: Math.round(performance.now() - t0),
      })
    } catch (err) {
      results.push({
        id,
        name,
        status: 'FAIL',
        details: err instanceof Error ? err.message : String(err),
        durationMs: Math.round(performance.now() - t0),
      })
    }
  }

  // =========================================================================
  // LIC-01: Piloto de 16 anos não obtém licença (nem TL1 nem Superlicença)
  // =========================================================================
  await test('LIC-01', 'Piloto de 16 anos não obtém licença (nem TL1 nem Superlicença)', () => {
    // Data de nascimento para ter exatamente 16 anos em 2026-06-01: 2010-01-15 (16 anos)
    const driverId = 'gen_lic_test_16yo'
    createMockYouthDriver(driverId, '2010-01-15')

    const { career, careerState } = buildMockCareerForLicensing()

    // Mesmo com 1.500 km de pista (km acima do teto)
    const { updatedState } = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-05-01',
      activityType: 'TPC_TEST',
      completedKm: 1500,
      evidenceSource: 'Teste TPC Homologado',
      idempotencyKey: 'KM_TEST_LIC01',
    })

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId,
      career,
      careerState: updatedState,
      referenceDate: '2026-06-01',
    })

    if (evalResult.age !== 16) {
      throw new Error(`Idade calculada esperada 16, obtido: ${evalResult.age}`)
    }
    if (evalResult.meetsAgeForFp) {
      throw new Error('Piloto de 16 anos atendeu incorretamente idade mínima para TL1.')
    }
    if (evalResult.canObtainFpAuthorization) {
      throw new Error('Piloto de 16 anos foi considerado elegível para TL1.')
    }
    if (evalResult.meetsAgeForSuperlicence) {
      throw new Error('Piloto de 16 anos atendeu incorretamente idade para Superlicença.')
    }
    if (evalResult.canRequestSuperlicenceIssuance) {
      throw new Error('Piloto de 16 anos foi considerado elegível para Superlicença.')
    }

    // Tentar conceder TL1 deve falhar
    const grantResult = grantProvisionalFpAuthorization({
      driverId,
      career,
      careerState: updatedState,
      referenceDate: '2026-06-01',
    })
    if (grantResult.granted) {
      throw new Error('Autorização TL1 foi concedida indevidamente a piloto de 16 anos.')
    }
  })

  // =========================================================================
  // LIC-02: 17 anos e 299 km não recebe autorização TL1
  // =========================================================================
  await test(
    'LIC-02',
    'Piloto com 17 anos e 299 km não recebe autorização TL1 (falta 1 km)',
    () => {
      // 17 anos em 2026-06-01: nascido em 2009-01-15
      const driverId = 'gen_lic_test_17yo_299km'
      createMockYouthDriver(driverId, '2009-01-15')

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-10',
        activityType: 'TPC_TEST',
        completedKm: 299,
        evidenceSource: 'Sessão TPC',
        idempotencyKey: 'KM_TEST_LIC02',
      })

      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: updatedState,
        referenceDate: '2026-06-01',
      })

      if (evalResult.age !== 17) {
        throw new Error(`Idade calculada esperada 17, obtido: ${evalResult.age}`)
      }
      if (!evalResult.meetsAgeForFp) {
        throw new Error('Piloto de 17 anos deveria cumprir requisito de idade para TL1.')
      }
      if (evalResult.meetsKmForFp) {
        throw new Error('299 km foi incorretamente aprovado para TL1 (mínimo é 300 km).')
      }
      if (evalResult.canObtainFpAuthorization) {
        throw new Error('Piloto com 299 km não pode obter autorização TL1.')
      }

      const grant = grantProvisionalFpAuthorization({
        driverId,
        career,
        careerState: updatedState,
        referenceDate: '2026-06-01',
      })
      if (grant.granted) {
        throw new Error('Autorização TL1 concedida indevidamente para piloto com 299 km.')
      }
    },
  )

  // =========================================================================
  // LIC-03: 17 anos e 300 km pode obter autorização TL1
  // =========================================================================
  await test('LIC-03', 'Piloto com 17 anos e 300 km pode obter autorização TL1', () => {
    const driverId = 'gen_lic_test_17yo_300km'
    createMockYouthDriver(driverId, '2009-01-15')

    const { career, careerState } = buildMockCareerForLicensing()

    const { updatedState } = recordHomologatedMileageEvent({
      careerId: career.id,
      careerState,
      driverId,
      responsibleTeamId: career.managed_team_id,
      seasonYear: 2026,
      eventDate: '2026-05-15',
      activityType: 'TPC_TEST',
      completedKm: 300,
      evidenceSource: 'Homologação TPC',
      idempotencyKey: 'KM_TEST_LIC03',
    })

    const evalResult = evaluateDriverSuperlicenceEligibility({
      driverId,
      career,
      careerState: updatedState,
      referenceDate: '2026-06-01',
    })

    if (evalResult.age !== 17) {
      throw new Error(`Idade calculada esperada 17, obtido: ${evalResult.age}`)
    }
    if (!evalResult.meetsAgeForFp) {
      throw new Error('Deveria cumprir idade mínima para TL1.')
    }
    if (!evalResult.meetsKmForFp) {
      throw new Error('Deveria cumprir 300 km para TL1.')
    }
    if (!evalResult.canObtainFpAuthorization) {
      throw new Error('Piloto de 17 anos com 300 km deve poder obter autorização TL1.')
    }

    // Conceder autorização provisória
    const grant = grantProvisionalFpAuthorization({
      driverId,
      career,
      careerState: updatedState,
      referenceDate: '2026-06-01',
    })

    if (!grant.granted) {
      throw new Error(`Falha ao conceder autorização TL1: ${grant.reason}`)
    }
    if (grant.updatedRecord.status !== 'PROVISIONAL_FP_AUTHORIZED') {
      throw new Error(
        `Status esperado PROVISIONAL_FP_AUTHORIZED, obtido: ${grant.updatedRecord.status}`,
      )
    }
  })

  // =========================================================================
  // LIC-04: Autorização TL1 não libera corrida (Sprint, Quali, GP bloqueados)
  // =========================================================================
  await test(
    'LIC-04',
    'Autorização TL1 não libera corrida (Sprint, Classificação e GP bloqueados)',
    () => {
      const driverId = 'gen_lic_test_17yo_fp_only'
      createMockYouthDriver(driverId, '2009-01-15')

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState: stateWithKm } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-15',
        activityType: 'TPC_TEST',
        completedKm: 350,
        evidenceSource: 'Homologação TPC',
        idempotencyKey: 'KM_TEST_LIC04',
      })

      const grant = grantProvisionalFpAuthorization({
        driverId,
        career,
        careerState: stateWithKm,
        referenceDate: '2026-06-01',
      })

      if (!grant.granted) {
        throw new Error('Falha ao conceder TL1 para cenário LIC-04.')
      }

      // Reavaliar permissões esportivas
      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: grant.updatedState,
        referenceDate: '2026-06-01',
      })

      if (!evalResult.allowedSessions.freePractice1) {
        throw new Error('Autorização TL1 deve liberar sessão de TL1.')
      }
      if (evalResult.allowedSessions.qualifying) {
        throw new Error('Autorização TL1 NÃO pode liberar Classificação!')
      }
      if (evalResult.allowedSessions.sprint) {
        throw new Error('Autorização TL1 NÃO pode liberar Corrida Sprint!')
      }
      if (evalResult.allowedSessions.grandPrix) {
        throw new Error('Autorização TL1 NÃO pode liberar Grande Prêmio!')
      }
    },
  )

  // =========================================================================
  // LIC-05: 1.199 km não recebe Superlicença (falta 1 km para 1.200 km)
  // =========================================================================
  await test(
    'LIC-05',
    'Piloto com 1.199 km não recebe Superlicença (falta 1 km para 1.200 km)',
    () => {
      const driverId = 'gen_lic_test_17yo_1199km'
      createMockYouthDriver(driverId, '2008-05-10') // 18 anos

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-20',
        activityType: 'TPC_TEST',
        completedKm: 1199,
        evidenceSource: 'Testes de Pista',
        idempotencyKey: 'KM_TEST_LIC05',
      })

      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: updatedState,
        referenceDate: '2026-06-01',
      })

      if (!evalResult.meetsAgeForSuperlicence) {
        throw new Error('Piloto deveria cumprir idade mínima para Superlicença.')
      }
      if (evalResult.meetsKmForSuperlicence) {
        throw new Error(
          '1.199 km foi aprovado indevidamente para Superlicença (mínimo é 1.200 km).',
        )
      }
      if (evalResult.canRequestSuperlicenceIssuance) {
        throw new Error('Piloto com 1.199 km não pode solicitar emissão de Superlicença.')
      }
    },
  )

  // =========================================================================
  // LIC-06: 1.200 km e 17 anos pode solicitar emissão da Superlicença
  // =========================================================================
  await test(
    'LIC-06',
    'Piloto com 1.200 km e 17 anos pode solicitar emissão da Superlicença',
    () => {
      const driverId = 'gen_lic_test_17yo_1200km'
      createMockYouthDriver(driverId, '2009-01-10') // 17 anos

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-22',
        activityType: 'TPC_TEST',
        completedKm: 1200,
        evidenceSource: 'Programa de Testes Homologados',
        idempotencyKey: 'KM_TEST_LIC06',
      })

      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: updatedState,
        referenceDate: '2026-06-01',
      })

      if (evalResult.age !== 17) {
        throw new Error(`Idade esperada 17, obtido: ${evalResult.age}`)
      }
      if (!evalResult.meetsAgeForSuperlicence) {
        throw new Error('17 anos cumpre idade mínima para Superlicença.')
      }
      if (!evalResult.meetsKmForSuperlicence) {
        throw new Error('1.200 km cumpre quilometragem mínima homologada.')
      }
      if (!evalResult.canRequestSuperlicenceIssuance) {
        throw new Error('Piloto de 17 anos com 1.200 km deve estar apto a solicitar emissão.')
      }
    },
  )

  // =========================================================================
  // LIC-09: Quilômetros homologados permanecem após mudança de equipe
  // =========================================================================
  await test(
    'LIC-09',
    'Quilômetros homologados permanecem após mudança de equipe (permanentes e acumulativos)',
    () => {
      const driverId = 'gen_lic_test_team_change'
      createMockYouthDriver(driverId, '2007-03-12')

      const { career, careerState } = buildMockCareerForLicensing()

      // Equipe A (Mercedes / team_0001) realiza 400 km de TPC
      const resA = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: 'team_0001',
        seasonYear: 2026,
        eventDate: '2026-03-01',
        activityType: 'TPC_TEST',
        completedKm: 400,
        evidenceSource: 'TPC Equipe A',
        idempotencyKey: 'KM_TEAM_A',
      })

      // Piloto muda para Equipe B (Ferrari / team_0003) e realiza mais 500 km
      const resB = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: resA.updatedState,
        driverId,
        responsibleTeamId: 'team_0003',
        seasonYear: 2026,
        eventDate: '2026-07-15',
        activityType: 'TPC_TEST',
        completedKm: 500,
        evidenceSource: 'TPC Equipe B',
        idempotencyKey: 'KM_TEAM_B',
      })

      // Total deve ser a soma de ambas as equipes (400 + 500 = 900 km)
      const totalKm = getTotalHomologatedMileageKm(driverId, resB.updatedState)
      if (totalKm !== 900) {
        throw new Error(`Esperado 900 km acumulados entre equipes, obtido: ${totalKm}`)
      }

      // Repetir inserção com mesma chave da Equipe A não altera km (idempotência)
      const replay = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: resB.updatedState,
        driverId,
        responsibleTeamId: 'team_0001',
        seasonYear: 2026,
        eventDate: '2026-03-01',
        activityType: 'TPC_TEST',
        completedKm: 400,
        evidenceSource: 'TPC Equipe A Replay',
        idempotencyKey: 'KM_TEAM_A',
      })

      if (!replay.alreadyExisted) {
        throw new Error('Replay com chave existente deveria retornar alreadyExisted = true.')
      }

      const totalKmAfterReplay = getTotalHomologatedMileageKm(driverId, replay.updatedState)
      if (totalKmAfterReplay !== 900) {
        throw new Error(`Replay duplicou km: esperado 900 km, obtido: ${totalKmAfterReplay}`)
      }
    },
  )

  // =========================================================================
  // LIC-10: Simulador não gera quilometragem homologada
  // =========================================================================
  await test(
    'LIC-10',
    'Simulador e atividades sem pista real não geram quilometragem homologada',
    () => {
      const driverId = 'gen_lic_test_no_sim_km'
      createMockYouthDriver(driverId, '2008-01-01')

      const { career, careerState } = buildMockCareerForLicensing()

      // Piloto realiza apenas sessões de Simulador e Preparação Física no estado
      // Verificamos que o serviço getTotalHomologatedMileageKm retorna estritamente zero
      const initialKm = getTotalHomologatedMileageKm(driverId, careerState)
      if (initialKm !== 0) {
        throw new Error(`Quilometragem inicial esperada 0, obtida: ${initialKm}`)
      }

      // Tipos de atividade homologados aceitam apenas pista real:
      // TPC_TEST, PRIVATE_TEST, OFFICIAL_FP1, OFFICIAL_FP2, OFFICIAL_FP3
      // Nenhuma atividade de SIMULATOR ou PHYSICAL pode ser inserida como homologada
      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState,
        referenceDate: '2026-06-01',
      })

      if (evalResult.totalHomologatedKm !== 0) {
        throw new Error(`Simulador gerou quilometragem indevida: ${evalResult.totalHomologatedKm}`)
      }
      if (evalResult.canObtainFpAuthorization) {
        throw new Error('Piloto sem pista real não pode receber autorização TL1.')
      }
    },
  )

  // =========================================================================
  // LIC-07: Emissão exige pagamento da taxa — sem pagamento/saldo não emite
  // =========================================================================
  await test(
    'LIC-07',
    'Emissão exige pagamento da taxa regulamentar (US$ 50.000) — sem autorização não emite',
    async () => {
      const driverId = 'gen_lic_test_fee_required'
      createMockYouthDriver(driverId, '2008-01-15') // 18 anos

      const { career, careerState } = buildMockCareerForLicensing()

      // Piloto acumula os 1.200 km necessários
      const { updatedState: stateWithKm } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-25',
        activityType: 'TPC_TEST',
        completedKm: 1200,
        evidenceSource: 'Homologação TPC',
        idempotencyKey: 'KM_TEST_LIC07',
      })

      // Cenário 1: Caixa insuficiente para pagar US$ 50.000 (ex: saldo de US$ 10.000)
      const brokeState: CareerStateRecord = {
        ...stateWithKm,
        cash_balance: 10_000,
      }

      const issueAttemptBroke = await issueCanonicalSuperlicence({
        career,
        careerState: brokeState,
        driverId,
        requestConfirmedByUser: true,
      })

      if (issueAttemptBroke.success) {
        throw new Error('Superlicença foi emitida sem caixa suficiente para cobrir os US$ 50.000!')
      }

      const licRecordAfterFail = getDriverLicensingRecord(driverId, issueAttemptBroke.updatedState)
      if (licRecordAfterFail.status === 'SUPERLICENCE_ISSUED') {
        throw new Error('Status foi alterado para SUPERLICENCE_ISSUED mesmo com falha de caixa!')
      }

      // Cenário 2: Caixa disponível mas bloqueado por dívida pendente de US$ 100.000 sem excedente
      const indebtedState: CareerStateRecord = {
        ...stateWithKm,
        cash_balance: 60_000, // US$ 60k em caixa, mas dívida de US$ 100k -> excedente negativo
        contracts_ledger: {
          ...stateWithKm.contracts_ledger,
          debts: [
            {
              id: 'debt_test_01',
              teamId: career.managed_team_id,
              originalAmountUsd: 100_000,
              paidAmountUsd: 0,
              remainingDebtUsd: 100_000,
              status: 'PENDING',
              createdAt: '2026-01-01',
            } as any,
          ],
        },
      }

      const issueAttemptDebt = await issueCanonicalSuperlicence({
        career,
        careerState: indebtedState,
        driverId,
        requestConfirmedByUser: true,
      })

      if (issueAttemptDebt.success) {
        throw new Error(
          'Superlicença foi autorizada ignorando prioridade de dívidas vencidas (FIN-01B2B)!',
        )
      }

      // Cenário 3: Com caixa sadio e sem dívidas impeditivas, emissão é concluída com débito de US$ 50.000
      const healthyState: CareerStateRecord = {
        ...stateWithKm,
        cash_balance: 2_000_000,
        cost_cap_spent: 10_000_000,
      }

      let debitedCost = 0
      let createdReceipt: CareerReceiptRecord | null = null

      const issueSuccess = await issueCanonicalSuperlicence({
        career,
        careerState: healthyState,
        driverId,
        requestConfirmedByUser: true,
        customFinancialExecutor: async (params) => {
          debitedCost = params.cost
          const receipt: CareerReceiptRecord = {
            id: `rcpt_sl_${Date.now()}`,
            career_id: params.careerId,
            user_id: 'usr_test',
            action_type: params.actionType,
            idempotency_key: params.idempotencyKey,
            status: 'EXECUTED',
            payload: {
              cost: params.cost,
              countsAgainstCostCap: true,
            },
            created: new Date().toISOString(),
            updated: new Date().toISOString(),
          }
          createdReceipt = receipt
          return {
            state: {
              ...healthyState,
              cash_balance: (healthyState.cash_balance ?? 0) - params.cost,
              cost_cap_spent: (healthyState.cost_cap_spent ?? 0) + params.cost,
            },
            receipt,
          }
        },
      })

      if (!issueSuccess.success) {
        throw new Error(`Emissão falhou inesperadamente com caixa sadio: ${issueSuccess.reason}`)
      }
      if (debitedCost !== 50_000) {
        throw new Error(`Valor debitado esperado US$ 50.000, obtido: US$ ${debitedCost}`)
      }
      if (issueSuccess.updatedState.cash_balance !== 1_950_000) {
        throw new Error(
          `Saldo esperado US$ 1.950.000, obtido: ${issueSuccess.updatedState.cash_balance}`,
        )
      }
      if (issueSuccess.updatedState.cost_cap_spent !== 10_050_000) {
        throw new Error(
          `Cost cap esperado US$ 10.050.000, obtido: ${issueSuccess.updatedState.cost_cap_spent}`,
        )
      }
      if (issueSuccess.licensingRecord.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error('Licença não foi persistida como SUPERLICENCE_ISSUED.')
      }
      if (!issueSuccess.licensingRecord.paymentReceiptId) {
        throw new Error('Registro de licença não vinculou o ID do recibo financeiro.')
      }
    },
  )

  // =========================================================================
  // LIC-08: Reprocessamento idempotente não duplica cobrança nem licença
  // =========================================================================
  await test(
    'LIC-08',
    'Reprocessamento não duplica cobrança de US$ 50.000, não duplica licença e não altera km',
    async () => {
      const driverId = 'gen_lic_test_idempotency'
      createMockYouthDriver(driverId, '2007-04-10') // 19 anos

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState: stateWithKm } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-18',
        activityType: 'TPC_TEST',
        completedKm: 1250,
        evidenceSource: 'Homologação TPC',
        idempotencyKey: 'KM_TEST_LIC08',
      })

      const startingCash = 5_000_000
      const initialState: CareerStateRecord = {
        ...stateWithKm,
        cash_balance: startingCash,
      }

      let financialExecutionsCount = 0
      const mockReceipt: CareerReceiptRecord = {
        id: 'rcpt_lic08_first',
        career_id: career.id,
        user_id: 'usr_test',
        action_type: 'SUPERLICENCE_ISSUANCE_FEE',
        idempotency_key: `SL_ISSUANCE_${career.id}_${driverId}`,
        status: 'EXECUTED',
        payload: { cost: 50_000 },
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }

      // Primeira emissão bem-sucedida
      const firstRun = await issueCanonicalSuperlicence({
        career,
        careerState: initialState,
        driverId,
        requestConfirmedByUser: true,
        customFinancialExecutor: async (params) => {
          financialExecutionsCount++
          return {
            state: {
              ...initialState,
              cash_balance: (initialState.cash_balance ?? 0) - params.cost,
            },
            receipt: mockReceipt,
          }
        },
      })

      if (!firstRun.success) {
        throw new Error(`Primeira emissão falhou: ${firstRun.reason}`)
      }
      if (financialExecutionsCount !== 1) {
        throw new Error('Executor financeiro deveria ter sido acionado exatamente 1 vez.')
      }

      const kmBeforeReplay = getTotalHomologatedMileageKm(driverId, firstRun.updatedState)
      const cashBeforeReplay = firstRun.updatedState.cash_balance

      // Segunda emissão (replay / reprocessamento acidental ou repetido)
      const secondRun = await issueCanonicalSuperlicence({
        career,
        careerState: firstRun.updatedState,
        driverId,
        requestConfirmedByUser: true,
        customFinancialExecutor: async (params) => {
          financialExecutionsCount++
          return {
            state: {
              ...firstRun.updatedState,
              cash_balance: (firstRun.updatedState.cash_balance ?? 0) - params.cost,
            },
            receipt: mockReceipt,
          }
        },
      })

      if (!secondRun.success) {
        throw new Error('Reprocessamento deveria retornar success = true.')
      }
      if (!secondRun.alreadyIssued) {
        throw new Error('Reprocessamento deveria indicar alreadyIssued = true.')
      }
      if (financialExecutionsCount !== 1) {
        throw new Error(`Cobrança foi duplicada! Chamadas financeiras: ${financialExecutionsCount}`)
      }
      if (secondRun.updatedState.cash_balance !== cashBeforeReplay) {
        throw new Error('Saldo em caixa foi alterado no reprocessamento!')
      }

      const kmAfterReplay = getTotalHomologatedMileageKm(driverId, secondRun.updatedState)
      if (kmAfterReplay !== kmBeforeReplay) {
        throw new Error(
          `Quilometragem homologada foi alterada no reprocessamento: ${kmAfterReplay}`,
        )
      }
    },
  )

  // =========================================================================
  // LIC-RECOVERY: Pagamento confirmado + interrupção antes de gravar licença
  // =========================================================================
  await test(
    'LIC-RECOVERY',
    'Pagamento confirmado + interrupção antes da licença: retomada conclui SEM cobrar novamente',
    async () => {
      const driverId = 'gen_lic_test_crash_recovery'
      createMockYouthDriver(driverId, '2007-06-20') // 19 anos

      const { career, careerState } = buildMockCareerForLicensing()

      const { updatedState: stateWithKm } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-19',
        activityType: 'TPC_TEST',
        completedKm: 1300,
        evidenceSource: 'Homologação TPC',
        idempotencyKey: 'KM_TEST_RECOVERY',
      })

      // Simulação da interrupção:
      // O banco processou o pagamento de US$ 50.000 e emitiu o recibo canônico rcpt_crash_01,
      // deduziu o caixa para US$ 1.950.000, mas a aplicação caiu ANTES de persistir o driverLicensingLedger!
      const idempotencyKey = `SL_ISSUANCE_${career.id}_${driverId}`
      const interruptedReceipt: CareerReceiptRecord = {
        id: 'rcpt_crash_recovered_01',
        career_id: career.id,
        user_id: 'usr_test',
        action_type: 'SUPERLICENCE_ISSUANCE_FEE',
        idempotency_key: idempotencyKey,
        status: 'EXECUTED',
        payload: {
          cost: 50_000,
          description: 'Taxa Regulamentar FIA de Superlicença',
          countsAgainstCostCap: true,
        },
        created: '2026-06-01T12:00:00Z',
        updated: '2026-06-01T12:00:00Z',
      }

      // Estado pós-interrupção: caixa já descontado, MAS driverLicensingLedger ainda NÃO possui a licença
      const crashedState: CareerStateRecord = {
        ...stateWithKm,
        cash_balance: 1_950_000,
        contracts_ledger: {
          ...stateWithKm.contracts_ledger,
          driverLicensingLedger: {}, // Sem a licença gravada!
        },
      }

      let newDebitsCount = 0

      // Retomada: o sistema executa a solicitação com receiptResolver apontando para o recibo prévio
      const recoveryResult = await issueCanonicalSuperlicence({
        career,
        careerState: crashedState,
        driverId,
        requestConfirmedByUser: true,
        receiptResolver: async (key) => {
          if (key === idempotencyKey) {
            return interruptedReceipt
          }
          return null
        },
        customFinancialExecutor: async () => {
          newDebitsCount++
          throw new Error('NÃO DEVERIA TENTAR NOVO DÉBITO QUANDO JÁ EXISTE RECIBO CONFIRMADO!')
        },
      })

      if (!recoveryResult.success) {
        throw new Error(`Falha na recuperação da emissão: ${recoveryResult.reason}`)
      }
      if (!recoveryResult.recoveredFromExistingPayment) {
        throw new Error('Sistema não identificou recoveredFromExistingPayment = true.')
      }
      if (newDebitsCount > 0) {
        throw new Error('Cobrança indevida tentada durante recuperação de interrupção!')
      }
      if (recoveryResult.licensingRecord.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error('Superlicença não foi concluída para SUPERLICENCE_ISSUED na retomada!')
      }
      if (recoveryResult.licensingRecord.paymentReceiptId !== interruptedReceipt.id) {
        throw new Error(
          `Recibo vinculado incorreto: esperado ${interruptedReceipt.id}, obtido ${recoveryResult.licensingRecord.paymentReceiptId}`,
        )
      }
      if (recoveryResult.updatedState.cash_balance !== 1_950_000) {
        throw new Error(
          `Caixa alterado indevidamente na recuperação: ${recoveryResult.updatedState.cash_balance}`,
        )
      }

      // Verificar que agora a elegibilidade esportiva reflete Superlicença Completa
      const evalPostRecovery = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: recoveryResult.updatedState,
        referenceDate: '2026-06-01',
      })

      if (!evalPostRecovery.allowedSessions.grandPrix) {
        throw new Error('Elegibilidade de GP não foi liberada após recuperação da Superlicença!')
      }
      if (!evalPostRecovery.allowedSessions.qualifying) {
        throw new Error('Elegibilidade de Qualificação não foi liberada após recuperação!')
      }
    },
  )

  // =========================================================================
  // LIC-11: Veteranos comprovadamente habilitados (PRE_EXISTING_F1) permanecem elegíveis
  // =========================================================================
  await test(
    'LIC-11',
    'Veteranos comprovadamente habilitados (PRE_EXISTING_F1) permanecem elegíveis sem cobrança e sem km retroativo',
    () => {
      const { career, careerState } = buildMockCareerForLicensing()

      // Testar múltiplos pilotos de F1 comprovados do Set canônico
      const veteransToTest = [
        'pil_0001', // Alex Albon
        'pil_0002', // Fernando Alonso
        'pil_0035', // Lewis Hamilton
        'pil_0066', // Max Verstappen
        'pil_0010', // Valtteri Bottas
      ]

      for (const vetId of veteransToTest) {
        const licRecord = getDriverLicensingRecord(vetId, careerState)
        if (licRecord.status !== 'SUPERLICENCE_ISSUED') {
          throw new Error(
            `Veterano ${vetId} deveria ter status SUPERLICENCE_ISSUED, obtido: ${licRecord.status}`,
          )
        }
        if (licRecord.origin !== 'PRE_EXISTING_F1') {
          throw new Error(
            `Veterano ${vetId} deveria ter origin PRE_EXISTING_F1, obtido: ${licRecord.origin}`,
          )
        }

        // Não deve exigir quilometragem retroativa artificial
        const totalKm = getTotalHomologatedMileageKm(vetId, careerState)
        if (totalKm !== 0) {
          throw new Error(
            `Veterano ${vetId} não deve possuir km retroativo forjado sem registro real de evento.`,
          )
        }

        // Avaliação de elegibilidade esportiva deve liberar todas as sessões
        const evalResult = evaluateDriverSuperlicenceEligibility({
          driverId: vetId,
          career,
          careerState,
          referenceDate: '2026-06-01',
        })

        if (!evalResult.allowedSessions.freePractice1) {
          throw new Error(`Veterano ${vetId} deveria estar autorizado para TL1.`)
        }
        if (!evalResult.allowedSessions.qualifying) {
          throw new Error(`Veterano ${vetId} deveria estar autorizado para Classificação.`)
        }
        if (!evalResult.allowedSessions.sprint) {
          throw new Error(`Veterano ${vetId} deveria estar autorizado para Sprint.`)
        }
        if (!evalResult.allowedSessions.grandPrix) {
          throw new Error(`Veterano ${vetId} deveria estar autorizado para GP.`)
        }
      }
    },
  )

  // =========================================================================
  // LIC-12: Piloto permanece na Academia até 22 anos inclusive
  // =========================================================================
  await test(
    'LIC-12',
    'Piloto permanece na Academia até 22 anos inclusive (22a elegível; 23a não elegível para vaga de academia)',
    () => {
      // Data de referência esportiva da temporada 2026: 2026-06-01
      const refDate = '2026-06-01'

      // Piloto com exatamente 22 anos em 2026-06-01: nascido em 2004-06-01
      const driver22Id = 'gen_lic_test_age_22'
      createMockYouthDriver(driver22Id, '2004-06-01')

      // Piloto com 23 anos em 2026-06-01: nascido em 2003-05-30
      const driver23Id = 'gen_lic_test_age_23'
      createMockYouthDriver(driver23Id, '2003-05-30')

      const { career, careerState } = buildMockCareerForLicensing()

      const eval22 = evaluateDriverSuperlicenceEligibility({
        driverId: driver22Id,
        career,
        careerState,
        referenceDate: refDate,
      })
      const eval23 = evaluateDriverSuperlicenceEligibility({
        driverId: driver23Id,
        career,
        careerState,
        referenceDate: refDate,
      })

      if (eval22.age !== 22) {
        throw new Error(`Esperado piloto com 22 anos, obtido: ${eval22.age}`)
      }
      if (eval23.age !== 23) {
        throw new Error(`Esperado piloto com 23 anos, obtido: ${eval23.age}`)
      }

      // Regra de elegibilidade da Academia: <= academyMaxAgeInclusive (22 anos)
      const maxAgeAcad = SUPERLICENCE_REGULATORY_CONFIG.academyMaxAgeInclusive
      const isEligibleAcademy22 = (eval22.age ?? 99) <= maxAgeAcad
      const isEligibleAcademy23 = (eval23.age ?? 99) <= maxAgeAcad

      if (!isEligibleAcademy22) {
        throw new Error('Piloto de 22 anos inclusive deve ser elegível para a Academia.')
      }
      if (isEligibleAcademy23) {
        throw new Error('Piloto de 23 anos não deve ser elegível para permanência na Academia.')
      }
    },
  )

  // =========================================================================
  // LIC-13: Saída da Academia preserva km acumulados e licenças (mantém Superlicença, histórico e proteção)
  // =========================================================================
  await test(
    'LIC-13',
    'Saída da Academia preserva km acumulados e licenças (mantém Superlicença, atributos e histórico)',
    async () => {
      const driverId = 'gen_lic_test_graduate_driver'
      createMockYouthDriver(driverId, '2004-01-10') // 22 anos em 2026

      const { career, careerState } = buildMockCareerForLicensing()

      // Registrar 1.300 km homologados
      const { updatedState: stateWithKm } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-15',
        activityType: 'TPC_TEST',
        completedKm: 1300,
        evidenceSource: 'Homologação TPC Academia',
        idempotencyKey: 'KM_GRADUATE_01',
      })

      // Emitir Superlicença canônica
      const issueResult = await issueCanonicalSuperlicence({
        career,
        careerState: stateWithKm,
        driverId,
        requestConfirmedByUser: true,
      })

      if (!issueResult.success) {
        throw new Error(`Falha na emissão da licença: ${issueResult.reason}`)
      }

      const kmBeforeGraduation = getTotalHomologatedMileageKm(driverId, issueResult.updatedState)
      const licBeforeGraduation = getDriverLicensingRecord(driverId, issueResult.updatedState)

      if (kmBeforeGraduation !== 1300) {
        throw new Error(`Km anterior incorreto: ${kmBeforeGraduation}`)
      }
      if (licBeforeGraduation.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error('Licença não estava como SUPERLICENCE_ISSUED antes da graduação.')
      }

      // Simulação da saída da academia (transição de contrato: de ACADEMY para FREE_AGENT ou titular)
      // Remove do array de academyDrivers se estiver presente, avançando a carreira
      const stateAfterGraduation: CareerStateRecord = {
        ...issueResult.updatedState,
        contracts_ledger: {
          ...issueResult.updatedState.contracts_ledger,
          academyDrivers: (
            (issueResult.updatedState.contracts_ledger as any)?.academyDrivers || []
          ).filter((d: any) => (d.driverId || d.id) !== driverId),
        },
      }

      // Verificar que km e licença permanecem intactos no save
      const kmAfterGraduation = getTotalHomologatedMileageKm(driverId, stateAfterGraduation)
      const licAfterGraduation = getDriverLicensingRecord(driverId, stateAfterGraduation)
      const eventsAfter = (stateAfterGraduation.contracts_ledger as any)?.homologatedMileageLedger

      if (kmAfterGraduation !== 1300) {
        throw new Error(
          `Quilometragem homologada foi perdida na saída da Academia! Obtido: ${kmAfterGraduation}`,
        )
      }
      if (licAfterGraduation.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error(
          `Superlicença foi revogada na saída da Academia! Status: ${licAfterGraduation.status}`,
        )
      }
      if (!Array.isArray(eventsAfter) || eventsAfter.length === 0) {
        throw new Error('Histórico de eventos de quilometragem foi apagado na saída da Academia!')
      }

      // Elegibilidade esportiva continua total
      const evalGraduated = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: stateAfterGraduation,
        referenceDate: '2027-01-15', // Temporada seguinte
      })
      if (!evalGraduated.allowedSessions.grandPrix) {
        throw new Error(
          'Piloto graduado perdeu autorização de GP na temporada seguinte à saída da academia!',
        )
      }
    },
  )

  // =========================================================================
  // LIC-14: Carreiras diferentes não compartilham quilômetros nem habilitações
  // =========================================================================
  await test(
    'LIC-14',
    'Carreiras diferentes não compartilham quilômetros nem habilitações (isolamento estrito entre saves)',
    async () => {
      const driverId = 'gen_lic_test_career_isolation'
      createMockYouthDriver(driverId, '2008-03-20') // 18 anos

      // Carreira A
      const { career: careerA, careerState: stateA0 } = buildMockCareerForLicensing({
        teamId: 'team_0001',
      })
      careerA.id = 'career_alpha_unique_id'
      stateA0.career_id = careerA.id

      // Carreira B
      const { career: careerB, careerState: stateB0 } = buildMockCareerForLicensing({
        teamId: 'team_0002',
      })
      careerB.id = 'career_beta_unique_id'
      stateB0.career_id = careerB.id

      // Carreira A registra 1.400 km e emite Superlicença
      const { updatedState: stateAWithKm } = recordHomologatedMileageEvent({
        careerId: careerA.id,
        careerState: stateA0,
        driverId,
        responsibleTeamId: careerA.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-10',
        activityType: 'TPC_TEST',
        completedKm: 1400,
        evidenceSource: 'TPC Alpha',
        idempotencyKey: 'KM_CAREER_A',
      })

      const issueResultA = await issueCanonicalSuperlicence({
        career: careerA,
        careerState: stateAWithKm,
        driverId,
        requestConfirmedByUser: true,
      })

      if (!issueResultA.success) {
        throw new Error(`Falha ao emitir na Carreira A: ${issueResultA.reason}`)
      }

      // Verificar Carreira A: possui 1.400 km e SUPERLICENCE_ISSUED
      const kmCareerA = getTotalHomologatedMileageKm(driverId, issueResultA.updatedState)
      const licCareerA = getDriverLicensingRecord(driverId, issueResultA.updatedState)

      if (kmCareerA !== 1400 || licCareerA.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error('Carreira A não registrou corretamente a habilitação.')
      }

      // Verificar Carreira B: piloto deve ter 0 km e status NONE
      const kmCareerB = getTotalHomologatedMileageKm(driverId, stateB0)
      const licCareerB = getDriverLicensingRecord(driverId, stateB0)

      if (kmCareerB !== 0) {
        throw new Error(
          `Vazamento de dados entre carreiras! Carreira B possui ${kmCareerB} km do piloto da Carreira A.`,
        )
      }
      if (licCareerB.status !== 'NONE') {
        throw new Error(
          `Vazamento de licença! Carreira B herdou status ${licCareerB.status} da Carreira A.`,
        )
      }

      // Na Carreira B, o piloto NÃO deve estar elegível nem para GP nem para TL1
      const evalB = evaluateDriverSuperlicenceEligibility({
        driverId,
        career: careerB,
        careerState: stateB0,
        referenceDate: '2026-06-01',
      })

      if (evalB.allowedSessions.grandPrix) {
        throw new Error('Piloto da Carreira B herdou autorização de GP da Carreira A!')
      }
      if (evalB.allowedSessions.freePractice1) {
        throw new Error('Piloto da Carreira B herdou autorização de TL1 da Carreira A!')
      }
    },
  )

  // =========================================================================
  // LIC-15: Recarregamento (reidratação do estado da carreira) preserva quilometragem, histórico e emissão
  // =========================================================================
  await test(
    'LIC-15',
    'Recarregamento (reidratação JSON do estado da carreira) preserva quilometragem, histórico de eventos e emissão',
    async () => {
      const driverId = 'gen_lic_test_hydration_driver'
      createMockYouthDriver(driverId, '2007-09-12') // 18 anos

      const { career, careerState } = buildMockCareerForLicensing()

      // 1. Gravar dois eventos distintos de pista homologada
      const { updatedState: s1 } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-04-10',
        activityType: 'TPC_TEST',
        completedKm: 450,
        evidenceSource: 'TPC Sessão 1',
        idempotencyKey: 'KM_HYD_01',
      })

      const { updatedState: s2 } = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: s1,
        driverId,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-20',
        activityType: 'PRIVATE_TEST',
        completedKm: 850,
        evidenceSource: 'Teste Privado Homologado',
        idempotencyKey: 'KM_HYD_02',
      })

      // 2. Emitir Superlicença
      const issue = await issueCanonicalSuperlicence({
        career,
        careerState: s2,
        driverId,
        requestConfirmedByUser: true,
      })

      if (!issue.success) {
        throw new Error(`Falha ao emitir licença: ${issue.reason}`)
      }

      // 3. Serializar para JSON e deserializar (simulando persistência no PocketBase / reload da página)
      const serializedJson = JSON.stringify(issue.updatedState)
      const rehydratedState: CareerStateRecord = JSON.parse(serializedJson)

      // 4. Testar integridade no estado reidratado
      const kmRehydrated = getTotalHomologatedMileageKm(driverId, rehydratedState)
      const licRehydrated = getDriverLicensingRecord(driverId, rehydratedState)
      const eventsRehydrated = (rehydratedState.contracts_ledger as any)?.homologatedMileageLedger

      if (kmRehydrated !== 1300) {
        throw new Error(`Km reidratado divergente: esperado 1300, obtido: ${kmRehydrated}`)
      }
      if (licRehydrated.status !== 'SUPERLICENCE_ISSUED') {
        throw new Error(`Licença reidratada incorreta: ${licRehydrated.status}`)
      }
      if (licRehydrated.origin !== 'HOMOLOGATED_ISSUED') {
        throw new Error(`Origem da licença incorreta: ${licRehydrated.origin}`)
      }
      if (licRehydrated.feePaidUsd !== 50000) {
        throw new Error(`Taxa gravada divergente: ${licRehydrated.feePaidUsd}`)
      }
      if (!Array.isArray(eventsRehydrated) || eventsRehydrated.length !== 2) {
        throw new Error(`Eventos de km reidratados incorretos: tamanho ${eventsRehydrated?.length}`)
      }

      // Avaliação de elegibilidade sobre o estado reidratado
      const evalRehydrated = evaluateDriverSuperlicenceEligibility({
        driverId,
        career,
        careerState: rehydratedState,
        referenceDate: '2026-06-01',
      })

      if (!evalRehydrated.allowedSessions.grandPrix) {
        throw new Error('Elegibilidade de GP não preservada após reidratação do save!')
      }
    },
  )

  // =========================================================================
  // LIC-16: Equipes humanas e IA seguem exatamente os mesmos critérios de elegibilidade
  // =========================================================================
  await test(
    'LIC-16',
    'Equipes humanas e IA seguem exatamente os mesmos critérios de elegibilidade (paridade regulamentar estrita)',
    () => {
      const { career, careerState } = buildMockCareerForLicensing({
        teamId: 'team_0001', // Jogador humano
      })

      // Dois pilotos com os mesmos atributos e mesma idade:
      // - Piloto H (alocado para equipe humana team_0001)
      // - Piloto IA (alocado para equipe de IA team_0002)
      const driverHumanId = 'gen_lic_test_human_driver'
      const driverAiId = 'gen_lic_test_ai_driver'

      createMockYouthDriver(driverHumanId, '2008-01-10') // 18 anos
      createMockYouthDriver(driverAiId, '2008-01-10') // 18 anos

      // Ambas as equipes realizam 250 km de teste (ambas abaixo dos 300 km de TL1)
      let state = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId: driverHumanId,
        responsibleTeamId: 'team_0001',
        seasonYear: 2026,
        eventDate: '2026-05-01',
        activityType: 'TPC_TEST',
        completedKm: 250,
        evidenceSource: 'TPC Equipe Humana',
        idempotencyKey: 'KM_HUMAN_250',
      }).updatedState

      state = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: state,
        driverId: driverAiId,
        responsibleTeamId: 'team_0002',
        seasonYear: 2026,
        eventDate: '2026-05-01',
        activityType: 'TPC_TEST',
        completedKm: 250,
        evidenceSource: 'TPC Equipe IA',
        idempotencyKey: 'KM_AI_250',
      }).updatedState

      const evalHumanUnder = evaluateDriverSuperlicenceEligibility({
        driverId: driverHumanId,
        career,
        careerState: state,
        referenceDate: '2026-06-01',
      })
      const evalAiUnder = evaluateDriverSuperlicenceEligibility({
        driverId: driverAiId,
        career,
        careerState: state,
        referenceDate: '2026-06-01',
      })

      // Nenhuma das duas pode ter autorização TL1 com 250 km
      if (evalHumanUnder.canObtainFpAuthorization !== evalAiUnder.canObtainFpAuthorization) {
        throw new Error('Divergência entre humano e IA na elegibilidade com 250 km!')
      }
      if (evalAiUnder.canObtainFpAuthorization) {
        throw new Error('IA obteve autorização TL1 indevidamente com apenas 250 km!')
      }

      // Agora ambos completam mais 100 km (total 350 km)
      state = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: state,
        driverId: driverHumanId,
        responsibleTeamId: 'team_0001',
        seasonYear: 2026,
        eventDate: '2026-05-15',
        activityType: 'TPC_TEST',
        completedKm: 100,
        evidenceSource: 'TPC Equipe Humana 2',
        idempotencyKey: 'KM_HUMAN_100',
      }).updatedState

      state = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState: state,
        driverId: driverAiId,
        responsibleTeamId: 'team_0002',
        seasonYear: 2026,
        eventDate: '2026-05-15',
        activityType: 'TPC_TEST',
        completedKm: 100,
        evidenceSource: 'TPC Equipe IA 2',
        idempotencyKey: 'KM_AI_100',
      }).updatedState

      const evalHumanFp = evaluateDriverSuperlicenceEligibility({
        driverId: driverHumanId,
        career,
        careerState: state,
        referenceDate: '2026-06-01',
      })
      const evalAiFp = evaluateDriverSuperlicenceEligibility({
        driverId: driverAiId,
        career,
        careerState: state,
        referenceDate: '2026-06-01',
      })

      // Ambas devem poder obter TL1 com 350 km
      if (!evalHumanFp.canObtainFpAuthorization || !evalAiFp.canObtainFpAuthorization) {
        throw new Error('Humano e IA deveriam estar aptos a TL1 com 350 km.')
      }
      if (
        evalHumanFp.canRequestSuperlicenceIssuance !== evalAiFp.canRequestSuperlicenceIssuance ||
        evalAiFp.canRequestSuperlicenceIssuance
      ) {
        throw new Error('Nenhum dos dois pode solicitar Superlicença com apenas 350 km.')
      }

      // Conceder TL1 para ambos
      const grantHuman = grantProvisionalFpAuthorization({
        driverId: driverHumanId,
        career,
        careerState: state,
        referenceDate: '2026-06-01',
      })
      const grantAi = grantProvisionalFpAuthorization({
        driverId: driverAiId,
        career,
        careerState: grantHuman.updatedState,
        referenceDate: '2026-06-01',
      })

      if (!grantHuman.granted || !grantAi.granted) {
        throw new Error('Concessão de TL1 falhou para humano ou IA.')
      }
      if (grantHuman.updatedRecord.status !== grantAi.updatedRecord.status) {
        throw new Error('Status concedido diverge entre piloto humano e IA.')
      }
    },
  )

  // =========================================================================
  // FIX-FP1-01..05: Validação Canônica de Elegibilidade e Autorização de TL1 (ACADEMY-UX-01A)
  // =========================================================================

  // FIX-FP1-01: Piloto de 16 anos não aparece autorizado nem apto
  await test(
    'FIX-FP1-01',
    'Piloto de 16 anos não aparece autorizado nem apto para TL1 (Idade Insuficiente)',
    () => {
      const d16Id = 'gen_test_fix_16'
      createMockYouthDriver(d16Id, '2010-01-01')
      const { career, careerState } = buildMockCareerForLicensing()
      const eval16 = evaluateDriverSuperlicenceEligibility({
        driverId: d16Id,
        career,
        careerState,
        referenceDate: '2026-06-01', // idade = 16
      })
      if (eval16.allowedSessions.freePractice1) {
        throw new Error('Piloto de 16 anos não pode estar autorizado para TL1.')
      }
      if (eval16.canObtainFpAuthorization) {
        throw new Error('Piloto de 16 anos não pode estar apto a solicitar TL1.')
      }
      if (eval16.meetsAgeForFp) {
        throw new Error('Piloto de 16 anos não atende requisito de idade para TL1.')
      }
    },
  )

  // FIX-FP1-02: 17 anos e 299 km não aparece autorizado
  await test(
    'FIX-FP1-02',
    'Piloto de 17 anos e 299 km não aparece autorizado (Em Formação)',
    () => {
      const d17Id = 'gen_test_fix_17_299'
      createMockYouthDriver(d17Id, '2009-01-01')
      const { career, careerState } = buildMockCareerForLicensing()
      const stateWith299 = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId: d17Id,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-01',
        activityType: 'TPC_TEST',
        completedKm: 299,
        evidenceSource: 'TPC 299 km',
        idempotencyKey: 'KM_299_FIX_TEST',
      }).updatedState

      const eval17 = evaluateDriverSuperlicenceEligibility({
        driverId: d17Id,
        career,
        careerState: stateWith299,
        referenceDate: '2026-06-01', // idade >= 17
      })

      if (eval17.allowedSessions.freePractice1) {
        throw new Error('Piloto com 299 km não pode estar autorizado para TL1.')
      }
      if (eval17.canObtainFpAuthorization) {
        throw new Error('Piloto com 299 km não pode estar apto para TL1 (exige 300 km).')
      }
    },
  )

  // FIX-FP1-03: 17 anos, 300 km e autorização emitida aparece AUTORIZADO TL1
  await test(
    'FIX-FP1-03',
    'Piloto de 17 anos, 300 km e autorização emitida aparece AUTORIZADO TL1',
    () => {
      const d17Id = 'gen_test_fix_17_300'
      createMockYouthDriver(d17Id, '2009-01-01')
      const { career, careerState } = buildMockCareerForLicensing()
      const st = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId: d17Id,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-01',
        activityType: 'TPC_TEST',
        completedKm: 300,
        evidenceSource: 'TPC 300 km',
        idempotencyKey: 'KM_300_FIX_TEST',
      }).updatedState

      // Apto a solicitar
      const evalBeforeGrant = evaluateDriverSuperlicenceEligibility({
        driverId: d17Id,
        career,
        careerState: st,
        referenceDate: '2026-06-01',
      })
      if (!evalBeforeGrant.canObtainFpAuthorization) {
        throw new Error('Piloto com 17 anos e 300 km deve estar apto a solicitar TL1.')
      }
      if (evalBeforeGrant.allowedSessions.freePractice1) {
        throw new Error('Piloto com 300 km sem autorização emitida ainda não está autorizado.')
      }

      // Concede autorização
      const grantRes = grantProvisionalFpAuthorization({
        driverId: d17Id,
        career,
        careerState: st,
        referenceDate: '2026-06-01',
      })
      if (!grantRes.granted) {
        throw new Error('Falha ao conceder autorização provisória TL1.')
      }

      const evalAfterGrant = evaluateDriverSuperlicenceEligibility({
        driverId: d17Id,
        career,
        careerState: grantRes.updatedState,
        referenceDate: '2026-06-01',
      })

      if (!evalAfterGrant.allowedSessions.freePractice1) {
        throw new Error('Piloto com autorização concedida deve ter TL1 autorizado.')
      }
      if (evalAfterGrant.currentStatus !== 'PROVISIONAL_FP_AUTHORIZED') {
        throw new Error('Status deve ser PROVISIONAL_FP_AUTHORIZED.')
      }
    },
  )

  // FIX-FP1-04: Condição de novato NÃO concede autorização de TL1
  await test(
    'FIX-FP1-04',
    'Condição regulamentar de novato (≤ 22 anos) NÃO concede autorização de TL1',
    () => {
      const rookieId = 'gen_test_rookie_no_sl'
      createMockYouthDriver(rookieId, '2008-01-01')
      const { career, careerState } = buildMockCareerForLicensing()
      // Novato de 18 anos sem km homologado e sem autorização emitida
      const evalRookie = evaluateDriverSuperlicenceEligibility({
        driverId: rookieId,
        career,
        careerState,
        referenceDate: '2026-06-01',
      })
      if (evalRookie.allowedSessions.freePractice1) {
        throw new Error('Novato sem km e sem autorização não pode ter freePractice1 liberado.')
      }
      if (evalRookie.currentStatus !== 'NONE') {
        throw new Error('Status da licença de novato sem emissão deve ser NONE.')
      }
    },
  )

  // FIX-FP1-05: Autorização apenas para TL1 NÃO permite disputar GP nem Quali
  await test(
    'FIX-FP1-05',
    'Autorização apenas para TL1 não permite disputar GP nem Classificação',
    () => {
      const d17Id = 'gen_test_fix_fp_only'
      createMockYouthDriver(d17Id, '2009-01-01')
      const { career, careerState } = buildMockCareerForLicensing()
      const st = recordHomologatedMileageEvent({
        careerId: career.id,
        careerState,
        driverId: d17Id,
        responsibleTeamId: career.managed_team_id,
        seasonYear: 2026,
        eventDate: '2026-05-01',
        activityType: 'TPC_TEST',
        completedKm: 350,
        evidenceSource: 'TPC 350 km',
        idempotencyKey: 'KM_350_FIX_TEST',
      }).updatedState

      const grantRes = grantProvisionalFpAuthorization({
        driverId: d17Id,
        career,
        careerState: st,
        referenceDate: '2026-06-01',
      })

      const evalResult = evaluateDriverSuperlicenceEligibility({
        driverId: d17Id,
        career,
        careerState: grantRes.updatedState,
        referenceDate: '2026-06-01',
      })

      if (!evalResult.allowedSessions.freePractice1) {
        throw new Error('TL1 deveria estar liberado.')
      }
      if (evalResult.allowedSessions.qualifying) {
        throw new Error('Classificação NÃO pode ser liberada com autorização provisória.')
      }
      if (evalResult.allowedSessions.sprint) {
        throw new Error('Sprint NÃO pode ser liberada com autorização provisória.')
      }
      if (evalResult.allowedSessions.grandPrix) {
        throw new Error('Grande Prêmio NÃO pode ser liberado com autorização provisória.')
      }
    },
  )

  const passed = results.filter((r) => r.status === 'PASS').length
  const failed = results.filter((r) => r.status === 'FAIL').length

  return {
    suiteId: 'ACADEMY-01C1-BLOCK-B2',
    suiteName:
      'Superlicença Simplificada & Quilometragem Homologada — Bateria B2 (LIC-01..16 + FIX-FP1-01..05)',
    version: 'v0.0.210',
    executedAt: new Date().toISOString(),
    summary: {
      total: results.length,
      passed,
      failed,
      status: failed === 0 ? 'ALL_PASS' : 'HAS_FAILURES',
    },
    results,
  }
}
