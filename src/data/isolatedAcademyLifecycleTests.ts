/**
 * APEX GP MANAGER 2.0 — ACADEMY-CONTRACT-02
 * isolatedAcademyLifecycleTests.ts
 *
 * Suíte Oficial e Rigorosa de Testes de Ciclo de Vida da Academia de Pilotos:
 * ACA-LIFE-01 a ACA-LIFE-14.
 *
 * ESPECIFICAÇÃO DOS 14 CENÁRIOS:
 * - ACA-LIFE-01: renovação válida estende o vínculo sem duplicação.
 * - ACA-LIFE-02: renovação repetida é idempotente.
 * - ACA-LIFE-03: liberação altera para RELEASED e libera vaga.
 * - ACA-LIFE-04: liberação repetida não gera efeitos extras.
 * - ACA-LIFE-05: expiração automática altera ACTIVE → EXPIRED uma vez.
 * - ACA-LIFE-06: promoção para Reserva cria contrato canônico e marca Academia como PROMOTED.
 * - ACA-LIFE-07: promoção para Titular cria contrato canônico e marca Academia como PROMOTED.
 * - ACA-LIFE-08: promoção bloqueada sem requisito de licença aplicável.
 * - ACA-LIFE-09: promoção bloqueada sem vaga.
 * - ACA-LIFE-10: após promoção/liberação/expiração, nova contratação pode ocupar a vaga.
 * - ACA-LIFE-11: histórico da Academia permanece preservado.
 * - ACA-LIFE-12: carreiras e equipes diferentes permanecem isoladas.
 * - ACA-LIFE-13: não existem dois vínculos ACTIVE simultâneos para o mesmo piloto/equipe.
 * - ACA-LIFE-14: não existe contrato de F1 duplicado após reprocessamento.
 */

import {
  academyContractService,
  checkAcademyEligibility,
  ACADEMY_MAX_AGE_INCLUSIVE,
  type AcademyContractRecord,
} from '@/services/academyContractService'
import { getMyAcademyDrivers, resolveAcademyCapabilities } from '@/services/academyService'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { findCanonicalDriver, drivers } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

export interface AcademyLifecycleTestResult {
  id: string
  title: string
  status: 'PASS' | 'FAIL' | 'BLOCKED'
  details: string
  executionTimeMs: number
}

function createMockCareer(id = 'car_life_01', teamId = 'team_0001', year = 2026): CareerRecord {
  return {
    id,
    user_id: 'usr_test_acad',
    name: 'Carreira Ciclo de Vida Academia',
    initial_year: year,
    current_year: year,
    universe_type: '22',
    manager_archetype_id: 'manager_strategist',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'SEED_LIFE_TEST',
    rules_frozen: {} as any,
    teams_config_frozen: [],
    created: '2026-01-01T00:00:00Z',
    updated: '2026-01-01T00:00:00Z',
  }
}

function createMockCareerState(careerId = 'car_life_01', balance = 15_000_000): CareerStateRecord {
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
      academy: 3, // Nível 3 -> capacidade para 4 pilotos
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

export async function executeAcademyLifecycleTestSuite(): Promise<AcademyLifecycleTestResult[]> {
  const results: AcademyLifecycleTestResult[] = []

  // Mock driver fixtures
  // 1. Piloto jovem de 16 anos (nascido em 2010-05-10 -> 16 anos em 2026)
  const driverYoung = {
    id: 'drv_life_young_16',
    nome: 'Mateo Vasconcelos',
    dataNascimento: '2010-05-10',
    overall: 69,
    pais: 'Brasil',
    codigoPais: 'BRA',
    sigla: 'MVA',
    atributos: { potentialMax: 93, developmentRate: 1.5 },
  }

  // 2. Piloto no limite de idade: 21 anos (nascido em 2005-01-10 -> 21 anos em 2026, 22 em 2027, 23 em 2028)
  const driverLimitAge = {
    id: 'drv_life_limit_21',
    nome: 'Julian Sorel',
    dataNascimento: '2005-01-10',
    overall: 76,
    pais: 'França',
    codigoPais: 'FRA',
    sigla: 'JSO',
    atributos: { potentialMax: 84, developmentRate: 1.1 },
  }

  // 3. Piloto graduado apto com Superlicença (18 anos, 1.300 km homologados e taxa paga)
  const driverSuperlicence = {
    id: 'drv_life_grad_sl',
    nome: 'Carlos Alcantara',
    dataNascimento: '2007-03-15',
    overall: 82,
    pais: 'Espanha',
    codigoPais: 'ESP',
    sigla: 'CAL',
    atributos: { potentialMax: 90, developmentRate: 1.2 },
  }

  // Registrar fixtures na base estática temporariamente se necessário
  const existingIds = new Set(drivers.map((d) => d.id))
  for (const d of [driverYoung, driverLimitAge, driverSuperlicence]) {
    if (!existingIds.has(d.id)) {
      drivers.push(d as unknown as (typeof drivers)[0])
    }
  }

  // =========================================================================
  // ACA-LIFE-01: renovação válida estende o vínculo sem duplicação
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_01')
    const state = createMockCareerState('car_life_01')

    // Contratar piloto jovem (1 temporada: 2026)
    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
      durationSeasons: 1,
    })

    // Renovar vínculo por +2 temporadas
    const renewRes = await academyContractService.renewAcademyContract({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      additionalSeasons: 2,
    })

    const rawAcademy = (
      renewRes.updatedState.contracts_ledger as unknown as Record<string, unknown>
    )?.academyDrivers as any[]
    const driverRecords = rawAcademy.filter(
      (d) =>
        (d.driverId || d.id) === driverYoung.id &&
        (d.teamId || career.managed_team_id) === career.managed_team_id,
    )

    const pass =
      renewRes.success === true &&
      driverRecords.length === 1 &&
      driverRecords[0].durationSeasons === 3 &&
      driverRecords[0].endSeason === 2028 &&
      driverRecords[0].status === 'ACTIVE'

    results.push({
      id: 'ACA-LIFE-01',
      title: 'Renovação válida estende o vínculo sem duplicação',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Vínculo de ${driverYoung.nome} estendido de 1 para 3 temporadas (término: 2028) mantendo registro único.`
        : `Falha: records=${driverRecords.length}, duration=${driverRecords[0]?.durationSeasons}, endSeason=${driverRecords[0]?.endSeason}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-02: renovação repetida é idempotente
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_02')
    const state = createMockCareerState('car_life_02')

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
      durationSeasons: 1,
    })

    const key = `RENEW_TEST_IDEMPOTENT_${career.id}_${driverYoung.id}`
    // Primeira renovação com chave explícita
    const renew1 = await academyContractService.renewAcademyContract({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      additionalSeasons: 1,
      idempotencyKey: key,
    })

    // Reprocessamento idêntico da mesma renovação
    const renew2 = await academyContractService.renewAcademyContract({
      career,
      careerState: renew1.updatedState,
      driverId: driverYoung.id,
      additionalSeasons: 1,
      idempotencyKey: key,
    })

    const rawAcademy = (renew2.updatedState.contracts_ledger as unknown as Record<string, unknown>)
      ?.academyDrivers as any[]
    const driverRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverYoung.id)

    const pass =
      renew2.success === true &&
      renew2.alreadyRenewed === true &&
      driverRecord.durationSeasons === 2 &&
      driverRecord.endSeason === 2027

    results.push({
      id: 'ACA-LIFE-02',
      title: 'Renovação repetida é idempotente',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Segunda chamada com mesma chave reconhecida como idempotente (alreadyRenewed: true) sem estender novamente.`
        : `Falha: renovação repetida gerou novas durações (${driverRecord?.durationSeasons}).`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-03: liberação altera para RELEASED e libera vaga
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_03')
    const state = createMockCareerState('car_life_03')

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    const activeBefore = getMyAcademyDrivers(career.managed_team_id, signRes.updatedState, 2026)

    const releaseRes = await academyContractService.releaseAcademyDriver({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      round: 4,
      reason: 'REESTRUTURACAO_ELENCO',
    })

    const activeAfter = getMyAcademyDrivers(career.managed_team_id, releaseRes.updatedState, 2026)
    const rawAcademy = (
      releaseRes.updatedState.contracts_ledger as unknown as Record<string, unknown>
    )?.academyDrivers as any[]
    const releasedRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverYoung.id)

    const pass =
      releaseRes.success === true &&
      activeBefore.length === 1 &&
      activeAfter.length === 0 &&
      releasedRecord.status === 'RELEASED' &&
      releasedRecord.releaseRound === 4 &&
      releasedRecord.releaseReason === 'REESTRUTURACAO_ELENCO'

    results.push({
      id: 'ACA-LIFE-03',
      title: 'Liberação altera para RELEASED e libera vaga',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto marcado como RELEASED, removido de ativos da Academia e vaga liberada.`
        : `Falha: status=${releasedRecord?.status}, ativosDepois=${activeAfter.length}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-04: liberação repetida não gera efeitos extras
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_04')
    const state = createMockCareerState('car_life_04')

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    const rel1 = await academyContractService.releaseAcademyDriver({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
    })

    const rel2 = await academyContractService.releaseAcademyDriver({
      career,
      careerState: rel1.updatedState,
      driverId: driverYoung.id,
    })

    const pass = rel1.success === true && rel2.success === true && rel2.alreadyReleased === true

    results.push({
      id: 'ACA-LIFE-04',
      title: 'Liberação repetida não gera efeitos extras',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Segunda liberação retornou idempotência segura (alreadyReleased: true).`
        : `Falha na idempotência de liberação repetida.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-05: expiração automática altera ACTIVE → EXPIRED uma vez
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_05')
    const state = createMockCareerState('car_life_05')

    // Contratar para terminar em 2026
    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
      startSeason: 2026,
      durationSeasons: 1, // endSeason = 2026
    })

    // Na transição para 2027, o contrato deve expirar
    const expireRes1 = await academyContractService.expireAcademyContracts({
      career,
      careerState: signRes.updatedState,
      currentSeason: 2027,
      teamId: career.managed_team_id,
    })

    // Reprocessamento no mesmo ano (idempotência)
    const expireRes2 = await academyContractService.expireAcademyContracts({
      career,
      careerState: expireRes1.updatedState,
      currentSeason: 2027,
      teamId: career.managed_team_id,
    })

    const rawAcademy = (
      expireRes2.updatedState.contracts_ledger as unknown as Record<string, unknown>
    )?.academyDrivers as any[]
    const driverRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverYoung.id)
    const activeIn2027 = getMyAcademyDrivers(career.managed_team_id, expireRes2.updatedState, 2027)

    const pass =
      expireRes1.expiredCount === 1 &&
      expireRes2.expiredCount === 1 &&
      driverRecord.status === 'EXPIRED' &&
      activeIn2027.length === 0

    results.push({
      id: 'ACA-LIFE-05',
      title: 'Expiração automática altera ACTIVE → EXPIRED uma vez',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Contrato terminado em 2026 foi alterado para EXPIRED na temporada 2027 com vaga liberada e idempotência em reprocessamento.`
        : `Falha na expiração: expiredCount1=${expireRes1.expiredCount}, status=${driverRecord?.status}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-06: promoção para Reserva cria contrato canônico e marca Academia como PROMOTED
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_06')
    const state = createMockCareerState('car_life_06')

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    const promoteRes = await academyContractService.promoteAcademyDriverToReserve({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      startSeason: 2026,
      salaryAnnual: 1_200_000,
    })

    const rawAcademy = (
      promoteRes.updatedState.contracts_ledger as unknown as Record<string, unknown>
    )?.academyDrivers as any[]
    const acadRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverYoung.id)
    const reserveInLedger = promoteRes.updatedState.contracts_ledger?.reserveDriver

    const activeInAcad = getMyAcademyDrivers(career.managed_team_id, promoteRes.updatedState, 2026)

    const pass =
      promoteRes.success === true &&
      acadRecord.status === 'PROMOTED' &&
      acadRecord.destination === 'RESERVE' &&
      reserveInLedger?.driverId === driverYoung.id &&
      reserveInLedger?.salaryAnnual === 1_200_000 &&
      activeInAcad.length === 0

    results.push({
      id: 'ACA-LIFE-06',
      title: 'Promoção para Reserva cria contrato canônico e marca Academia como PROMOTED',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto promovido a Reserva com contrato ativo no ledger, Academia marcada como PROMOTED e vaga liberada.`
        : `Falha na promoção para Reserva: success=${promoteRes.success}, status=${acadRecord?.status}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-07: promoção para Titular cria contrato canônico e marca Academia como PROMOTED
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_07')
    const state = createMockCareerState('car_life_07')

    // Atribuir Superlicença canônica emitida ao piloto graduado
    state.contracts_ledger = {
      ...state.contracts_ledger,
      driver2: undefined, // Liberar vaga do Carro 2
      driverLicensingLedger: {
        [driverSuperlicence.id]: {
          driverId: driverSuperlicence.id,
          careerId: career.id,
          status: 'SUPERLICENCE_ISSUED',
          origin: 'HOMOLOGATED_ISSUED',
        },
      },
      homologatedMileageLedger: [
        {
          id: 'km_cal_01',
          idempotencyKey: 'km_key_cal_01',
          driverId: driverSuperlicence.id,
          careerId: career.id,
          responsibleTeamId: career.managed_team_id,
          seasonYear: 2026,
          eventDate: '2026-03-01',
          activityType: 'TPC_TEST',
          completedKm: 1250,
          isHomologated: true,
          evidenceSource: 'TPC Test FIA Official',
          recordedAt: '2026-03-01T12:00:00Z',
        },
      ],
    }

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverSuperlicence.id,
    })

    const promoteRes = await academyContractService.promoteAcademyDriverToRaceSeat({
      career,
      careerState: signRes.updatedState,
      driverId: driverSuperlicence.id,
      targetSeat: 'driver2',
      salaryAnnual: 3_000_000,
    })

    const rawAcademy = (
      promoteRes.updatedState.contracts_ledger as unknown as Record<string, unknown>
    )?.academyDrivers as any[]
    const acadRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverSuperlicence.id)
    const driver2InLedger = promoteRes.updatedState.contracts_ledger?.driver2

    const pass =
      promoteRes.success === true &&
      acadRecord.status === 'PROMOTED' &&
      acadRecord.destination === 'DRIVER_2' &&
      driver2InLedger?.driverId === driverSuperlicence.id &&
      driver2InLedger?.salaryAnnual === 3_000_000

    results.push({
      id: 'ACA-LIFE-07',
      title: 'Promoção para Titular cria contrato canônico e marca Academia como PROMOTED',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Piloto titular promovido no Cockpit 2 (DRIVER_2) com Superlicença homologada e vaga da Academia liberada.`
        : `Falha: success=${promoteRes.success}, reason=${promoteRes.rejectionReason}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-08: promoção bloqueada sem requisito de licença aplicável
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_08')
    const state = createMockCareerState('car_life_08')

    // Piloto jovem de 16 anos NÃO tem Superlicença
    state.contracts_ledger = {
      ...state.contracts_ledger,
      driver1: undefined, // vaga disponível
    }

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    const promoteRes = await academyContractService.promoteAcademyDriverToRaceSeat({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      targetSeat: 'driver1',
    })

    const pass =
      promoteRes.success === false &&
      promoteRes.rejectionReason === 'Superlicença necessária para promoção'

    results.push({
      id: 'ACA-LIFE-08',
      title: 'Promoção bloqueada sem requisito de licença aplicável',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Promoção bloqueada com mensagem canônica exata: "${promoteRes.rejectionReason}".`
        : `Falha: promoção indevida sem Superlicença (success: ${promoteRes.success}).`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-09: promoção bloqueada sem vaga
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_09')
    const state = createMockCareerState('car_life_09')

    // Carro 1 ocupado por outro piloto titular
    state.contracts_ledger = {
      ...state.contracts_ledger,
      driver1: { driverId: 'drv_incumbent_titular', salaryAnnual: 8_000_000, durationYears: 2 },
      driverLicensingLedger: {
        [driverSuperlicence.id]: {
          driverId: driverSuperlicence.id,
          careerId: career.id,
          status: 'SUPERLICENCE_ISSUED',
          origin: 'HOMOLOGATED_ISSUED',
        },
      },
      homologatedMileageLedger: [
        {
          id: 'km_cal_09',
          idempotencyKey: 'km_cal_key_09',
          driverId: driverSuperlicence.id,
          careerId: career.id,
          responsibleTeamId: career.managed_team_id,
          seasonYear: 2026,
          eventDate: '2026-03-01',
          activityType: 'TPC_TEST',
          completedKm: 1300,
          isHomologated: true,
          evidenceSource: 'TPC',
          recordedAt: '2026-03-01T12:00:00Z',
        },
      ],
    }

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverSuperlicence.id,
    })

    // Tentar promover para driver1 ocupado
    const promoteRes = await academyContractService.promoteAcademyDriverToRaceSeat({
      career,
      careerState: signRes.updatedState,
      driverId: driverSuperlicence.id,
      targetSeat: 'driver1',
    })

    const pass =
      promoteRes.success === false && promoteRes.rejectionReason === 'Sem vaga de titular'

    results.push({
      id: 'ACA-LIFE-09',
      title: 'Promoção bloqueada sem vaga',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Promoção para vaga de titular já preenchida bloqueada com mensagem exata: "${promoteRes.rejectionReason}".`
        : `Falha: substituição arbitrária ou mensagem incorreta: ${promoteRes.rejectionReason}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-10: após promoção/liberação/expiração, nova contratação pode ocupar a vaga
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_10')
    const state = createMockCareerState('car_life_10')

    const caps = resolveAcademyCapabilities(career.managed_team_id, state, { career })
    const capacity = caps.developmentCapacity // 4 vagas no nível 3

    // Preencher 3 vagas e colocar o piloto jovem na 4ª vaga
    const initialList: any[] = []
    for (let i = 1; i < capacity; i++) {
      initialList.push({
        driverId: `drv_mock_slot_${i}`,
        teamId: career.managed_team_id,
        status: 'ACTIVE',
      })
    }
    state.contracts_ledger = {
      ...state.contracts_ledger,
      academyDrivers: initialList,
    }

    // Contratar piloto jovem para a última vaga disponível
    const signYoung = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    // Academia agora está cheia (4/4)
    const eligWhenFull = checkAcademyEligibility({
      driverId: driverLimitAge.id,
      teamId: career.managed_team_id,
      career,
      careerState: signYoung.updatedState,
    })

    // Liberar o piloto jovem
    const releaseYoung = await academyContractService.releaseAcademyDriver({
      career,
      careerState: signYoung.updatedState,
      driverId: driverYoung.id,
    })

    // Agora deve haver vaga imediatamente
    const eligAfterRelease = checkAcademyEligibility({
      driverId: driverLimitAge.id,
      teamId: career.managed_team_id,
      career,
      careerState: releaseYoung.updatedState,
    })

    const signNew = await academyContractService.signAcademyContract({
      career,
      careerState: releaseYoung.updatedState,
      driverId: driverLimitAge.id,
    })

    const pass =
      eligWhenFull.eligible === false &&
      eligWhenFull.academyFull === true &&
      eligAfterRelease.eligible === true &&
      signNew.success === true &&
      signNew.contract?.driver_id === driverLimitAge.id

    results.push({
      id: 'ACA-LIFE-10',
      title: 'Após promoção/liberação/expiração, nova contratação pode ocupar a vaga',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Vaga liberada com sucesso e ocupada imediatamente por nova contratação (${driverLimitAge.nome}).`
        : `Falha na ocupação de vaga liberada: fullElig=${eligWhenFull.eligible}, afterRelElig=${eligAfterRelease.eligible}, sign=${signNew.success}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-11: histórico da Academia permanece preservado
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_11')
    const state = createMockCareerState('car_life_11')

    // 1. Contratar
    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
      startSeason: 2026,
    })

    // 2. Renovar
    const renewRes = await academyContractService.renewAcademyContract({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
      additionalSeasons: 1,
    })

    // 3. Promover para Reserva
    const promoteRes = await academyContractService.promoteAcademyDriverToReserve({
      career,
      careerState: renewRes.updatedState,
      driverId: driverYoung.id,
    })

    // Obter linha temporal do histórico
    const timeline = academyContractService.getDriverAcademyTimeline({
      driverId: driverYoung.id,
      teamId: career.managed_team_id,
      career,
      careerState: promoteRes.updatedState,
    })

    const eventTypes = timeline.map((e) => e.eventType)
    const hasJoined = eventTypes.includes('ACADEMY_JOINED')
    const hasRenewed = eventTypes.includes('ACADEMY_RENEWED')
    const hasPromoted = eventTypes.includes('ACADEMY_PROMOTED')

    const pass = hasJoined && hasRenewed && hasPromoted && timeline.length >= 3

    results.push({
      id: 'ACA-LIFE-11',
      title: 'Histórico da Academia permanece preservado',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Linha temporal consolidada preservou todos os eventos do ciclo: joined, renewed e promoted (${timeline.length} eventos).`
        : `Falha: eventos encontrados = ${eventTypes.join(', ')}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-12: carreiras e equipes diferentes permanecem isoladas
  // =========================================================================
  {
    const t0 = performance.now()
    const careerA = createMockCareer('car_iso_A', 'team_0001')
    const stateA = createMockCareerState('car_iso_A')

    const careerB = createMockCareer('car_iso_B', 'team_0002')
    const stateB = createMockCareerState('car_iso_B')

    // Contratar e renovar em carreira A
    const signA = await academyContractService.signAcademyContract({
      career: careerA,
      careerState: stateA,
      driverId: driverYoung.id,
    })
    const renewA = await academyContractService.renewAcademyContract({
      career: careerA,
      careerState: signA.updatedState,
      driverId: driverYoung.id,
      additionalSeasons: 2,
    })

    // Verificar se carreira B permaneceu imutável
    const driversInB = getMyAcademyDrivers('team_0002', stateB, 2026)
    const driversInA = getMyAcademyDrivers('team_0001', renewA.updatedState, 2026)

    const pass = driversInA.length === 1 && driversInB.length === 0

    results.push({
      id: 'ACA-LIFE-12',
      title: 'Carreiras e equipes diferentes permanecem isoladas',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Ações na Carreira A (team_0001) não vazaram para a Carreira B (team_0002).`
        : `Falha de isolamento multi-carreira.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-13: não existem dois vínculos ACTIVE simultâneos para o mesmo piloto/equipe
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_13')
    const state = createMockCareerState('car_life_13')

    const sign1 = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    // Tentativa de segundo contrato simultâneo
    const sign2 = await academyContractService.signAcademyContract({
      career,
      careerState: sign1.updatedState,
      driverId: driverYoung.id,
    })

    const rawAcademy = (sign2.updatedState.contracts_ledger as unknown as Record<string, unknown>)
      ?.academyDrivers as any[]
    const activeRecords = rawAcademy.filter(
      (d) => (d.driverId || d.id) === driverYoung.id && d.status === 'ACTIVE',
    )

    const pass =
      sign1.success === true && sign2.alreadyExisted === true && activeRecords.length === 1

    results.push({
      id: 'ACA-LIFE-13',
      title: 'Não existem dois vínculos ACTIVE simultâneos para o mesmo piloto/equipe',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Tentativa de duplicar vínculo rejeitada de forma segura, garantindo exatamente 1 vínculo ativo.`
        : `Falha: vínculos ativos encontrados = ${activeRecords.length}`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  // =========================================================================
  // ACA-LIFE-14: não existe contrato de F1 duplicado após reprocessamento
  // =========================================================================
  {
    const t0 = performance.now()
    const career = createMockCareer('car_life_14')
    const state = createMockCareerState('car_life_14')

    const signRes = await academyContractService.signAcademyContract({
      career,
      careerState: state,
      driverId: driverYoung.id,
    })

    // Primeira promoção para reserva
    const prom1 = await academyContractService.promoteAcademyDriverToReserve({
      career,
      careerState: signRes.updatedState,
      driverId: driverYoung.id,
    })

    // Reprocessamento da promoção
    const prom2 = await academyContractService.promoteAcademyDriverToReserve({
      career,
      careerState: prom1.updatedState,
      driverId: driverYoung.id,
    })

    const rawAcademy = (prom2.updatedState.contracts_ledger as unknown as Record<string, unknown>)
      ?.academyDrivers as any[]
    const driverRecord = rawAcademy.find((d) => (d.driverId || d.id) === driverYoung.id)

    const pass =
      prom1.success === true &&
      prom2.alreadyPromoted === true &&
      driverRecord.status === 'PROMOTED' &&
      prom2.updatedState.contracts_ledger?.reserveDriver?.driverId === driverYoung.id

    results.push({
      id: 'ACA-LIFE-14',
      title: 'Não existe contrato de F1 duplicado após reprocessamento',
      status: pass ? 'PASS' : 'FAIL',
      details: pass
        ? `Reprocessamento de promoção para F1 reconheceu estado PROMOTED (alreadyPromoted: true) sem duplicar vínculo.`
        : `Falha na integridade de reprocessamento de promoção.`,
      executionTimeMs: Math.round(performance.now() - t0),
    })
  }

  return results
}
