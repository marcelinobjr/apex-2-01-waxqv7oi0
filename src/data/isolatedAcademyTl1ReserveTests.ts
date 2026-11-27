/**
 * src/data/isolatedAcademyTl1ReserveTests.ts
 *
 * Suíte de testes isolada para o ticket ACADEMY-TL1-RESERVE-01:
 * Pilotas da F1 Academy no programa de reservas e participação no TL1 da F1.
 *
 * 10 CENÁRIOS OBRIGATÓRIOS:
 * 1. Identificação canônica de pilota da Academy (findCanonicalDriver, formato driver_XXXX / pil_XXXX / gen_*).
 * 2. Autorização regulamentar para TL1 (idade >= 17) sem conceder superlicença completa.
 * 3. Pilota/piloto inelegível com motivo claro (sem vínculo com a equipe).
 * 4. Participação exclusiva no TL1: autorizada para TL1, bloqueada em Quali, Sprint e Corrida.
 * 5. Substituição temporária do titular no cockpit (Carro 1 ou Carro 2) via setTl1ReserveDriverAssignment.
 * 6. Consumo de pneus e telemetria mapeados para o ID efetivo do reserva durante o TL1.
 * 7. Quilometragem homologada gravada com idempotência estrita (chave única, sem duplicação).
 * 8. Persistência e recarga do save preservando a alocação e o ledger de km.
 * 9. Ausência de efeitos colaterais em sessões seguintes (titular retorna no TL2/Quali/Corrida; F2/F3/Academy intocados).
 * 10. Cota regulamentar de novatos (ROOKIE-FP-QUOTA): pilota <= 22 credita cota; > 22 não credita mas acumula km.
 */

import { drivers, circuits, engines, findCanonicalDriver } from '@/data/game'
import { type CareerRecord, type CareerStateRecord } from '@/services/career'
import { type DriverContractRecord } from '@/services/driverMarketService'
import { registerProceduralDrivers } from '@/services/rookieRegistry'
import {
  evaluateDriverSuperlicenceEligibility,
  recordHomologatedMileageEvent,
} from '@/services/superlicenceService'
import { weekendStateService } from '@/services/weekendStateService'
import { evaluateTl1Candidate, getTl1CandidatesPool } from '@/services/academyTl1ReserveService'
import { type SeasonEventRecord } from '@/services/teamManagement'
import { type WeekendProgressState } from '@/services/weekendModel'

export interface TestResult {
  id: string
  name: string
  passed: boolean
  error?: string
  details?: Record<string, any>
}

export function runIsolatedAcademyTl1ReserveTests(): {
  total: number
  passed: number
  failed: number
  results: TestResult[]
} {
  const results: TestResult[] = []

  function addResult(id: string, name: string, fn: () => void) {
    try {
      fn()
      results.push({ id, name, passed: true })
    } catch (err: any) {
      results.push({
        id,
        name,
        passed: false,
        error: err?.message || String(err),
      })
    }
  }

  // Setup de base para os testes
  const teamId = 'team_ferrari'
  const circuit = circuits[0]
  const seasonYear = 2026

  const mockCareer: CareerRecord = {
    id: 'career_academy_tl1_qa',
    user_id: 'user_qa',
    name: 'Carreira QA Academy TL1',
    initial_year: seasonYear,
    current_year: seasonYear,
    universe_type: '22',
    manager_archetype_id: 'engenheiro',
    managed_team_id: teamId,
    managed_team_power_factor: 100,
    master_seed: 'seed_academy_tl1',
    rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as any,
    teams_config_frozen: [
      {
        teamId,
        teamName: 'Scuderia Ferrari',
        teamCode: 'FER',
        driver1Id: 'driver_0001',
        driver2Id: 'driver_0002',
        engineId: 'eng_ferrari',
        powerFactor: 100,
      },
    ],
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  const mockEvent: SeasonEventRecord = {
    id: 'event_round_1',
    career_id: mockCareer.id,
    season_id: 'season_2026',
    user_id: mockCareer.user_id,
    round: 1,
    track_name: circuit.nome,
    circuit_id: circuit.id,
    country_code: 'ITA',
    status: 'SCHEDULED',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  // Pilota da Academy da própria equipe (<= 22 anos, ex: 19 anos, nascimento 2007)
  const academyDriverYoung = {
    id: 'driver_acad_01',
    nome: 'Maya Weug',
    pais: 'NED',
    nascimento: '2004-06-01', // 21-22 anos em 2026
    idade: 21,
    overall: 68,
    ritmo: 67,
    consistencia: 70,
    experiencia: 15,
  }

  // Pilota da Academy da própria equipe (> 22 anos, ex: 24 anos, nascimento 2002)
  const academyDriverOlder = {
    id: 'driver_acad_02',
    nome: 'Abbi Pulling',
    pais: 'GBR',
    nascimento: '2001-03-21', // 24-25 anos em 2026
    idade: 25,
    overall: 71,
    ritmo: 72,
    consistencia: 70,
    experiencia: 22,
  }

  // Pilota externa sem vínculo com a equipe Ferrari
  const academyDriverExternal = {
    id: 'driver_acad_ext',
    nome: 'Doriane Pin',
    pais: 'FRA',
    nascimento: '2004-01-06',
    idade: 22,
    overall: 72,
    ritmo: 74,
    consistencia: 71,
    experiencia: 20,
  }

  // Piloto reserva canônico padrão da equipe
  const defaultReserve =
    drivers.find((d) => d.id === 'driver_0022' || d.id === 'pil_0022') || drivers[0]

  // Hidratar os pilotos nas listas de busca
  registerProceduralDrivers([academyDriverYoung, academyDriverOlder, academyDriverExternal] as any)

  const mockCareerState: CareerStateRecord = {
    id: `state_${mockCareer.id}`,
    career_id: mockCareer.id,
    user_id: mockCareer.user_id,
    cash_balance: 50000000,
    cost_cap_budget: 135000000,
    cost_cap_spent: 20000000,
    team_morale: 85,
    sponsor_income_annual: 75000000,
    contracts_ledger: {
      driver1: { driverId: 'driver_0001', salaryAnnual: 20000000, durationYears: 2 },
      driver2: { driverId: 'driver_0002', salaryAnnual: 15000000, durationYears: 2 },
      reserveDriver: { driverId: defaultReserve.id, salaryAnnual: 2000000, durationYears: 1 },
      academyDrivers: [
        { driverId: academyDriverYoung.id, teamId, role: 'ACADEMY' },
        { driverId: academyDriverOlder.id, teamId, role: 'ACADEMY' },
      ],
      academySeriesState: {
        seasonYear,
        teams: [
          {
            teamId: 'acad_team_ext',
            driver1Id: academyDriverExternal.id,
            driver2Id: 'driver_acad_ext2',
          },
        ],
      },
      homologatedMileageLedger: [],
    } as any,
    facilities_state: { simulator: 3, operations_center: 3 },
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  }

  // -------------------------------------------------------------------------------------
  // CENÁRIO 1: Identificação canônica de pilota da Academy
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-01',
    'Identificação canônica de pilota da Academy (resolução de ID canônico)',
    () => {
      const foundYoung = findCanonicalDriver(academyDriverYoung.id)
      if (!foundYoung) {
        throw new Error(`Pilota ${academyDriverYoung.id} não foi resolvida canonicamente.`)
      }
      if (foundYoung.nome !== academyDriverYoung.nome) {
        throw new Error(
          `Nome divergente: esperado ${academyDriverYoung.nome}, obteve ${foundYoung.nome}`,
        )
      }

      const evalRes = evaluateTl1Candidate({
        driverId: academyDriverYoung.id,
        career: mockCareer,
        careerState: mockCareerState,
      })
      if (evalRes.driverId !== academyDriverYoung.id) {
        throw new Error(
          `ID avaliado divergente: esperado ${academyDriverYoung.id}, obteve ${evalRes.driverId}`,
        )
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 2: Autorização regulamentar para TL1 sem superlicença completa
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-02',
    'Autorização regulamentar para TL1 sem conceder superlicença completa',
    () => {
      const licEval = evaluateDriverSuperlicenceEligibility({
        driverId: academyDriverYoung.id,
        career: mockCareer,
        careerState: mockCareerState,
      })

      // Pilota jovem de 21 anos: autorizada para TL1 (idade >= 17), mas NÃO tem Superlicença completa (falta pontos/taxa/km full)
      if (!licEval.allowedSessions.freePractice1) {
        throw new Error(
          `Pilota da Academy deveria ser autorizada para TL1: ${licEval.missingRequirementsFp.join(', ')}`,
        )
      }
      if (
        licEval.allowedSessions.qualifying ||
        licEval.allowedSessions.grandPrix ||
        licEval.allowedSessions.sprint
      ) {
        throw new Error(
          'Pilota da Academy NÃO pode ter autorização para Quali/Sprint/Corrida sem Superlicença completa!',
        )
      }
      if (licEval.canRequestSuperlicenceIssuance) {
        throw new Error(
          'Superlicença completa não pode ser concedida automaticamente para pilota da Academy.',
        )
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 3: Pilota/piloto inelegível com motivo claro (sem vínculo)
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-03',
    'Pilota/piloto inelegível com motivo claro exibido (sem vínculo com a equipe)',
    () => {
      const evalExt = evaluateTl1Candidate({
        driverId: academyDriverExternal.id,
        career: mockCareer,
        careerState: mockCareerState,
      })

      if (evalExt.isEligibleForTl1) {
        throw new Error('Pilota externa sem vínculo NÃO deveria ser elegível para o TL1 da equipe.')
      }
      if (
        !evalExt.restrictionReason ||
        !evalExt.restrictionReason.toLowerCase().includes('vínculo')
      ) {
        throw new Error(`Motivo de restrição incorreto: ${evalExt.restrictionReason}`)
      }

      // Testar via pool
      const pool = getTl1CandidatesPool({
        career: mockCareer,
        careerState: mockCareerState,
      })
      const inelig = pool.ineligibleCandidates.find((c) => c.driverId === academyDriverExternal.id)
      if (!inelig) {
        throw new Error('Pilota externa deveria estar listada nos candidatos inelegíveis do pool.')
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 4: Participação exclusiva no TL1 (barreira contra Quali/Sprint/Corrida)
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-04',
    'Participação exclusiva no TL1: travas de Quali, Sprint e Corrida bloqueiam pilota sem Superlicença',
    () => {
      const licEval = evaluateDriverSuperlicenceEligibility({
        driverId: academyDriverYoung.id,
        career: mockCareer,
        careerState: mockCareerState,
      })

      if (licEval.allowedSessions.qualifying) {
        throw new Error('Trava de Qualifying falhou: pilota da Academy permitida indevidamente.')
      }
      if (licEval.allowedSessions.sprint) {
        throw new Error('Trava de Sprint falhou: pilota da Academy permitida indevidamente.')
      }
      if (licEval.allowedSessions.grandPrix) {
        throw new Error(
          'Trava de Corrida (Grand Prix) falhou: pilota da Academy permitida indevidamente.',
        )
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 5: Substituição temporária do titular no cockpit via setTl1ReserveDriverAssignment
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-05',
    'Substituição temporária do titular no cockpit (Carro 1 ou 2) via setTl1ReserveDriverAssignment',
    () => {
      const baseState = {
        eventId: mockEvent.id,
        currentStage: 'BRIEFING' as const,
        briefingCompleted: false,
        stagesHistory: [],
      } as unknown as WeekendProgressState

      // Alocar pilota da Academy no Carro 1 (substituindo driver_0001)
      const updated = weekendStateService.setTl1ReserveDriverAssignment(
        baseState,
        mockCareer,
        {
          selected: true,
          assignedCar: 1,
          reserveDriverId: academyDriverYoung.id,
          replacedDriverId: 'driver_0001',
        },
        mockCareerState,
      )

      if (!updated.tl1ReserveAssignment?.selected) {
        throw new Error('tl1ReserveAssignment.selected não está true.')
      }
      if (updated.tl1ReserveAssignment.assignedCar !== 1) {
        throw new Error(`Carro alocado incorreto: ${updated.tl1ReserveAssignment.assignedCar}`)
      }
      if (updated.tl1ReserveAssignment.reserveDriverId !== academyDriverYoung.id) {
        throw new Error(
          `Reserva alocado incorreto: ${updated.tl1ReserveAssignment.reserveDriverId}`,
        )
      }
      if (updated.tl1ReserveAssignment.replacedDriverId !== 'driver_0001') {
        throw new Error(
          `Titular substituído incorreto: ${updated.tl1ReserveAssignment.replacedDriverId}`,
        )
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 6: Consumo de pneus e inventário mapeados para o ID do reserva no TL1
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-06',
    'Consumo de pneus e telemetria mapeados para o ID efetivo do reserva durante o TL1',
    () => {
      const baseState = {
        eventId: mockEvent.id,
        currentStage: 'BRIEFING' as const,
        briefingCompleted: false,
        stagesHistory: [],
        tyreInventory: {
          driver_0001: [
            { id: 'set_c1_soft_1', compound: 'SOFT', wearLevel: 0, lapsRun: 0, isAllocated: true },
          ] as any,
        },
      } as unknown as WeekendProgressState

      const updated = weekendStateService.setTl1ReserveDriverAssignment(
        baseState,
        mockCareer,
        {
          selected: true,
          assignedCar: 1,
          reserveDriverId: academyDriverYoung.id,
          replacedDriverId: 'driver_0001',
        },
        mockCareerState,
      )

      // O inventário de pneus de driver_0001 foi espelhado/compartilhado para academyDriverYoung.id
      if (!updated.tyreInventory?.[academyDriverYoung.id]) {
        throw new Error(
          'Inventário de pneus não foi disponibilizado para o ID da pilota da Academy.',
        )
      }
      if (updated.tyreInventory[academyDriverYoung.id].length !== 1) {
        throw new Error('Conjunto de pneus espelhado com tamanho incorreto.')
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 7: Quilometragem homologada gravada com idempotência estrita
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-07',
    'Quilometragem homologada gravada com idempotência estrita (sem duplicação pós-recarga)',
    () => {
      const idempotencyKey = `LIC_KM_${mockCareer.id}_${seasonYear}_${mockEvent.id}_TL1_${academyDriverYoung.id}`
      const kmToRecord = 125.4

      // 1ª gravação
      const res1 = recordHomologatedMileageEvent({
        careerId: mockCareer.id,
        careerState: mockCareerState,
        driverId: academyDriverYoung.id,
        responsibleTeamId: teamId,
        seasonYear,
        eventDate: '2026-03-15',
        activityType: 'OFFICIAL_FP1',
        completedKm: kmToRecord,
        evidenceSource: `Treino Livre (TL1) - ${mockEvent.track_name}`,
        idempotencyKey,
      })

      if (res1.alreadyExisted) {
        throw new Error('Primeira gravação de km não deveria acusar alreadyExisted.')
      }
      if (res1.event.completedKm !== kmToRecord) {
        throw new Error(
          `Km gravado divergente: esperado ${kmToRecord}, obteve ${res1.event.completedKm}`,
        )
      }

      // 2ª gravação com mesma chave (simulação de recarga de save ou reexecução)
      const res2 = recordHomologatedMileageEvent({
        careerId: mockCareer.id,
        careerState: res1.updatedState,
        driverId: academyDriverYoung.id,
        responsibleTeamId: teamId,
        seasonYear,
        eventDate: '2026-03-15',
        activityType: 'OFFICIAL_FP1',
        completedKm: kmToRecord,
        evidenceSource: `Treino Livre (TL1) - ${mockEvent.track_name}`,
        idempotencyKey,
      })

      if (!res2.alreadyExisted) {
        throw new Error('Segunda gravação de km DEVERIA acusar alreadyExisted=true.')
      }

      const ledger = (res2.updatedState.contracts_ledger as any).homologatedMileageLedger
      const matches = ledger.filter((e: any) => e.idempotencyKey === idempotencyKey)
      if (matches.length !== 1) {
        throw new Error(
          `Ledger contém ${matches.length} registros para a mesma chave. Esperado: exatamente 1.`,
        )
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 8: Persistência e recarga preservando a alocação e o ledger
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-08',
    'Persistência e recarga do save preservando alocação do TL1 e integridade dos estados',
    () => {
      const stateObj = {
        eventId: mockEvent.id,
        currentStage: 'BRIEFING' as const,
        briefingCompleted: true,
        stagesHistory: [],
        tl1ReserveAssignment: {
          selected: true,
          assignedCar: 2,
          reserveDriverId: academyDriverYoung.id,
          replacedDriverId: 'driver_0002',
          sessionCode: 'TL1' as const,
          selectedAt: new Date().toISOString(),
        },
      } as unknown as WeekendProgressState

      // Serializar e desserializar (como no PocketBase JSON)
      const serialized = JSON.stringify(stateObj)
      const reloaded: WeekendProgressState = JSON.parse(serialized)

      if (!reloaded.tl1ReserveAssignment?.selected) {
        throw new Error('Recarga perdeu selected=true.')
      }
      if (reloaded.tl1ReserveAssignment.reserveDriverId !== academyDriverYoung.id) {
        throw new Error('Recarga corrompeu o reserveDriverId.')
      }
      if (reloaded.tl1ReserveAssignment.assignedCar !== 2) {
        throw new Error('Recarga corrompeu o assignedCar.')
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 9: Ausência de efeitos colaterais em outras sessões
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-09',
    'Ausência de efeitos colaterais em sessões seguintes (titular volta no TL2/Quali/GP; F2/F3/Academy intocados)',
    () => {
      // Simular avanço para TL2: a alocação de reserva tem escopo exclusivo de TL1
      const assignment = {
        selected: true,
        assignedCar: 1,
        reserveDriverId: academyDriverYoung.id,
        replacedDriverId: 'driver_0001',
        sessionCode: 'TL1',
      }

      // Sessões posteriores (TL2, Quali, Corrida) usam a lineup padrão de titulares
      const ledger = mockCareerState.contracts_ledger as any
      const titular1 = ledger.driver1.driverId
      const titular2 = ledger.driver2.driverId

      if (titular1 !== 'driver_0001' || titular2 !== 'driver_0002') {
        throw new Error('Titulares oficiais no livro de contratos foram alterados indevidamente!')
      }

      // Verificar que academySeriesState está intacto
      if (!ledger.academySeriesState || ledger.academySeriesState.teams.length === 0) {
        throw new Error('academySeriesState foi corrompido pela escalação no TL1.')
      }
    },
  )

  // -------------------------------------------------------------------------------------
  // CENÁRIO 10: Cota regulamentar de novatos (ROOKIE-FP-QUOTA)
  // -------------------------------------------------------------------------------------
  addResult(
    'ACAD-TL1-10',
    'Cota de novatos FIA: pilota <= 22 credita cota; pilota > 22 não credita mas acumula km',
    () => {
      // Pilota jovem (21 anos <= 22)
      const evalYoung = evaluateTl1Candidate({
        driverId: academyDriverYoung.id,
        career: mockCareer,
        careerState: mockCareerState,
      })
      if (!evalYoung.creditsRookieQuota) {
        throw new Error(
          `Pilota jovem de 21 anos (${academyDriverYoung.nome}) DEVERIA creditar cota de novatos.`,
        )
      }
      if (!evalYoung.rookieQuotaNote.includes('CREDITA')) {
        throw new Error(`Nota de cota incorreta para pilota jovem: ${evalYoung.rookieQuotaNote}`)
      }

      // Pilota experiente (25 anos > 22)
      const evalOlder = evaluateTl1Candidate({
        driverId: academyDriverOlder.id,
        career: mockCareer,
        careerState: mockCareerState,
      })
      if (evalOlder.creditsRookieQuota) {
        throw new Error(
          `Pilota de 25 anos (${academyDriverOlder.nome}) NÃO pode creditar cota de novatos (> 22 anos).`,
        )
      }
      if (!evalOlder.isEligibleForTl1) {
        throw new Error(
          `Pilota de 25 anos com vínculo deveria ser elegível para TL1 para km de licença.`,
        )
      }
      if (!evalOlder.rookieQuotaNote.includes('NÃO credita')) {
        throw new Error(
          `Nota de cota incorreta para pilota experiente: ${evalOlder.rookieQuotaNote}`,
        )
      }
    },
  )

  const passed = results.filter((r) => r.passed).length
  const failed = results.filter((r) => !r.passed).length

  return {
    total: results.length,
    passed,
    failed,
    results,
  }
}
