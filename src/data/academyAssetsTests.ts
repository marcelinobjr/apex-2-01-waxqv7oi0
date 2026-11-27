/**
 * APEX GP MANAGER 2.0 — ACADEMY-ASSETS-01
 * Suíte de Testes Canônicos do Pool de Retratos de Pilotos Gerados
 */

import {
  CANONICAL_GENERIC_PORTRAITS,
  GENERIC_PORTRAIT_BY_CODE,
  generatedDriverPortraitsService,
  assignGeneratedDriverPortraits,
  evaluatePoolCapacity,
} from '../services/generatedDriverPortraitsService'

export interface AcademyAssetsTestResult {
  passed: boolean
  checksPassed: number
  totalChecks: number
  details: string[]
}

export function runAcademyAssetsSelfTests(): AcademyAssetsTestResult {
  const details: string[] = []
  let checksPassed = 0
  let totalChecks = 0

  function check(desc: string, condition: boolean) {
    totalChecks++
    if (condition) {
      checksPassed++
      details.push(`✓ PASS: ${desc}`)
    } else {
      details.push(`✗ FAIL: ${desc}`)
    }
  }

  // 1. Quantidade real do pool genérico
  check(
    'Pool genérico possui exatamente 67 retratos canônicos',
    CANONICAL_GENERIC_PORTRAITS.length === 67,
  )

  // 2. Intervalo DRV_0189 a DRV_0255
  check(
    'Primeiro retrato do pool é DRV_0189',
    CANONICAL_GENERIC_PORTRAITS[0]?.code === 'DRV_0189' &&
      CANONICAL_GENERIC_PORTRAITS[0]?.sequenceNumber === 189,
  )
  check(
    'Último retrato do pool é DRV_0255',
    CANONICAL_GENERIC_PORTRAITS[66]?.code === 'DRV_0255' &&
      CANONICAL_GENERIC_PORTRAITS[66]?.sequenceNumber === 255,
  )

  // 3. Verificação sequencial completa sem furos
  let sequenceValid = true
  for (let i = 0; i < 67; i++) {
    const expectedNum = 189 + i
    const item = CANONICAL_GENERIC_PORTRAITS[i]
    if (item.sequenceNumber !== expectedNum) {
      sequenceValid = false
      break
    }
    const pad = String(expectedNum).padStart(4, '0')
    if (item.code !== `DRV_${pad}` || item.assetId !== `AST-DRV-${pad}`) {
      sequenceValid = false
      break
    }
  }
  check('Sequência numérica ininterrupta de 189 a 255 com zero-fill de 4 dígitos', sequenceValid)

  // 4. Integridade da URL e categoria
  const allCategoryValid = CANONICAL_GENERIC_PORTRAITS.every(
    (p) =>
      p.category === 'driver_portrait_generic' &&
      p.catalogDriverId === null &&
      p.catalogGender === null &&
      p.url.includes(`DRV_${String(p.sequenceNumber).padStart(4, '0')}.jpg`),
  )
  check(
    "Todos os 67 registros possuem categoria 'driver_portrait_generic' e catalogGender nulo (sem inferência)",
    allCategoryValid,
  )

  // 5. Cobertura dos universos 22, 44 e 66
  const cap22 = evaluatePoolCapacity(22)
  const cap44 = evaluatePoolCapacity(44)
  const cap66 = evaluatePoolCapacity(66)
  check('Universo 22: coberto com 45 de margem', cap22.covered && cap22.remainingMargin === 45)
  check('Universo 44: coberto com 23 de margem', cap44.covered && cap44.remainingMargin === 23)
  check(
    'Universo 66: coberto com 1 retrato de folga (67 disponíveis para 66)',
    cap66.covered && cap66.remainingMargin === 1,
  )

  // 6. Determinismo da atribuição (mesma seed -> mesmo resultado)
  const seedA = 'SEED_TEST_CAREER_ALPHA'
  const assign1 = assignGeneratedDriverPortraits(seedA, 44)
  const assign2 = assignGeneratedDriverPortraits(seedA, 44)
  const deterministicMatch =
    assign1.length === 44 &&
    assign2.length === 44 &&
    assign1.every((item, idx) => item.code === assign2[idx].code)
  check('Determinismo absoluto: mesma seed produz exatamente a mesma lista', deterministicMatch)

  // 7. Não-duplicação dentro da carreira
  const setUnique = new Set(assign1.map((p) => p.code))
  check(
    'Sem duplicação dentro da carreira: 44 pilotos recebem 44 retratos distintos',
    setUnique.size === 44,
  )

  // 8. Reuso permitido entre carreiras diferentes (seeds diferentes produzem permutações distintas)
  const seedB = 'SEED_TEST_CAREER_BETA'
  const assignB = assignGeneratedDriverPortraits(seedB, 44)
  const isDifferentPermutation = assign1.some((item, idx) => item.code !== assignB[idx].code)
  check('Seeds diferentes produzem permutações distintas do pool', isDifferentPermutation)

  // 9. Lookup por código e número
  const p190 = generatedDriverPortraitsService.getByCode('DRV_0190')
  const p254 = generatedDriverPortraitsService.getBySequenceNumber(254)
  check('Lookup por código DRV_0190 funciona', p190?.assetId === 'AST-DRV-0190')
  check('Lookup por número sequencial 254 funciona', p254?.code === 'DRV_0254')

  // 10. Resumo de auditoria do catálogo
  const audit = generatedDriverPortraitsService.getCatalogAuditSummary()
  check(
    'Auditoria do catálogo reporta 188 pilotos oficiais e 67 genéricos (total 255)',
    audit.officialPortraitsCount === 188 &&
      audit.genericPortraitsCount === 67 &&
      audit.totalPhysicalPortraits === 255,
  )
  check(
    'Gênero em drivers.csv: 171 Masculino e 17 Feminino (total 188)',
    audit.genderValuesInDriversCsv.Masculino === 171 &&
      audit.genderValuesInDriversCsv.Feminino === 17,
  )

  return {
    passed: checksPassed === totalChecks,
    checksPassed,
    totalChecks,
    details,
  }
}
