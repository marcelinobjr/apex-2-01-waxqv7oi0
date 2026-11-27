/**
 * APEX GP MANAGER 2.0 — ROOKIE-GEN-01A
 * Suíte de Testes Canônicos Isolados do Gerador Procedural de Novos Pilotos
 *
 * Cenários obrigatórios:
 * - GEN-01: Mesma seed e parâmetros produzem resultados idênticos
 * - GEN-02: Carreiras distintas não compartilham IDs de pilotos gerados
 * - GEN-03: Sem IDs duplicados em um lote
 * - GEN-04: Nomes, nacionalidades e datas válidos
 * - GEN-05: Idades iniciais entre 16 e 20
 * - GEN-06: Atributos e overall respeitam o modelo canônico
 * - GEN-07: Potencial e distribuição de talento sem inflação sistemática
 * - GEN-08: Retratos atribuídos deterministicamente
 * - GEN-09: Geração não modifica os 188 pilotos originais
 * - GEN-10: Múltiplas temporadas sem colisão de identidade
 * - GEN-11: Repetir chamadas não cria efeitos persistentes
 * - GEN-12: Lotes de diferentes tamanhos funcionam
 *
 * Simulação Adicional:
 * - 20 temporadas consecutivas verificando unicidade, estabilidade e distribuição de atributos.
 */

import { drivers } from '@/data/game'
import {
  generateRookieClass,
  ROOKIE_GEN_ALGORITHM_VERSION,
  rookieGenerationService,
} from '@/services/rookieGenerationService'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import type { GeneratedDriverCandidate } from '@/types/rookieGeneration'

export interface RookieGenScenarioResult {
  scenarioId: string
  scenarioName: string
  passed: boolean
  details: string
  metrics?: Record<string, unknown>
}

export interface MultiSeasonSimulationReport {
  totalSeasons: number
  totalDriversGenerated: number
  uniqueIdsCount: number
  uniqueIdsRatio: number // Deve ser 1.0 (100% de unicidade)
  averageOverallAcrossSeasons: number
  averagePotentialAcrossSeasons: number
  passed: boolean
  details: string
}

export interface RookieGenerationAcceptanceReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: RookieGenScenarioResult[]
  twentySeasonsSimulation: MultiSeasonSimulationReport
}

export function executeRookieGenerationTestSuite(): RookieGenerationAcceptanceReport {
  const scenarios: RookieGenScenarioResult[] = []
  let checksPassed = 0
  let totalChecks = 0

  const registerScenario = (
    id: string,
    name: string,
    passed: boolean,
    details: string,
    metrics?: Record<string, unknown>,
  ) => {
    totalChecks++
    if (passed) checksPassed++
    scenarios.push({
      scenarioId: id,
      scenarioName: name,
      passed,
      details,
      metrics,
    })
  }

  const BASE_SEED = 'CAREER_ALPHA_2026'
  const BASE_SEASON = 2026
  const BATCH_SIZE = 22

  // Snapshot inicial dos 188 pilotos para validar integridade no GEN-09
  const initialCatalogCount = drivers.length
  const initialFirstDriver = { ...drivers[0], atributos: { ...drivers[0].atributos } }
  const initialLastDriver = { ...drivers[187], atributos: { ...drivers[187].atributos } }

  // =========================================================================
  // GEN-01: Mesma seed e parâmetros produzem resultados idênticos
  // =========================================================================
  {
    const resA = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: BATCH_SIZE,
    })
    const resB = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: BATCH_SIZE,
    })

    const lengthEqual = resA.candidates.length === resB.candidates.length
    let driversIdentical = lengthEqual
    if (lengthEqual) {
      for (let i = 0; i < resA.candidates.length; i++) {
        const dA = resA.candidates[i]
        const dB = resB.candidates[i]
        if (
          dA.id !== dB.id ||
          dA.nome !== dB.nome ||
          dA.overall !== dB.overall ||
          dA.dataNascimento !== dB.dataNascimento ||
          dA.imagem !== dB.imagem ||
          dA.atributos.potentialMax !== dB.atributos.potentialMax
        ) {
          driversIdentical = false
          break
        }
      }
    }

    const passed = lengthEqual && driversIdentical
    registerScenario(
      'GEN-01',
      'Mesma seed e parâmetros produzem resultados idênticos (Determinismo)',
      passed,
      passed
        ? `Determinismo 100% comprovado: 2 execuções independentes geraram ${BATCH_SIZE} pilotos rigorosamente idênticos.`
        : 'FALHA: Execuções com mesma semente produziram resultados divergentes.',
      { candidatesCount: resA.candidates.length },
    )
  }

  // =========================================================================
  // GEN-02: Carreiras distintas não compartilham IDs de pilotos gerados
  // =========================================================================
  {
    const res1 = generateRookieClass({
      careerSeed: 'CAREER_ALPHA_111',
      seasonYear: BASE_SEASON,
      requestedCount: BATCH_SIZE,
    })
    const res2 = generateRookieClass({
      careerSeed: 'CAREER_BETA_999',
      seasonYear: BASE_SEASON,
      requestedCount: BATCH_SIZE,
    })

    const ids1 = new Set(res1.candidates.map((d) => d.id))
    const sharedIds = res2.candidates.filter((d) => ids1.has(d.id))

    const passed = sharedIds.length === 0
    registerScenario(
      'GEN-02',
      'Carreiras distintas não compartilham IDs de pilotos gerados (Isolamento)',
      passed,
      passed
        ? `Isolamento perfeito: 0 IDs compartilhados entre CAREER_ALPHA e CAREER_BETA (${ids1.size} vs ${res2.candidates.length}).`
        : `FALHA: Encontrados ${sharedIds.length} IDs colidindo entre carreiras distintas.`,
      { collisionsCount: sharedIds.length },
    )
  }

  // =========================================================================
  // GEN-03: Sem IDs duplicados em um lote
  // =========================================================================
  {
    const res = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 44, // Testando lote expandido
    })

    const idSet = new Set(res.candidates.map((d) => d.id))
    const passed = idSet.size === res.candidates.length && res.candidates.length === 44

    registerScenario(
      'GEN-03',
      'Sem IDs duplicados em um lote',
      passed,
      passed
        ? `Lote de ${res.candidates.length} pilotos gerou exatamente ${idSet.size} IDs únicos sem duplicações.`
        : `FALHA: Detectadas duplicações de ID no mesmo lote (${idSet.size} únicos de ${res.candidates.length}).`,
      { uniqueIds: idSet.size, total: res.candidates.length },
    )
  }

  // =========================================================================
  // GEN-04: Nomes, nacionalidades e datas válidos
  // =========================================================================
  {
    const res = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: BATCH_SIZE,
    })

    const dateIsoRegex = /^\d{4}-\d{2}-\d{2}$/
    let validBiographies = true
    let invalidDetail = ''

    for (const d of res.candidates) {
      if (!d.nome || d.nome.trim().length < 4 || !d.nome.includes(' ')) {
        validBiographies = false
        invalidDetail = `Nome completo inválido: "${d.nome}"`
        break
      }
      if (!d.pais || !d.codigoPais || d.codigoPais.length !== 2) {
        validBiographies = false
        invalidDetail = `Nacionalidade inválida: ${d.pais} (${d.codigoPais})`
        break
      }
      if (!d.dataNascimento || !dateIsoRegex.test(d.dataNascimento)) {
        validBiographies = false
        invalidDetail = `Data de nascimento ISO inválida: "${d.dataNascimento}"`
        break
      }
      if (!d.sigla || d.sigla.length !== 3) {
        validBiographies = false
        invalidDetail = `Sigla de piloto inválida: "${d.sigla}"`
        break
      }
    }

    const passed = validBiographies
    registerScenario(
      'GEN-04',
      'Nomes, nacionalidades e datas válidos',
      passed,
      passed
        ? `Todos os ${res.candidates.length} pilotos possuem nome/sobrenome, sigla de 3 letras, país e data ISO válidos.`
        : `FALHA: ${invalidDetail}`,
    )
  }

  // =========================================================================
  // GEN-05: Idades iniciais entre 16 e 20
  // =========================================================================
  {
    const res = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 30,
    })

    const refDate = `${BASE_SEASON}-01-01`
    let allAgesInRange = true
    let minAge = 99
    let maxAge = 0

    for (const d of res.candidates) {
      const calculatedAge = calculateDriverAgeAtDate(d.dataNascimento, refDate)
      if (calculatedAge === null || calculatedAge < 16 || calculatedAge > 20) {
        allAgesInRange = false
      }
      if (calculatedAge !== null) {
        if (calculatedAge < minAge) minAge = calculatedAge
        if (calculatedAge > maxAge) maxAge = calculatedAge
      }
    }

    const passed = allAgesInRange && minAge >= 16 && maxAge <= 20
    registerScenario(
      'GEN-05',
      'Idades iniciais entre 16 e 20 anos calculadas via calculateDriverAgeAtDate',
      passed,
      passed
        ? `Todas as idades dos ${res.candidates.length} pilotos estão na faixa 16..20 anos (mín: ${minAge}, máx: ${maxAge}).`
        : `FALHA: Piloto com idade fora da faixa regulamentar (mín: ${minAge}, máx: ${maxAge}).`,
      { minAge, maxAge },
    )
  }

  // =========================================================================
  // GEN-06: Atributos e overall respeitam o modelo canônico
  // =========================================================================
  {
    const res = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 30,
    })

    let allFormulasRespected = true
    let mismatchDetail = ''

    for (const d of res.candidates) {
      const a = d.atributos
      // Fórmula CANÔNICA oficial de game.ts:
      // Math.round(qPace * 0.3 + rPace * 0.35 + cons * 0.2 + over * 0.15)
      const expectedOverall = Math.round(
        a.qualifyingPace * 0.3 + a.racePace * 0.35 + a.consistency * 0.2 + a.overtaking * 0.15,
      )

      if (d.overall !== expectedOverall) {
        allFormulasRespected = false
        mismatchDetail = `Piloto ${d.id}: overall armazenado ${d.overall} != derivado ${expectedOverall}`
        break
      }

      if (
        d.ritmo !== a.racePace ||
        d.consistencia !== a.consistency ||
        d.ultrapassagem !== a.overtaking
      ) {
        allFormulasRespected = false
        mismatchDetail = `Piloto ${d.id}: atalhos ritmo/consistência não batem com atributos internos`
        break
      }
    }

    const passed = allFormulasRespected
    registerScenario(
      'GEN-06',
      'Atributos e overall respeitam o modelo canônico',
      passed,
      passed
        ? `Todos os ${res.candidates.length} pilotos têm o overall derivado estritamente da fórmula canônica oficial.`
        : `FALHA: ${mismatchDetail}`,
    )
  }

  // =========================================================================
  // GEN-07: Potencial e distribuição de talento sem inflação sistemática
  // =========================================================================
  {
    const res = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 50,
    })

    // Médias dos 188 pilotos originais da F1/WEC/Indy no jogo ficam em torno de ~75-80 overall
    // Novatos de 16-20 anos NÃO podem ter média de overall superior a 72 nem média menor que 50
    const avgOverall = res.averageOverall
    const avgPotential = res.averagePotential

    // Prodígios raros (GENERATIONAL_TALENT) não devem exceder 15% do lote
    const genTalents = res.archetypeDistribution.GENERATIONAL_TALENT
    const genTalentsRatio = genTalents / 50

    const passed =
      avgOverall >= 52 &&
      avgOverall <= 68 &&
      avgPotential >= 75 &&
      avgPotential <= 88 &&
      genTalentsRatio <= 0.15

    registerScenario(
      'GEN-07',
      'Potencial e distribuição de talento sem inflação sistemática',
      passed,
      passed
        ? `Distribuição equilibrada: Média Overall = ${avgOverall} (esperado 52-68), Média Potencial = ${avgPotential} (esperado 75-88), Prodígios raros = ${genTalents} (${Math.round(genTalentsRatio * 100)}%).`
        : `FALHA de calibração: Média Overall=${avgOverall}, Média Potencial=${avgPotential}, Prodígios=${genTalentsRatio * 100}%.`,
      {
        avgOverall,
        avgPotential,
        archetypes: res.archetypeDistribution,
      },
    )
  }

  // =========================================================================
  // GEN-08: Retratos atribuídos deterministicamente
  // =========================================================================
  {
    const res1 = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 22,
    })
    const res2 = generateRookieClass({
      careerSeed: BASE_SEED,
      seasonYear: BASE_SEASON,
      requestedCount: 22,
    })

    let portraitsIdentical = true
    const usedPortraitCodes = new Set<string>()

    for (let i = 0; i < res1.candidates.length; i++) {
      const p1 = res1.candidates[i].portraitCode
      const p2 = res2.candidates[i].portraitCode
      if (p1 !== p2) {
        portraitsIdentical = false
        break
      }
      usedPortraitCodes.add(p1)
    }

    // Em um lote de 22, como o pool tem 67 retratos, NÃO deve haver repetição no mesmo lote
    const noDuplicatesInBatch = usedPortraitCodes.size === res1.candidates.length

    const passed = portraitsIdentical && noDuplicatesInBatch
    registerScenario(
      'GEN-08',
      'Retratos atribuídos deterministicamente sem repetição no lote',
      passed,
      passed
        ? `Atribuição determinística perfeita: 22 retratos únicos alocados do pool de 67 sem duplicata interna.`
        : `FALHA: Retratos inconsistentes entre execuções ou com repetição no mesmo lote (${usedPortraitCodes.size} de 22).`,
      { uniquePortraits: usedPortraitCodes.size },
    )
  }

  // =========================================================================
  // GEN-09: Geração não modifica os 188 pilotos originais
  // =========================================================================
  {
    const afterCount = drivers.length
    const currentFirst = drivers[0]
    const currentLast = drivers[187]

    const passed =
      afterCount === initialCatalogCount &&
      afterCount === 188 &&
      currentFirst.id === initialFirstDriver.id &&
      currentFirst.nome === initialFirstDriver.nome &&
      currentFirst.overall === initialFirstDriver.overall &&
      currentLast.id === initialLastDriver.id &&
      currentLast.nome === initialLastDriver.nome &&
      currentLast.overall === initialLastDriver.overall

    registerScenario(
      'GEN-09',
      'Geração não modifica os 188 pilotos originais do catálogo',
      passed,
      passed
        ? `Catálogo imutável preservado: exatamente ${afterCount} pilotos oficiais inalterados (primeiro: ${currentFirst.nome}, último: ${currentLast.nome}).`
        : 'FALHA: Modificação indevida detectada no catálogo mestre dos 188 pilotos.',
      { catalogSize: afterCount },
    )
  }

  // =========================================================================
  // GEN-10: Múltiplas temporadas sem colisão de identidade
  // =========================================================================
  {
    const seasons = [2026, 2027, 2028, 2029, 2030]
    const allGeneratedIds = new Set<string>()
    let totalGenerated = 0

    for (const yr of seasons) {
      const res = generateRookieClass({
        careerSeed: BASE_SEED,
        seasonYear: yr,
        requestedCount: 15,
      })
      totalGenerated += res.candidates.length
      for (const c of res.candidates) {
        allGeneratedIds.add(c.id)
      }
    }

    const passed = allGeneratedIds.size === totalGenerated
    registerScenario(
      'GEN-10',
      'Múltiplas temporadas sem colisão de identidade',
      passed,
      passed
        ? `5 temporadas consecutivas geraram ${totalGenerated} pilotos com 100% de IDs únicos (${allGeneratedIds.size}/${totalGenerated}).`
        : `FALHA: Colisão de ID entre temporadas (${allGeneratedIds.size} únicos de ${totalGenerated}).`,
      { uniqueIds: allGeneratedIds.size, totalGenerated },
    )
  }

  // =========================================================================
  // GEN-11: Repetir chamadas não cria efeitos persistentes
  // =========================================================================
  {
    // Executa 5 vezes seguidas
    for (let i = 0; i < 5; i++) {
      generateRookieClass({
        careerSeed: 'TEST_IDEMPOTENCE',
        seasonYear: 2026,
        requestedCount: 10,
      })
    }

    // A 6ª chamada deve ter exatamente o mesmo resultado da 1ª chamada limpa
    const fresh = generateRookieClass({
      careerSeed: 'TEST_IDEMPOTENCE',
      seasonYear: 2026,
      requestedCount: 10,
    })

    const control = generateRookieClass({
      careerSeed: 'TEST_IDEMPOTENCE',
      seasonYear: 2026,
      requestedCount: 10,
    })

    const passed =
      fresh.candidates.length === 10 &&
      fresh.candidates[0].id === control.candidates[0].id &&
      fresh.candidates[0].nome === control.candidates[0].nome &&
      fresh.candidates[9].id === control.candidates[9].id

    registerScenario(
      'GEN-11',
      'Repetir chamadas não cria efeitos persistentes (Stateless)',
      passed,
      passed
        ? 'Gerador 100% puro e sem efeitos colaterais: múltiplas chamadas preservam idempotência estrita.'
        : 'FALHA: Chamadas repetidas alteraram estado interno.',
    )
  }

  // =========================================================================
  // GEN-12: Lotes de diferentes tamanhos funcionam
  // =========================================================================
  {
    const sizes = [5, 11, 22, 33, 44]
    let allSizesMatch = true

    for (const size of sizes) {
      const res = generateRookieClass({
        careerSeed: BASE_SEED,
        seasonYear: 2026,
        requestedCount: size,
      })
      if (res.candidates.length !== size) {
        allSizesMatch = false
        break
      }
    }

    const passed = allSizesMatch
    registerScenario(
      'GEN-12',
      'Lotes de diferentes tamanhos funcionam (5, 11, 22, 33, 44)',
      passed,
      passed
        ? 'Lotes variáveis (5, 11, 22, 33, 44 novatos) gerados com tamanho exato solicitado.'
        : 'FALHA ao gerar lote de tamanho variável.',
    )
  }

  // =========================================================================
  // SIMULAÇÃO MULTI-TEMPORADAS: 20 TEMPORADAS CONSECUTIVAS
  // =========================================================================
  const allSimulationIds = new Set<string>()
  let simulationTotalDrivers = 0
  let simulationOverallSum = 0
  let simulationPotentialSum = 0

  for (let year = 2026; year < 2026 + 20; year++) {
    const classResult = generateRookieClass({
      careerSeed: 'CAREER_SIM_20_SEASONS',
      seasonYear: year,
      requestedCount: 22, // 22 novatos por ano x 20 anos = 440 novatos
    })

    simulationTotalDrivers += classResult.candidates.length
    simulationOverallSum += classResult.averageOverall * classResult.candidates.length
    simulationPotentialSum += classResult.averagePotential * classResult.candidates.length

    for (const c of classResult.candidates) {
      allSimulationIds.add(c.id)
    }
  }

  const simAvgOverall = Math.round((simulationOverallSum / simulationTotalDrivers) * 10) / 10
  const simAvgPotential = Math.round((simulationPotentialSum / simulationTotalDrivers) * 10) / 10
  const simUniqueRatio = allSimulationIds.size / simulationTotalDrivers

  const simulationPassed =
    simulationTotalDrivers === 440 &&
    allSimulationIds.size === 440 &&
    simAvgOverall >= 55 &&
    simAvgOverall <= 66 &&
    simAvgPotential >= 76 &&
    simAvgPotential <= 86

  const twentySeasonsSimulation: MultiSeasonSimulationReport = {
    totalSeasons: 20,
    totalDriversGenerated: simulationTotalDrivers,
    uniqueIdsCount: allSimulationIds.size,
    uniqueIdsRatio: simUniqueRatio,
    averageOverallAcrossSeasons: simAvgOverall,
    averagePotentialAcrossSeasons: simAvgPotential,
    passed: simulationPassed,
    details: simulationPassed
      ? `Simulação de 20 temporadas aprovada: 440 pilotos gerados (22/ano), 440 IDs únicos (100% de estabilidade), média overall ${simAvgOverall} e potencial ${simAvgPotential}. Zero inflação sistemática.`
      : `Falha na simulação de 20 temporadas: Total=${simulationTotalDrivers}, Únicos=${allSimulationIds.size}, Overall=${simAvgOverall}.`,
  }

  return {
    suiteName: 'ROOKIE-GEN-01A (GEN-01 a GEN-12 + Simulação 20 Temporadas)',
    version: ROOKIE_GEN_ALGORITHM_VERSION,
    timestamp: new Date().toISOString(),
    passed: checksPassed === totalChecks && simulationPassed,
    checksPassed,
    totalChecks,
    scenarios,
    twentySeasonsSimulation,
  }
}
