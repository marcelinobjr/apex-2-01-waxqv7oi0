/**
 * APEX GP Manager 2.0 — isolatedPuIntegrityTests.ts
 *
 * Suíte de Testes Isolados de Integridade de Escopo e Troca de Motores (HOTFIX PU-INTEGRITY-A)
 *
 * Cenários de Teste:
 * - SCOPE-01: Equipes A e B, cada uma com PU instalada no cockpit 1.
 *             Trocar a PU de A altera SOMENTE o inventário de A; B permanece idêntica
 *             (id, is_installed, car_index, histórico, condição, km).
 * - SCOPE-02: Instalar em A uma unidade de B é rejeitado sem alterações — incluindo
 *             o caso em que a unidade de B já está instalada no cockpit 1
 *             (o early return "já instalada" NÃO contorna a validação de equipe).
 * - SCOPE-03: Repetir instalação válida não duplica efeitos (idempotente);
 *             Fixture com DUAS PUs instaladas no mesmo escopo lança erro de integridade
 *             sem remover nenhuma arbitrariamente.
 */

import {
  teamManagementService,
  CarComponentRecord,
  SeasonEventRecord,
} from '@/services/teamManagement'
import { careerService, CareerRecord, CareerReceiptRecord } from '@/services/career'
import pb from '@/lib/pocketbase/client'

export interface PuIntegrityScenarioResult {
  code?: 'SCOPE-01' | 'SCOPE-02' | 'SCOPE-03'
  scenarioId?: string
  title?: string
  description?: string
  passed: boolean
  message?: string
  details?: string | Record<string, unknown>
  diagnostics?: Record<string, unknown>
}

export interface PuIntegrityTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: PuIntegrityScenarioResult[]
}

export async function executePuIntegrityTestSuite(): Promise<PuIntegrityTestSuiteReport> {
  return runPuIntegritySuite()
}

export async function runPuIntegritySuite(): Promise<PuIntegrityTestSuiteReport> {
  const scenarios: PuIntegrityScenarioResult[] = []

  function register(
    code: 'SCOPE-01' | 'SCOPE-02' | 'SCOPE-03',
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) {
    scenarios.push({ code, title, passed, message, details })
  }

  // Backup dos métodos do PocketBase e careerService
  const originalGetOne = pb.collection('car_components').getOne
  const originalGetFullList = pb.collection('car_components').getFullList
  const originalUpdate = pb.collection('car_components').update
  const originalCreateReceipt = pb.collection('career_receipts').create
  const originalGetCareerById = careerService.getCareerById
  const originalAuthStoreRecord = pb.authStore.record

  // Mock de autenticação
  ;(pb.authStore as any).record = { id: 'usr_pu_integrity_test' }

  try {
    // =========================================================================
    // SCOPE-01: Equipes A e B, cada uma com PU instalada no cockpit 1.
    // Trocar a PU de A altera SOMENTE o inventário de A; B permanece idêntica.
    // =========================================================================
    {
      const careerId = 'car_scope_01'
      const teamA = 'team_ferrari'
      const teamB = 'team_mercedes'

      const mockCareer: Partial<CareerRecord> = {
        id: careerId,
        managed_team_id: teamA,
        current_year: 2026,
        rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as any,
      }

      careerService.getCareerById = async (id: string) => {
        if (id === careerId) return mockCareer as CareerRecord
        throw new Error('Career not found')
      }

      // Componentes de teste
      // Equipe A: PU-1 ativa no Carro 1, PU-2 no banco
      const puA1: CarComponentRecord = {
        id: 'pu_A_1',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamA,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Ferrari #1',
        level: 1,
        condition_pct: 78.5,
        engine_unit_number: 1,
        physical_serial: 'PU-A-1-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0001',
        manufacturer_id: 'ENG-FERRARI',
        status: 'ACTIVE_INSTALLED',
        mileage_km: 950,
        penalty_incurred: false,
        is_installed: true,
        usage_history: [],
        installation_history: [
          {
            car_index: 1,
            action: 'INITIAL_INSTALL',
            timestamp: '2026-03-01T10:00:00.000Z',
            reason: 'Instalação inicial',
          },
        ],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      const puA2: CarComponentRecord = {
        id: 'pu_A_2',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamA,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Ferrari #2',
        level: 1,
        condition_pct: 100,
        engine_unit_number: 2,
        physical_serial: 'PU-A-2-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0001',
        manufacturer_id: 'ENG-FERRARI',
        status: 'AVAILABLE_BENCH',
        mileage_km: 0,
        penalty_incurred: false,
        is_installed: false,
        usage_history: [],
        installation_history: [],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      // Equipe B: PU-1 ativa no Carro 1
      const puB1: CarComponentRecord = {
        id: 'pu_B_1',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamB,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Mercedes #1',
        level: 1,
        condition_pct: 85.0,
        engine_unit_number: 1,
        physical_serial: 'PU-B-1-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0003',
        manufacturer_id: 'ENG-MERCEDES',
        status: 'ACTIVE_INSTALLED',
        mileage_km: 620,
        penalty_incurred: false,
        is_installed: true,
        usage_history: [],
        installation_history: [
          {
            car_index: 1,
            action: 'INITIAL_INSTALL',
            timestamp: '2026-03-01T10:00:00.000Z',
            reason: 'Instalação inicial',
          },
        ],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      const puB1SnapshotBefore = JSON.stringify(puB1)

      const store = new Map<string, CarComponentRecord>([
        [puA1.id, { ...puA1 }],
        [puA2.id, { ...puA2 }],
        [puB1.id, { ...puB1 }],
      ])

      // Wire PocketBase mocks
      pb.collection('car_components').getOne = (async (id: string) => {
        const item = store.get(id)
        if (!item) throw new Error(`Not found: ${id}`)
        return JSON.parse(JSON.stringify(item))
      }) as any

      pb.collection('car_components').getFullList = (async (options?: { filter?: string }) => {
        const filter = options?.filter || ''
        const list = Array.from(store.values())
        return list
          .filter((item) => {
            if (filter.includes(`career_id = "${careerId}"`) && item.career_id !== careerId)
              return false
            if (filter.includes('is_installed = true') && !item.is_installed) return false
            if (filter.includes('component_type = "engine"') && item.component_type !== 'engine')
              return false
            const carMatch = filter.match(/car_index = (\d+)/)
            if (carMatch && item.car_index !== Number(carMatch[1])) return false
            const teamMatch = filter.match(/team_id = "([^"]+)"/)
            if (teamMatch && item.team_id !== teamMatch[1]) return false
            return true
          })
          .map((i) => JSON.parse(JSON.stringify(i)))
      }) as any

      pb.collection('car_components').update = (async (id: string, data: any) => {
        const current = store.get(id)
        if (!current) throw new Error(`Not found: ${id}`)
        const updated = { ...current, ...data }
        store.set(id, updated)
        return JSON.parse(JSON.stringify(updated))
      }) as any

      // Executa a substituição na Equipe A: instalar puA2 no Carro 1
      const result = await teamManagementService.substituteEngineUnit({
        careerId,
        carIndex: 1,
        targetComponentId: puA2.id,
        teamId: teamA,
        reason: 'Teste SCOPE-01: Substituição na equipe A',
      })

      const puA1After = store.get(puA1.id)!
      const puA2After = store.get(puA2.id)!
      const puB1After = store.get(puB1.id)!

      // Verificações Equipe A
      const a1Uninstalled =
        !puA1After.is_installed &&
        puA1After.status === 'AVAILABLE_BENCH' &&
        puA1After.condition_pct === 78.5 &&
        puA1After.mileage_km === 950 &&
        puA1After.installation_history.length === 2 &&
        puA1After.installation_history[1].action === 'REMOVED_TO_BENCH'

      const a2Installed =
        puA2After.is_installed &&
        puA2After.status === 'ACTIVE_INSTALLED' &&
        puA2After.car_index === 1 &&
        puA2After.condition_pct === 100 &&
        puA2After.installation_history.length === 1 &&
        puA2After.installation_history[0].action === 'INSTALLED_TO_CAR'

      // Verificação Equipe B: ESTRITAMENTE IDÊNTICA
      const puB1Unmodified = JSON.stringify(puB1After) === puB1SnapshotBefore

      const passed = a1Uninstalled && a2Installed && puB1Unmodified && Boolean(result.installedUnit)

      register(
        'SCOPE-01',
        'Substituição de PU na Equipe A altera exclusivamente o inventário de A; Equipe B permanece 100% intacta',
        passed,
        passed
          ? 'PASS: PU da Equipe A desinstalada para o banco preservando condição e km; nova PU de A instalada no cockpit 1; PU da Equipe B permaneceu idêntica sem qualquer remoção espúria.'
          : `FAIL: Inconsistência no escopo: a1Uninstalled=${a1Uninstalled}, a2Installed=${a2Installed}, puB1Unmodified=${puB1Unmodified}`,
        {
          a1Uninstalled,
          a2Installed,
          puB1Unmodified,
          resultInstalledId: result.installedUnit.id,
          resultUninstalledId: result.uninstalledUnit?.id,
        },
      )
    }

    // =========================================================================
    // SCOPE-02: Instalar em A uma unidade de B é rejeitado sem alterações —
    // incluindo o caso em que a unidade de B já está instalada no cockpit 1
    // (o early return "já instalada" NÃO contorna a validação de equipe).
    // =========================================================================
    {
      const careerId = 'car_scope_02'
      const teamA = 'team_ferrari'
      const teamB = 'team_mclaren'

      const mockCareer: Partial<CareerRecord> = {
        id: careerId,
        managed_team_id: teamA,
        current_year: 2026,
        rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as any,
      }

      careerService.getCareerById = async (id: string) => {
        if (id === careerId) return mockCareer as CareerRecord
        throw new Error('Career not found')
      }

      // PU do banco da Equipe B
      const puBBench: CarComponentRecord = {
        id: 'pu_B_bench',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamB,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU McLaren #2 (Bench)',
        level: 1,
        condition_pct: 100,
        engine_unit_number: 2,
        physical_serial: 'PU-B-BENCH-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0005',
        manufacturer_id: 'ENG-MERCEDES',
        status: 'AVAILABLE_BENCH',
        mileage_km: 0,
        penalty_incurred: false,
        is_installed: false,
        usage_history: [],
        installation_history: [],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      // PU instalada no Carro 1 da Equipe B
      const puBInstalledCar1: CarComponentRecord = {
        id: 'pu_B_inst_c1',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamB,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU McLaren #1 (Instalado C1)',
        level: 1,
        condition_pct: 90,
        engine_unit_number: 1,
        physical_serial: 'PU-B-INST-C1-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0005',
        manufacturer_id: 'ENG-MERCEDES',
        status: 'ACTIVE_INSTALLED',
        mileage_km: 400,
        penalty_incurred: false,
        is_installed: true,
        usage_history: [],
        installation_history: [],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      const store = new Map<string, CarComponentRecord>([
        [puBBench.id, { ...puBBench }],
        [puBInstalledCar1.id, { ...puBInstalledCar1 }],
      ])

      const storeSnapshotInitial = JSON.stringify(Array.from(store.entries()))

      pb.collection('car_components').getOne = (async (id: string) => {
        const item = store.get(id)
        if (!item) throw new Error(`Not found: ${id}`)
        return JSON.parse(JSON.stringify(item))
      }) as any

      pb.collection('car_components').getFullList = (async (options?: { filter?: string }) => {
        const filter = options?.filter || ''
        const list = Array.from(store.values())
        return list
          .filter((item) => {
            if (filter.includes(`career_id = "${careerId}"`) && item.career_id !== careerId)
              return false
            if (filter.includes('is_installed = true') && !item.is_installed) return false
            if (filter.includes('component_type = "engine"') && item.component_type !== 'engine')
              return false
            const carMatch = filter.match(/car_index = (\d+)/)
            if (carMatch && item.car_index !== Number(carMatch[1])) return false
            const teamMatch = filter.match(/team_id = "([^"]+)"/)
            if (teamMatch && item.team_id !== teamMatch[1]) return false
            return true
          })
          .map((i) => JSON.parse(JSON.stringify(i)))
      }) as any

      let updateCalled = false
      pb.collection('car_components').update = (async (id: string, data: any) => {
        updateCalled = true
        const current = store.get(id)
        if (!current) throw new Error(`Not found: ${id}`)
        const updated = { ...current, ...data }
        store.set(id, updated)
        return JSON.parse(JSON.stringify(updated))
      }) as any

      // Caso A: Tentar instalar em A a PU do banco de B (passando teamId de A explicitamente)
      let rejectedCaseA = false
      let caseAMessage = ''
      try {
        await teamManagementService.substituteEngineUnit({
          careerId,
          carIndex: 1,
          targetComponentId: puBBench.id,
          teamId: teamA,
          reason: 'Tentativa indevida Caso A',
        })
      } catch (err) {
        rejectedCaseA = true
        caseAMessage = err instanceof Error ? err.message : String(err)
      }

      // Caso B: Tentar instalar em A a PU de B que JÁ ESTÁ INSTALADA no Carro 1 de B!
      // (Testa se o early return "is_installed && car_index === carIndex" NÃO contorna a validação de equipe)
      let rejectedCaseB = false
      let caseBMessage = ''
      try {
        await teamManagementService.substituteEngineUnit({
          careerId,
          carIndex: 1,
          targetComponentId: puBInstalledCar1.id,
          teamId: teamA,
          reason: 'Tentativa indevida Caso B (já instalada no carro 1 da equipe B)',
        })
      } catch (err) {
        rejectedCaseB = true
        caseBMessage = err instanceof Error ? err.message : String(err)
      }

      // Caso C: Omitindo teamId na chamada (deve derivar da managed_team_id = teamA)
      let rejectedCaseC = false
      let caseCMessage = ''
      try {
        await teamManagementService.substituteEngineUnit({
          careerId,
          carIndex: 1,
          targetComponentId: puBInstalledCar1.id,
          // teamId omitido: resolve via career.managed_team_id
          reason: 'Tentativa indevida Caso C (teamId omitido, resolvendo managed_team_id)',
        })
      } catch (err) {
        rejectedCaseC = true
        caseCMessage = err instanceof Error ? err.message : String(err)
      }

      const storeSnapshotFinal = JSON.stringify(Array.from(store.entries()))
      const storeUntouched = storeSnapshotInitial === storeSnapshotFinal && !updateCalled

      const passed =
        rejectedCaseA &&
        rejectedCaseB &&
        rejectedCaseC &&
        caseAMessage.includes('Violação de Integridade de Escopo') &&
        caseBMessage.includes('Violação de Integridade de Escopo') &&
        caseCMessage.includes('Violação de Integridade de Escopo') &&
        storeUntouched

      register(
        'SCOPE-02',
        'Instalação de PU pertencente a outra equipe é rejeitada sem alterações (inclusive quando já instalada no cockpit 1 da equipe de origem)',
        passed,
        passed
          ? 'PASS: Validação estrita de equipe barrou com sucesso tentativas com PU de banco, PU já montada no cockpit 1 (early return não contornou verificação de equipe) e com teamId inferido via managed_team_id. Zero mutações no banco.'
          : `FAIL: rejectedCaseA=${rejectedCaseA}, rejectedCaseB=${rejectedCaseB}, rejectedCaseC=${rejectedCaseC}, storeUntouched=${storeUntouched}`,
        {
          rejectedCaseA,
          caseAMessage,
          rejectedCaseB,
          caseBMessage,
          rejectedCaseC,
          caseCMessage,
          storeUntouched,
          updateCalled,
        },
      )
    }

    // =========================================================================
    // SCOPE-03: Repetir instalação válida não duplica efeitos (idempotente);
    // Fixture com DUAS PUs instaladas no mesmo escopo lança erro de integridade
    // sem remover nenhuma arbitrariamente.
    // =========================================================================
    {
      const careerId = 'car_scope_03'
      const teamA = 'team_redbull'

      const mockCareer: Partial<CareerRecord> = {
        id: careerId,
        managed_team_id: teamA,
        current_year: 2026,
        rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as any,
      }

      careerService.getCareerById = async (id: string) => {
        if (id === careerId) return mockCareer as CareerRecord
        throw new Error('Career not found')
      }

      // PU-1 instalada no Carro 1 de teamA
      const pu1: CarComponentRecord = {
        id: 'pu_RB_1',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamA,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Red Bull #1',
        level: 1,
        condition_pct: 92.0,
        engine_unit_number: 1,
        physical_serial: 'PU-RB-1-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0007',
        manufacturer_id: 'ENG-HONDA',
        status: 'ACTIVE_INSTALLED',
        mileage_km: 310,
        penalty_incurred: false,
        is_installed: true,
        usage_history: [],
        installation_history: [
          {
            car_index: 1,
            action: 'INITIAL_INSTALL',
            timestamp: '2026-03-01T10:00:00.000Z',
            reason: 'Instalação inicial',
          },
        ],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      const store = new Map<string, CarComponentRecord>([[pu1.id, { ...pu1 }]])

      let updateCallsCount = 0
      pb.collection('car_components').getOne = (async (id: string) => {
        const item = store.get(id)
        if (!item) throw new Error(`Not found: ${id}`)
        return JSON.parse(JSON.stringify(item))
      }) as any

      pb.collection('car_components').getFullList = (async (options?: { filter?: string }) => {
        const filter = options?.filter || ''
        const list = Array.from(store.values())
        return list
          .filter((item) => {
            if (filter.includes(`career_id = "${careerId}"`) && item.career_id !== careerId)
              return false
            if (filter.includes('is_installed = true') && !item.is_installed) return false
            if (filter.includes('component_type = "engine"') && item.component_type !== 'engine')
              return false
            const carMatch = filter.match(/car_index = (\d+)/)
            if (carMatch && item.car_index !== Number(carMatch[1])) return false
            const teamMatch = filter.match(/team_id = "([^"]+)"/)
            if (teamMatch && item.team_id !== teamMatch[1]) return false
            return true
          })
          .map((i) => JSON.parse(JSON.stringify(i)))
      }) as any

      pb.collection('car_components').update = (async (id: string, data: any) => {
        updateCallsCount++
        const current = store.get(id)
        if (!current) throw new Error(`Not found: ${id}`)
        const updated = { ...current, ...data }
        store.set(id, updated)
        return JSON.parse(JSON.stringify(updated))
      }) as any

      // 1. Testar Idempotência: pu1 já está instalada no Carro 1 de teamA
      const idempotencyRes = await teamManagementService.substituteEngineUnit({
        careerId,
        carIndex: 1,
        targetComponentId: pu1.id,
        teamId: teamA,
        reason: 'Reinstalação idempotente',
      })

      const isIdempotent =
        idempotencyRes.installedUnit.id === pu1.id &&
        idempotencyRes.uninstalledUnit === null &&
        updateCallsCount === 0

      // 2. Testar Inconsistência de Integridade (>1 PUs instaladas no mesmo escopo)
      // Adiciona uma segunda PU instalada simultaneamente para o mesmo carro 1 da mesma equipe
      const puCorrupt: CarComponentRecord = {
        id: 'pu_RB_corrupt_duplicate',
        career_id: careerId,
        user_id: 'usr_pu_integrity_test',
        team_id: teamA,
        car_index: 1,
        component_type: 'engine',
        component_name: 'PU Red Bull Fantasma #99',
        level: 1,
        condition_pct: 100,
        engine_unit_number: 99,
        physical_serial: 'PU-RB-CORRUPT-SERIAL',
        season_year: 2026,
        driver_id: 'driver_0007',
        manufacturer_id: 'ENG-HONDA',
        status: 'ACTIVE_INSTALLED',
        mileage_km: 0,
        penalty_incurred: false,
        is_installed: true,
        usage_history: [],
        installation_history: [],
        created: '2026-03-01T00:00:00.000Z',
        updated: '2026-03-01T00:00:00.000Z',
      }

      store.set(puCorrupt.id, puCorrupt)

      let integrityCheckFailed = false
      let integrityErrorMessage = ''
      try {
        await teamManagementService.substituteEngineUnit({
          careerId,
          carIndex: 1,
          targetComponentId: pu1.id,
          teamId: teamA,
          reason: 'Tentativa sob estado inconsistente com 2 PUs instaladas',
        })
      } catch (err) {
        integrityCheckFailed = true
        integrityErrorMessage = err instanceof Error ? err.message : String(err)
      }

      // Certifica que nenhuma das duas unidades foi desinstalada ou modificada
      const pu1After = store.get(pu1.id)!
      const puCorruptAfter = store.get(puCorrupt.id)!
      const neitherRemoved = pu1After.is_installed && puCorruptAfter.is_installed

      const passed =
        isIdempotent &&
        integrityCheckFailed &&
        integrityErrorMessage.includes('Erro de integridade: mais de uma PU instalada') &&
        neitherRemoved &&
        updateCallsCount === 0

      register(
        'SCOPE-03',
        'Idempotência comprovada (zero writes ao repetir instalação) e detecção estrita de integridade para múltiplas PUs ativas no mesmo escopo sem remoção arbitrária',
        passed,
        passed
          ? 'PASS: Reinstalação de PU já montada retornou antecipadamente sem gravar. Fixture com 2 PUs instaladas lançou erro de integridade de escopo sem desinstalar arbitrariamente nenhuma unidade.'
          : `FAIL: isIdempotent=${isIdempotent}, integrityCheckFailed=${integrityCheckFailed}, neitherRemoved=${neitherRemoved}, updateCallsCount=${updateCallsCount}`,
        {
          isIdempotent,
          integrityCheckFailed,
          integrityErrorMessage,
          neitherRemoved,
          updateCallsCount,
        },
      )
    }
  } finally {
    // Restauração rigorosa dos mocks
    pb.collection('car_components').getOne = originalGetOne
    pb.collection('car_components').getFullList = originalGetFullList
    pb.collection('car_components').update = originalUpdate
    pb.collection('career_receipts').create = originalCreateReceipt
    careerService.getCareerById = originalGetCareerById
    ;(pb.authStore as any).record = originalAuthStoreRecord
  }

  const passedCount = scenarios.filter((s) => s.passed).length
  const allPassed = passedCount === scenarios.length && scenarios.length === 3

  return {
    suiteName: 'HOTFIX PU-INTEGRITY-A Suite',
    version: 'v0.0.226',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed: passedCount,
    totalChecks: scenarios.length,
    scenarios,
  }
}

/**
 * PU-INTEGRITY-C1: Suíte de Integridade de Uso Individual de PUs no Fechamento do GP.
 * Testa cenários PU-USE-01 a PU-USE-06:
 * - PU-USE-01: Prova de 5 km/volta: Humano C1 (60 laps = 300km), Humano C2 (DNF 20 laps = 100km),
 *              IA C1 (55 laps = 275km), IA C2 (DNS = 0km).
 * - PU-USE-02: Paridade Humano × IA com entradas equivalentes; PUs reserva e outras carreiras intactas.
 * - PU-USE-03: Idempotência estrita: reprocessar o fechamento 10× não duplica km, condição nem contagem de eventos.
 * - PU-USE-04: Associação de sessão: uso vai para a PU instalada no momento do GP; instalar nova PU e
 *              reprocessar não atribui km retroativos à nova.
 * - PU-USE-05: Interrupção/suspensão (RACE_TERMINATED), reconstrução de contexto e retomada sem duplicação.
 * - PU-USE-06: Consulta canônica (getEngineUsageHistory) recupera eventos de UTILIZAÇÃO distinguindo de instalações.
 */
export async function runPuUseIntegritySuite(): Promise<PuIntegrityTestSuiteReport> {
  const scenarios: PuIntegrityScenarioResult[] = []

  function register(
    id: string,
    description: string,
    passed: boolean,
    message: string,
    diagnostics?: Record<string, unknown>,
  ) {
    scenarios.push({
      scenarioId: id,
      description,
      passed,
      message,
      details: diagnostics,
      diagnostics,
    })
  }

  // Backup dos métodos do PocketBase e serviços
  const originalGetOne = pb.collection('car_components').getOne
  const originalGetFullList = pb.collection('car_components').getFullList
  const originalUpdate = pb.collection('car_components').update
  const originalCreate = pb.collection('car_components').create
  const originalCreateReceipt = pb.collection('career_receipts').create
  const originalGetFullListReceipts = pb.collection('career_receipts').getFullList
  const originalGetFirstListItemReceipt = pb.collection('career_receipts').getFirstListItem
  const originalGetCareerById = careerService.getCareerById
  const originalAuthStoreRecord = pb.authStore.record

  try {
    ;(pb.authStore as any).record = { id: 'usr_test_pu_c1' }

    // Helpers para provisionar ambiente isolado com 2 equipes e 2 carros por equipe
    const careerId = 'car_test_pu_use_c1'
    const teamHuman = 'team_ferrari'
    const teamAi = 'team_mercedes'
    const otherCareerId = 'car_other_unrelated'

    const testCareer: CareerRecord = {
      id: careerId,
      user_id: 'usr_test_pu_c1',
      name: 'Gestor Teste C1',
      initial_year: 2026,
      current_year: 2026,
      universe_type: '22',
      manager_archetype_id: 'engineer',
      managed_team_id: teamHuman,
      managed_team_power_factor: 100,
      master_seed: 'SEED_PU_TEST',
      rules_frozen: { rulesetVersion: '2026.1_PROVISIONAL' } as any,
      teams_config_frozen: [
        {
          teamId: teamHuman,
          teamName: 'Ferrari',
          teamCode: 'FER',
          driver1Id: 'driver_0001',
          driver2Id: 'driver_0002',
          engineId: 'ENG-FERRARI',
          powerFactor: 1.0,
        },
        {
          teamId: teamAi,
          teamName: 'Mercedes',
          teamCode: 'MER',
          driver1Id: 'driver_0003',
          driver2Id: 'driver_0004',
          engineId: 'ENG-MERCEDES',
          powerFactor: 1.0,
        },
      ],
      created: '2026-01-01T00:00:00.000Z',
      updated: '2026-01-01T00:00:00.000Z',
    }

    careerService.getCareerById = async (id: string) => {
      if (id === careerId) return testCareer
      throw new Error('Carreira não encontrada')
    }

    // Armazenamento em memória para car_components e career_receipts
    const componentStore = new Map<string, CarComponentRecord>()
    const receiptStore = new Map<string, CareerReceiptRecord>()

    pb.collection('car_components').getOne = async <T = CarComponentRecord>(id: string) => {
      const item = componentStore.get(id)
      if (!item) throw new Error(`Componente ${id} não encontrado`)
      return JSON.parse(JSON.stringify(item)) as T
    }

    pb.collection('car_components').getFullList = async <T = CarComponentRecord>(options?: any) => {
      let list = Array.from(componentStore.values())
      if (options?.filter) {
        const filterStr: string = options.filter
        if (filterStr.includes('career_id = "') && !filterStr.includes('career_id != "')) {
          const match = filterStr.match(/career_id = "([^"]+)"/)
          if (match) list = list.filter((c) => c.career_id === match[1])
        }
        if (filterStr.includes('team_id = "')) {
          const match = filterStr.match(/team_id = "([^"]+)"/)
          if (match) list = list.filter((c) => c.team_id === match[1])
        }
        if (filterStr.includes('component_type = "engine"')) {
          list = list.filter((c) => c.component_type === 'engine')
        }
        if (filterStr.includes('is_installed = true')) {
          list = list.filter((c) => c.is_installed === true)
        }
        if (filterStr.includes('is_installed = false')) {
          list = list.filter((c) => c.is_installed === false)
        }
        if (filterStr.includes('season_year = 2026')) {
          list = list.filter((c) => c.season_year === 2026)
        }
      }
      return JSON.parse(JSON.stringify(list)) as T[]
    }

    pb.collection('car_components').create = async <T = CarComponentRecord>(data: any) => {
      const id = data.id || `comp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      const record: CarComponentRecord = {
        ...data,
        id,
        created: new Date().toISOString(),
        updated: new Date().toISOString(),
      }
      componentStore.set(id, record)
      return JSON.parse(JSON.stringify(record)) as T
    }

    pb.collection('car_components').update = async <T = CarComponentRecord>(
      id: string,
      data: any,
    ) => {
      const existing = componentStore.get(id)
      if (!existing) throw new Error(`Componente ${id} não encontrado para update`)
      const updated: CarComponentRecord = {
        ...existing,
        ...data,
        updated: new Date().toISOString(),
      }
      componentStore.set(id, updated)
      return JSON.parse(JSON.stringify(updated)) as T
    }

    pb.collection('career_receipts').create = async <T = CareerReceiptRecord>(data: any) => {
      const id = `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
      const record: CareerReceiptRecord = {
        ...data,
        id,
        created: new Date().toISOString(),
      }
      receiptStore.set(data.idempotency_key, record)
      return JSON.parse(JSON.stringify(record)) as T
    }

    pb.collection('career_receipts').getFullList = async <T = CareerReceiptRecord>(
      options?: any,
    ) => {
      let list = Array.from(receiptStore.values())
      if (options?.filter) {
        const filterStr: string = options.filter
        const match = filterStr.match(/idempotency_key = "([^"]+)"/)
        if (match) {
          list = list.filter((r) => r.idempotency_key === match[1])
        }
      }
      return JSON.parse(JSON.stringify(list)) as T[]
    }

    pb.collection('career_receipts').getFirstListItem = async <T = CareerReceiptRecord>(
      filterStr: string,
    ) => {
      const match = filterStr.match(/idempotency_key = "([^"]+)"/)
      if (match) {
        const found = receiptStore.get(match[1])
        if (found) return JSON.parse(JSON.stringify(found)) as T
      }
      throw new Error('Not found')
    }

    // Criar PUs reais usando ensureAllCompetitorsEngineInventory para provisionar
    await teamManagementService.ensureAllCompetitorsEngineInventory(testCareer, 2026)

    // Garantir que as equipes teamHuman e teamAi têm exatamente 4 PUs cada (2 instaladas, 2 reservas)
    const humanPus = Array.from(componentStore.values()).filter(
      (c) => c.career_id === careerId && c.team_id === teamHuman && c.component_type === 'engine',
    )
    const aiPus = Array.from(componentStore.values()).filter(
      (c) => c.career_id === careerId && c.team_id === teamAi && c.component_type === 'engine',
    )

    // Também provisionar uma PU em outra carreira para verificar isolamento (PU-USE-02)
    const otherCareerPu: CarComponentRecord = {
      id: 'comp_other_pu_99',
      career_id: otherCareerId,
      user_id: 'usr_test_pu_c1',
      team_id: teamHuman,
      car_index: 1,
      component_type: 'engine',
      component_name: 'PU Outra Carreira #1',
      level: 1,
      condition_pct: 100,
      engine_unit_number: 1,
      physical_serial: 'PU-OTHER-SERIAL-1',
      season_year: 2026,
      driver_id: 'driver_other',
      manufacturer_id: 'ENG-FERRARI',
      status: 'ACTIVE_INSTALLED',
      mileage_km: 0,
      penalty_incurred: false,
      is_installed: true,
      usage_history: [],
      installation_history: [],
      created: '2026-01-01T00:00:00.000Z',
      updated: '2026-01-01T00:00:00.000Z',
    }
    componentStore.set(otherCareerPu.id, otherCareerPu)

    // Identificar as PUs instaladas nos carros 1 e 2 das equipes Humano e IA
    const humanCar1Pu = humanPus.find((c) => c.car_index === 1 && c.is_installed)!
    const humanCar2Pu = humanPus.find((c) => c.car_index === 2 && c.is_installed)!
    const humanReservePu = humanPus.find((c) => !c.is_installed)!

    const aiCar1Pu = aiPus.find((c) => c.car_index === 1 && c.is_installed)!
    const aiCar2Pu = aiPus.find((c) => c.car_index === 2 && c.is_installed)!
    const aiReservePu = aiPus.find((c) => !c.is_installed)!

    // Evento canônico de teste: Circuito de 5.0 km, 60 voltas previstas (Total nominal = 300 km)
    const testEvent: SeasonEventRecord = {
      id: 'event_test_gp_01',
      season_id: 'season_test_2026',
      career_id: careerId,
      user_id: 'usr_test_pu_c1',
      round: 1,
      circuit_id: 'spa',
      track_name: 'Circuito Teste 5km',
      country_code: 'BEL',
      status: 'SCHEDULED',
      weekend_format: 'CONVENTIONAL',
      results: null,
      created: '2026-01-01T00:00:00.000Z',
      updated: '2026-01-01T00:00:00.000Z',
    }

    // =========================================================================
    // PU-USE-01: Prova com circuito de 5 km (Fixture Canônica dos 4 carros):
    // Humano C1: concluiu 60 voltas -> 300 km
    // Humano C2: concluiu 55 voltas (retardatário classificado, sem abandono) -> 275 km
    // IA C1: abandonou após 20 voltas (DNF) -> 100 km
    // IA C2: não entrou em pista (DNS) -> 0 km
    // =========================================================================
    {
      const driverResults = [
        { driverId: humanCar1Pu.driver_id, status: 'FINISHED', lapsCompleted: 60, dnfLap: null },
        { driverId: humanCar2Pu.driver_id, status: 'FINISHED', lapsCompleted: 55, dnfLap: null },
        { driverId: aiCar1Pu.driver_id, status: 'DNF_MECHANICAL', dnfLap: 20 },
        { driverId: aiCar2Pu.driver_id, status: 'DNS', dnfLap: null },
      ]

      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: testEvent,
        sessionType: 'RACE',
        circuitLaps: 60,
        lapKm: 5.0,
        driverResults,
        operatingTempC: 110,
        stressLevel: 'BALANCED',
      })

      const h1 = componentStore.get(humanCar1Pu.id)!
      const h2 = componentStore.get(humanCar2Pu.id)!
      const a1 = componentStore.get(aiCar1Pu.id)!
      const a2 = componentStore.get(aiCar2Pu.id)!

      const h1Km = h1.mileage_km
      const h2Km = h2.mileage_km
      const a1Km = a1.mileage_km
      const a2Km = a2.mileage_km

      // Conferir distâncias exatas esperadas
      // Humano C1 = 300 km (60 laps)
      // Humano C2 = 275 km (55 laps, retardatário sem abandono - NÃO recebe a distância cheia do vencedor)
      // IA C1 = 100 km (20 laps DNF)
      // IA C2 = 0 km (DNS)
      const distPassed = h1Km === 300 && h2Km === 275 && a1Km === 100 && a2Km === 0

      // Desgaste: h1 teve desgaste proporcional a 300km, h2 a 275km, a1 a 100km, a2 zero desgaste
      const wearH1 = Math.round((100 - h1.condition_pct) * 10) / 10
      const wearH2 = Math.round((100 - h2.condition_pct) * 10) / 10
      const wearA1 = Math.round((100 - a1.condition_pct) * 10) / 10
      const wearA2 = Math.round((100 - a2.condition_pct) * 10) / 10

      const wearPassed =
        wearH1 > 0 && wearH2 > 0 && wearA1 > 0 && wearA2 === 0 && wearH1 > wearH2 && wearH2 > wearA1

      const p1Passed = distPassed && wearPassed

      register(
        'PU-USE-01',
        'Quilometragem e desgaste individual por carro: Humano C1 (60 voltas = 300 km), Humano C2 retardatário classificado (55 voltas = 275 km), IA C1 DNF (20 voltas = 100 km), IA C2 DNS (0 km)',
        p1Passed,
        p1Passed
          ? `PASS: Distâncias atribuídas exatamente conforme voltas reais: H1 (60 laps)=${h1Km}km (-${wearH1.toFixed(1)}%), H2 (55 laps)=${h2Km}km (-${wearH2.toFixed(1)}%), IA1 (20 laps)=${a1Km}km (-${wearA1.toFixed(1)}%), IA2 (DNS)=${a2Km}km (0% desgaste). Retardatário NÃO recebeu distância cheia do vencedor.`
          : `FAIL: H1=${h1Km}km (wear ${wearH1}), H2=${h2Km}km (wear ${wearH2}), IA1=${a1Km}km (wear ${wearA1}), IA2=${a2Km}km (wear ${wearA2})`,
        { h1Km, h2Km, a1Km, a2Km, wearH1, wearH2, wearA1, wearA2 },
      )
    }

    // =========================================================================
    // PU-USE-02: Paridade Humano × IA com entradas equivalentes; PUs reserva e outras carreiras intactas
    // =========================================================================
    {
      const resHumanReserve = componentStore.get(humanReservePu.id)!
      const resAiReserve = componentStore.get(aiReservePu.id)!
      const resOtherCareer = componentStore.get(otherCareerPu.id)!

      const reservesIntact =
        resHumanReserve.mileage_km === 0 &&
        resHumanReserve.condition_pct === 100 &&
        resAiReserve.mileage_km === 0 &&
        resAiReserve.condition_pct === 100 &&
        resOtherCareer.mileage_km === 0 &&
        resOtherCareer.condition_pct === 100

      // Criar nova simulação com Humano C1 e IA C1 com mesma distância (150 km cada)
      const eventParity: SeasonEventRecord = {
        ...testEvent,
        id: 'event_test_parity_02',
        round: 2,
      }

      const h1CondBefore = componentStore.get(humanCar1Pu.id)!.condition_pct
      const a1CondBefore = componentStore.get(aiCar1Pu.id)!.condition_pct

      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventParity,
        sessionType: 'RACE',
        circuitLaps: 30,
        lapKm: 5.0,
        driverResults: [
          { driverId: humanCar1Pu.driver_id, status: 'FINISHED', dnfLap: null },
          { driverId: aiCar1Pu.driver_id, status: 'FINISHED', dnfLap: null },
        ],
        operatingTempC: 110,
        stressLevel: 'BALANCED',
      })

      const h1CondAfter = componentStore.get(humanCar1Pu.id)!.condition_pct
      const a1CondAfter = componentStore.get(aiCar1Pu.id)!.condition_pct

      const h1Wear = Math.round((h1CondBefore - h1CondAfter) * 100) / 100
      const a1Wear = Math.round((a1CondBefore - a1CondAfter) * 100) / 100

      const parityPassed = reservesIntact && h1Wear === a1Wear && h1Wear > 0

      register(
        'PU-USE-02',
        'Paridade absoluta Humano × IA para entradas equivalentes; isolamento de PUs reservas e de outras carreiras',
        parityPassed,
        parityPassed
          ? `PASS: Desgaste idêntico para 150 km iguais: Humano=-${h1Wear}% e IA=-${a1Wear}%. PUs reservas e PUs de outras carreiras mantiveram 0 km e 100% de integridade.`
          : `FAIL: reservesIntact=${reservesIntact}, h1Wear=${h1Wear}, a1Wear=${a1Wear}`,
        { reservesIntact, h1Wear, a1Wear },
      )
    }

    // =========================================================================
    // PU-USE-03: Identidade do evento de uso & Idempotência estrita:
    // (A) Mesma sessão, mesma PU, reprocessada 10 vezes -> nenhum uso adicional
    // (B) Mesma PU utilizada em dois GPs distintos -> dois usos legítimos acumulados, um de cada GP
    // =========================================================================
    {
      const h1Before = componentStore.get(humanCar1Pu.id)!
      const kmInitial = h1Before.mileage_km
      const condInitial = h1Before.condition_pct
      const eventsInitial = h1Before.usage_history?.length || 0

      // (A) Reprocessar a mesma sessão do testEvent 10 vezes
      for (let i = 0; i < 10; i++) {
        await teamManagementService.processEngineWearForEvent({
          career: testCareer,
          event: testEvent,
          sessionType: 'RACE',
          circuitLaps: 60,
          lapKm: 5.0,
          driverResults: [
            {
              driverId: humanCar1Pu.driver_id,
              status: 'FINISHED',
              lapsCompleted: 60,
              dnfLap: null,
            },
          ],
        })
      }

      const h1After10Replays = componentStore.get(humanCar1Pu.id)!
      const kmAfterReplay = h1After10Replays.mileage_km
      const condAfterReplay = h1After10Replays.condition_pct
      const eventsAfterReplay = h1After10Replays.usage_history?.length || 0

      const partAPassed =
        kmAfterReplay === kmInitial &&
        condAfterReplay === condInitial &&
        eventsAfterReplay === eventsInitial

      // (B) Mesma PU utilizada em um segundo GP distinto (Etapa 2B):
      // Deve acumular legitimamente o segundo uso sem colidir com a chave do GP anterior
      const eventRound2B: SeasonEventRecord = {
        ...testEvent,
        id: 'event_test_distinct_gp_02b',
        round: 2,
        circuit_id: 'monza',
      }

      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventRound2B,
        sessionType: 'RACE',
        circuitLaps: 40,
        lapKm: 5.0,
        driverResults: [
          { driverId: humanCar1Pu.driver_id, status: 'FINISHED', lapsCompleted: 40, dnfLap: null },
        ],
      })

      const h1AfterSecondGp = componentStore.get(humanCar1Pu.id)!
      const kmAfterSecondGp = h1AfterSecondGp.mileage_km
      const condAfterSecondGp = h1AfterSecondGp.condition_pct
      const eventsAfterSecondGp = h1AfterSecondGp.usage_history?.length || 0

      // Deve ter acumulado exatamente 40 voltas × 5 km = 200 km
      const deltaKmSecondGp = kmAfterSecondGp - kmAfterReplay
      const partBPassed =
        deltaKmSecondGp === 200 &&
        condAfterSecondGp < condAfterReplay &&
        eventsAfterSecondGp === eventsAfterReplay + 1

      const idempotentPassed = partAPassed && partBPassed

      register(
        'PU-USE-03',
        'Identidade e acúmulo canônico: reprocessar 10× a mesma sessão gera zero alteração; segundo GP distinto acumula legitimamente sem colisão de chave',
        idempotentPassed,
        idempotentPassed
          ? `PASS: (A) 10 reprocessamentos da mesma sessão resultaram em 0km adicionais e 0 novos eventos; (B) segundo GP acumulou legitimamente +${deltaKmSecondGp}km e +1 evento sem colisão exclusiva.`
          : `FAIL: partAPassed=${partAPassed}, partBPassed=${partBPassed}, kmInitial=${kmInitial}, kmAfterReplay=${kmAfterReplay}, kmAfterSecondGp=${kmAfterSecondGp}`,
        {
          partAPassed,
          partBPassed,
          kmInitial,
          kmAfterReplay,
          kmAfterSecondGp,
          condInitial,
          condAfterSecondGp,
          eventsInitial,
          eventsAfterSecondGp,
        },
      )
    }

    // =========================================================================
    // PU-USE-04: Associação sessão↔PU & Troca de motor:
    // GP com PU #1 -> instalação da PU #2 -> reprocessamento do GP antigo ->
    // uso permanece na #1, PU #2 sem km retroativos.
    // =========================================================================
    {
      // Criar sessão canônica antiga (Etapa 3) com PU #1 instalada
      const eventRound3: SeasonEventRecord = {
        ...testEvent,
        id: 'event_test_r3',
        round: 3,
      }

      // Rodar fechamento da Etapa 3 com PU #1 instalada (50 voltas de 5km = 250km)
      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventRound3,
        sessionType: 'RACE',
        circuitLaps: 50,
        lapKm: 5.0,
        driverResults: [
          { driverId: humanCar1Pu.driver_id, status: 'FINISHED', lapsCompleted: 50, dnfLap: null },
        ],
      })

      const pu1AfterR3 = componentStore.get(humanCar1Pu.id)!
      const pu1KmAfterR3 = pu1AfterR3.mileage_km

      // Agora substituímos a PU #1 pela PU reserva (PU #2) no Carro 1
      await teamManagementService.substituteEngineUnit({
        careerId,
        carIndex: 1,
        targetComponentId: humanReservePu.id,
        teamId: teamHuman,
        reason: 'Substituição tática de teste PU-USE-04',
      })

      // Verificar que PU reserva agora é a instalada com 0 km
      const puReserveCurrent = componentStore.get(humanReservePu.id)!
      const puReserveKmBeforeReplay = puReserveCurrent.mileage_km
      const puReserveEventsBeforeReplay = puReserveCurrent.usage_history?.length || 0

      // Reprocessar fechamento da sessão antiga (Etapa 3)
      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventRound3,
        sessionType: 'RACE',
        circuitLaps: 50,
        lapKm: 5.0,
        driverResults: [
          { driverId: humanCar1Pu.driver_id, status: 'FINISHED', lapsCompleted: 50, dnfLap: null },
        ],
      })

      const pu1Final = componentStore.get(humanCar1Pu.id)!
      const puReserveFinal = componentStore.get(humanReservePu.id)!

      // A nova PU instalada NÃO pode ter recebido quilometragem nem eventos da sessão antiga
      // A PU antiga deve ter retido seus km
      const pu4Passed =
        puReserveFinal.mileage_km === puReserveKmBeforeReplay &&
        puReserveFinal.mileage_km === 0 &&
        (puReserveFinal.usage_history?.length || 0) === puReserveEventsBeforeReplay &&
        pu1Final.mileage_km === pu1KmAfterR3

      register(
        'PU-USE-04',
        'Associação sessão↔PU: substituir motor e reprocessar sessão antiga não atribui km retroativos à nova PU; uso permanece na #1',
        pu4Passed,
        pu4Passed
          ? `PASS: A nova PU instalada permaneceu com 0 km (${puReserveFinal.mileage_km}km e 0 eventos). Os km da sessão R3 permaneceram registrados estritamente na PU original (#1: ${pu1Final.mileage_km}km).`
          : `FAIL: puReserveKmBefore=${puReserveKmBeforeReplay}, puReserveFinalKm=${puReserveFinal.mileage_km}, pu1KmFinal=${pu1Final.mileage_km}`,
        {
          puReserveKmBeforeReplay,
          puReserveFinalKm: puReserveFinal.mileage_km,
          pu1FinalKm: pu1Final.mileage_km,
          puReserveEvents: puReserveFinal.usage_history?.length || 0,
        },
      )
    }

    // =========================================================================
    // PU-USE-05: Interrupção no limite durável (RACE_TERMINATED), reconstrução do contexto,
    // retomada sem duplicar desgaste nem perder registro
    // =========================================================================
    {
      const eventTerm: SeasonEventRecord = {
        ...testEvent,
        id: 'event_test_terminated_r4',
        round: 4,
      }

      // Corrida interrompida na volta 22 de 50
      const driverResultsTerm = [
        { driverId: humanCar2Pu.driver_id, status: 'FINISHED', dnfLap: null },
        { driverId: aiCar1Pu.driver_id, status: 'DNF_MECHANICAL', dnfLap: 10 },
      ]

      const kmH2Before = componentStore.get(humanCar2Pu.id)!.mileage_km
      const kmAi1Before = componentStore.get(aiCar1Pu.id)!.mileage_km

      // Executar encerramento antecipado
      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventTerm,
        sessionType: 'RACE',
        circuitLaps: 50,
        lapKm: 5.0,
        driverResults: driverResultsTerm,
        terminationLap: 22,
        customIdempotencyPrefix: 'RACE_TERMINATED',
      })

      const kmH2After = componentStore.get(humanCar2Pu.id)!.mileage_km
      const kmAi1After = componentStore.get(aiCar1Pu.id)!.mileage_km

      // H2 completou até a volta 22 = 22 * 5 = 110 km
      // AI1 abandonou na volta 10 (antes da volta 22) = 10 * 5 = 50 km
      const deltaH2 = kmH2After - kmH2Before
      const deltaAi1 = kmAi1After - kmAi1Before

      // Reprocessar interrupção para provar não duplicação
      await teamManagementService.processEngineWearForEvent({
        career: testCareer,
        event: eventTerm,
        sessionType: 'RACE',
        circuitLaps: 50,
        lapKm: 5.0,
        driverResults: driverResultsTerm,
        terminationLap: 22,
        customIdempotencyPrefix: 'RACE_TERMINATED',
      })

      const kmH2Replay = componentStore.get(humanCar2Pu.id)!.mileage_km
      const kmAi1Replay = componentStore.get(aiCar1Pu.id)!.mileage_km

      const pu5Passed =
        deltaH2 === 110 && deltaAi1 === 50 && kmH2Replay === kmH2After && kmAi1Replay === kmAi1After

      register(
        'PU-USE-05',
        'Encerramento antecipado (RACE_TERMINATED): desgaste proporcional à volta regulamentar, respeitando DNFs anteriores e sem duplicação',
        pu5Passed,
        pu5Passed
          ? `PASS: Corrida interrompida computou 110 km (22 voltas) para quem concluiu e 50 km (10 voltas) para quem abandonou antes da bandeira vermelha. Retomada/reprocessamento confirmou zero duplicação.`
          : `FAIL: deltaH2=${deltaH2} (esperado 110), deltaAi1=${deltaAi1} (esperado 50), kmH2Replay=${kmH2Replay}, kmAi1Replay=${kmAi1Replay}`,
        { deltaH2, deltaAi1, kmH2Replay, kmAi1Replay },
      )
    }

    // =========================================================================
    // PU-USE-06: Consulta canônica da PU recupera evento de UTILIZAÇÃO correto,
    // distinguindo-o de eventos de instalação/remoção.
    // =========================================================================
    {
      const pu1Obj = componentStore.get(humanCar1Pu.id)!
      const usageHistory = teamManagementService.getEngineUsageHistory(pu1Obj)

      // Verificar que usageHistory tem eventos de sessão de corrida e nenhum evento de instalação
      const hasUsageEvents = usageHistory.length > 0
      const hasOnlyUsage = usageHistory.every(
        (e) =>
          ['FP', 'QUALIFYING', 'SPRINT', 'RACE', 'TEST'].includes(e.sessionType) &&
          e.distanceKm !== undefined &&
          e.wearDeltaPct !== undefined,
      )

      // Verificar que installation_history existe separado e guarda instalações/remoções
      const instHistory = pu1Obj.installation_history || []
      const hasInstallEvents = instHistory.length > 0
      const hasOnlyInstalls = instHistory.every(
        (e) =>
          e.action === 'INITIAL_INSTALL' ||
          e.action === 'INSTALLED_TO_CAR' ||
          e.action === 'REMOVED_TO_BENCH' ||
          e.action === 'BENCH_ALLOCATION',
      )

      const pu6Passed = hasUsageEvents && hasOnlyUsage && hasInstallEvents && hasOnlyInstalls

      register(
        'PU-USE-06',
        'Consulta canônica da PU recupera histórico de UTILIZAÇÃO distinguindo rigorosamente de instalações/remoções',
        pu6Passed,
        pu6Passed
          ? `PASS: getEngineUsageHistory recuperou ${usageHistory.length} sessões de pista com km e desgaste. Histórico de instalação retém ${instHistory.length} eventos (INSTALLED/REMOVED) de forma segregada e canônica.`
          : `FAIL: hasUsageEvents=${hasUsageEvents}, hasOnlyUsage=${hasOnlyUsage}, hasInstallEvents=${hasInstallEvents}, hasOnlyInstalls=${hasOnlyInstalls}`,
        {
          usageCount: usageHistory.length,
          installCount: instHistory.length,
          hasOnlyUsage,
          hasOnlyInstalls,
        },
      )
    }
  } finally {
    // Restauração dos mocks
    pb.collection('car_components').getOne = originalGetOne
    pb.collection('car_components').getFullList = originalGetFullList
    pb.collection('car_components').update = originalUpdate
    pb.collection('car_components').create = originalCreate
    pb.collection('career_receipts').create = originalCreateReceipt
    pb.collection('career_receipts').getFullList = originalGetFullListReceipts
    pb.collection('career_receipts').getFirstListItem = originalGetFirstListItemReceipt
    careerService.getCareerById = originalGetCareerById
    ;(pb.authStore as any).record = originalAuthStoreRecord
  }

  const passedCount = scenarios.filter((s) => s.passed).length
  const allPassed = passedCount === scenarios.length && scenarios.length === 6

  return {
    suiteName: 'PU-INTEGRITY-C1 Individual Usage Suite',
    version: 'v0.0.230',
    timestamp: new Date().toISOString(),
    passed: allPassed,
    checksPassed: passedCount,
    totalChecks: scenarios.length,
    scenarios,
  }
}
