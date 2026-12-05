/**
 * src/data/isolatedComponentSpecificationPersistenceTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D2-A (PERSISTÊNCIA CANÔNICA DAS
 * ESPECIFICAÇÕES TÉCNICAS). Suíte isolada no padrão B1/B2/D1.
 *
 * Esta suíte valida a CAMADA DE PERSISTÊNCIA (src/services/
 * componentSpecificationPersistence.ts) contra um CLIENTE FAUX injetado
 * (__setPbClientForTests) — sem PocketBase real, sem I/O, sem UI. As garantias
 * do BANCO (índices únicos parciais, regras de API) são validadas pela
 * migração + verificação de estrutura; aqui o que se prova é o comportamento
 * da camada de serviço e sua aderência ao contrato da D1.
 *
 * Casos:
 * - D2A-01: Persistência e consulta (filtro de carreira/equipe/temporada/família + mapeamento canônico).
 * - D2A-02: Versionamento independente por família (D1 reutilizado sobre registros persistidos).
 * - D2A-03: Isolamento entre carreiras/equipes (filtro obrigatório por carreira; 403 traduzido).
 * - D2A-04: Prevenção de versões duplicadas (índice único parcial da migração; violação → erro pt-BR).
 * - D2A-05: Reprocessamento do mesmo projeto (rota do servidor responde idempotente; plano D1 é no-op).
 * - D2A-06: Preservação de especificações liberadas (resultado técnico intacto no mapeamento; rota sem atualização).
 * - D2A-07: Bloqueio de alterações não autorizadas (a camada NÃO expõe update/delete; 400/403 traduzidos).
 * - D2A-08: Compatibilidade com registros legados (sem origem, JSON em texto, histórico nulo).
 */

import {
  type ChassisComponentCostKey,
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
} from '@/config/economyComponentCosts'
import {
  buildSpecificationId,
  nextVersionNumberForFamily,
  findSpecificationByOriginProject,
  isSpecificationReleaseAllowed,
  readUnitSpecificationLink,
  ComponentSpecificationError,
  type ComponentSpecification,
} from '@/services/componentSpecificationRegistry'
import {
  __setPbClientForTests,
  listSpecifications,
  getSpecificationByCanonicalId,
  getSpecificationByOriginProject,
  getSpecificationById,
  registerSpecificationViaServer,
  toCanonicalSpecification,
  translateSpecificationPersistenceError,
  SPECIFICATIONS_COLLECTION,
  SPECIFICATIONS_REGISTER_ROUTE,
  SPEC_ORIGIN_PROJECT_UNIQUE_INDEX,
  SPEC_VERSION_UNIQUE_INDEX,
  SPEC_PARTIAL_INDEX_CONDITION,
  type ComponentSpecificationRecord,
  type SpecificationPbClient,
} from '@/services/componentSpecificationPersistence'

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

const CAREER_A = 'career_d2aaaaaaaaaa'
const CAREER_B = 'career_d2bbbbbbbbbb'
const TEAM = 'team_d2apex'
const SEASON = 2026
const VERSION = '0.0.836'

/** Registro persistido (linha do banco) a partir do contrato D1. */
function persistedRow(
  overrides: Partial<ComponentSpecificationRecord> & { id: string; component_type: string },
): ComponentSpecificationRecord {
  const componentType = overrides.component_type as ChassisComponentCostKey
  return {
    career_id: CAREER_A,
    user_id: 'user_owner_1',
    team_id: TEAM,
    season_year: SEASON,
    specification_id: buildSpecificationId({
      careerId: overrides.career_id ?? CAREER_A,
      teamId: TEAM,
      seasonYear: SEASON,
      componentType,
      versionNumber: overrides.version_number ?? 2,
    }),
    component_label: '',
    version_number: 2,
    version_label: 'V2',
    origin_project_id: '',
    predecessor_specification_id: '',
    target_attributes: ['aeroDownforce'],
    technical_result: { outcome: 'EXCELLENT', gainPct: 12.5, targetAttributes: ['aeroDownforce'] },
    release_state: 'LIBERADA',
    unit_fabrication_cost: CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[componentType],
    origin_history: [],
    created: '2026-03-10T10:00:00.000Z',
    updated: '2026-03-10T10:00:00.000Z',
    ...overrides,
  }
}

type RecordedCall = { collection: string; op: string; opts?: Record<string, unknown> }

/** Cliente faux que grava cada chamada e devolve respostas programadas. */
function makeFauxClient(responses: {
  list?: unknown[] | Error
  canonical?: unknown | Error
  origin?: unknown | Error
  one?: unknown | Error
  send?: unknown | Error
}): { client: SpecificationPbClient; calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  const client: SpecificationPbClient = {
    collection: (name: string) => ({
      getFullList: async (opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: 'getFullList', opts })
        if (responses.list instanceof Error) throw responses.list
        return responses.list ?? []
      },
      getList: async (page: number, perPage: number, opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: `getList(${page},${perPage})`, opts })
        const filter = String((opts as { filter?: string } | undefined)?.filter ?? '')
        const which = filter.includes('specification_id') ? responses.canonical : responses.origin
        if (which instanceof Error) throw which
        return { page, perPage, items: which ? [which] : [] }
      },
      getOne: async (id: string, opts?: Record<string, unknown>) => {
        calls.push({ collection: name, op: `getOne(${id})`, opts })
        if (responses.one instanceof Error) throw responses.one
        return responses.one ?? null
      },
    }),
    send: async (path: string, opts?: Record<string, unknown>) => {
      calls.push({ collection: '(route)', op: `send(${path})`, opts })
      if (responses.send instanceof Error) throw responses.send
      return responses.send ?? { ok: true }
    },
  }
  return { client, calls }
}

function makeHttpError(status: number, message: string): Error {
  const err = new Error(message) as Error & { status: number }
  err.status = status
  return err
}

export async function executeComponentSpecificationPersistenceTestSuite(): Promise<SpecificationTestSuiteReport> {
  const scenarios: SpecificationScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  try {
    // ---------- D2A-01: persistência e consulta ----------
    try {
      const rows = [
        persistedRow({ id: 'rec_1', component_type: 'front_wing' }),
        persistedRow({
          id: 'rec_2',
          component_type: 'floor',
          version_number: 3,
          version_label: 'V3',
        }),
      ]
      const { client, calls } = makeFauxClient({ list: rows })
      __setPbClientForTests(client)
      const listed = await listSpecifications({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'floor',
      })
      const filter = String(calls[0]?.opts?.filter ?? '')
      const canonical = toCanonicalSpecification(listed[1])
      const passed =
        calls[0]?.collection === SPECIFICATIONS_COLLECTION &&
        filter.includes(`career_id = "${CAREER_A}"`) &&
        filter.includes(`team_id = "${TEAM}"`) &&
        filter.includes(`season_year = ${SEASON}`) &&
        filter.includes('component_type = "floor"') &&
        canonical.id === listed[1].specification_id &&
        canonical.versionLabel === 'V3' &&
        canonical.releaseState === 'LIBERADA' &&
        canonical.unitFabricationCost === CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS.floor &&
        canonical.careerId === CAREER_A
      record(
        'D2A-01',
        'Persistência e consulta: filtro por carreira/equipe/temporada/família + mapeamento para o contrato D1',
        passed,
        passed
          ? 'Sucesso: consulta filtrada no escopo canônico e mapeamento fiel para ComponentSpecification.'
          : 'Falha: consulta ou mapeamento divergem do contrato.',
        { filter, canonicalId: canonical.id },
      )
    } catch (err: unknown) {
      record(
        'D2A-01',
        'Persistência e consulta',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-02: versionamento independente por família ----------
    try {
      const persisted = [
        persistedRow({ id: 'rec_fw2', component_type: 'front_wing', version_number: 2 }),
        persistedRow({ id: 'rec_df2', component_type: 'diffuser', version_number: 2 }),
      ]
      const canonical = persisted.map(toCanonicalSpecification)
      const nextFront = nextVersionNumberForFamily(canonical, 'front_wing')
      const nextDiff = nextVersionNumberForFamily(canonical, 'diffuser')
      const nextSusp = nextVersionNumberForFamily(canonical, 'suspension')
      const nextId = buildSpecificationId({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'front_wing',
        versionNumber: nextFront,
      })
      const passed =
        nextFront === 3 && nextDiff === 3 && nextSusp === 1 && nextId.endsWith('-FRONT_WING-V3')
      record(
        'D2A-02',
        'Versionamento independente por família sobre registros PERSISTIDOS (nextVersionNumberForFamily da D1)',
        passed,
        passed
          ? 'Sucesso: cada família evolui a própria versão (front_wing V3, diffuser V3, suspensão V1) a partir do que está no banco.'
          : 'Falha: versão dependente entre famílias.',
        { nextFront, nextDiff, nextSusp, nextId },
      )
    } catch (err: unknown) {
      record(
        'D2A-02',
        'Versionamento independente por família',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-03: isolamento entre carreiras/equipes ----------
    try {
      const rowsA = [persistedRow({ id: 'rec_a', component_type: 'gearbox' })]
      const { client: clientA, calls: callsA } = makeFauxClient({ list: rowsA })
      __setPbClientForTests(clientA)
      const listA = await listSpecifications({ careerId: CAREER_A })
      const filterA = String(callsA[0]?.opts?.filter ?? '')

      __setPbClientForTests(
        makeFauxClient({ list: makeHttpError(403, 'Only the owner can view this record.') }).client,
      )
      let isolated = false
      try {
        await listSpecifications({ careerId: CAREER_B })
      } catch (err) {
        isolated =
          err instanceof ComponentSpecificationError && err.message.includes('outras carreiras')
      }
      // A camada sempre exige o filtro de carreira — nunca consulta global.
      const passed =
        filterA.includes(`career_id = "${CAREER_A}"`) &&
        !filterA.includes(CAREER_B) &&
        listA.length === 1 &&
        isolated
      record(
        'D2A-03',
        'Isolamento entre carreiras: filtro de carreira sempre presente; 403 do servidor vira erro pt-BR',
        passed,
        passed
          ? 'Sucesso: consulta sempre presa à carreira informada; acesso a outra carreira é negado com mensagem APEX.'
          : 'Falha: consulta sem isolamento de carreira ou erro não traduzido.',
        { filterA, isolated },
      )
    } catch (err: unknown) {
      record(
        'D2A-03',
        'Isolamento entre carreiras',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-04: prevenção de versões duplicadas ----------
    try {
      // A migração define o índice único parcial — constantes espelham o banco.
      const indexDeclared =
        SPEC_VERSION_UNIQUE_INDEX === 'idx_spec_version_unique' &&
        SPEC_PARTIAL_INDEX_CONDITION === "origin_project_id != ''" &&
        SPEC_ORIGIN_PROJECT_UNIQUE_INDEX === 'idx_spec_origin_project'
      // Violação simulada do índice (requisição concorrente inseriu a mesma versão):
      __setPbClientForTests(
        makeFauxClient({
          canonical: makeHttpError(400, 'UNIQUE constraint failed: idx_spec_version_unique'),
        }).client,
      )
      let blocked = false
      try {
        await getSpecificationByCanonicalId({
          careerId: CAREER_A,
          specificationId: 'SPEC-XXXX-2026-TEAM-FRONT_WING-V2',
        })
      } catch (err) {
        blocked =
          err instanceof ComponentSpecificationError &&
          err.message.includes('Registro de especificação inválido')
      }
      const passed = indexDeclared && blocked
      record(
        'D2A-04',
        'Prevenção de versões duplicadas: índice único parcial (carreira,equipe,temporada,família,versão) espelhado e violação traduzida',
        passed,
        passed
          ? 'Sucesso: o banco impede versão duplicada por escopo (parcial — originais de fábrica ficam de fora) e o erro vira pt-BR.'
          : 'Falha: índice canônico não refletido ou violação não tratada.',
        { indexDeclared, blocked },
      )
    } catch (err: unknown) {
      record(
        'D2A-04',
        'Prevenção de versões duplicadas',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-05: reprocessamento do mesmo projeto ----------
    try {
      const specRow = persistedRow({
        id: 'rec_rd1',
        component_type: 'brakes',
        version_number: 2,
        origin_project_id: 'rd_proj_1',
      })
      // 1ª chamada: registra (rota autorizada do servidor).
      const first = makeFauxClient({
        send: {
          ok: true,
          idempotent: false,
          specification: {
            id: 'rec_rd1',
            specificationId: specRow.specification_id,
            versionLabel: 'V2',
            releaseState: 'LIBERADA',
          },
        },
      })
      __setPbClientForTests(first.client)
      const registered = await registerSpecificationViaServer({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'brakes',
        originProjectId: 'rd_proj_1',
      })
      const routeOk = first.calls[0]?.op === `send(${SPECIFICATIONS_REGISTER_ROUTE})`
      // 2ª chamada (reprocessamento): o SERVIDOR responde idempotente.
      const second = makeFauxClient({
        send: {
          ok: true,
          idempotent: true,
          noopReason: 'Projeto de origem já possui especificação registrada — nada é duplicado.',
        },
      })
      __setPbClientForTests(second.client)
      const reprocessed = await registerSpecificationViaServer({
        careerId: CAREER_A,
        teamId: TEAM,
        seasonYear: SEASON,
        componentType: 'brakes',
        originProjectId: 'rd_proj_1',
      })
      // Plano puro da D1 também é no-op quando a especificação já existe.
      const planNoop = findSpecificationByOriginProject(
        [toCanonicalSpecification(specRow)],
        'rd_proj_1',
      )
      const passed =
        registered.ok &&
        registered.idempotent === false &&
        routeOk &&
        reprocessed.idempotent === true &&
        reprocessed.noopReason !== undefined &&
        planNoop !== undefined
      record(
        'D2A-05',
        'Reprocessamento do mesmo projeto: rota do servidor responde idempotente e plano D1 é no-op (um único registro)',
        passed,
        passed
          ? 'Sucesso: concluir/reprocessar o MESMO projeto nunca duplica — idempotência na rota e no índice único de origin_project_id.'
          : 'Falha: reprocessamento duplicou a especificação.',
        { registered, reprocessed },
      )
    } catch (err: unknown) {
      record(
        'D2A-05',
        'Reprocessamento do mesmo projeto',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-06: preservação de especificações liberadas ----------
    try {
      const released = persistedRow({
        id: 'rec_lib',
        component_type: 'suspension',
        release_state: 'LIBERADA',
        technical_result: {
          outcome: 'POOR',
          gainPct: 3.2,
          targetAttributes: ['mechanicalGrip'],
        },
      })
      const canonical = toCanonicalSpecification(released)
      // Consultas preservam o resultado técnico e o estado — sem reinterpretação.
      const { client, calls } = makeFauxClient({ one: released })
      __setPbClientForTests(client)
      const fetched = await getSpecificationById('rec_lib')
      const remapped = fetched ? toCanonicalSpecification(fetched) : null
      const passed =
        canonical.releaseState === 'LIBERADA' &&
        canonical.technicalResult.outcome === 'POOR' &&
        canonical.technicalResult.gainPct === 3.2 &&
        remapped !== null &&
        JSON.stringify(remapped.technicalResult) === JSON.stringify(canonical.technicalResult) &&
        calls[0]?.op === 'getOne(rec_lib)'
      record(
        'D2A-06',
        'Preservação de especificações liberadas: resultado técnico intacto em toda ida e volta com o banco',
        passed,
        passed
          ? 'Sucesso: especificação liberada preserva resultado técnico; qualquer evolução cria nova versão, nunca sobrescreve.'
          : 'Falha: resultado técnico alterado na persistência.',
        { releaseState: canonical.releaseState },
      )
    } catch (err: unknown) {
      record(
        'D2A-06',
        'Preservação de especificações liberadas',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-07: bloqueio de alterações não autorizadas ----------
    try {
      // A coleção tem create/update/delete NULOS e a camada não expõe mutação:
      // as únicas portas são consultas e a rota autorizada do servidor.
      const mod = await import('@/services/componentSpecificationPersistence')
      const exportedFns = Object.getOwnPropertyNames(mod).filter(
        (k) => typeof (mod as Record<string, unknown>)[k] === 'function',
      )
      const mutatingExport = exportedFns.filter((k) =>
        /^(update|delete|patch|set|create)[A-Z_]/i.test(k),
      )
      const queriesPreserve =
        typeof listSpecifications === 'function' &&
        typeof getSpecificationByOriginProject === 'function'
      __setPbClientForTests(
        makeFauxClient({ origin: makeHttpError(403, 'Only the owner can view this record.') })
          .client,
      )
      let crossCareerBlocked = false
      try {
        await getSpecificationByOriginProject('rd_outra_carreira')
      } catch (err) {
        crossCareerBlocked =
          err instanceof ComponentSpecificationError && err.message.includes('Acesso negado')
      }
      __setPbClientForTests(
        makeFauxClient({ send: makeHttpError(400, 'validation failure') }).client,
      )
      let register400Translated = false
      try {
        await registerSpecificationViaServer({
          careerId: CAREER_A,
          teamId: TEAM,
          seasonYear: SEASON,
          componentType: 'gearbox',
          originProjectId: 'rd_x',
        })
      } catch (err) {
        register400Translated =
          err instanceof ComponentSpecificationError &&
          err.message.includes('verifique carreira, equipe, temporada')
      }
      const passed =
        mutatingExport.length === 0 &&
        queriesPreserve &&
        crossCareerBlocked &&
        register400Translated
      record(
        'D2A-07',
        'Bloqueio de alterações não autorizadas: sem update/delete na camada; erros 403/400 traduzidos em pt-BR',
        passed,
        passed
          ? 'Sucesso: ganhos, versões, custos, origem e estado de liberação não são alteráveis pelo cliente.'
          : 'Falha: camada expõe mutação ou erro cru.',
        { mutatingExport, exportedFns },
      )
    } catch (err: unknown) {
      record(
        'D2A-07',
        'Bloqueio de alterações não autorizadas',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-08: compatibilidade com registros legados ----------
    try {
      const legacy = persistedRow({
        id: 'rec_legacy',
        component_type: 'sidepods',
        origin_project_id: '',
        predecessor_specification_id: '',
        target_attributes: '["aeroEfficiency","aeroDownforce"]' as unknown as string[],
        technical_result: null,
        origin_history: null as unknown as ComponentSpecificationRecord['origin_history'],
      })
      const canonical = toCanonicalSpecification(legacy)
      // Legado não recebe especificação por inferência (regra D1/B1/B2).
      const link = readUnitSpecificationLink({
        unit: {
          id: 'unit_legacy',
          physical_serial: 'PART-LEGACY-2025-X-SIDE-C1',
          component_type: 'sidepods',
        },
        specifications: [canonical],
      })
      const linkedReal = readUnitSpecificationLink({
        unit: {
          id: 'unit_new',
          physical_serial: 'PART-NEW-2026-X-SIDE-U1',
          component_type: 'sidepods',
          spec_level: 'V2',
        },
        specifications: [canonical],
      })
      const passed =
        canonical.originProjectId === undefined &&
        canonical.predecessorSpecificationId === undefined &&
        canonical.originHistory.length === 0 &&
        typeof canonical.technicalResult === 'object' &&
        link.specificationId === undefined &&
        linkedReal.specificationId === canonical.id
      record(
        'D2A-08',
        'Compatibilidade com registros legados: origem vazia, JSON em texto e histórico nulo mapeados sem inferência',
        passed,
        passed
          ? 'Sucesso: legados sem projeto de origem permanecem sem especificação; vínculo real resolvido apenas quando família+versão existem.'
          : 'Falha: inferência em registro legado.',
        { legacyId: canonical.id, linked: linkedReal.specificationId },
      )
    } catch (err: unknown) {
      record(
        'D2A-08',
        'Compatibilidade com registros legados',
        false,
        err instanceof Error ? err.message : String(err),
      )
    }

    // ---------- D2A-09: tradução de erros (nunca erro cru) ----------
    try {
      const messages = [
        translateSpecificationPersistenceError(makeHttpError(404, '404 not found')),
        translateSpecificationPersistenceError(makeHttpError(400, 'raw')),
        translateSpecificationPersistenceError(undefined),
      ]
      const passed =
        messages[0].includes('Especificação técnica não encontrada') &&
        messages[1].includes('Registro de especificação inválido') &&
        messages[2].includes('Falha ao acessar especificações técnicas')
      record(
        'D2A-09',
        'Diretriz pt-BR: todo erro da camada é traduzido com terminologia APEX (nunca erro cru do backend)',
        passed,
        passed
          ? 'Sucesso: 404/400/erro desconhecido viram mensagens pt-BR.'
          : 'Falha: erro cru exposto.',
        { messages },
      )
    } catch (err: unknown) {
      record('D2A-09', 'Tradução de erros', false, err instanceof Error ? err.message : String(err))
    }
  } finally {
    __setPbClientForTests(null)
  }

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'APEX 2.01 — Etapa D2-A: Persistência Canônica das Especificações Técnicas',
    version: VERSION,
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}

// Sinaliza uso explícito dos helpers de liberação (contrato D1 reutilizado).
void isSpecificationReleaseAllowed
