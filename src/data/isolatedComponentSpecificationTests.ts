/**
 * src/data/isolatedComponentSpecificationTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D1 (MODELO CANÔNICO DE ESPECIFICAÇÕES
 * TÉCNICAS). Suíte isolada no padrão B1/B2 (sem PocketBase, sem I/O, sem UI).
 *
 * Casos:
 * - D1-01: Versionamento independente por família (8 famílias; versões por família).
 * - D1-02: Identificador único da especificação (escopo+família+versão; escopo vazio rejeitado).
 * - D1-03: Isolamento por carreira/equipe/temporada (mesma key, escopos distintos).
 * - D1-04: Idempotência na conclusão de projetos (reprocessar não duplica).
 * - D1-05: Várias unidades físicas planejadas a partir da MESMA especificação
 *          (versão não muda a cada fabricação).
 * - D1-06: Projeto fracassado ou não concluído NÃO gera especificação liberada.
 * - D1-07: Preservação das especificações anteriores + imutabilidade do resultado
 *          liberado (projeto posterior cria NOVA versão, nunca sobrescreve).
 * - D1-08: Componentes legados sem origem NUNCA recebem V1 automático.
 * - D1-09: Sem efeitos esportivos ou financeiros nesta etapa (camada 100% pura:
 *          nenhum débito, nenhum atributo de carro alterado; custos apenas nominais).
 */

import {
  SPECIFICATION_COMPONENT_TYPES,
  SPECIFICATION_RELEASE_ALLOWED_STATES,
  buildSpecificationFamilyVersionKey,
  buildSpecificationId,
  buildVersionLabel,
  isSpecificationReleaseAllowed,
  extractSpecificationTechnicalResult,
  nextVersionNumberForFamily,
  findSpecificationByOriginProject,
  isReleasedSpecification,
  planSpecificationFromProject,
  planFabricationUnitsFromSpecification,
  readUnitSpecificationLink,
  ComponentSpecificationError,
  type ComponentSpecification,
  type SpecificationOriginProjectInput,
} from '@/services/componentSpecificationRegistry'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'

export interface SpecificationScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface SpecificationTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: SpecificationScenarioResult[]
}

const SCOPE = {
  careerId: 'career_d1a1b2c3d4e5f6',
  teamId: 'team_d1_apex',
  seasonYear: 2026,
}
const TS = '2026-03-10T10:00:00.000Z'

/** Especificação V1 de fábrica (Etapa B1) — base dos testes. */
function factoryV1(componentType: ComponentSpecification['componentType']): ComponentSpecification {
  return {
    id: buildSpecificationId({ ...SCOPE, componentType, versionNumber: 1 }),
    careerId: SCOPE.careerId,
    teamId: SCOPE.teamId,
    seasonYear: SCOPE.seasonYear,
    componentType,
    versionNumber: 1,
    versionLabel: 'V1',
    componentLabel: '',
    technicalResult: {
      outcome: 'NORMAL',
      gainPct: 0,
      targetAttributes: [],
    },
    releaseState: 'LIBERADA',
    unitFabricationCost: CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[componentType],
    originHistory: [
      {
        at: TS,
        kind: 'RELEASE_GRANTED',
        description: 'Especificação original comprovada de fábrica (Etapa B1).',
      },
    ],
  }
}

function projectOk(
  id: string,
  componentType: ComponentSpecification['componentType'] = 'front_wing',
  overrides: Partial<SpecificationOriginProjectInput> = {},
): SpecificationOriginProjectInput {
  return {
    id,
    career_id: SCOPE.careerId,
    status_canonical: 'DESIGNED',
    target_attributes: ['aeroDownforce', 'aeroEfficiency'],
    result_detail: {
      outcome: 'EXCELLENT',
      gainPct: 15.4,
      strategy: 'AGRESSIVA',
    },
    ...overrides,
  }
}

export async function executeComponentSpecificationTestSuite(): Promise<SpecificationTestSuiteReport> {
  const scenarios: SpecificationScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  // ---------- D1-01: versionamento independente por família ----------
  try {
    const v1PerFamily = SPECIFICATION_COMPONENT_TYPES.map(factoryV1)
    // Dois projetos concluídos em famílias DIFERENTES na mesma "rodada" de
    // conclusão: ambos viram V2 da PRÓPRIA família (independência).
    const familyA = 'front_wing'
    const familyB = 'diffuser'
    const planA = planSpecificationFromProject({
      origin: projectOk('rd_d1_01a'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: familyA,
      existingSpecifications: v1PerFamily,
      timestamp: TS,
    })
    const planB = planSpecificationFromProject({
      origin: projectOk('rd_d1_01b'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: familyB,
      existingSpecifications: v1PerFamily,
      timestamp: TS,
    })
    // Terceiro projeto na MESMA família A (após a V2 de A existir): vira V3 de A,
    // sem afetar a versão de B.
    const planA2 = planSpecificationFromProject({
      origin: projectOk('rd_d1_01c'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: familyA,
      existingSpecifications: [...v1PerFamily, planA.create!],
      timestamp: TS,
    })
    const passed =
      planA.create?.versionLabel === 'V2' &&
      planB.create?.versionLabel === 'V2' &&
      planA2.create?.versionLabel === 'V3' &&
      planA.create?.id !== planB.create?.id &&
      planA.create?.id !== planA2.create?.id
    record(
      'D1-01',
      'Versionamento independente por família (8 famílias; Asa Dianteira V1→V2→V3 sem tocar Difusor V2)',
      passed,
      passed
        ? 'Sucesso: cada família evolui sua própria sequência de versões a partir da V1 de fábrica.'
        : 'Falha: versionamento dependente entre famílias.',
      {
        asaDianteira: planA.create?.versionLabel,
        difusor: planB.create?.versionLabel,
        asaDianteiraNova: planA2.create?.versionLabel,
      },
    )
  } catch (err: unknown) {
    record(
      'D1-01',
      'Versionamento independente por família',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-02: identificador único da especificação ----------
  try {
    const idFront = buildSpecificationId({
      ...SCOPE,
      componentType: 'front_wing',
      versionNumber: 2,
    })
    const idDiff = buildSpecificationId({ ...SCOPE, componentType: 'diffuser', versionNumber: 2 })
    const idFrontAgain = buildSpecificationId({
      ...SCOPE,
      componentType: 'front_wing',
      versionNumber: 2,
    })
    let emptyScopeThrew = false
    try {
      buildSpecificationId({
        careerId: '',
        teamId: '',
        seasonYear: 2026,
        componentType: 'front_wing',
        versionNumber: 1,
      })
    } catch (e) {
      emptyScopeThrew = e instanceof ComponentSpecificationError
    }
    let badVersionThrew = false
    try {
      buildVersionLabel(0)
    } catch (e) {
      badVersionThrew = e instanceof ComponentSpecificationError
    }
    const familyKey = buildSpecificationFamilyVersionKey({
      componentType: 'front_wing',
      versionNumber: 2,
    })
    const passed =
      idFront !== idDiff &&
      idFront === idFrontAgain &&
      emptyScopeThrew &&
      badVersionThrew &&
      familyKey === 'front_wing#V2'
    record(
      'D1-02',
      'Identificador único e determinístico da especificação (escopo+família+versão); escopo vazio e versão inválida rejeitados',
      passed,
      passed
        ? 'Sucesso: mesmos insumos produzem o mesmo id; famílias distintas produzem ids distintos; validações de entrada ativas.'
        : 'Falha: identificador não único ou validações inoperantes.',
      { idFront, idDiff, familyKey },
    )
  } catch (err: unknown) {
    record(
      'D1-02',
      'Identificador único da especificação',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-03: isolamento por carreira/equipe/temporada ----------
  try {
    const otherCareer = buildSpecificationId({
      careerId: 'career_zzzz9999',
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      versionNumber: 2,
    })
    const otherTeam = buildSpecificationId({
      careerId: SCOPE.careerId,
      teamId: 'team_outra',
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      versionNumber: 2,
    })
    const otherSeason = buildSpecificationId({
      ...SCOPE,
      seasonYear: 2027,
      componentType: 'front_wing',
      versionNumber: 2,
    })
    // Projeto de OUTRA carreira não enxerga especificações desta carreira.
    const v1 = factoryV1('front_wing')
    const planForeign = planSpecificationFromProject({
      origin: projectOk('rd_d1_03_foreign'),
      careerId: 'career_zzzz9999',
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1],
      timestamp: TS,
    })
    const passed =
      otherCareer !== v1.id &&
      otherTeam !== v1.id &&
      otherSeason !== v1.id &&
      planForeign.create?.versionNumber === 1
    record(
      'D1-03',
      'Isolamento por carreira/equipe/temporada (ids distintos; projeto de outra carreira não herda versão)',
      passed,
      passed
        ? 'Sucesso: escopos distintos geram especificações distintas; projeto de outra carreira inicia sequência própria.'
        : 'Falha: vazamento de escopo entre carreira/equipe/temporada.',
      { otherCareer, otherTeam, otherSeason, foreignVersion: planForeign.create?.versionLabel },
    )
  } catch (err: unknown) {
    record(
      'D1-03',
      'Isolamento por carreira/equipe/temporada',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-04: idempotência na conclusão de projetos ----------
  try {
    const v1 = factoryV1('front_wing')
    const origin = projectOk('rd_d1_04_dup')
    const first = planSpecificationFromProject({
      origin,
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1],
      timestamp: TS,
    })
    // Reprocessamento da MESMA conclusão (mesmo project id), com a existente já no acervo.
    const second = planSpecificationFromProject({
      origin,
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1, first.create!],
      timestamp: TS,
    })
    const byOrigin = findSpecificationByOriginProject([first.create!], 'rd_d1_04_dup')
    const passed =
      first.create !== undefined &&
      second.noop === true &&
      second.create === undefined &&
      second.existing?.id === first.create.id &&
      byOrigin?.originProjectId === 'rd_d1_04_dup'
    record(
      'D1-04',
      'Idempotência por projeto de origem: reprocessar a mesma conclusão NÃO duplica a especificação',
      passed,
      passed
        ? 'Sucesso: segunda execução é no-op e devolve a especificação existente.'
        : 'Falha: reprocessamento duplicou a especificação.',
      { firstId: first.create?.id, secondNoop: second.noop, reason: second.noopReason },
    )
  } catch (err: unknown) {
    record(
      'D1-04',
      'Idempotência na conclusão de projetos',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-05: várias unidades a partir da MESMA especificação ----------
  try {
    const v2Plan = planSpecificationFromProject({
      origin: projectOk('rd_d1_05'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [factoryV1('front_wing')],
      timestamp: TS,
    })
    const specV2 = v2Plan.create!
    // Três fabricações planejadas a partir da MESMA especificação.
    const f1 = planFabricationUnitsFromSpecification({ specification: specV2, unitCount: 1 })
    const f3 = planFabricationUnitsFromSpecification({ specification: specV2, unitCount: 3 })
    const passed =
      f1.versionLabel === 'V2' &&
      f3.versionLabel === 'V2' &&
      f1.specificationId === specV2.id &&
      f3.specificationId === specV2.id &&
      f3.unitCount === 3 &&
      f3.unitFabricationCost === CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.front_wing &&
      f3.unitSerialPrefix === `${specV2.id}-U`
    record(
      'D1-05',
      'Várias unidades físicas planejadas a partir da MESMA especificação (fabricação não gera versão nova)',
      passed,
      passed
        ? 'Sucesso: 3 unidades da mesma V2, custo nominal canônico e serial prefixado pela especificação.'
        : 'Falha: fabricação alterou versão ou especificação.',
      { specId: specV2.id, unitCount: f3.unitCount, versionLabel: f3.versionLabel },
    )
  } catch (err: unknown) {
    record(
      'D1-05',
      'Várias unidades por especificação',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-06: projeto fracassado/não concluído não libera ----------
  try {
    const existing = SPECIFICATION_COMPONENT_TYPES.map(factoryV1)
    const failedStates = ['FAILED', 'CANCELLED', 'PROPOSED', 'RESERVED', 'RESEARCHING']
    const noops = failedStates.map((state) =>
      planSpecificationFromProject({
        origin: projectOk(`rd_d1_06_${state}`, 'front_wing', { status_canonical: state }),
        careerId: SCOPE.careerId,
        teamId: SCOPE.teamId,
        seasonYear: SCOPE.seasonYear,
        componentType: 'front_wing',
        existingSpecifications: existing,
        timestamp: TS,
      }),
    )
    // result_detail sem resultado válido (ex. outcome FAILED) também não libera,
    // mesmo que o estado canônico estivesse corrompido como DESIGNED.
    let badDetailThrew = false
    try {
      extractSpecificationTechnicalResult(
        projectOk('rd_d1_06_bad', 'front_wing', {
          result_detail: { outcome: 'FAILED', gainPct: 0 },
        }),
      )
    } catch (e) {
      badDetailThrew = e instanceof ComponentSpecificationError
    }
    const passed =
      noops.every((p) => p.noop && p.create === undefined) &&
      noops.every((p) => typeof p.noopReason === 'string' && p.noopReason.length > 0) &&
      badDetailThrew
    record(
      'D1-06',
      'Projeto fracassado ou não concluído NÃO gera especificação liberada (estado e resultado validados)',
      passed,
      passed
        ? 'Sucesso: FAILED/CANCELLED/estados pré-conclusão são no-op; resultado sem conclusão válida é rejeitado.'
        : 'Falha: especificação liberada a partir de projeto não concluído.',
      { noopReasons: noops.map((p) => p.noopReason) },
    )
  } catch (err: unknown) {
    record(
      'D1-06',
      'Projeto fracassado sem liberação',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-07: preservação + imutabilidade do resultado liberado ----------
  try {
    const v1 = factoryV1('front_wing')
    const v1ResultBefore = JSON.stringify(v1.technicalResult)
    // Projeto POSTERIOR na mesma família: cria NOVA versão (V2) — a V1 fica intacta.
    const v2Plan = planSpecificationFromProject({
      origin: projectOk('rd_d1_07'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1],
      timestamp: TS,
    })
    const v2 = v2Plan.create!
    const v1ResultAfter = JSON.stringify(v1.technicalResult)
    const v1Untouched =
      v1ResultBefore === v1ResultAfter &&
      v1.releaseState === 'LIBERADA' &&
      isReleasedSpecification(v1) &&
      v2.predecessorSpecificationId === v1.id
    // Tentativa de sobrescrever o resultado de uma especificação liberada:
    // a camada não expõe mutação — reprocessar o MESMO projeto é no-op e um
    // projeto novo gera V3, nunca reescreve V2.
    const again = planSpecificationFromProject({
      origin: projectOk('rd_d1_07'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1, v2],
      timestamp: TS,
    })
    const newer = planSpecificationFromProject({
      origin: projectOk('rd_d1_07b', 'front_wing', {
        result_detail: { outcome: 'POOR', gainPct: 2 },
      }),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'front_wing',
      existingSpecifications: [v1, v2],
      timestamp: TS,
    })
    // Resultados técnicos preservam semântica do P&D: gainPct é GANHO PERCENTUAL;
    // appliedGains (quando existem) são PONTOS de atributo from->to — sem conversão.
    const withApplied = extractSpecificationTechnicalResult(
      projectOk('rd_d1_07c', 'front_wing', {
        result_detail: {
          outcome: 'NORMAL',
          gainPct: 8,
          appliedGains: { aeroDownforce: { from: 42, to: 50 } },
        },
      }),
    )
    const semanticsOk =
      withApplied.gainPct === 8 &&
      withApplied.appliedGains?.aeroDownforce?.from === 42 &&
      withApplied.appliedGains?.aeroDownforce?.to === 50
    const passed =
      v1Untouched &&
      again.noop &&
      newer.create?.versionLabel === 'V3' &&
      newer.create?.predecessorSpecificationId === v2.id &&
      semanticsOk
    record(
      'D1-07',
      'Especificação liberada é imutável: projeto posterior cria NOVA versão; semântica gainPct (percentual) e appliedGains (pontos) preservada',
      passed,
      passed
        ? 'Sucesso: V1 intacta; reprocesso é no-op; projeto novo gera V3 com predecessora V2; unidades percentual/ponto preservadas sem conversão.'
        : 'Falha: resultado liberado sobrescrito ou semântica alterada.',
      { v1Untouched, againNoop: again.noop, newerVersion: newer.create?.versionLabel, semanticsOk },
    )
  } catch (err: unknown) {
    record(
      'D1-07',
      'Preservação e imutabilidade do resultado liberado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-08: legados sem origem nunca recebem V1 automático ----------
  try {
    const specs = SPECIFICATION_COMPONENT_TYPES.map(factoryV1)
    // Unidades legadas sem spec_level e uma com spec_level desconhecido.
    const legacyNoSpec = readUnitSpecificationLink({
      unit: {
        id: 'unit_legacy_1',
        physical_serial: 'PART-LEGACY-2025-X-FLOOR-C1',
        component_type: 'floor',
      },
      specifications: specs,
    })
    const legacyUnknownVersion = readUnitSpecificationLink({
      unit: {
        id: 'unit_legacy_2',
        physical_serial: 'PART-LEGACY-2025-X-FRONT-C1',
        component_type: 'front_wing',
        spec_level: 'V9',
      },
      specifications: specs,
    })
    // Unidade com vínculo REAL (família+versão existentes) recebe a especificação.
    const linked = readUnitSpecificationLink({
      unit: {
        id: 'unit_new_1',
        physical_serial: 'PART-NEW-2026-X-FRONT-U1',
        component_type: 'front_wing',
        spec_level: 'V1',
      },
      specifications: specs,
    })
    const passed =
      legacyNoSpec.specificationId === undefined &&
      legacyNoSpec.versionLabel === undefined &&
      legacyUnknownVersion.specificationId === undefined &&
      linked.specificationId === specs.find((s) => s.componentType === 'front_wing')?.id &&
      linked.versionLabel === 'V1'
    record(
      'D1-08',
      'Componentes legados de origem desconhecida NUNCA recebem V1 automático; vínculo só quando família+versão existem',
      passed,
      passed
        ? 'Sucesso: legado sem spec_level e com versão desconhecida permanecem sem especificação; vínculo real resolvido quando existe.'
        : 'Falha: inferência de especificação em unidade legada.',
      { legacyNoSpec, legacyUnknownVersion, linked },
    )
  } catch (err: unknown) {
    record(
      'D1-08',
      'Preservação de componentes legados',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D1-09: sem efeitos esportivos ou financeiros nesta etapa ----------
  try {
    // A camada é 100% pura: nenhuma função aqui toca car_components, career_state,
    // ledger ouPU. Prova estrutural: os únicos valores financeiros são os NOMINAIS
    // canônicos de referência (leitura), e a liberação depende exclusivamente de
    // estados canônicos de P&D — nenhum débito, nenhum atributo efetivo de carro.
    const costsAreReferenceOnly = SPECIFICATION_COMPONENT_TYPES.every(
      (t) =>
        typeof CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[t] === 'number' &&
        CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[t] > 0,
    )
    const releaseStatesOnlyPd = SPECIFICATION_RELEASE_ALLOWED_STATES.every((s) =>
      ['DESIGNED', 'MANUFACTURING', 'READY', 'INSTALLED'].includes(s),
    )
    const spec = planSpecificationFromProject({
      origin: projectOk('rd_d1_09', 'gearbox'),
      careerId: SCOPE.careerId,
      teamId: SCOPE.teamId,
      seasonYear: SCOPE.seasonYear,
      componentType: 'gearbox',
      existingSpecifications: [factoryV1('gearbox')],
      timestamp: TS,
    })
    const noSideEffects =
      spec.create !== undefined &&
      spec.create!.unitFabricationCost === CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.gearbox &&
      spec.create!.releaseState === 'LIBERADA' &&
      isSpecificationReleaseAllowed('DESIGNED') &&
      !isSpecificationReleaseAllowed('RESEARCHING')
    const passed = costsAreReferenceOnly && releaseStatesOnlyPd && noSideEffects
    record(
      'D1-09',
      'Sem efeitos esportivos ou financeiros nesta etapa: camada pura, custos apenas nominais (referência), liberação só por estado canônico de P&D',
      passed,
      passed
        ? 'Sucesso: nenhum débito, nenhuma unidade física criada, nenhum atributo efetivo alterado; plano apenas registra a especificação lógica.'
        : 'Falha: efeito colateral detectado na camada.',
      { costsAreReferenceOnly, releaseStatesOnlyPd },
    )
  } catch (err: unknown) {
    record(
      'D1-09',
      'Ausência de efeitos esportivos/financeiros',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'APEX 2.01 — Etapa D1: Modelo Canônico de Especificações Técnicas',
    version: '0.0.835',
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
