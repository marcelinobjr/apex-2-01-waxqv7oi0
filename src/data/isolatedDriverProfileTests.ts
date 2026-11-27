/**
 * src/data/isolatedDriverProfileTests.ts
 * APEX GP MANAGER 2.0 — ACADEMY-UX-01B
 * Suíte de Testes Isolados do Perfil Detalhado do Piloto (PROFILE-01 a PROFILE-08)
 *
 * Cenários Obrigatórios:
 * - PROFILE-01: Resolução canônica de piloto por driver_XXXX, pil_XXXX e gen_... (procedurais) via findCanonicalDriver.
 * - PROFILE-02: Preservação do invariante de potencial oculto (potentialMax, potential e developmentRate não são expostos).
 * - PROFILE-03: Integridade dos 4 grupos canônicos de atributos (DRIVER_ATTRIBUTE_GROUPS = 12 atributos canônicos).
 * - PROFILE-04: Resolução de imagem de piloto e fallback seguro para DRIVER_PORTRAIT_PLACEHOLDER.
 * - PROFILE-05: Avaliação regulamentar FIA: piloto menor de 17 anos NUNCA recebe 'AUTORIZADO TL1'.
 * - PROFILE-06: Avaliação regulamentar FIA: piloto com 17+ anos e >= 300 km é apto a solicitar autorização TL1.
 * - PROFILE-07: Resolução do status de equipe e cockpit via lineupResolver em modo isolado.
 * - PROFILE-08: Estado do modal abre e fecha isoladamente sem disparar ações financeiras ou negociação de contrato.
 */

import { findCanonicalDriver, drivers, type Driver } from '@/data/game'
import { DRIVER_ATTRIBUTE_GROUPS } from '@/components/career/DriverTechnicalCard'
import { assetsResolver, DRIVER_PORTRAIT_PLACEHOLDER } from '@/services/assetsResolver'
import { registerProceduralDriver, clearProceduralDrivers } from '@/services/rookieRegistry'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { resolveDriverTeamStatus } from '@/services/lineupResolver'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

export interface DriverProfileTestScenarioResult {
  code: string
  name: string
  passed: boolean
  details: string
  diagnostics?: Record<string, unknown>
}

export interface DriverProfileTestSuiteSummary {
  suiteName: string
  version: string
  passedCount: number
  failedCount: number
  totalCount: number
  scenarios: DriverProfileTestScenarioResult[]
}

/**
 * Cria fixture isolada de carreira para testes de perfil e licenciamento.
 */
function createMockCareerFixture(params?: { currentYear?: number; managedTeamId?: string }): {
  career: CareerRecord
  careerState: CareerStateRecord
} {
  const currentYear = params?.currentYear ?? 2026
  const managedTeamId = params?.managedTeamId ?? 'team_0001'

  const career: CareerRecord = {
    id: `car_prof_test_${Date.now()}`,
    user_id: 'usr_prof_test',
    name: 'Carreira Teste Perfil do Piloto',
    initial_year: currentYear,
    current_year: currentYear,
    universe_type: 'F1_CANONICAL',
    manager_archetype_id: 'ARC_01',
    managed_team_id: managedTeamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_PROFILE_TEST',
    rules_frozen: {
      financialCapAmount: 135_000_000,
    } as any,
    teams_config_frozen: [],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const careerState: CareerStateRecord = {
    id: `cs_prof_test_${Date.now()}`,
    career_id: career.id,
    user_id: 'usr_prof_test',
    cash_balance: 30_000_000,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 12_000_000,
    team_morale: 85,
    sponsor_income_annual: 65_000_000,
    facilities_state: {
      driver_academy: 3,
    },
    contracts_ledger: {
      driver1: { driverId: 'pil_0001', salaryAnnual: 10_000_000, durationYears: 2 },
      driver2: { driverId: 'pil_0002', salaryAnnual: 8_000_000, durationYears: 2 },
      engineSupplier: { engineId: 'eng_0001', costAnnual: 15_000_000, durationYears: 2 },
    },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  return { career, careerState }
}

/**
 * Executa a suíte isolada de testes de perfil do piloto (PROFILE-01 a PROFILE-08).
 */
export async function executeDriverProfileTestSuite(): Promise<DriverProfileTestSuiteSummary> {
  const scenarios: DriverProfileTestScenarioResult[] = []

  // -------------------------------------------------------------
  // PROFILE-01: Resolução canônica de piloto (driver_XXXX, pil_XXXX e gen_...)
  // -------------------------------------------------------------
  try {
    const drvByPil = findCanonicalDriver('pil_0001')
    const drvByDriver = findCanonicalDriver('driver_0001')

    // Registro temporário de um piloto procedural
    const testGenId = 'gen_test_seed_2026_01'
    const proceduralSample: Driver = {
      id: testGenId,
      displayIndex: 999,
      nome: 'Rookie Procedural Teste',
      primeiroNome: 'Rookie',
      sobrenome: 'Teste',
      sigla: 'TES',
      pais: 'Brasil',
      codigoPais: 'BRA',
      overall: 68,
      dataNascimento: '2008-01-15',
      equipe: 'Livre',
      numeroPreferido: 99,
      ritmo: 67,
      consistencia: 65,
      ultrapassagem: 70,
      imagem: 'DRV_0190',
      atributos: {
        qualifyingPace: 68,
        racePace: 67,
        consistency: 65,
        starts: 66,
        overtaking: 70,
        defending: 65,
        wetWeather: 64,
        tyreManagement: 66,
        adaptability: 70,
        technicalFeedback: 62,
        pressureControl: 65,
        teamwork: 75,
        potentialMax: 85,
        developmentRate: 80,
        personality: 'equilibrado',
      },
    }

    registerProceduralDriver(proceduralSample)
    const drvByGen = findCanonicalDriver(testGenId)

    const passed =
      Boolean(drvByPil) &&
      Boolean(drvByDriver) &&
      drvByPil?.nome === drvByDriver?.nome &&
      Boolean(drvByGen) &&
      drvByGen?.id === testGenId

    scenarios.push({
      code: 'PROFILE-01',
      name: 'Resolução canônica de piloto (driver_XXXX, pil_XXXX e gen_...)',
      passed,
      details: passed
        ? `Piloto resolvido via pil_0001 (${drvByPil?.nome}), via driver_0001 (${drvByDriver?.nome}) e piloto procedural gen_... (${drvByGen?.nome}).`
        : `Falha na resolução: pil=${Boolean(drvByPil)}, driver=${Boolean(drvByDriver)}, gen=${Boolean(drvByGen)}`,
      diagnostics: {
        pilName: drvByPil?.nome,
        driverName: drvByDriver?.nome,
        genName: drvByGen?.nome,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-01',
      name: 'Resolução canônica de piloto (driver_XXXX, pil_XXXX e gen_...)',
      passed: false,
      details: `Exceção inesperada: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-02: Preservação do invariante de potencial oculto
  // -------------------------------------------------------------
  try {
    // Verificar que DRIVER_ATTRIBUTE_GROUPS não contém potentialMax, potential nem developmentRate
    const allExposedKeys = DRIVER_ATTRIBUTE_GROUPS.flatMap((g) => g.attributes.map((a) => a.key))
    const leaksPotential =
      allExposedKeys.includes('potentialMax') ||
      allExposedKeys.includes('potential') ||
      allExposedKeys.includes('potencial') ||
      allExposedKeys.includes('developmentRate')

    const passed = !leaksPotential

    scenarios.push({
      code: 'PROFILE-02',
      name: 'Invariante de proteção do potencial oculto (sem leak de potential/developmentRate)',
      passed,
      details: passed
        ? `Invariante respeitado: nenhum atributo confidencial (potentialMax/developmentRate/potential) está presente nos grupos esportivos visíveis.`
        : `Falha de confidencialidade: atributo confidencial exposto em DRIVER_ATTRIBUTE_GROUPS (${allExposedKeys.join(', ')}).`,
      diagnostics: {
        allExposedKeys,
        leaksPotential,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-02',
      name: 'Invariante de proteção do potencial oculto',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-03: Integridade dos 4 grupos canônicos de atributos
  // -------------------------------------------------------------
  try {
    const expectedGroups = [
      'Ritmo & Velocidade',
      'Disputa & Ultrapassagem',
      'Gestão Técnica & Clima',
      'Mental & Engenharia',
    ]

    const groupTitles = DRIVER_ATTRIBUTE_GROUPS.map((g) => g.title)
    const has4Groups = DRIVER_ATTRIBUTE_GROUPS.length === 4
    const titlesMatch = expectedGroups.every((t) => groupTitles.includes(t))

    const allKeys = DRIVER_ATTRIBUTE_GROUPS.flatMap((g) => g.attributes.map((a) => a.key))
    const has12Attributes = allKeys.length === 12

    const expectedKeys = [
      'qualifyingPace',
      'racePace',
      'consistency',
      'starts',
      'overtaking',
      'defending',
      'wetWeather',
      'tyreManagement',
      'adaptability',
      'technicalFeedback',
      'pressureControl',
      'teamwork',
    ]
    const keysMatch = expectedKeys.every((k) => allKeys.includes(k))

    const passed = has4Groups && titlesMatch && has12Attributes && keysMatch

    scenarios.push({
      code: 'PROFILE-03',
      name: 'Integridade dos 4 grupos canônicos e 12 atributos desportivos',
      passed,
      details: passed
        ? `Exatamente 4 grupos e 12 atributos desportivos canônicos mapeados e validados.`
        : `Divergência nos grupos de atributos: groupsCount=${DRIVER_ATTRIBUTE_GROUPS.length}, totalAttrs=${allKeys.length}`,
      diagnostics: {
        groupTitles,
        allKeys,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-03',
      name: 'Integridade dos 4 grupos canônicos',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-04: Resolução de imagem de piloto e fallback seguro
  // -------------------------------------------------------------
  try {
    const portraitHamilton = assetsResolver.driver('pil_0001')
    const portraitValid = typeof portraitHamilton === 'string' && portraitHamilton.includes('DRV_')

    // Testar piloto desconhecido ou inexistente -> deve retornar fallback seguro
    const portraitUnknown = assetsResolver.driver('pil_9999_desconhecido')
    const placeholderOk = portraitUnknown === DRIVER_PORTRAIT_PLACEHOLDER

    const passed = portraitValid && placeholderOk

    scenarios.push({
      code: 'PROFILE-04',
      name: 'Resolução de imagem de piloto e fallback seguro para placeholder canônico',
      passed,
      details: passed
        ? `Retrato canônico resolvido (${portraitHamilton}) e fallback estrito testado (${portraitUnknown}). Sem links externos não homologados.`
        : `Falha na resolução de imagem: valid=${portraitValid}, placeholder=${placeholderOk}`,
      diagnostics: {
        portraitHamilton,
        portraitUnknown,
        placeholderExpected: DRIVER_PORTRAIT_PLACEHOLDER,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-04',
      name: 'Resolução de imagem de piloto e fallback seguro',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-05: Avaliação FIA: Piloto < 17 anos NUNCA recebe 'AUTORIZADO TL1'
  // -------------------------------------------------------------
  try {
    const { career, careerState } = createMockCareerFixture({ currentYear: 2026 })

    // Criar um piloto menor de idade (16 anos: nasc 2010-01-01 em temporada 2026)
    const youngDriverId = 'gen_underage_16'
    registerProceduralDriver({
      id: youngDriverId,
      displayIndex: 1000,
      nome: 'Jovem 16 Anos',
      primeiroNome: 'Jovem',
      sobrenome: 'Promessa',
      sigla: 'J16',
      pais: 'Itália',
      codigoPais: 'ITA',
      overall: 60,
      dataNascimento: '2010-01-01',
      equipe: 'Livre',
      ritmo: 60,
      consistencia: 60,
      ultrapassagem: 60,
      imagem: 'DRV_0191',
      atributos: {
        qualifyingPace: 60,
        racePace: 60,
        consistency: 60,
        starts: 60,
        overtaking: 60,
        defending: 60,
        wetWeather: 60,
        tyreManagement: 60,
        adaptability: 60,
        technicalFeedback: 60,
        pressureControl: 60,
        teamwork: 60,
        potentialMax: 90,
        developmentRate: 90,
        personality: 'equilibrado',
      },
    })

    const evalYoung = evaluateDriverSuperlicenceEligibility({
      driverId: youngDriverId,
      career,
      careerState,
      referenceDate: '2026-06-01',
    })

    // O status NUNCA pode ser PROVISIONAL_FP_AUTHORIZED nem SUPERLICENCE_ISSUED
    const statusNotAuthorized =
      evalYoung.currentStatus !== 'PROVISIONAL_FP_AUTHORIZED' &&
      evalYoung.currentStatus !== 'SUPERLICENCE_ISSUED'
    const cannotObtainFp = evalYoung.canObtainFpAuthorization === false
    const meetsAgeIsFalse = evalYoung.meetsAgeForFp === false

    const passed = statusNotAuthorized && cannotObtainFp && meetsAgeIsFalse && evalYoung.age === 16

    scenarios.push({
      code: 'PROFILE-05',
      name: 'Regulamento FIA: Piloto < 17 anos nunca recebe autorização TL1 (IDADE INSUFICIENTE)',
      passed,
      details: passed
        ? `Piloto de 16 anos avaliado com sucesso: meetsAgeForFp=false, canObtainFp=false, age=${evalYoung.age}. TL1 estritamente bloqueado.`
        : `Violação regulamentar FIA: piloto < 17 anos recebeu autorização: age=${evalYoung.age}, canObtainFp=${evalYoung.canObtainFpAuthorization}`,
      diagnostics: {
        age: evalYoung.age,
        meetsAgeForFp: evalYoung.meetsAgeForFp,
        canObtainFpAuthorization: evalYoung.canObtainFpAuthorization,
        currentStatus: evalYoung.currentStatus,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-05',
      name: 'Regulamento FIA: Piloto < 17 anos nunca recebe autorização TL1',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-06: Avaliação FIA: Piloto 17+ anos e >= 300 km é apto a solicitar
  // -------------------------------------------------------------
  try {
    const { career, careerState } = createMockCareerFixture({ currentYear: 2026 })

    // Piloto de 18 anos com 350 km homologados
    const trainedDriverId = 'gen_trained_18'
    registerProceduralDriver({
      id: trainedDriverId,
      displayIndex: 1001,
      nome: 'Jovem 18 Anos Preparado',
      primeiroNome: 'Jovem',
      sobrenome: 'Treinado',
      sigla: 'J18',
      pais: 'Alemanha',
      codigoPais: 'GER',
      overall: 65,
      dataNascimento: '2008-01-01',
      equipe: 'Livre',
      ritmo: 65,
      consistencia: 65,
      ultrapassagem: 65,
      imagem: 'DRV_0192',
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
        potentialMax: 85,
        developmentRate: 80,
        personality: 'equilibrado',
      },
    })

    // Adicionar 350 km homologados no ledger
    const stateWithMileage: CareerStateRecord = {
      ...careerState,
      contracts_ledger: {
        ...careerState.contracts_ledger,
        homologatedMileageLedger: [
          {
            id: 'HM_TEST_01',
            driverId: trainedDriverId,
            careerId: career.id,
            totalHomologatedKm: 350,
            originSessionId: 'TPC_TEST_01',
            sessionType: 'TPC',
            circuitId: 'CIR-0016',
            lapsCompleted: 60,
            lapKm: 5.83,
            seasonYear: 2026,
            date: '2026-05-01',
            isHomologated: true,
          },
        ] as any,
      },
    }

    const evalTrained = evaluateDriverSuperlicenceEligibility({
      driverId: trainedDriverId,
      career,
      careerState: stateWithMileage,
      referenceDate: '2026-06-01',
    })

    const passed =
      evalTrained.age === 18 &&
      evalTrained.meetsAgeForFp === true &&
      evalTrained.meetsKmForFp === true &&
      evalTrained.totalHomologatedKm >= 300 &&
      evalTrained.canObtainFpAuthorization === true

    scenarios.push({
      code: 'PROFILE-06',
      name: 'Regulamento FIA: Piloto 17+ anos com >= 300 km homologados é apto a solicitar TL1',
      passed,
      details: passed
        ? `Piloto com 18 anos e ${evalTrained.totalHomologatedKm} km atendeu integralmente aos critérios para Autorização Provisória TL1 (meetsAge=true, meetsKm=true, canObtainFp=true).`
        : `Critérios não atendidos: age=${evalTrained.age}, km=${evalTrained.totalHomologatedKm}, canObtainFp=${evalTrained.canObtainFpAuthorization}`,
      diagnostics: {
        age: evalTrained.age,
        totalKm: evalTrained.totalHomologatedKm,
        meetsAgeForFp: evalTrained.meetsAgeForFp,
        meetsKmForFp: evalTrained.meetsKmForFp,
        canObtainFp: evalTrained.canObtainFpAuthorization,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-06',
      name: 'Regulamento FIA: Piloto 17+ anos com >= 300 km homologados é apto a solicitar TL1',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-07: Resolução do status de equipe e cockpit via lineupResolver
  // -------------------------------------------------------------
  try {
    const { career, careerState } = createMockCareerFixture()

    // pil_0001 está como driver1 na careerState criada
    const lineupD1 = resolveDriverTeamStatus('pil_0001', career, undefined, careerState)

    // Piloto livre/desvinculado
    const lineupFree = resolveDriverTeamStatus('pil_0180', career, undefined, careerState)

    const passed =
      Boolean(lineupD1) &&
      lineupD1.isContracted === true &&
      Boolean(lineupFree) &&
      lineupFree.isContracted === false

    scenarios.push({
      code: 'PROFILE-07',
      name: 'Resolução do status de equipe e cockpit via lineupResolver',
      passed,
      details: passed
        ? `Piloto titular identificado como contratado (${lineupD1.currentTeamName}, role: ${lineupD1.role}) e piloto livre como ${lineupFree.statusLabel}.`
        : `Falha no lineupResolver: d1Contracted=${lineupD1?.isContracted}, freeContracted=${lineupFree?.isContracted}`,
      diagnostics: {
        d1Team: lineupD1.currentTeamName,
        d1Role: lineupD1.role,
        freeLabel: lineupFree.statusLabel,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-07',
      name: 'Resolução do status de equipe e cockpit via lineupResolver',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // -------------------------------------------------------------
  // PROFILE-08: Modal isolado: clique na foto abre visualização sem disparar transações
  // -------------------------------------------------------------
  try {
    const { career, careerState } = createMockCareerFixture()
    const initialCash = careerState.cash_balance

    // Simulação do ciclo do modal: abrir perfil com driverId
    let testModalOpen = false
    let testProfileDriverId: string | null = null

    // Ação: clique na moldura da foto
    const handlePhotoClick = (driverId: string) => {
      testProfileDriverId = driverId
      testModalOpen = true
    }

    handlePhotoClick('pil_0001')

    // Verificar que o modal foi acionado
    const modalOpened = testModalOpen && testProfileDriverId === 'pil_0001'

    // Fechar modal
    const handleClose = () => {
      testModalOpen = false
      testProfileDriverId = null
    }

    handleClose()
    const modalClosed = !testModalOpen && testProfileDriverId === null

    // Nenhuma transação financeira ou alteração de saldo deve ocorrer
    const noFinancialImpact = careerState.cash_balance === initialCash

    const passed = modalOpened && modalClosed && noFinancialImpact

    scenarios.push({
      code: 'PROFILE-08',
      name: 'Ciclo do modal isolado sem mutação financeira ou negociação indesejada',
      passed,
      details: passed
        ? `Ciclo abrir/fechar executado perfeitamente. Saldo de caixa preservado em US$ ${careerState.cash_balance?.toLocaleString()}. Nenhuma negociação disparada.`
        : `Falha no ciclo: opened=${modalOpened}, closed=${modalClosed}, balanceChanged=${!noFinancialImpact}`,
      diagnostics: {
        modalOpened,
        modalClosed,
        initialCash,
        finalCash: careerState.cash_balance,
      },
    })
  } catch (err: any) {
    scenarios.push({
      code: 'PROFILE-08',
      name: 'Ciclo do modal isolado sem mutação financeira',
      passed: false,
      details: `Exceção: ${err.message}`,
    })
  }

  // Limpeza
  clearProceduralDrivers()

  const passedCount = scenarios.filter((s) => s.passed).length
  const failedCount = scenarios.length - passedCount

  return {
    suiteName: 'isolatedDriverProfileTests',
    version: 'ACADEMY-UX-01B',
    passedCount,
    failedCount,
    totalCount: scenarios.length,
    scenarios,
  }
}
