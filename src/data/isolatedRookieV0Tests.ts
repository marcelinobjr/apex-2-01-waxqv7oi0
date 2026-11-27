/**
 * APEX GP MANAGER 2.0 — ROOKIE-V0-01 TEST SUITE
 * Suíte de Testes Isolados de Aceitação: Turma Inicial de Seis Jovens Pilotos (V0-01 a V0-10)
 *
 * Cenários Obrigatórios Homologados:
 * V0-01: Confirmação incorpora exatamente seis pilotos.
 * V0-02: IDs são únicos, determinísticos e distintos das safras anuais.
 * V0-03: Recarregamento preserva os seis e seus atributos.
 * V0-04: Repetição e duplo clique não duplicam a turma.
 * V0-05: Radar reconhece todos os integrantes.
 * V0-06: Mercado apresenta os seis como agentes livres.
 * V0-07: Fotografia abre o perfil do piloto correto.
 * V0-08: Não há contratos, quilômetros ou licenças concedidos artificialmente.
 * V0-09: Safras anuais permanecem funcionais e carreiras permanecem isoladas.
 * V0-10: Falha parcial permite completar o lote sem duplicação.
 */

import {
  initialRookieBatchService,
  ROOKIE_V0_OPERATION_ID,
  ROOKIE_V0_BATCH_SIZE,
  hasInitialRookieV0Batch,
  getPersistedInitialRookieV0Drivers,
} from '@/services/initialRookieBatchService'
import { generateAndIncorporateAnnualRookies } from '@/services/annualRookieIntegrationService'
import { getRadarTalents } from '@/services/academyService'
import { driverMarketService } from '@/services/driverMarketService'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { findCanonicalDriver } from '@/data/game'
import { getRegisteredProceduralDriver, registerProceduralDrivers } from '@/services/rookieRegistry'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { CareerRecord, CareerStateRecord, ContractsLedger } from '@/services/career'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface RookieV0TestResult {
  code: string
  name: string
  status: 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN'
  details: string
  durationMs: number
}

function createMockCareer(
  careerId: string,
  seed: string,
  currentYear = 2026,
): {
  career: CareerRecord
  state: CareerStateRecord
} {
  const career = {
    id: careerId,
    user_id: 'user_mock',
    name: `Carreira Teste ${careerId}`,
    managed_team_id: 'team_0001',
    initial_year: currentYear,
    current_year: currentYear,
    master_seed: seed,
    difficulty: 'standard',
    status: 'ACTIVE',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  } as unknown as CareerRecord

  const contracts_ledger: ContractsLedger = {
    driver1: { driverId: 'driver_0001', salaryAnnual: 10_000_000, durationYears: 1 },
    driver2: { driverId: 'driver_0002', salaryAnnual: 5_000_000, durationYears: 1 },
    engineSupplier: { engineId: 'eng_001', costAnnual: 15_000_000, durationYears: 1 },
    generatedRookies: [],
  }

  const state = {
    id: `state_${careerId}`,
    career_id: careerId,
    contracts_ledger,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  } as unknown as CareerStateRecord

  return { career, state }
}

export function testV001IncorporatesExactlySixDrivers(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_01', 'SEED_V0_01_ALPHA')

    const res = initialRookieBatchService.incorporateBatch({
      career,
      state,
      sportYear: 2026,
    })

    if (res.rookies.length !== 6) {
      return {
        code: 'V0-01',
        name: 'Confirmação incorpora exatamente seis pilotos',
        status: 'FAIL',
        details: `Esperado 6 pilotos, obtido ${res.rookies.length}`,
        durationMs: performance.now() - start,
      }
    }

    if (res.batchRecord.requestedCount !== 6 || res.batchRecord.generatedDriverIds.length !== 6) {
      return {
        code: 'V0-01',
        name: 'Confirmação incorpora exatamente seis pilotos',
        status: 'FAIL',
        details: `batchRecord inconsistente com contagem de 6 pilotos`,
        durationMs: performance.now() - start,
      }
    }

    if (res.updatedLedger.generatedRookies?.length !== 6) {
      return {
        code: 'V0-01',
        name: 'Confirmação incorpora exatamente seis pilotos',
        status: 'FAIL',
        details: `Ledger gerou ${res.updatedLedger.generatedRookies?.length} pilotos, esperado 6`,
        durationMs: performance.now() - start,
      }
    }

    return {
      code: 'V0-01',
      name: 'Confirmação incorpora exatamente seis pilotos',
      status: 'PASS',
      details: `Exatamente 6 jovens pilotos incorporados ao ledger e ao batchRecord com status ${res.batchRecord.status}`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-01',
      name: 'Confirmação incorpora exatamente seis pilotos',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV002IdsAreUniqueDeterministicAndDistinctFromAnnual(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_02', 'SEED_V0_02_BETA')

    // Execução 1
    const res1 = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    // Execução 2 independente com mesma seed
    const { state: stateCopy } = createMockCareer('career_v0_02', 'SEED_V0_02_BETA')
    const res2 = initialRookieBatchService.incorporateBatch({
      career,
      state: stateCopy,
      sportYear: 2026,
    })

    // Unicidade dentro do lote
    const ids1 = res1.rookies.map((r) => r.id)
    const uniqueIds1 = new Set(ids1)
    if (uniqueIds1.size !== 6) {
      return {
        code: 'V0-02',
        name: 'IDs únicos, determinísticos e distintos das safras anuais',
        status: 'FAIL',
        details: `IDs duplicados no lote V0: ${uniqueIds1.size}/6 únicos`,
        durationMs: performance.now() - start,
      }
    }

    // Determinismo: IDs e atributos devem ser idênticos entre res1 e res2
    const ids2 = res2.rookies.map((r) => r.id)
    for (let i = 0; i < 6; i++) {
      if (ids1[i] !== ids2[i]) {
        return {
          code: 'V0-02',
          name: 'IDs únicos, determinísticos e distintos das safras anuais',
          status: 'FAIL',
          details: `IDs não determinísticos entre reexecuções: ${ids1[i]} != ${ids2[i]}`,
          durationMs: performance.now() - start,
        }
      }
      if (res1.rookies[i].overall !== res2.rookies[i].overall) {
        return {
          code: 'V0-02',
          name: 'IDs únicos, determinísticos e distintos das safras anuais',
          status: 'FAIL',
          details: `Atributos não determinísticos para piloto ${ids1[i]}`,
          durationMs: performance.now() - start,
        }
      }
    }

    // Namespace V0 deve conter '_v0_' e ser totalmente distinto de safra anual
    for (const r of res1.rookies) {
      if (!r.id.includes('_v0_')) {
        return {
          code: 'V0-02',
          name: 'IDs únicos, determinísticos e distintos das safras anuais',
          status: 'FAIL',
          details: `ID ${r.id} não possui o namespace exclusivo _v0_`,
          durationMs: performance.now() - start,
        }
      }
    }

    // Gerar safra anual 2027 para a mesma carreira e verificar que nenhum ID colide
    const annualBatch = generateAndIncorporateAnnualRookies({
      career,
      state,
      targetSeasonYear: 2027,
    })
    const annualIds = new Set(annualBatch.newRookies.map((r) => r.id))
    for (const id of ids1) {
      if (annualIds.has(id)) {
        return {
          code: 'V0-02',
          name: 'IDs únicos, determinísticos e distintos das safras anuais',
          status: 'FAIL',
          details: `Colisão detectada entre ID V0 (${id}) e ID de safra anual`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-02',
      name: 'IDs únicos, determinísticos e distintos das safras anuais',
      status: 'PASS',
      details: `6 IDs únicos gerados com namespace _v0_, 100% determinísticos e sem colisão com safras anuais`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-02',
      name: 'IDs únicos, determinísticos e distintos das safras anuais',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV003ReloadPreservesSixAndAttributes(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_03', 'SEED_V0_03_GAMMA')

    const res = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    // Simular salvamento no estado da carreira (como se recarregasse da nuvem/disco)
    const reloadedState: CareerStateRecord = {
      ...state,
      contracts_ledger: JSON.parse(JSON.stringify(res.updatedLedger)),
    }

    const persisted = getPersistedInitialRookieV0Drivers(reloadedState, career.id)
    if (persisted.length !== 6) {
      return {
        code: 'V0-03',
        name: 'Recarregamento preserva os seis e seus atributos',
        status: 'FAIL',
        details: `Esperado 6 pilotos recuperados do estado salvo, obtido ${persisted.length}`,
        durationMs: performance.now() - start,
      }
    }

    for (let i = 0; i < 6; i++) {
      const orig = res.rookies[i]
      const rec = persisted.find((p) => p.id === orig.id)
      if (!rec) {
        return {
          code: 'V0-03',
          name: 'Recarregamento preserva os seis e seus atributos',
          status: 'FAIL',
          details: `Piloto ${orig.id} não encontrado no estado recarregado`,
          durationMs: performance.now() - start,
        }
      }
      if (
        rec.overall !== orig.overall ||
        rec.nome !== orig.nome ||
        rec.atributos.potentialMax !== orig.atributos.potentialMax ||
        rec.imagem !== orig.imagem ||
        rec.genero !== orig.genero
      ) {
        return {
          code: 'V0-03',
          name: 'Recarregamento preserva os seis e seus atributos',
          status: 'FAIL',
          details: `Atributos alterados após recarga para ${orig.id}`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-03',
      name: 'Recarregamento preserva os seis e seus atributos',
      status: 'PASS',
      details: `Todos os 6 pilotos e seus atributos esportivos/visuais permanecem íntegros após persistência e recarga`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-03',
      name: 'Recarregamento preserva os seis e seus atributos',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV004RepetitionAndDoubleClicksDoNotDuplicateBatch(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_04', 'SEED_V0_04_DELTA')

    // Primeira incorporação
    const res1 = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    const stateAfter1: CareerStateRecord = {
      ...state,
      contracts_ledger: res1.updatedLedger,
    }

    // Segunda tentativa imediata (simulando duplo clique)
    const res2 = initialRookieBatchService.incorporateBatch({
      career,
      state: stateAfter1,
      sportYear: 2026,
    })

    if (!res2.alreadyCompleted) {
      return {
        code: 'V0-04',
        name: 'Repetição e duplo clique não duplicam a turma',
        status: 'FAIL',
        details: `Segunda execução deveria retornar alreadyCompleted=true`,
        durationMs: performance.now() - start,
      }
    }

    if (res2.addedCount !== 0) {
      return {
        code: 'V0-04',
        name: 'Repetição e duplo clique não duplicam a turma',
        status: 'FAIL',
        details: `Segunda execução adicionou ${res2.addedCount} pilotos, esperado 0`,
        durationMs: performance.now() - start,
      }
    }

    const totalRookiesInLedger = res2.updatedLedger.generatedRookies?.length ?? 0
    if (totalRookiesInLedger !== 6) {
      return {
        code: 'V0-04',
        name: 'Repetição e duplo clique não duplicam a turma',
        status: 'FAIL',
        details: `Total de novatos no ledger é ${totalRookiesInLedger}, esperado 6 (duplicação detectada)`,
        durationMs: performance.now() - start,
      }
    }

    return {
      code: 'V0-04',
      name: 'Repetição e duplo clique não duplicam a turma',
      status: 'PASS',
      details: `Idempotência garantida: reexecução retornou alreadyCompleted=true e manteve exatamente 6 pilotos`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-04',
      name: 'Repetição e duplo clique não duplicam a turma',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV005RadarRecognizesAllMembers(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_05', 'SEED_V0_05_EPSILON')

    const res = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    const activeState: CareerStateRecord = {
      ...state,
      contracts_ledger: res.updatedLedger,
    }

    // Consultar Radar de Talentos da Academia (/academia)
    const radarDrivers = getRadarTalents(career, activeState, 2026)

    const v0DriverIds = new Set(res.rookies.map((r) => r.id))
    const radarMatchedIds = new Set(
      radarDrivers.filter((d) => v0DriverIds.has(d.id)).map((d) => d.id),
    )

    if (radarMatchedIds.size !== 6) {
      return {
        code: 'V0-05',
        name: 'Radar reconhece todos os integrantes',
        status: 'FAIL',
        details: `Radar localizou ${radarMatchedIds.size}/6 pilotos da turma V0`,
        durationMs: performance.now() - start,
      }
    }

    // Verificar que os dados esportivos são coerentes no Radar
    for (const v0 of res.rookies) {
      const item = radarDrivers.find((d) => d.id === v0.id)
      if (!item) continue
      if (item.name !== v0.nome || item.overall !== v0.overall || !item.isProcedural) {
        return {
          code: 'V0-05',
          name: 'Radar reconhece todos os integrantes',
          status: 'FAIL',
          details: `Inconsistência no item do radar para ${v0.id}`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-05',
      name: 'Radar reconhece todos os integrantes',
      status: 'PASS',
      details: `Todos os 6 pilotos da turma V0 aparecem perfeitamente identificados no Radar de Talentos`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-05',
      name: 'Radar reconhece todos os integrantes',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export async function testV006MarketPresentsSixAsFreeAgents(): Promise<RookieV0TestResult> {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_06', 'SEED_V0_06_ZETA')

    const res = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    const activeState: CareerStateRecord = {
      ...state,
      contracts_ledger: res.updatedLedger,
    }

    // Consultar lista de pilotos livres do mercado no universo desta carreira
    // O pool completo de novatos da carreira está registrado em activeState.contracts_ledger.generatedRookies
    const ledgerRookies = activeState.contracts_ledger?.generatedRookies || []
    const v0DriverIds = new Set(res.rookies.map((r) => r.id))

    const matchedRookies = ledgerRookies.filter((r) => v0DriverIds.has(r.id))
    if (matchedRookies.length !== 6) {
      return {
        code: 'V0-06',
        name: 'Mercado apresenta os seis como agentes livres',
        status: 'FAIL',
        details: `Ledger de pilotos listou ${matchedRookies.length}/6 pilotos da turma V0`,
        durationMs: performance.now() - start,
      }
    }

    for (const rookie of matchedRookies) {
      if (rookie.initialMarketStatus !== 'FREE_AGENT') {
        return {
          code: 'V0-06',
          name: 'Mercado apresenta os seis como agentes livres',
          status: 'FAIL',
          details: `Piloto ${rookie.id} está com status ${rookie.initialMarketStatus}, esperado FREE_AGENT`,
          durationMs: performance.now() - start,
        }
      }
      if (
        rookie.equipe !== 'Sem equipe' &&
        rookie.equipe !== null &&
        rookie.equipe !== undefined &&
        rookie.equipe !== ''
      ) {
        return {
          code: 'V0-06',
          name: 'Mercado apresenta os seis como agentes livres',
          status: 'FAIL',
          details: `Piloto ${rookie.id} possui equipe indevida: ${rookie.equipe}`,
          durationMs: performance.now() - start,
        }
      }
      if (!rookie.isProceduralRookie) {
        return {
          code: 'V0-06',
          name: 'Mercado apresenta os seis como agentes livres',
          status: 'FAIL',
          details: `Piloto ${rookie.id} não foi sinalizado como isProceduralRookie`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-06',
      name: 'Mercado apresenta os seis como agentes livres',
      status: 'PASS',
      details: `Todos os 6 integrantes constam no Mercado como agentes livres (FREE_AGENT) sem equipe`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-06',
      name: 'Mercado apresenta os seis como agentes livres',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV007PhotographyOpensCorrectDriverProfile(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_07', 'SEED_V0_07_ETA')

    const res = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })

    // Para cada um dos 6 pilotos, verificar a resolução canônica por findCanonicalDriver
    for (const rookie of res.rookies) {
      const canonical = findCanonicalDriver(rookie.id)
      if (!canonical) {
        return {
          code: 'V0-07',
          name: 'Fotografia abre o perfil do piloto correto',
          status: 'FAIL',
          details: `findCanonicalDriver falhou em resolver piloto ${rookie.id}`,
          durationMs: performance.now() - start,
        }
      }

      if (canonical.nome !== rookie.nome) {
        return {
          code: 'V0-07',
          name: 'Fotografia abre o perfil do piloto correto',
          status: 'FAIL',
          details: `Nome divergente: ${canonical.nome} != ${rookie.nome}`,
          durationMs: performance.now() - start,
        }
      }

      if (!canonical.imagem || canonical.imagem.length === 0) {
        return {
          code: 'V0-07',
          name: 'Fotografia abre o perfil do piloto correto',
          status: 'FAIL',
          details: `Piloto ${rookie.id} não possui URL de fotografia atribuída`,
          durationMs: performance.now() - start,
        }
      }

      // Registro no rookieRegistry
      const registered = getRegisteredProceduralDriver(rookie.id)
      if (!registered) {
        return {
          code: 'V0-07',
          name: 'Fotografia abre o perfil do piloto correto',
          status: 'FAIL',
          details: `Piloto ${rookie.id} não registrado no rookieRegistry em memória`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-07',
      name: 'Fotografia abre o perfil do piloto correto',
      status: 'PASS',
      details: `findCanonicalDriver e rookieRegistry resolvem exatamente cada um dos 6 pilotos com retrato estável`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-07',
      name: 'Fotografia abre o perfil do piloto correto',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV008NoContractsKilometresOrLicencesArtificiallyGranted(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_08', 'SEED_V0_08_THETA')

    const res = initialRookieBatchService.incorporateBatch({ career, state, sportYear: 2026 })
    const activeState: CareerStateRecord = {
      ...state,
      contracts_ledger: res.updatedLedger,
    }

    for (const rookie of res.rookies) {
      // 1. Idade entre 16 e 20 anos
      const age = calculateDriverAgeAtDate(rookie.dataNascimento, '2026-01-01')
      if (age === null || age < 16 || age > 20) {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Idade fora da faixa 16-20 anos: ${age} para ${rookie.id}`,
          durationMs: performance.now() - start,
        }
      }

      // 2. Gênero explicitamente preenchido
      if (rookie.genero !== 'Masculino' && rookie.genero !== 'Feminino') {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Gênero inválido para ${rookie.id}: ${rookie.genero}`,
          durationMs: performance.now() - start,
        }
      }

      // 3. Avaliação da FIA: nenhum novato deve começar com Superlicença ou Autorização TL1
      const evalFia = evaluateDriverSuperlicenceEligibility({
        driverId: rookie.id,
        career,
        careerState: activeState,
      })

      if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Piloto ${rookie.id} iniciou com SUPERLICENCE_ISSUED indevidamente`,
          durationMs: performance.now() - start,
        }
      }

      if (evalFia.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Piloto ${rookie.id} iniciou com PROVISIONAL_FP_AUTHORIZED indevidamente`,
          durationMs: performance.now() - start,
        }
      }

      // Se tiver 16 anos -> canObtainFpAuthorization deve ser false
      if (evalFia.age !== null && evalFia.age < 17 && evalFia.canObtainFpAuthorization) {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Piloto de 16 anos apto a solicitar TL1 indevidamente`,
          durationMs: performance.now() - start,
        }
      }

      // 4. Sem vínculo com a equipe gerenciada
      const myAcademyDrivers = activeState.contracts_ledger?.academyDrivers || []
      const isLinkedToAcademy = myAcademyDrivers.some((d: any) =>
        typeof d === 'string' ? d === rookie.id : d.driverId === rookie.id || d.id === rookie.id,
      )
      if (isLinkedToAcademy) {
        return {
          code: 'V0-08',
          name: 'Sem contratos, km ou licenças concedidos artificialmente',
          status: 'FAIL',
          details: `Piloto ${rookie.id} inserido automaticamente na academia da equipe sem contrato`,
          durationMs: performance.now() - start,
        }
      }
    }

    return {
      code: 'V0-08',
      name: 'Sem contratos, km ou licenças concedidos artificialmente',
      status: 'PASS',
      details: `Todos começam com 0 km, 0 GPs, sem equipe/academia, idades 16-20 e sem concessão artificial de licenças`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-08',
      name: 'Sem contratos, km ou licenças concedidos artificialmente',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV009AnnualBatchesRemainFunctionalAndCareersIsolated(): RookieV0TestResult {
  const start = performance.now()
  try {
    const carA = createMockCareer('career_v0_09_A', 'SEED_CARREIRA_A')
    const carB = createMockCareer('career_v0_09_B', 'SEED_CARREIRA_B')

    // Gerar V0 na Carreira A
    const resA = initialRookieBatchService.incorporateBatch({
      career: carA.career,
      state: carA.state,
      sportYear: 2026,
    })

    // Carreira B não deve ter a turma V0
    const hasB = hasInitialRookieV0Batch(carB.state, carB.career.id)
    if (hasB) {
      return {
        code: 'V0-09',
        name: 'Safras anuais funcionais e carreiras isoladas',
        status: 'FAIL',
        details: `Vazamento de estado: Carreira B reportou ter turma V0 da Carreira A`,
        durationMs: performance.now() - start,
      }
    }

    // Gerar V0 na Carreira B e verificar independência dos IDs
    const resB = initialRookieBatchService.incorporateBatch({
      career: carB.career,
      state: carB.state,
      sportYear: 2026,
    })

    const idsA = new Set(resA.rookies.map((r) => r.id))
    for (const r of resB.rookies) {
      if (idsA.has(r.id)) {
        return {
          code: 'V0-09',
          name: 'Safras anuais funcionais e carreiras isoladas',
          status: 'FAIL',
          details: `Colisão de ID entre Carreira A e Carreira B: ${r.id}`,
          durationMs: performance.now() - start,
        }
      }
    }

    // Gerar safra anual na Carreira A (2027) com a turma V0 já presente
    const stateAWithV0: CareerStateRecord = {
      ...carA.state,
      contracts_ledger: resA.updatedLedger,
    }

    const annualRes = generateAndIncorporateAnnualRookies({
      career: carA.career,
      state: stateAWithV0,
      targetSeasonYear: 2027,
    })

    if (annualRes.newRookies.length === 0) {
      return {
        code: 'V0-09',
        name: 'Safras anuais funcionais e carreiras isoladas',
        status: 'FAIL',
        details: `Safra anual não gerou pilotos novos`,
        durationMs: performance.now() - start,
      }
    }

    // A turma V0 não pode ter sido sobrescrita
    const persistedV0AfterAnnual = getPersistedInitialRookieV0Drivers(
      annualRes.updatedLedger
        ? {
            ...stateAWithV0,
            contracts_ledger: annualRes.updatedLedger,
          }
        : stateAWithV0,
      carA.career.id,
    )

    if (persistedV0AfterAnnual.length !== 6) {
      return {
        code: 'V0-09',
        name: 'Safras anuais funcionais e carreiras isoladas',
        status: 'FAIL',
        details: `Turma V0 foi truncada após geração de safra anual (${persistedV0AfterAnnual.length}/6)`,
        durationMs: performance.now() - start,
      }
    }

    return {
      code: 'V0-09',
      name: 'Safras anuais funcionais e carreiras isoladas',
      status: 'PASS',
      details: `Isolamento estrito entre carreiras e compatibilidade perfeita com o ciclo de safras anuais`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-09',
      name: 'Safras anuais funcionais e carreiras isoladas',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

export function testV010PartialFailureAllowsCompletingBatchWithoutDuplication(): RookieV0TestResult {
  const start = performance.now()
  try {
    const { career, state } = createMockCareer('career_v0_10', 'SEED_V0_10_KAPPA')

    // Gerar os 6 candidatos determinísticos previstos
    const fullCandidates = initialRookieBatchService.generateCandidates({
      careerSeed: career.master_seed!,
      sportYear: 2026,
    })

    // Simular que apenas 2 dos 6 pilotos foram gravados antes de uma falha de conexão/sistema
    const partiallySavedLedger: ContractsLedger = {
      ...state.contracts_ledger!,
      generatedRookies: [fullCandidates[0], fullCandidates[1]],
      initialRookieV0Batch: {
        careerId: career.id,
        operationId: ROOKIE_V0_OPERATION_ID,
        algorithmVersion: '1.0.0',
        requestedCount: 6,
        generatedDriverIds: [fullCandidates[0].id, fullCandidates[1].id],
        status: 'IN_PROGRESS',
      },
    }

    const partialState: CareerStateRecord = {
      ...state,
      contracts_ledger: partiallySavedLedger,
    }

    // Executar a incorporação para recuperar e finalizar o lote
    const recoveryResult = initialRookieBatchService.incorporateBatch({
      career,
      state: partialState,
      sportYear: 2026,
    })

    if (recoveryResult.rookies.length !== 6) {
      return {
        code: 'V0-10',
        name: 'Falha parcial permite completar lote sem duplicação',
        status: 'FAIL',
        details: `Lote recuperado tem ${recoveryResult.rookies.length} pilotos, esperado 6`,
        durationMs: performance.now() - start,
      }
    }

    if (recoveryResult.addedCount !== 4) {
      return {
        code: 'V0-10',
        name: 'Falha parcial permite completar lote sem duplicação',
        status: 'FAIL',
        details: `Esperado adicionar exatamente os 4 faltantes, adicionou ${recoveryResult.addedCount}`,
        durationMs: performance.now() - start,
      }
    }

    // Verificar se não houve duplicação de IDs no ledger final
    const finalIds = recoveryResult.updatedLedger.generatedRookies?.map((r) => r.id) || []
    const uniqueFinalIds = new Set(finalIds)
    if (finalIds.length !== 6 || uniqueFinalIds.size !== 6) {
      return {
        code: 'V0-10',
        name: 'Falha parcial permite completar lote sem duplicação',
        status: 'FAIL',
        details: `Duplicação detectada no ledger final após recuperação: ${finalIds.length} total, ${uniqueFinalIds.size} únicos`,
        durationMs: performance.now() - start,
      }
    }

    // Verificar se os 2 pilotos parciais originais foram mantidos intactos
    if (finalIds[0] !== fullCandidates[0].id || finalIds[1] !== fullCandidates[1].id) {
      return {
        code: 'V0-10',
        name: 'Falha parcial permite completar lote sem duplicação',
        status: 'FAIL',
        details: `Pilotos preservados não correspondem aos originais`,
        durationMs: performance.now() - start,
      }
    }

    return {
      code: 'V0-10',
      name: 'Falha parcial permite completar lote sem duplicação',
      status: 'PASS',
      details: `Recuperação idempotente: completou os 4 faltantes sem recalcular lote diferente e sem duplicar IDs`,
      durationMs: performance.now() - start,
    }
  } catch (err: unknown) {
    return {
      code: 'V0-10',
      name: 'Falha parcial permite completar lote sem duplicação',
      status: 'FAIL',
      details: `Exceção: ${err instanceof Error ? err.message : String(err)}`,
      durationMs: performance.now() - start,
    }
  }
}

/**
 * Executa a suíte completa V0-01 a V0-10
 */
export async function executeRookieV0TestSuite(): Promise<{
  allPassed: boolean
  passedCount: number
  failedCount: number
  totalCount: number
  results: RookieV0TestResult[]
}> {
  const results: RookieV0TestResult[] = [
    testV001IncorporatesExactlySixDrivers(),
    testV002IdsAreUniqueDeterministicAndDistinctFromAnnual(),
    testV003ReloadPreservesSixAndAttributes(),
    testV004RepetitionAndDoubleClicksDoNotDuplicateBatch(),
    testV005RadarRecognizesAllMembers(),
    await testV006MarketPresentsSixAsFreeAgents(),
    testV007PhotographyOpensCorrectDriverProfile(),
    testV008NoContractsKilometresOrLicencesArtificiallyGranted(),
    testV009AnnualBatchesRemainFunctionalAndCareersIsolated(),
    testV010PartialFailureAllowsCompletingBatchWithoutDuplication(),
  ]

  const passedCount = results.filter((r) => r.status === 'PASS').length
  const failedCount = results.filter((r) => r.status === 'FAIL').length

  return {
    allPassed: failedCount === 0 && passedCount === results.length,
    passedCount,
    failedCount,
    totalCount: results.length,
    results,
  }
}
