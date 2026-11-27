/**
 * APEX GP MANAGER 2.0 — ACADEMY-CONTRACT-01
 * isolatedAcademyContractTests.ts
 *
 * Suíte Oficial e Rigorosa de Testes de Contratação para a Academia de Pilotos:
 * ACA-CONTRACT-01 a ACA-CONTRACT-12.
 *
 * CENÁRIOS OBRIGATÓRIOS:
 * - ACA-CONTRACT-01: piloto de 16 anos pode ser contratado para Academia.
 * - ACA-CONTRACT-02: piloto de 16 anos continua bloqueado para TL1.
 * - ACA-CONTRACT-03: piloto de 17 anos com menos de 300 km entra na Academia, mas TL1 continua bloqueado.
 * - ACA-CONTRACT-04: piloto de 17 anos com 300 km entra e mantém autorização TL1.
 * - ACA-CONTRACT-05: Academia cheia bloqueia contratação.
 * - ACA-CONTRACT-06: piloto de 23 anos é inelegível.
 * - ACA-CONTRACT-07: contratação repetida não cria vínculo duplicado.
 * - ACA-CONTRACT-08: piloto contratado aparece em Minha Academia e deixa de aparecer como disponível para a própria equipe.
 * - ACA-CONTRACT-09: potencial oculto permanece oculto.
 * - ACA-CONTRACT-10: contratação não concede km, TL1 ou Superlicença indevidamente.
 * - ACA-CONTRACT-11: carreiras/equipes diferentes permanecem isoladas.
 * - ACA-CONTRACT-12: recarregar a página / persistência preserva o vínculo persistido.
 */

import {
  academyContractService,
  checkAcademyEligibility,
  type AcademyContractRecord,
} from '@/services/academyContractService'
import { getMyAcademyDrivers, resolveAcademyCapabilities } from '@/services/academyService'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { findCanonicalDriver, drivers } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

export interface AcademyContractTestResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL' | 'BLOCKED'
  details: string
  executionTimeMs: number
}

function createMockCareer(id = 'car_test_01', teamId = 'team_0001', year = 2026): CareerRecord {
  return {
    id,
    user_id: 'usr_test_acad',
    name: 'Carreira Teste Academia',
    initial_year: year,
    current_year: year,
    universe_type: '22',
    manager_archetype_id: 'manager_strategist',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_TEST',
    rules_frozen: {} as any,
    teams_config_frozen: [],
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  }
}

function createMockCareerState(careerId = 'car_test_01', balance = 10_000_000): CareerStateRecord {
  return {
    id: `state_${careerId}`,
    career_id: careerId,
    user_id: 'usr_test_acad',
    cash_balance: balance,
    cost_cap_budget: 135_000_000,
    cost_cap_spent: 0,
    team_morale: 80,
    sponsor_income_annual: 20_000_000,
    facilities_state: {
      factory: 3,
      wind_tunnel: 2,
      simulator: 2,
      academy: 3, // Nível 3 -> capacidade 4 pilotos
    },
    contracts_ledger: {
      driver1: { driverId: 'drv_test_tit1', salaryAnnual: 5_000_000, durationYears: 1 },
      driver2: { driverId: 'drv_test_tit2', salaryAnnual: 5_000_000, durationYears: 1 },
      engineSupplier: { engineId: 'eng_mercedes', costAnnual: 15_000_000, durationYears: 1 },
      academyDrivers: [],
      academyTrainings: [],
    },
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  }
}

export async function executeAcademyContractTestSuite(): Promise<AcademyContractTestResult[]> {
  const results: AcademyContractTestResult[] = []

  // Mock driver fixtures
  // 1. Piloto de 16 anos (nascido em 2010-01-15 -> 16 anos em 2026)
  const driver16 = {
    id: 'drv_test_16yo',
    nome: 'Enzo Junior 16',
    dataNascimento: '2010-01-15',
    overall: 68,
    pais: 'Brasil',
    codigoPais: 'BRA',
    sigla: 'ENZ',
    atributos: { potentialMax: 92, developmentRate: 1.4 },
  }

  // 2. Piloto de 17 anos (nascido em 2009-02-10 -> 17 anos em 2026)
  const driver17NoKm = {
    id: 'drv_test_17yo_nokm',
    nome: 'Arthur Leclerc Jr 17',
    dataNascimento: '2009-02-10',
    overall: 71,
    pais: 'Mônaco',
    codigoPais: 'MON',
    sigla: 'ALJ',
    atributos: { potentialMax: 88, developmentRate: 1.2 },
  }

  // 3. Piloto de 17 anos com 300 km homologados
  const driver17WithKm = {
    id: 'drv_test_17yo_300km',
    nome: 'Oliver Bearman Jr 17',
    dataNascimento: '2009-02-10',
    overall: 73,
    pais: 'Reino Unido',
    codigoPais: 'GBR',
    sigla: 'OBJ',
    atributos: { potentialMax: 90, developmentRate: 1.3 },
  }

  // 4. Piloto de 23 anos (nascido em 2003-01-01 -> 23 anos em 2026)
  const driver23 = {
    id: 'drv_test_23yo',
    nome: 'Veteran Rookie 23',
    dataNascimento: '2003-01-01',
    overall: 75,
    pais: 'Alemanha',
    codigoPais: 'GER',
    sigla: 'VRK',
    atributos: { potentialMax: 80, developmentRate: 0.8 },
  }

  // Injetar drivers de teste temporariamente na lista do game para findCanonicalDriver resolver
  const existingIds = new Set(drivers.map((d) => d.id))
  for (const d of [driver16, driver17NoKm, driver17WithKm, driver23]) {
    if (!existingIds.has(d.id)) {
      drivers.push(d as unknown as (typeof drivers)[0])
    }
  }

  // =========================================================================
  // ACA-CONTRACT-01: piloto de 16 anos pode ser contratado para Academia
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_01')
    const state = createMockCareerState('car_01')

    const elig = checkAcademyEligibility({
      driverId: driver16.id,
      teamId: career.managed_team_id,
      career,
      careerState: state,
    })

    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    const pass =
      elig.eligible === true &&
      elig.age === 16 &&
      signResult.success === true &&
      signResult.contract?.driver_id === driver16.id &&
      signResult.contract?.status === 'ACTIVE'

    results.push({
      id: 'ACA-CONTRACT-01',
      title: 'Piloto de 16 anos pode ser contratado para Academia',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto de 16 anos avaliado como elegível e contratado com sucesso (status: ACTIVE).`
        : `Falha na contratação do piloto de 16 anos: elig=${elig.eligible}, success=${signResult.success}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-02: piloto de 16 anos continua bloqueado para TL1
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_02')
    const state = createMockCareerState('car_02')

    // Contratar piloto de 16 anos
    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    const evalFia = evaluateDriverSuperlicenceEligibility({
      driverId: driver16.id,
      career,
      careerState: signResult.updatedState,
    })

    const pass =
      signResult.success === true &&
      evalFia.age === 16 &&
      evalFia.allowedSessions.freePractice1 === false &&
      evalFia.missingRequirementsFp.some((r) => r.includes('17 anos'))

    results.push({
      id: 'ACA-CONTRACT-02',
      title: 'Piloto de 16 anos continua bloqueado para TL1',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto contratado na Academia, mas TL1 bloqueado estritamente por idade (${evalFia.age} anos < 17 anos).`
        : `Falha: TL1 foi permitido indevidamente ou motivo de rejeição ausente.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-03: piloto de 17 anos com menos de 300 km entra na Academia, mas TL1 continua bloqueado
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_03')
    const state = createMockCareerState('car_03')

    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver17NoKm.id,
    })

    const evalFia = evaluateDriverSuperlicenceEligibility({
      driverId: driver17NoKm.id,
      career,
      careerState: signResult.updatedState,
    })

    const pass =
      signResult.success === true &&
      evalFia.age === 17 &&
      evalFia.totalHomologatedKm < 300 &&
      evalFia.allowedSessions.freePractice1 === false &&
      evalFia.missingRequirementsFp.some((r) => r.toLowerCase().includes('km'))

    results.push({
      id: 'ACA-CONTRACT-03',
      title: 'Piloto de 17 anos com menos de 300 km entra na Academia, mas TL1 continua bloqueado',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto de 17 anos vinculado à Academia; TL1 bloqueado por falta de quilometragem homologada (${evalFia.totalHomologatedKm} km < 300 km).`
        : `Falha: TL1 liberado sem 300 km ou erro no vínculo.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-04: piloto de 17 anos com 300 km entra e mantém autorização TL1
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_04')
    const state = createMockCareerState('car_04')

    // Atribuir 300 km ao piloto antes ou no ledger
    state.contracts_ledger = {
      ...state.contracts_ledger,
      homologatedMileageLedger: [
        {
          id: 'km_ev_01',
          idempotencyKey: 'km_ev_key_01',
          driverId: driver17WithKm.id,
          careerId: career.id,
          responsibleTeamId: career.managed_team_id,
          seasonYear: 2026,
          eventDate: '2026-03-01',
          activityType: 'TPC_TEST',
          completedKm: 312,
          isHomologated: true,
          evidenceSource: 'TPC Catalunya Test',
          recordedAt: '2026-03-01T12:00:00Z',
        },
      ],
      driverLicensingLedger: {
        [driver17WithKm.id]: {
          driverId: driver17WithKm.id,
          careerId: career.id,
          status: 'PROVISIONAL_FP_AUTHORIZED',
          origin: 'PROVISIONAL_REGULATORY',
        },
      },
    }

    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver17WithKm.id,
    })

    const evalFia = evaluateDriverSuperlicenceEligibility({
      driverId: driver17WithKm.id,
      career,
      careerState: signResult.updatedState,
    })

    const pass =
      signResult.success === true &&
      evalFia.age === 17 &&
      evalFia.totalHomologatedKm >= 300 &&
      evalFia.allowedSessions.freePractice1 === true

    results.push({
      id: 'ACA-CONTRACT-04',
      title: 'Piloto de 17 anos com 300 km entra e mantém autorização TL1',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto de 17 anos contratado e autorização TL1 confirmada com ${evalFia.totalHomologatedKm} km homologados.`
        : `Falha: Piloto de 17 anos com 300 km não teve TL1 autorizado.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-05: Academia cheia bloqueia contratação
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_05')
    const state = createMockCareerState('car_05')

    // Capacidade da estrutura nível 3 = 4 pilotos
    const caps = resolveAcademyCapabilities(career.managed_team_id, state, { career })
    const capacity = caps.developmentCapacity

    // Encher a academia com 4 pilotos fictícios
    const fullList = []
    for (let i = 1; i <= capacity; i++) {
      fullList.push({
        driverId: `drv_fill_${i}`,
        teamId: career.managed_team_id,
        status: 'ACTIVE',
      })
    }

    state.contracts_ledger = {
      ...state.contracts_ledger,
      academyDrivers: fullList,
    }

    const elig = checkAcademyEligibility({
      driverId: driver16.id,
      teamId: career.managed_team_id,
      career,
      careerState: state,
    })

    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    const pass =
      elig.eligible === false &&
      elig.academyFull === true &&
      elig.rejectionReason?.includes('lotada') === true &&
      signResult.success === false &&
      signResult.rejectionReason?.includes('lotada') === true

    results.push({
      id: 'ACA-CONTRACT-05',
      title: 'Academia cheia bloqueia contratação',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Academia com ${capacity}/${capacity} vagas bloqueou contratação com motivo específico: "${signResult.rejectionReason}".`
        : `Falha: Academia cheia permitiu contratação indevida.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-06: piloto de 23 anos é inelegível
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_06')
    const state = createMockCareerState('car_06')

    const elig = checkAcademyEligibility({
      driverId: driver23.id,
      teamId: career.managed_team_id,
      career,
      careerState: state,
    })

    const signResult = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver23.id,
    })

    const pass =
      elig.eligible === false &&
      elig.overAgeLimit === true &&
      elig.rejectionReason?.includes('idade limite') === true &&
      signResult.success === false

    results.push({
      id: 'ACA-CONTRACT-06',
      title: 'Piloto de 23 anos é inelegível',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto com 23 anos bloqueado corretamente (limite máximo: 22 anos inclusive). Motivo: "${elig.rejectionReason}".`
        : `Falha: Piloto de 23 anos considerado elegível.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-07: contratação repetida não cria vínculo duplicado
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_07')
    const state = createMockCareerState('car_07')

    // Primeira contratação
    const sign1 = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    // Segunda tentativa imediata
    const sign2 = await academyContractService.signAcademyContract({
      career,
      careerState: sign1.updatedState,
      driverId: driver16.id,
    })

    const rawList = (sign1.updatedState.contracts_ledger as unknown as Record<string, unknown>)
      ?.academyDrivers as unknown[]
    const count = (Array.isArray(rawList) ? rawList : []).filter(
      (item) => (item as { driverId?: string }).driverId === driver16.id,
    ).length

    const pass =
      sign1.success === true &&
      sign2.success === false &&
      sign2.rejectionReason?.includes('Já pertence à sua Academia') === true &&
      count === 1

    results.push({
      id: 'ACA-CONTRACT-07',
      title: 'Contratação repetida não cria vínculo duplicado',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Segunda tentativa bloqueada com rejeição canônica ("${sign2.rejectionReason}") e lista mantém exatamente 1 registro.`
        : `Falha: Vínculo duplicado criado ou segunda contratação não bloqueada.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-08: piloto contratado aparece em Minha Academia e deixa de aparecer como disponível para a própria equipe
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_08')
    const state = createMockCareerState('car_08')

    const sign = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    // Consultar lista de Minha Academia via academyService
    const myDrivers = getMyAcademyDrivers(
      career.managed_team_id,
      sign.updatedState,
      career.current_year,
    )
    const inAcademy = myDrivers.some((d) => d.id === driver16.id)

    // Reavaliar elegibilidade no Radar
    const eligRadar = checkAcademyEligibility({
      driverId: driver16.id,
      teamId: career.managed_team_id,
      career,
      careerState: sign.updatedState,
    })

    const pass =
      inAcademy === true && eligRadar.eligible === false && eligRadar.alreadyInMyAcademy === true

    results.push({
      id: 'ACA-CONTRACT-08',
      title:
        'Piloto contratado aparece em Minha Academia e deixa de aparecer disponível para a equipe',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto listado em Minha Academia (${myDrivers.length} vinculados) e marcado como "Já pertence à sua Academia" no Radar.`
        : `Falha: Piloto não apareceu em Minha Academia ou continua disponível para contratação.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-09: potencial oculto permanece oculto
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_09')
    const state = createMockCareerState('car_09')

    const sign = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    const myDrivers = getMyAcademyDrivers(
      career.managed_team_id,
      sign.updatedState,
      career.current_year,
    )
    const item = myDrivers.find((d) => d.id === driver16.id)

    // Verificar se objeto exposto não vaza potentialMax ou developmentRate
    const rawObj = item as unknown as Record<string, unknown> | undefined
    const hasLeakedPotential =
      rawObj !== undefined && ('potentialMax' in rawObj || 'developmentRate' in rawObj)

    const pass = item !== undefined && !hasLeakedPotential && typeof item.overall === 'number'

    results.push({
      id: 'ACA-CONTRACT-09',
      title: 'Potencial oculto permanece oculto',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Overall visível (${item?.overall}), enquanto potentialMax e developmentRate permanecem rigorosamente protegidos.`
        : `Falha: Propriedades ocultas de telemetria foram vazadas no objeto público.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-10: contratação não concede km, TL1 ou Superlicença indevidamente
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_10')
    const state = createMockCareerState('car_10')

    const evalBefore = evaluateDriverSuperlicenceEligibility({
      driverId: driver16.id,
      career,
      careerState: state,
    })

    const sign = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    const evalAfter = evaluateDriverSuperlicenceEligibility({
      driverId: driver16.id,
      career,
      careerState: sign.updatedState,
    })

    const pass =
      evalBefore.totalHomologatedKm === evalAfter.totalHomologatedKm &&
      evalBefore.allowedSessions.freePractice1 === evalAfter.allowedSessions.freePractice1 &&
      evalBefore.currentStatus === evalAfter.currentStatus &&
      evalAfter.totalHomologatedKm === 0

    results.push({
      id: 'ACA-CONTRACT-10',
      title: 'Contratação não concede km, TL1 ou Superlicença indevidamente',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Km homologados permaneceram em 0 km e status FIA inalterado antes e depois do contrato.`
        : `Falha: Km ou permissões FIA foram adulteradas pela assinatura do contrato.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-11: carreiras/equipes diferentes permanecem isoladas
  // =========================================================================
  {
    const t0 = performance.now()
    const careerA = createMockCareer('car_11_A', 'team_0001')
    const stateA = createMockCareerState('car_11_A')

    const careerB = createMockCareer('car_11_B', 'team_0002')
    const stateB = createMockCareerState('car_11_B')

    // Contratar na Carreira A
    await academyContractService.signAcademyContract({
      career: careerA,
      careerState: stateA,
      driverId: driver16.id,
    })

    // Na Carreira B o estado de Carreira B deve estar intacto
    const myDriversB = getMyAcademyDrivers(careerB.managed_team_id, stateB, careerB.current_year)
    const inB = myDriversB.some((d) => d.id === driver16.id)

    const pass = inB === false && myDriversB.length === 0

    results.push({
      id: 'ACA-CONTRACT-11',
      title: 'Carreiras/equipes diferentes permanecem isoladas',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Contratação na equipe team_0001 não afeta o estado nem a lista de pilotos da equipe team_0002.`
        : `Falha: Vazamento de estado entre carreiras distintas.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-CONTRACT-12: recarregar a página preserva o vínculo persistido
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_12')
    const state = createMockCareerState('car_12')

    const sign = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driver16.id,
    })

    // Simulação de serialização JSON (reload / local storage / PocketBase load)
    const serialized = JSON.stringify(sign.updatedState)
    const reloadedState: CareerStateRecord = JSON.parse(serialized)

    const myDriversReloaded = getMyAcademyDrivers(
      career.managed_team_id,
      reloadedState,
      career.current_year,
    )
    const found = myDriversReloaded.find((d) => d.id === driver16.id)

    const pass = found !== undefined && found.contractStatus === 'Academia' && found.age === 16

    results.push({
      id: 'ACA-CONTRACT-12',
      title: 'Recarregar a página preserva o vínculo persistido',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Vínculo reconstruído fielmente a partir do snapshot serializado com status "Academia".`
        : `Falha: Vínculo foi corrompido ou perdido após ciclo de serialização/recarregamento.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  return results
}
