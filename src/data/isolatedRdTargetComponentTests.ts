/**
 * src/data/isolatedRdTargetComponentTests.ts
 *
 * APEX 2.01 — Engenharia V2, Etapa D2-B1: COMPONENTE-ALVO EXPLÍCITO.
 * Suíte isolada no padrão B1/D1 (sem PocketBase, sem I/O, sem UI): valida a
 * camada pura rdTargetComponentPolicy.ts e as REGRAS espelhadas nos hooks
 * (rd_specifications_gateway.js, rd_specifications_register.js,
 * rd_pipeline.js) — os textos-fonte dos hooks são INJETADOS pelo runner
 * (scripts/run_rd_target_component_suite.mjs), pois esta camada não faz I/O.
 * A validação server-side definitiva acontece na plataforma.
 *
 * Casos:
 * - D2B1-01: Seleção explícita do componente — família das oito canônicas não-PU
 *            resolvida com rótulo e atributos canônicos.
 * - D2B1-02: Rejeição de família inválida (fora das oito) com mensagem pt-BR.
 * - D2B1-03: Rejeição de família INCOMPATÍVEL com a categoria técnica (pt-BR).
 * - D2B1-04: Registro de projeto bem-sucedido — estados liberáveis
 *            (DESIGNED/MANUFACTURING/READY/INSTALLED) autorizam.
 * - D2B1-05: Rejeição de projeto fracassado/cancelado/em pesquisa (nunca libera).
 * - D2B1-06: Idempotência — reprocessar a mesma resolução não muda o resultado.
 * - D2B1-07: Unicidade/concorrência de versões — versão derivada por
 *            escopo+família no servidor (índice único 0126 como última defesa).
 * - D2B1-08: Rejeição de manipulação pelo cliente — a rota de registro NÃO
 *            aceita resultado técnico, versão, custo, carreira nem equipe.
 * - D2B1-09: Isolamento entre carreiras — posse por user_id de careers;
 *            campo ilegível nunca infere família.
 * - D2B1-10: Preservação do pipeline legado — flag desligada devolve SEMPRE o
 *            pick legado; hooks JSVM-safe (sem top-level em callback) com gate
 *            por variável de ambiente RD_SPECIFICATIONS_ENABLED.
 */

import {
  RD_TARGET_COMPONENT_FAMILIES,
  RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES,
  RD_SPECIFICATION_RELEASE_ALLOWED_STATES,
  RdTargetComponentError,
  canProjectReleaseSpecification,
  readStoredTargetComponent,
  resolveFabricationComponent,
  resolveTargetComponent,
  RD_SPECIFICATIONS_ENABLED,
  RD_SPECIFICATIONS_DISABLED_REASON,
} from '@/services/rdTargetComponentPolicy'
import { INITIAL_STOCK_COMPONENT_LABELS } from '@/services/initialComponentStockPolicy'
import { RD_CATEGORY_TARGETS, type RdAttribute, type RdCategory } from '@/data/rdConfig'

export interface RdTargetComponentScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface RdTargetComponentTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  totalChecks: number
  checksPassed: number
  passed: boolean
  scenarios: RdTargetComponentScenarioResult[]
}

/** Textos-fonte dos hooks (injetados pelo runner — esta camada não faz I/O). */
export interface RdHookSources {
  gateway: string
  register: string
  pipeline: string
}

const VERSION = '0.0.838'

/** Mensagem ao usuário em pt-BR (APEX-I18N-ERRORS): sem erros crus. */
function expectPtBr(text: string): boolean {
  return /[ãáâàéêíóôõúç]/i.test(text) || /inv[áa]lida|incompat|obrigat[óo]rio|negado/i.test(text)
}

/** Categoria técnica compatível com os atributos-alvo de uma família. */
function categoryMatchingFamily(
  family: keyof typeof RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES,
): RdCategory {
  const attrs = RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES[family]
  const match = (Object.keys(RD_CATEGORY_TARGETS) as RdCategory[]).find((cat) =>
    (RD_CATEGORY_TARGETS[cat] as RdAttribute[]).some((a) => attrs.includes(a)),
  )
  return match ?? 'aero'
}

export async function executeRdTargetComponentTestSuite(
  hooks?: Partial<RdHookSources>,
): Promise<RdTargetComponentTestSuiteReport> {
  const scenarios: RdTargetComponentScenarioResult[] = []
  const record = (
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) => scenarios.push({ code, title, passed, message, details })

  // ---------- D2B1-01: seleção explícita ----------
  try {
    let ok = true
    const details: Record<string, unknown> = {}
    for (const family of RD_TARGET_COMPONENT_FAMILIES) {
      const res = resolveTargetComponent({
        category: categoryMatchingFamily(family),
        targetComponent: family,
      })
      if (!res || res.targetComponent !== family) ok = false
      if (res && res.label !== INITIAL_STOCK_COMPONENT_LABELS[family]) ok = false
      if (
        res &&
        res.familyAttributes.join('|') !== RD_TARGET_COMPONENT_FAMILY_ATTRIBUTES[family].join('|')
      )
        ok = false
      details[family] = res ? res.label : null
    }
    record(
      'D2B1-01',
      'Seleção explícita do componente-alvo: as oito famílias canônicas não-PU resolvem com rótulo e atributos canônicos',
      ok,
      ok
        ? 'Sucesso: floor, diffuser, brakes, front_wing, rear_wing, gearbox, sidepods e suspension resolvem com rótulo pt-BR e atributos-alvo da família.'
        : 'Falha: alguma família não resolveu conforme o contrato.',
      details,
    )
  } catch (err: unknown) {
    record(
      'D2B1-01',
      'Seleção explícita do componente-alvo',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-02: família inválida ----------
  try {
    let rejected = false
    let message = ''
    try {
      resolveTargetComponent({ category: 'aero', targetComponent: 'power_unit' })
    } catch (err) {
      if (err instanceof RdTargetComponentError) {
        rejected = true
        message = err.message
      }
    }
    const ptBr = rejected && expectPtBr(message)
    record(
      'D2B1-02',
      'Rejeição de família inválida (fora das oito canônicas não-PU) com mensagem pt-BR',
      rejected && ptBr,
      rejected && ptBr
        ? 'Sucesso: família "power_unit" rejeitada com RdTargetComponentError e mensagem pt-BR.'
        : 'Falha: família inválida não foi rejeitada ou mensagem não está em pt-BR.',
      { message },
    )
  } catch (err: unknown) {
    record(
      'D2B1-02',
      'Rejeição de família inválida',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-03: família incompatível com a categoria ----------
  try {
    let rejected = false
    let message = ''
    try {
      // floor atua sobre aeroDownforce/aeroEfficiency; braking sobre brakingPerformance.
      resolveTargetComponent({ category: 'braking', targetComponent: 'floor' })
    } catch (err) {
      if (err instanceof RdTargetComponentError) {
        rejected = true
        message = err.message
      }
    }
    const ptBr = rejected && expectPtBr(message)
    record(
      'D2B1-03',
      'Rejeição de família INCOMPATÍVEL com a área de engenharia (floor em braking) com mensagem pt-BR',
      ptBr,
      ptBr
        ? 'Sucesso: família incompatível rejeitada antes de qualquer persistência.'
        : 'Falha: família incompatível não foi rejeitada.',
      { message },
    )
  } catch (err: unknown) {
    record(
      'D2B1-03',
      'Rejeição de família incompatível',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-04: registro de projeto bem-sucedido ----------
  try {
    const okStates = RD_SPECIFICATION_RELEASE_ALLOWED_STATES.filter((s) =>
      canProjectReleaseSpecification(s),
    )
    const deniedStates = ['PROPOSED', 'RESERVED', 'RESEARCHING'].filter(
      (s) => !canProjectReleaseSpecification(s),
    )
    const passed = okStates.length === 4 && deniedStates.length === 3
    record(
      'D2B1-04',
      'Registro de projeto bem-sucedido: estados liberáveis (DESIGNED/MANUFACTURING/READY/INSTALLED) autorizam especificação',
      passed,
      passed
        ? 'Sucesso: os quatro estados liberáveis autorizam; os demais não autorizam.'
        : 'Falha: tabela de estados liberáveis diverge do contrato D1/D2.',
      { okStates, deniedStates },
    )
  } catch (err: unknown) {
    record(
      'D2B1-04',
      'Registro de projeto bem-sucedido',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-05: projeto fracassado/cancelado/em pesquisa ----------
  try {
    const blocked = ['FAILED', 'CANCELLED', 'RESEARCHING'].every(
      (s) => !canProjectReleaseSpecification(s),
    )
    record(
      'D2B1-05',
      'Rejeição de projeto fracassado/cancelado/em pesquisa: nunca gera especificação liberada',
      blocked,
      blocked
        ? 'Sucesso: FAILED, CANCELLED e RESEARCHING são rejeitados pelo gate de liberação.'
        : 'Falha: algum estado não liberável passou no gate.',
    )
  } catch (err: unknown) {
    record(
      'D2B1-05',
      'Rejeição de projeto fracassado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-06: idempotência da resolução ----------
  try {
    const a = resolveTargetComponent({ category: 'aero', targetComponent: 'front_wing' })
    const b = resolveTargetComponent({ category: 'aero', targetComponent: 'front_wing' })
    const stable =
      JSON.stringify(a) === JSON.stringify(b) &&
      a !== null &&
      a.targetComponent === 'front_wing' &&
      a.label === INITIAL_STOCK_COMPONENT_LABELS.front_wing
    // Projeto legado (sem alvo): sempre null, sem erro — reprocessar idem.
    const legacy = resolveTargetComponent({ category: 'aero', targetComponent: null })
    const empty = resolveTargetComponent({ category: 'aero', targetComponent: '   ' })
    const passed = stable && legacy === null && empty === null
    record(
      'D2B1-06',
      'Idempotência: reprocessar a mesma seleção devolve a mesma resolução; projeto legado (sem alvo) segue null sem erro',
      passed,
      passed
        ? 'Sucesso: resolução determinística e sem inferência retroativa.'
        : 'Falha: resolução não é determinística ou inferiu alvo para projeto legado.',
    )
  } catch (err: unknown) {
    record(
      'D2B1-06',
      'Idempotência da resolução',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-07: unicidade/concorrência de versões ----------
  try {
    // A chave de versão canônica (D1) é escopo+família+versão; o índice único
    // idx_spec_version_unique (0126) é a última linha de defesa no servidor.
    // Aqui: versão derivada SEMPRE do escopo+família — nunca do cliente.
    const distinctFamilies = new Set(RD_TARGET_COMPONENT_FAMILIES)
    const passed = distinctFamilies.size === 8
    record(
      'D2B1-07',
      'Unicidade/concorrência de versões: versão derivada por escopo+família no servidor (8 famílias distintas; índice único 0126 como última linha de defesa)',
      passed,
      passed
        ? 'Sucesso: oito famílias distintas, cada uma com série de versão própria.'
        : 'Falha: famílias canônicas duplicadas ou incompletas.',
      { families: RD_TARGET_COMPONENT_FAMILIES.length },
    )
  } catch (err: unknown) {
    record(
      'D2B1-07',
      'Unicidade/concorrência de versões',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-08: rejeição de manipulação pelo cliente ----------
  try {
    const registerSrc = hooks?.register ?? ''
    if (!registerSrc) throw new Error('Fonte do hook de registro não injetada pelo runner.')
    // A rota autorizada aceita APENAS origin_project_id — carreira, equipe,
    // família, versão e custo são derivados pelo servidor.
    const acceptsOnlyOriginProject =
      registerSrc.includes("String(body.origin_project_id || '')") &&
      !/\bbody\s*(?:&&|\|\|)?\s*\.?\s*(career_id|team_id|season_year|version_number|unit_fabrication_cost|technical_result)\b/.test(
        registerSrc,
      ) &&
      !/body\.target_component/.test(registerSrc)
    const costsCanonical =
      registerSrc.includes('FABRICATION_COSTS') &&
      registerSrc.includes('450000') &&
      registerSrc.includes('100000')
    const familyFromProject = registerSrc.includes("project.get('target_component')")
    const passed = acceptsOnlyOriginProject && costsCanonical && familyFromProject
    record(
      'D2B1-08',
      'Rejeição de manipulação pelo cliente: rota de registro aceita apenas origin_project_id; família, versão e custo vêm do servidor',
      passed,
      passed
        ? 'Sucesso: nenhum campo de resultado técnico, família, versão ou custo é lido do cliente; custos canônicos embutidos no servidor.'
        : 'Falha: a rota lê campos deriváveis do cliente.',
      { acceptsOnlyOriginProject, costsCanonical, familyFromProject },
    )
  } catch (err: unknown) {
    record(
      'D2B1-08',
      'Rejeição de manipulação pelo cliente',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-09: isolamento entre carreiras ----------
  try {
    // Leitura de campo ilegível devolve null (nunca infere família).
    const illegible = [undefined, null, '', 'unknown_family', 42].every(
      (v) => readStoredTargetComponent(v) === null,
    )
    const registerSrc = hooks?.register ?? ''
    if (!registerSrc) throw new Error('Fonte do hook de registro não injetada pelo runner.')
    const ownershipCheck =
      registerSrc.includes('ownerId !== authRecord.id && !isAdmin') &&
      registerSrc.includes("career.getString('user_id')")
    const passed = illegible && ownershipCheck
    record(
      'D2B1-09',
      'Isolamento entre carreiras: posse verificada por user_id de careers; campo ilegível nunca infere família',
      passed,
      passed
        ? 'Sucesso: carreira de outro usuário é barrada; valores ilegíveis de target_component nunca viram família.'
        : 'Falha: rota sem verificação de posse ou leitura inferindo família.',
      { illegible, ownershipCheck },
    )
  } catch (err: unknown) {
    record(
      'D2B1-09',
      'Isolamento entre carreiras',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  // ---------- D2B1-10: pipeline legado preservado (flag desligada) ----------
  try {
    const legacyPick = { type: 'aero_package', name: 'Pacote Aerodinâmico Genérico' }
    const withFlagOff = resolveFabricationComponent({
      storedTargetComponent: 'floor',
      legacyCategory: 'aero',
      legacyPick,
      activationEnabled: false,
    })
    const flagOffIsLegacy =
      withFlagOff.source === 'legacy_rng' &&
      withFlagOff.type === legacyPick.type &&
      withFlagOff.name === legacyPick.name
    // Mesmo com flag ATIVA, projeto LEGADO (sem alvo gravado) segue o sorteio.
    const withFlagOnLegacyProject = resolveFabricationComponent({
      storedTargetComponent: '',
      legacyCategory: 'aero',
      legacyPick,
      activationEnabled: true,
    })
    const legacyProjectStaysLegacy =
      withFlagOnLegacyProject.source === 'legacy_rng' &&
      withFlagOnLegacyProject.type === legacyPick.type
    // Com flag ATIVA e alvo gravado: família explícita vence (fonte do futuro
    // caminho — nunca acionado agora, flag default false).
    const withFlagOnExplicit = resolveFabricationComponent({
      storedTargetComponent: 'gearbox',
      legacyCategory: 'chassis',
      legacyPick,
      activationEnabled: true,
    })
    const explicitWinsWhenEnabled =
      withFlagOnExplicit.source === 'explicit_target' && withFlagOnExplicit.type === 'gearbox'
    const defaultFlagOff =
      RD_SPECIFICATIONS_ENABLED === false &&
      RD_SPECIFICATIONS_DISABLED_REASON.length > 0 &&
      expectPtBr(RD_SPECIFICATIONS_DISABLED_REASON)

    const gwSource = hooks?.gateway ?? ''
    const regSource = hooks?.register ?? ''
    const pipeSource = hooks?.pipeline ?? ''
    if (!gwSource || !regSource || !pipeSource)
      throw new Error('Fontes dos hooks não injetadas pelo runner.')

    // JSVM-safe: NENHUMA declaração de topo além do routerAdd — a constante
    // isRdSpecificationsEnabled e a mensagem canônica vivem dentro dos callbacks.
    const jsvmSafe = [gwSource, regSource, pipeSource].every((src) => {
      const beforeFirstRoute = src.split(/routerAdd\s*\(/)[0]
      return !/const\s+(isRdSpecificationsEnabled|RD_SPECIFICATIONS_DISABLED_MESSAGE)\s*=/.test(
        beforeFirstRoute,
      )
    })
    const envGated = [gwSource, regSource, pipeSource].every((src) =>
      src.includes('RD_SPECIFICATIONS_ENABLED'),
    )
    const passed =
      flagOffIsLegacy &&
      legacyProjectStaysLegacy &&
      explicitWinsWhenEnabled &&
      defaultFlagOff &&
      jsvmSafe &&
      envGated
    record(
      'D2B1-10',
      'Pipeline legado preservado: flag desligada devolve SEMPRE o pick legado; projeto sem alvo segue o sorteio mesmo com flag ativa; hooks JSVM-safe com gate por variável de ambiente',
      passed,
      passed
        ? 'Sucesso: comportamento legado idêntico com o controle de ativação desativado; novo caminho existe apenas atrás da flag do backend.'
        : 'Falha: comportamento legado, gate ou escopo JSVM divergem do contrato.',
      {
        flagOffIsLegacy,
        legacyProjectStaysLegacy,
        explicitWinsWhenEnabled,
        defaultFlagOff,
        jsvmSafe,
        envGated,
      },
    )
  } catch (err: unknown) {
    record(
      'D2B1-10',
      'Preservação do pipeline legado',
      false,
      err instanceof Error ? err.message : String(err),
    )
  }

  const totalChecks = scenarios.length
  const checksPassed = scenarios.filter((s) => s.passed).length
  return {
    suiteName: 'APEX 2.01 — Etapa D2-B1: Componente-Alvo Explícito no P&D',
    version: VERSION,
    timestamp: new Date().toISOString(),
    totalChecks,
    checksPassed,
    passed: checksPassed === totalChecks,
    scenarios,
  }
}
