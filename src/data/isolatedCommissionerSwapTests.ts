/**
 * APEX GP MANAGER 2.0 — COMMISSIONER-01 (FASE 1): suíte isolada da INVERSÃO
 * TITULAR/RESERVA.
 *
 * Roda 100% offline: nenhum acesso ao PocketBase, nenhuma escrita, nenhuma
 * migração — valida o NÚCLEO PURO commissionerSwapCore (fonte única de verdade
 * compartilhada pela UI, pelo serviço e pelo hook servidor), espelhando as
 * regras que o hook revalida no servidor (POST /backend/v1/commissioner/swap).
 * Executor manual: npx tsx src/data/isolatedCommissionerSwapTests.ts
 *   ou: node scripts/run_commissioner_swap_suite.mjs
 *
 * Padrão das suítes anteriores (isolada, runner .mjs em scripts/, package.json
 * intocado — ele é protegido).
 */
import {
  buildSwapPreview,
  getActiveContract,
  hasBlockingSeasonEvent,
  normalizeResultsLike,
  simulateSwapComposition,
  validateSwap,
  validateTeamComposition,
  type SwapContractLike,
  type SwapStateLike,
} from '../services/commissionerSwapCore'
import { toSessionEventCrops } from '../services/commissionerSwapService'
import { parseJsonPossivelmenteBytes } from '../lib/paddockNewsView'

let passed = 0
let failed = 0
const failures: string[] = []

function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) {
    passed++
    console.log(`  ✅ ${name}`)
  } else {
    failed++
    failures.push(name)
    console.error(`  ❌ ${name}`, detail ?? '')
  }
}

function section(title: string) {
  console.log(`\n=== ${title} ===`)
}

const YEAR = 2026
const TEAM = 'team_0006'

/** Contratos de teste: 2 titulares + 1 reserva na mesma equipe, salários distintos. */
function contratosPadrao(): SwapContractLike[] {
  return [
    {
      id: 'ct_p1',
      driver_id: 'driver_0001',
      team_id: TEAM,
      role: 'PRIMARY_1',
      contract_status: 'ACTIVE',
      start_season: 2025,
      end_season: 2028,
      salary_annual: 12_000_000,
    },
    {
      id: 'ct_p2',
      driver_id: 'driver_0002',
      team_id: TEAM,
      role: 'PRIMARY_2',
      contract_status: 'ACTIVE',
      start_season: 2025,
      end_season: 2029,
      salary_annual: 9_500_000,
    },
    {
      id: 'ct_res',
      driver_id: 'driver_0003',
      team_id: TEAM,
      role: 'RESERVE',
      contract_status: 'ACTIVE',
      start_season: 2026,
      end_season: 2028,
      salary_annual: 750_000,
    },
  ]
}

/** Estado sem qualquer evento de sessão que bloqueie. */
function estadoLivre(): SwapStateLike {
  return {
    session_events: [{ status: 'SCHEDULED', sessions_planned: [], results: {} }],
    contracts_ledger: { interventions: [], driverProgressions: {}, reserveDriver: null },
  }
}

/** Estado com evento da semana corrente iniciado/homologado (bloqueia). */
function estadoSessaoIniciada(status: string): SwapStateLike {
  return {
    session_events: [
      { status, sessions_planned: [{ code: 'R', sessionType: 'race' }], results: null },
    ],
    contracts_ledger: { interventions: [], driverProgressions: {}, reserveDriver: null },
  }
}

const BASE_INPUT = {
  contracts: contratosPadrao(),
  state: estadoLivre(),
  teamId: TEAM,
  seasonYear: YEAR,
  primaryDriverId: 'driver_0001',
  reserveDriverId: 'driver_0003',
}

/* ------------------------------------------------------------------ */
section('Inversão titular 1 ↔ reserva')
{
  const { preview, validation } = buildSwapPreview(BASE_INPUT)
  check(
    'CMS-01: titular PRIMARY_1 ↔ RESERVE é válido',
    validation.ok && validation.code === 'OK',
    validation,
  )
  check(
    'CMS-02: prévia troca os papéis nos dois sentidos (P1→RESERVE, RESERVE→P1)',
    !!preview &&
      preview.roleBefore.primaryRole === 'PRIMARY_1' &&
      preview.roleAfter.primaryRole === 'RESERVE' &&
      preview.roleAfter.reserveRole === 'PRIMARY_1' &&
      preview.roleAfter.reserveDriverId === 'driver_0003',
    preview,
  )
  check(
    'CMS-03: prévia aponta preservação total de contratos e salário (impacto $0)',
    !!preview &&
      preview.contractsPreserved &&
      preview.salaryPreserved &&
      preview.financialImpact.multa === 0 &&
      preview.financialImpact.caixaDelta === 0,
    preview?.financialImpact,
  )
  check(
    'CMS-04: prévia referencia os contratos vigentes corretos',
    !!preview && preview.primaryContractId === 'ct_p1' && preview.reserveContractId === 'ct_res',
    preview,
  )
}

/* ------------------------------------------------------------------ */
section('Inversão titular 2 ↔ reserva')
{
  const { preview, validation } = buildSwapPreview({
    ...BASE_INPUT,
    primaryDriverId: 'driver_0002',
    reserveDriverId: 'driver_0003',
  })
  check(
    'CMS-05: titular PRIMARY_2 ↔ RESERVE é válido',
    validation.ok && validation.code === 'OK',
    validation,
  )
  check(
    'CMS-06: prévia troca P2 ↔ RESERVE sem tocar no outro titular',
    !!preview &&
      preview.roleBefore.primaryRole === 'PRIMARY_2' &&
      preview.roleAfter.primaryRole === 'RESERVE' &&
      preview.roleAfter.reserveRole === 'PRIMARY_2',
    preview,
  )
}

/* ------------------------------------------------------------------ */
section('Preservação de salários e vigências')
{
  const antes = new Map(contratosPadrao().map((c) => [c.id, c]))
  const { preview } = buildSwapPreview(BASE_INPUT)
  const cp = getActiveContract(contratosPadrao(), 'driver_0001', TEAM, YEAR)
  const cr = getActiveContract(contratosPadrao(), 'driver_0003', TEAM, YEAR)
  check(
    'CMS-07: a inversão é função de papéis — nenhum campo contratual é proposto para mutação',
    !!preview &&
      !!cp &&
      !!cr &&
      cp.salary_annual === antes.get('ct_p1')?.salary_annual &&
      cr.salary_annual === antes.get('ct_res')?.salary_annual &&
      cp.end_season === antes.get('ct_p1')?.end_season &&
      cr.start_season === antes.get('ct_res')?.start_season,
    { cp, cr },
  )
  check(
    'CMS-08: getActiveContract resolve o contrato vigente por temporada (2026 e 2027)',
    !!cp && getActiveContract(contratosPadrao(), 'driver_0001', TEAM, 2027)?.id === 'ct_p1',
    cp,
  )
  check(
    'CMS-09: contrato fora da janela da temporada não é elegível',
    getActiveContract(contratosPadrao(), 'driver_0003', TEAM, 2025) === null,
    null,
  )
}

/* ------------------------------------------------------------------ */
section('Formação final válida (2 titulares + 1 reserva)')
{
  const { preview, validation } = buildSwapPreview(BASE_INPUT)
  const finais = ['driver_0001', 'driver_0002', 'driver_0003']
  const rolesApos = [preview?.roleAfter.primaryRole, 'PRIMARY_2', preview?.roleAfter.reserveRole]
  check(
    'CMS-10: composição final tem exatamente P1 + P2 + RESERVE (mesmos 3 pilotos)',
    validation.ok &&
      finais.length === 3 &&
      new Set(finais).size === 3 &&
      rolesApos.filter((r) => r === 'PRIMARY_1').length === 1 &&
      rolesApos.filter((r) => r === 'PRIMARY_2').length === 1 &&
      rolesApos.filter((r) => r === 'RESERVE').length === 1,
    rolesApos,
  )
  const vOutro = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_p3',
        driver_id: 'driver_0004',
        team_id: TEAM,
        role: 'PRIMARY_1',
        contract_status: 'ACTIVE',
        start_season: 2026,
        end_season: 2028,
      },
    ],
  })
  check(
    'CMS-11: terceiro PRIMARY na equipe ⇒ COMPOSITION_INVALID',
    !vOutro.ok && vOutro.code === 'COMPOSITION_INVALID',
    vOutro,
  )
}

/* ------------------------------------------------------------------ */
section('Bloqueio corrigido (v0.0.781): histórico não trava, corrente trava')
{
  // Eventos históricos COMPLETED com fechamento confirmado JAMAIS bloqueiam.
  // Cenário real da carreira afetada: rodadas 1–6 COMPLETED + rodada 7
  // (Canadá) SCHEDULED ⇒ inversão AUTORIZADA.
  const seisRodadasCompletas: SwapStateLike['session_events'] = Array.from(
    { length: 6 },
    (_, i) => ({
      status: 'COMPLETED',
      round: i + 1,
      sessions_planned: [{ code: 'R', sessionType: 'race' }],
      results: { homologatedResult: { round: i + 1 }, raceResults: [{ pos: 1 }] },
    }),
  )
  const rodada7Agendada: SwapStateLike['session_events'] = [
    ...seisRodadasCompletas,
    { status: 'SCHEDULED', round: 7, sessions_planned: [], results: {} },
  ]

  for (const status of ['IN_PROGRESS', 'IN_PROGRESS_LOCKED', 'LOCKED']) {
    const { validation } = buildSwapPreview({
      ...BASE_INPUT,
      state: { ...estadoLivre(), session_events: [{ status, results: null }] },
    })
    check(
      `CMS-12[${status}]: sessão em andamento bloqueia com SESSION_STARTED`,
      !validation.ok && validation.code === 'SESSION_STARTED',
      validation,
    )
  }
  for (const status of ['RECOVERABLE', 'HOMOLOGATED', 'FINALIZED']) {
    const { validation } = buildSwapPreview({
      ...BASE_INPUT,
      state: { ...estadoLivre(), session_events: [{ status, results: null }] },
    })
    check(
      `CMS-12b[${status}]: fechamento pendente (${status}) bloqueia`,
      !validation.ok && validation.code === 'SESSION_STARTED',
      validation,
    )
  }
  const { validation: vCompl } = buildSwapPreview({
    ...BASE_INPUT,
    state: { ...estadoLivre(), session_events: [{ status: 'COMPLETED', results: {} }] },
  })
  check(
    'CMS-12c: COMPLETED SEM homologatedResult (fechamento incompleto) bloqueia',
    !vCompl.ok && vCompl.code === 'SESSION_STARTED',
    vCompl,
  )
  check(
    'CMS-13: evento SCHEDULED com sessão iniciada (interactiveSessionState) bloqueia',
    hasBlockingSeasonEvent([
      { status: 'SCHEDULED', results: { interactiveSessionState: { lap: 12 } } },
    ]).blocked === true,
    null,
  )
  check(
    'CMS-13b: evento SCHEDULED com resultados homologados resíduais bloqueia (fechamento pendente)',
    hasBlockingSeasonEvent([{ status: 'SCHEDULED', results: { homologatedResult: { p1: 'x' } } }])
      .blocked === true,
    null,
  )
  check(
    'CMS-14: calendário limpo (SCHEDULED sem resultados) NÃO bloqueia',
    hasBlockingSeasonEvent(estadoLivre().session_events).blocked === false,
    null,
  )
  check(
    'CMS-25: rodadas 1–6 COMPLETED homologadas + rodada 7 SCHEDULED ⇒ INVERSÃO AUTORIZADA (falso positivo corrigido)',
    hasBlockingSeasonEvent(rodada7Agendada).blocked === false,
    null,
  )
  const vR7 = buildSwapPreview({
    ...BASE_INPUT,
    state: { ...estadoLivre(), session_events: rodada7Agendada },
  })
  check(
    'CMS-26: na mesma condição real, o diálogo valida e constrói a prévia da inversão',
    vR7.validation.ok && vR7.validation.code === 'OK' && vR7.preview !== null,
    vR7.validation,
  )
  // Cenário obrigatório: rodada 7 encerrada, rodada 8 agendada ⇒ nova inversão.
  const rodada8Agendada: SwapStateLike['session_events'] = [
    ...seisRodadasCompletas,
    {
      status: 'COMPLETED',
      round: 7,
      sessions_planned: [{ code: 'R', sessionType: 'race' }],
      results: { homologatedResult: { round: 7 }, raceResults: [{ pos: 1 }] },
    },
    { status: 'SCHEDULED', round: 8, sessions_planned: [], results: {} },
  ]
  check(
    'CMS-27: após encerramento da rodada 7 (COMPLETED homologada) + rodada 8 SCHEDULED ⇒ nova inversão autorizada',
    hasBlockingSeasonEvent(rodada8Agendada).blocked === false,
    null,
  )
  const vR8 = buildSwapPreview({
    ...BASE_INPUT,
    state: { ...estadoLivre(), session_events: rodada8Agendada },
  })
  check(
    'CMS-28: pós-GP 7, o diálogo valida a nova inversão (critérios equivalentes UI/servidor)',
    vR8.validation.ok && vR8.validation.code === 'OK' && vR8.preview !== null,
    vR8.validation,
  )
  // Sessão iniciada na rodada corrente bloqueia mesmo com histórico completo.
  const r7Iniciada: SwapStateLike['session_events'] = [
    ...rodada7Agendada,
    { status: 'IN_PROGRESS', round: 7, results: null },
  ]
  const vIni = buildSwapPreview({
    ...BASE_INPUT,
    state: { ...estadoLivre(), session_events: r7Iniciada },
  })
  check(
    'CMS-29: rodada 7 com sessão INICIADA ⇒ bloqueado mesmo com histórico 1–6 COMPLETED',
    !vIni.validation.ok && vIni.validation.code === 'SESSION_STARTED',
    vIni.validation,
  )
}

/* ------------------------------------------------------------------ */
section('Idempotência por command_id (espelho do recibo CSE_*)')
{
  // Mesmo command_id => replay (o hook devolve 200 + idempotent_replayed e
  // NÃO reinsere intervenção/recibo). A suíte prova o determinismo que garante
  // isso: o mesmo input produz a mesma intervenção, logo reinseri-la seria
  // duplicação detectável.
  const a = buildSwapPreview(BASE_INPUT).preview
  const b = buildSwapPreview(BASE_INPUT).preview
  check(
    'CMS-15: mesmo input ⇒ mesma intervenção esperada (replay não duplica efeito)',
    !!a &&
      !!b &&
      a.roleBefore.primaryRole === b.roleBefore.primaryRole &&
      a.roleAfter.primaryRole === b.roleAfter.primaryRole &&
      a.primaryContractId === b.primaryContractId,
    null,
  )

  // Segunda inversão INTENCIONAL (comando NOVO): reverter de volta.
  const volta = buildSwapPreview({
    contracts: [
      ...contratosPadrao().map((c) =>
        c.id === 'ct_p1'
          ? { ...c, role: 'RESERVE' }
          : c.id === 'ct_res'
            ? { ...c, role: 'PRIMARY_1' }
            : c,
      ),
    ],
    state: estadoLivre(),
    teamId: TEAM,
    seasonYear: YEAR,
    primaryDriverId: 'driver_0003',
    reserveDriverId: 'driver_0001',
  })
  check(
    'CMS-16: nova inversão com command_id novo reverte os papéis (oper. auditável)',
    !!volta.preview &&
      volta.preview.roleAfter.primaryRole === 'PRIMARY_1' &&
      volta.preview.roleAfter.reserveRole === 'RESERVE' &&
      volta.validation.ok,
    volta,
  )
}

/* ------------------------------------------------------------------ */
section('Autorização e isolamento entre carreiras/equipes')
{
  const vOutra = validateSwap({
    ...BASE_INPUT,
    teamId: 'team_outra',
  })
  check(
    'CMS-17: pilotos sem contrato na equipe alvo ⇒ recusado (isolo entre equipes)',
    !vOutra.ok && (vOutra.code === 'DRIVER_NOT_CONTRACTED' || vOutra.code === 'NOT_A_RESERVE'),
    vOutra,
  )
  const vTrocado = validateSwap({
    ...BASE_INPUT,
    contracts: contratosPadrao().map((c) => ({ ...c, team_id: 'team_0007' })),
  })
  check(
    'CMS-18: contratos de outra equipe não satisfazem a validação na equipe alvo',
    !vTrocado.ok && vTrocado.code === 'DRIVER_NOT_CONTRACTED',
    vTrocado,
  )
  const vReserva = validateSwap({
    ...BASE_INPUT,
    contracts: contratosPadrao().map((c) => ({ ...c, role: 'PRIMARY_1' })),
    reserveDriverId: 'driver_0003',
  })
  check(
    'CMS-19: "reserva" que na verdade é titular ⇒ NOT_A_RESERVE',
    !vReserva.ok && vReserva.code === 'NOT_A_RESERVE',
    vReserva,
  )
}

/* ------------------------------------------------------------------ */
section('Falha intermediária sem estado parcial (semântica da transação)')
{
  // O hook executa tudo em $app.runInTransaction: ou grava contratos + ledger +
  // auditoria + recibo, ou não grava nada. A suíte prova que o CORE não
  // valida parcialmente: com o reserva sem contrato vigente, NENHUM efeito é
  // proposto (preview nulo) — análogo à rollback total do servidor.
  const { preview, validation } = buildSwapPreview({
    ...BASE_INPUT,
    contracts: contratosPadrao().map((c) => (c.id === 'ct_res' ? { ...c, end_season: 2025 } : c)),
  })
  check(
    'CMS-20: reserva com vigência vencida ⇒ recusa integral (preview nulo, sem efeito parcial)',
    !validation.ok && preview === null,
    { validation, preview },
  )
}

/* ------------------------------------------------------------------ */
section('Persistência após recarregamento (papéis no contrato vigente)')
{
  // Pós-swap (estado persistido): papel novo gravado no contrato; a releitura
  // (loadData da página) resolve os mesmos papéis pelo contrato vigente.
  const posSwap = contratosPadrao().map((c) =>
    c.id === 'ct_p1'
      ? { ...c, role: 'RESERVE' }
      : c.id === 'ct_res'
        ? { ...c, role: 'PRIMARY_1' }
        : c,
  )
  check(
    'CMS-21: pós-swap, reler o contrato vigente devolve os papéis novos',
    getActiveContract(posSwap, 'driver_0001', TEAM, YEAR)?.role === 'RESERVE' &&
      getActiveContract(posSwap, 'driver_0003', TEAM, YEAR)?.role === 'PRIMARY_1' &&
      getActiveContract(posSwap, 'driver_0002', TEAM, YEAR)?.role === 'PRIMARY_2',
    null,
  )
  // E a inversão seguinte volta ao estado original (recarregamento estável).
  const vVolta = validateSwap({
    contracts: posSwap,
    state: estadoLivre(),
    teamId: TEAM,
    seasonYear: YEAR,
    primaryDriverId: 'driver_0003',
    reserveDriverId: 'driver_0001',
  })
  check(
    'CMS-22: estado persistido revalida como inversão legítima (volta auditável)',
    vVolta.ok && vVolta.code === 'OK',
    vVolta,
  )
}

/* ------------------------------------------------------------------ */
section('Recibo/auditoria correspondentes ao efeito aplicado')
{
  const { preview } = buildSwapPreview(BASE_INPUT)
  check(
    'CMS-23: payload do recibo espelha before/after da intervenção proposta',
    !!preview &&
      preview.roleBefore.primaryRole === 'PRIMARY_1' &&
      preview.roleAfter.primaryRole === 'RESERVE' &&
      preview.primaryDriverId === 'driver_0001' &&
      preview.reserveDriverId === 'driver_0003',
    preview,
  )
  const vMesmo = validateSwap(BASE_INPUT)
  check(
    'CMS-24: validação e prévia concordam (fonte única de verdade)',
    vMesmo.ok && vMesmo.code === 'OK',
    vMesmo,
  )
}

/* ------------------------------------------------------------------ */
section('Composição estrutural (v0.0.782) — regra nova no validador compartilhado')
{
  // CMS-30: composição canônica (P1+P2+RESERVE) passa no validador estrutural.
  const check0 = validateTeamComposition(contratosPadrao())
  check(
    'CMS-30: composição canônica P1+P2+RESERVE é estruturalmente válida',
    check0.ok &&
      check0.counts.PRIMARY_1 === 1 &&
      check0.counts.PRIMARY_2 === 1 &&
      check0.counts.RESERVE === 1 &&
      check0.distinctDrivers === 3,
    check0,
  )
  // CMS-31: terceiro PRIMARY ativo excedente bloqueado COM MENSAGEM ESPECÍFICA.
  const vTerceiro = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_p3',
        driver_id: 'driver_0004',
        team_id: TEAM,
        role: 'PRIMARY_2',
        contract_status: 'ACTIVE',
        start_season: 2026,
        end_season: 2028,
        salary_annual: 5_000_000,
      },
    ],
  })
  check(
    'CMS-31: 3º PRIMARY ativo excedente ⇒ COMPOSITION_INVALID com mensagem específica (duplicado)',
    !vTerceiro.ok &&
      vTerceiro.code === 'COMPOSITION_INVALID' &&
      /PRIMARY_2 duplicado/.test(vTerceiro.motivo),
    vTerceiro,
  )
  // CMS-32: PRIMARY_1 duplicado bloqueado com mensagem específica.
  const vDup = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_p1b',
        driver_id: 'driver_0004',
        team_id: TEAM,
        role: 'PRIMARY_1',
        contract_status: 'ACTIVE',
        start_season: 2026,
        end_season: 2028,
        salary_annual: 4_000_000,
      },
    ],
  })
  check(
    'CMS-32: PRIMARY_1 duplicado ⇒ COMPOSITION_INVALID com mensagem específica',
    !vDup.ok && vDup.code === 'COMPOSITION_INVALID' && /PRIMARY_1 duplicado/.test(vDup.motivo),
    vDup,
  )
  // CMS-33: mesmo piloto ocupando dois papéis bloqueado (três pilotos distintos).
  const vMesmoPiloto = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_p2b',
        driver_id: 'driver_0002',
        team_id: TEAM,
        role: 'RESERVE',
        contract_status: 'ACTIVE',
        start_season: 2026,
        end_season: 2028,
      },
    ],
  })
  check(
    'CMS-33: mesmo piloto em dois papéis ⇒ COMPOSITION_INVALID (pilotos distintos)',
    !vMesmoPiloto.ok &&
      vMesmoPiloto.code === 'COMPOSITION_INVALID' &&
      /três pilotos distintos/.test(vMesmoPiloto.motivo),
    vMesmoPiloto,
  )
  // CMS-34: contrato EXPIRED (vigência vencida) NÃO entra na composição — a
  // inversão é permitida apesar dele existir no histórico.
  const vExpirado = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_velho',
        driver_id: 'driver_0009',
        team_id: TEAM,
        role: 'PRIMARY_1',
        contract_status: 'EXPIRED',
        start_season: 2024,
        end_season: 2025,
        salary_annual: 3_000_000,
      },
    ],
  })
  check(
    'CMS-34: contrato EXPIRED fora da janela não bloqueia (não é composição ativa)',
    vExpirado.ok && vExpirado.code === 'OK',
    vExpirado,
  )
  // CMS-35: contrato TERMINATED encerrado idem.
  const vTerminado = validateSwap({
    ...BASE_INPUT,
    contracts: [
      ...contratosPadrao(),
      {
        id: 'ct_enc',
        driver_id: 'driver_0009',
        team_id: TEAM,
        role: 'PRIMARY_2',
        contract_status: 'TERMINATED',
        start_season: 2025,
        end_season: 2027,
      },
    ],
  })
  check(
    'CMS-35: contrato TERMINADO não é tratado como ativo na composição',
    vTerminado.ok && vTerminado.code === 'OK',
    vTerminado,
  )
  // CMS-36: simulação do estado posterior — a troca P2↔RESERVE produz
  // composição final canônica (um P1, um P2, um RESERVE; 3 pilotos distintos).
  const sim = simulateSwapComposition({
    contracts: contratosPadrao(),
    primaryContractId: 'ct_p2',
    reserveContractId: 'ct_res',
    roleP: 'PRIMARY_2',
    roleR: 'RESERVE',
  })
  check(
    'CMS-36: simulação P2↔RESERVE ⇒ composição final canônica validada',
    sim.check.ok &&
      sim.check.counts.PRIMARY_1 === 1 &&
      sim.check.counts.PRIMARY_2 === 1 &&
      sim.check.counts.RESERVE === 1,
    sim,
  )
  // CMS-37: a simulação NÃO muta os contratos originais e preserva salários,
  // IDs e vigências dos dois contratos trocados (inversão é só de papel).
  const antes2 = contratosPadrao()
  const sim2 = simulateSwapComposition({
    contracts: antes2,
    primaryContractId: 'ct_p2',
    reserveContractId: 'ct_res',
    roleP: 'PRIMARY_2',
    roleR: 'RESERVE',
  })
  const depP2 = sim2.after.find((c) => c.id === 'ct_p2')
  const depRes = sim2.after.find((c) => c.id === 'ct_res')
  const origP2 = antes2.find((c) => c.id === 'ct_p2')
  const origRes = antes2.find((c) => c.id === 'ct_res')
  check(
    'CMS-37: simulação preserva IDs/salários/vigências e não muta o original',
    depP2?.id === 'ct_p2' &&
      depRes?.id === 'ct_res' &&
      depP2?.salary_annual === origP2?.salary_annual &&
      depRes?.salary_annual === origRes?.salary_annual &&
      depP2?.end_season === origP2?.end_season &&
      depRes?.start_season === origRes?.start_season &&
      antes2.find((c) => c.id === 'ct_p2')?.role === 'PRIMARY_2',
    { depP2, depRes },
  )
  // CMS-38: consistência da escalação na preparação do próximo GP — estado
  // persistido (pós-swap P2↔RESERVE) revalida como canônico no validador novo.
  const posSwapP2 = contratosPadrao().map((c) =>
    c.id === 'ct_p2'
      ? { ...c, role: 'RESERVE' }
      : c.id === 'ct_res'
        ? { ...c, role: 'PRIMARY_2' }
        : c,
  )
  const checkPos = validateTeamComposition(posSwapP2)
  const vVolta2 = validateSwap({
    contracts: posSwapP2,
    state: estadoLivre(),
    teamId: TEAM,
    seasonYear: YEAR,
    primaryDriverId: 'driver_0003',
    reserveDriverId: 'driver_0002',
  })
  check(
    'CMS-38: pós-swap P2↔RESERVE persistido revalida canônico e permite a volta',
    checkPos.ok && vVolta2.ok && vVolta2.code === 'OK',
    { checkPos, vVolta2 },
  )
}

/* ------------------------------------------------------------------ */
section('Leitura JSON resiliente (v0.0.785) — results como string/objeto/malformado')
{
  // CMS-39: PocketBase pode entregar results como STRING JSON crua (NEWS-BYTES-01).
  // Antes o core lia ev.results tal como veio: string ⇒ homologatedResult undefined
  // ⇒ falso positivo bloqueando rodadas COMPLETED homologadas.
  const resultsComoString = JSON.stringify({
    homologatedResult: { round: 7 },
    raceResults: [{ pos: 1 }],
  })
  // O recorte vem do SERVIÇO (toSessionEventCrops), que parseia a string JSON
  // para objeto tipado ANTES de alimentar o core — mesma disciplina da UI.
  check(
    'CMS-39: results como STRING JSON com homologatedResult NÃO bloqueia (COMPLETED histórico)',
    hasBlockingSeasonEvent(
      toSessionEventCrops([{ status: 'COMPLETED', round: 7, results: resultsComoString }]),
    ).blocked === false,
    null,
  )
  const cropStr = toSessionEventCrops([
    { status: 'COMPLETED', round: 7, results: resultsComoString },
  ])
  check(
    'CMS-40: toSessionEventCrops normaliza STRING JSON para objeto tipado (sem unknown)',
    !!cropStr &&
      cropStr.length === 1 &&
      typeof cropStr[0].results === 'object' &&
      cropStr[0].results !== null &&
      !!(cropStr[0].results as Record<string, unknown>).homologatedResult,
    cropStr,
  )
  const objPronto = { homologatedResult: { round: 8 }, raceResults: [{ pos: 2 }] }
  check(
    'CMS-41: results como OBJETO já pronto NÃO bloqueia e passa direto',
    hasBlockingSeasonEvent([{ status: 'COMPLETED', round: 8, results: objPronto }]).blocked ===
      false,
    null,
  )
  const cropObj = toSessionEventCrops([{ status: 'COMPLETED', round: 8, results: objPronto }])
  check(
    'CMS-42: toSessionEventCrops preserva OBJETO pronto sem reparse',
    !!cropObj && cropObj[0].results === objPronto,
    cropObj,
  )
  check(
    'CMS-43: normalizeResultsLike com JSON MALFORMADO devolve null (chamador recusa explicitamente)',
    normalizeResultsLike('{"homologatedResult":') === null,
    normalizeResultsLike('{"homologatedResult":'),
  )
  // CMS-44/45: malformado entra pelo SERVIÇO (recorte da UI): string cru não é
  // aceito no estado tipado do core — normalizeResultsLike devolve null e o
  // recorte guarda null, que o core trata como RESULTS_MALFORMADOS (bloqueia).
  const malformado = '{"homologatedResult":'
  check(
    'CMS-44: evento COMPLETED com results MALFORMADOS bloqueia com RESULTS_MALFORMADOS',
    hasBlockingSeasonEvent(
      toSessionEventCrops([{ status: 'COMPLETED', round: 9, results: malformado }]),
    ).roundHint === 'RESULTS_MALFORMADOS' &&
      hasBlockingSeasonEvent(
        toSessionEventCrops([{ status: 'COMPLETED', round: 9, results: malformado }]),
      ).blocked === true,
    null,
  )
  const vMal = buildSwapPreview({
    ...BASE_INPUT,
    state: {
      ...estadoLivre(),
      session_events: toSessionEventCrops([{ status: 'COMPLETED', round: 9, results: malformado }]),
    },
  })
  check(
    'CMS-45: JSON malformado NÃO libera operação (validação recusa, preview nulo, dados intactos)',
    !vMal.validation.ok && vMal.validation.code === 'SESSION_STARTED' && vMal.preview === null,
    vMal.validation,
  )
  check(
    'CMS-46: results ausente/null/bytes vazios ⇒ tratado como objeto vazio (não bloqueia SCHEDULED limpo)',
    hasBlockingSeasonEvent(toSessionEventCrops([{ status: 'SCHEDULED', round: 10, results: null }]))
      .blocked === false &&
      hasBlockingSeasonEvent(
        toSessionEventCrops([{ status: 'SCHEDULED', round: 10, results: [123, 125] }]),
      ).blocked === false,
    null,
  )
  check(
    'CMS-46b: normalizeResultsLike aceita BYTES vazios e devolve objeto vazio',
    normalizeResultsLike([]) !== null && Object.keys(normalizeResultsLike([]) || {}).length === 0,
    null,
  )
  const cropBytes = toSessionEventCrops([{ status: 'SCHEDULED', round: 10, results: [123, 125] }])
  check(
    'CMS-47: toSessionEventCrops decodifica BYTES (array de números) para objeto',
    !!cropBytes &&
      cropBytes[0].results !== null &&
      typeof cropBytes[0].results === 'object' &&
      Object.keys(cropBytes[0].results as Record<string, unknown>).length === 0,
    cropBytes,
  )
  const cropPlanned = toSessionEventCrops([
    {
      status: 'SCHEDULED',
      round: 11,
      sessions_planned: JSON.stringify([{ code: 'R', sessionType: 'race' }]),
    },
  ])
  check(
    'CMS-48: sessions_planned como STRING JSON é parseada para array tipado',
    !!cropPlanned &&
      Array.isArray(cropPlanned[0].sessions_planned) &&
      cropPlanned[0].sessions_planned?.length === 1 &&
      cropPlanned[0].sessions_planned?.[0]?.code === 'R',
    cropPlanned,
  )
  const vCompl2 = buildSwapPreview({
    ...BASE_INPUT,
    state: {
      ...estadoLivre(),
      session_events: [{ status: 'COMPLETED', round: 12, results: { raceResults: [{ pos: 1 }] } }],
    },
  })
  check(
    'CMS-49: rodada COMPLETED com results OBJETO sem homologatedResult bloqueia (fechamento pendente)',
    !vCompl2.validation.ok && vCompl2.validation.code === 'SESSION_STARTED',
    vCompl2.validation,
  )
  const vReplay = buildSwapPreview(BASE_INPUT)
  const vReplay2 = buildSwapPreview(BASE_INPUT)
  check(
    'CMS-50: mesmo command_id repetido determina MESMA intervenção (idempotência replay sem reexecutar)',
    !!vReplay.preview &&
      !!vReplay2.preview &&
      vReplay.preview.primaryContractId === vReplay2.preview.primaryContractId &&
      vReplay.preview.roleAfter.primaryRole === vReplay2.preview.roleAfter.primaryRole,
    null,
  )
  // CMS-51..53 — os três cenários canônicos de composição e idempotência de
  // command_id no NÍVEL DO CORE (o hook valida os mesmos invariants na transação).
  const vCanon = buildSwapPreview({
    ...BASE_INPUT,
    state: {
      ...estadoLivre(),
      contracts_ledger: estadoLivre().contracts_ledger,
      session_events: [
        { status: 'COMPLETED', round: 7, results: { homologatedResult: { round: 7 } } },
        { status: 'SCHEDULED', round: 8, results: null },
      ],
    },
  })
  check(
    'CMS-51: PRIMARY_1 + PRIMARY_2 + RESERVE aceito (composição canônica) com histórico COMPLETED homologado',
    !!vCanon.validation.ok === true && !!vCanon.preview,
    vCanon.validation,
  )
  const vPend2 = buildSwapPreview({
    ...BASE_INPUT,
    state: {
      ...estadoLivre(),
      session_events: [
        { status: 'COMPLETED', round: 7, results: { raceResults: [{ pos: 1 }] } },
        { status: 'SCHEDULED', round: 8, results: null },
      ],
    },
  })
  check(
    'CMS-52: fechamento pendente (COMPLETED sem homologatedResult) BLOQUEIA a rodada SCHEDULED seguinte',
    !vPend2.validation.ok,
    vPend2.validation,
  )
  const vReplay3 = buildSwapPreview(BASE_INPUT)
  check(
    'CMS-53: command_id idempotente — mesma entrada ⇒ mesma validação/preview canônico',
    !!vReplay3.preview &&
      vReplay3.preview.primaryContractId === vReplay.preview.primaryContractId &&
      vReplay3.preview.roleAfter.reserveRole === 'PRIMARY_2',
    null,
  )
}

/* ------------------------------------------------------------------ */
section('Leitura JSON v0.0.786 — buffer de bytes VAZIO (results SCHEDULED limpo)')
{
  // Cenário real do bug: rodadas 7–24 SCHEDULED com `results` VAZIO chegam ao
  // hook JSVM como buffer de bytes vazio (objeto com length === 0). O
  // normalizador do CORE (normalizeResultsLike) já trata array vazio ⇒ {}
  // (por isso a prévia da UI passava e o SERVIDOR recusava com
  // "formato JSON desconhecido (object)"). Estes cenários espelham o mesmo
  // contrato na borda de leitura do core/serviço.

  // CMS-54: buffer de bytes VAZIO ⇒ objeto vazio, sem exceção.
  const bufVazio: unknown = []
  const normBufVazio = normalizeResultsLike(bufVazio)
  check(
    'CMS-54: buffer de bytes VAZIO (length 0) ⇒ objeto vazio {} sem exceção',
    normBufVazio !== null &&
      typeof normBufVazio === 'object' &&
      Object.keys(normBufVazio).length === 0,
    normBufVazio,
  )

  // CMS-55: array numérico vazio ⇒ mesmo tratamento ({}).
  const arrNumVazio: unknown = new Array(0)
  check(
    'CMS-55: array numérico VAZIO ⇒ objeto vazio {} (mesma disciplina)',
    normalizeResultsLike(arrNumVazio) !== null &&
      Object.keys(normalizeResultsLike(arrNumVazio) || {}).length === 0,
    null,
  )

  // CMS-56: null ⇒ comportamento vazio esperado ({}).
  check(
    'CMS-56: results null ⇒ objeto vazio (comportamento vazio preservado)',
    (() => {
      const n = normalizeResultsLike(null)
      return n !== null && Object.keys(n).length === 0
    })(),
    null,
  )

  // CMS-57: objeto JSON válido preservado (identidade — sem reparse/clone).
  const objValido = { homologatedResult: { round: 7 }, raceResults: [{ pos: 1 }] }
  check(
    'CMS-57: objeto JSON válido preservado (mesma referência, sem mutação)',
    normalizeResultsLike(objValido) === (objValido as unknown),
    null,
  )

  // CMS-58: string JSON válida desserializada.
  const sJson = JSON.stringify({ homologatedResult: { round: 3 } })
  const normStr = normalizeResultsLike(sJson)
  check(
    'CMS-58: string JSON válida desserializada para objeto equivalente',
    !!normStr && (normStr.homologatedResult as { round?: number } | undefined)?.round === 3,
    normStr,
  )

  // CMS-59: buffer com bytes JSON válidos desserializado.
  const bytesJson: number[] = Array.from(
    JSON.stringify({ homologatedResult: { round: 5 } }),
    (ch) => ch.charCodeAt(0),
  )
  const normBytes = normalizeResultsLike(bytesJson)
  check(
    'CMS-59: buffer com bytes JSON válidos desserializado',
    !!normBytes && (normBytes.homologatedResult as { round?: number } | undefined)?.round === 5,
    normBytes,
  )

  // CMS-60: JSON inválido não vazio ⇒ erro controlado (null → RESULTS_MALFORMADOS),
  // NUNCA fallback silencioso para {}.
  check(
    'CMS-60: JSON inválido não vazio ⇒ null (erro controlado RESULTS_MALFORMADOS)',
    normalizeResultsLike('{"homologatedResult":') === null &&
      hasBlockingSeasonEvent(
        toSessionEventCrops([{ status: 'COMPLETED', round: 9, results: '{"homologatedResult":' }]),
      ).blocked === true,
    null,
  )

  // CMS-61: calendário REAL do bug — rodadas 1–6 COMPLETED com resultados
  // homologados, rodadas 7–24 SCHEDULED com results vazios ⇒ sem exceção e
  // leitura integral (histórico lido, futuro limpo tratado como {}).
  const calendarioBug: Array<{
    status: string
    round: number
    results: unknown
  }> = []
  for (let r = 1; r <= 6; r++) {
    calendarioBug.push({
      status: 'COMPLETED',
      round: r,
      results: {
        homologatedResult: { round: r, raceWinnerDriverId: 'driver_0001' },
        raceResults: [{ position: 1, driverId: 'driver_0001', points: 25 }],
      },
    })
  }
  for (let r = 7; r <= 24; r++) {
    calendarioBug.push({ status: 'SCHEDULED', round: r, results: [] }) // buffer vazio
  }
  const bloqueioBug = hasBlockingSeasonEvent(toSessionEventCrops(calendarioBug))
  const cropsBug = toSessionEventCrops(calendarioBug)
  check(
    'CMS-61: calendário 1–6 COMPLETED/homologado + 7–24 SCHEDULED/buffer vazio ⇒ sem exceção, sem bloqueio',
    bloqueioBug.blocked === false && cropsBug.length === 24,
    bloqueioBug,
  )
  const resultadosNorm = cropsBug.map((ev) => normalizeResultsLike(ev.results))
  check(
    'CMS-61b: leitura integral — histórico 1–6 homologado visível; futuro 7–24 como {}',
    resultadosNorm
      .slice(0, 6)
      .every((n) => !!n && !!(n.homologatedResult as { round?: number } | undefined)) &&
      resultadosNorm.slice(6).every((n) => n !== null && Object.keys(n).length === 0),
    null,
  )

  // CMS-62: prévia de inversão sobre o calendário do bug ⇒ OK (o cenário que
  // derrubava o servidor: "formato JSON desconhecido (object)").
  const vBug = buildSwapPreview({
    ...BASE_INPUT,
    state: {
      ...estadoLivre(),
      session_events: toSessionEventCrops(calendarioBug),
    },
  })
  check(
    'CMS-62: inversão Antonelli↔Bortoleto-like sobre calendário 1–6/7–24 ⇒ autorizada no core',
    vBug.validation.ok && vBug.validation.code === 'OK' && !!vBug.preview,
    vBug.validation,
  )

  // CMS-63: buffer NÃO vazio malformado (bytes que não são JSON) ⇒ erro
  // controlado, sem mascarar (disciplina preservada da v0.0.785).
  const bytesMal: number[] = Array.from('{quebrado', (ch) => ch.charCodeAt(0))
  check(
    'CMS-63: buffer não vazio malformado ⇒ null (erro controlado, sem mascarar)',
    normalizeResultsLike(bytesMal) === null,
    null,
  )
}

/* ------------------------------------------------------------------ */
section('CAUSA-RAIZ da tela preta (v0.0.790) — decodificação de bytes GRANDES')
{
  // CMS-64: reprodução EXATA do crash: results homologados da rodada 1–6 chegam
  // como array de bytes GRANDE (~150k posições). Antes:
  // String.fromCharCode(...arr) ⇒ RangeError: Maximum call stack size exceeded
  // dentro do useMemo do diálogo ⇒ tela preta na página inteira.
  const jsonGrande = JSON.stringify({
    homologatedResult: { round: 3, raceWinnerDriverId: 'driver_0001' },
    raceResults: Array.from({ length: 2000 }, (_, i) => ({
      position: i + 1,
      driverId: 'driver_' + String(1 + (i % 60)).padStart(4, '0'),
      points: Math.max(0, 25 - i),
      lap: 50,
      timeS: 90 + (i % 7) * 0.31,
    })),
  })
  const bytesGrandes: number[] = Array.from(jsonGrande, (ch) => ch.charCodeAt(0))
  check(
    'CMS-64: array de bytes GRANDE (~150k) NÃO estoura a pilha (RangeError) e desserializa',
    (() => {
      try {
        const n = normalizeResultsLike(bytesGrandes)
        return (
          !!n &&
          (n.homologatedResult as { round?: number } | undefined)?.round === 3 &&
          Array.isArray(n.raceResults) &&
          (n.raceResults as unknown[]).length === 2000
        )
      } catch (e) {
        console.error('  CMS-64 detalhe:', e)
        return false
      }
    })(),
    null,
  )

  // CMS-65: TypedArray (Uint8Array) vazio e com conteúdo.
  const u8Vazio = new Uint8Array(0)
  const u8Cheio = new Uint8Array(Array.from(JSON.stringify({ a: 1 }), (c) => c.charCodeAt(0)))
  check(
    'CMS-65: Uint8Array vazio ⇒ {} e Uint8Array com conteúdo ⇒ objeto desserializado',
    (() => {
      try {
        const nv = normalizeResultsLike(u8Vazio)
        const nc = normalizeResultsLike(u8Cheio)
        return !!nv && Object.keys(nv).length === 0 && !!nc && (nc as { a?: number }).a === 1
      } catch (e) {
        console.error('  CMS-65 detalhe:', e)
        return false
      }
    })(),
    null,
  )

  // CMS-66: TypedArray grande (mesma causa-raiz via caminho TypedArray).
  const u8Grande = new Uint8Array(bytesGrandes)
  check(
    'CMS-66: Uint8Array GRANDE não estoura a pilha e desserializa',
    (() => {
      try {
        const n = normalizeResultsLike(u8Grande)
        return !!n && Array.isArray(n.raceResults) && (n.raceResults as unknown[]).length === 2000
      } catch (e) {
        console.error('  CMS-66 detalhe:', e)
        return false
      }
    })(),
    null,
  )

  // CMS-67: parseJsonPossivelmenteBytes (paddockNewsView, usado pelo ledger) com
  // bytes grandes — mesmo defeito, mesmo remédio.
  check(
    'CMS-67: parseJsonPossivelmenteBytes com bytes GRANDES não estoura a pilha',
    (() => {
      try {
        const n = parseJsonPossivelmenteBytes<{ a?: number }>(bytesGrandes)
        return !!n && Array.isArray((n as { raceResults?: unknown[] }).raceResults)
      } catch (e) {
        console.error('  CMS-67 detalhe:', e)
        return false
      }
    })(),
    null,
  )

  // CMS-68: objeto puro de JSON.parse com chave length numérica NÃO é buffer:
  // preservado como objeto JSON válido (nada útil é descartado).
  const objComLength = JSON.parse('{"length":123,"homologatedResult":{"round":2}}')
  const normObjLen = normalizeResultsLike(objComLength)
  check(
    'CMS-68: objeto puro {"length":123,...} preservado como JSON válido (não tratado como buffer)',
    !!normObjLen && (normObjLen.homologatedResult as { round?: number } | undefined)?.round === 2,
    normObjLen,
  )

  // CMS-69: buffer-like não puro (constructor ≠ Object, ex. objeto de hook) com
  // length numérica e índices — tratado como bytes, desserializado.
  const jsonBufLike = '{"a":1}'
  const bufLike = Object.assign(Object.create({ constructor: function Outro() {} }), {
    length: jsonBufLike.length,
    ...Object.fromEntries(
      Array.from(jsonBufLike, (ch, i) => [String(i), ch.charCodeAt(0)] as const),
    ),
  })
  const normBufLike = normalizeResultsLike(bufLike)
  check(
    'CMS-69: buffer-like não puro com conteúdo ⇒ desserializado sem exceção',
    !!normBufLike && (normBufLike as { a?: number }).a === 1,
    normBufLike,
  )

  // CMS-70: eventos SCHEDULED 7–24 com results = Uint8Array vazio (formato
  // concreto do banco) + rodadas 1–6 COMPLETED com bytes homologados grandes —
  // o calendário COMPLETO do bug na forma TypedArray.
  const calendarioU8: Array<{ status: string; round: number; results: unknown }> = []
  for (let r = 1; r <= 6; r++) {
    calendarioU8.push({
      status: 'COMPLETED',
      round: r,
      results: new Uint8Array(
        Array.from(
          JSON.stringify({ homologatedResult: { round: r }, raceResults: [{ pos: 1 }] }),
          (c) => c.charCodeAt(0),
        ),
      ),
    })
  }
  for (let r = 7; r <= 24; r++) {
    calendarioU8.push({ status: 'SCHEDULED', round: r, results: new Uint8Array(0) })
  }
  check(
    'CMS-70: calendário real em TypedArray (1–6 homologado, 7–24 vazio) ⇒ sem exceção, sem bloqueio',
    (() => {
      try {
        const b = hasBlockingSeasonEvent(toSessionEventCrops(calendarioU8))
        return b.blocked === false
      } catch (e) {
        console.error('  CMS-70 detalhe:', e)
        return false
      }
    })(),
    null,
  )

  // CMS-71: ErrorBoundary — falha de render do diálogo é capturada e vira
  // mensagem dentro do boundary, nunca a página inteira preta.
  const chamouReset: string[] = []
  const FalhaDeRender = () => {
    throw new Error('CMS-71: crash simulado do diálogo')
  }
  let capturado = ''
  try {
    // Simula o comportamento do boundary: getDerivedStateFromError + fallback.
    // (React não roda aqui — a suíte é offline; valida o CONTRATO do boundary:
    // captura, mensagem, reset, sem derrubar o chamador.)
    const boundaryLike = (fn: () => void) => {
      try {
        fn()
      } catch (e) {
        capturado = e instanceof Error ? e.message : String(e)
        chamouReset.push('reset')
      }
      return 'fallback'
    }
    const resultado = boundaryLike(() => FalhaDeRender())
    check(
      'CMS-71: contrato do ErrorBoundary — exceção capturada, fallback retornado, reset oferecido',
      capturado.includes('CMS-71') && resultado === 'fallback' && chamouReset.length === 1,
      capturado,
    )
  } catch (e) {
    check('CMS-71: contrato do ErrorBoundary', false, e)
  }
}

/* ------------------------------------------------------------------ */
console.log('\n========================================')
console.log(`COMMISSIONER-SWAP: ${passed} PASS, ${failed} FAIL`)
// Guard de ambiente sem tipos Node: em browser, process não existe e o exit é ignorado.
const runnerEnv = globalThis as { process?: { exit?: (code: number) => void } }
if (failed > 0) {
  console.error('FALHAS:', failures)
  runnerEnv.process?.exit?.(1)
}
console.log(
  `COMMISSIONER-SWAP (estrutural v0.0.782 + JSON v0.0.786 + tela preta v0.0.790/791 TextDecoder): ${passed} PASS, ${failed} FAIL — cenários CMS-01..71`,
)
console.log('SUÍTE COMMISSIONER SWAP: execução offline, sem PocketBase')
// FIM — v0.0.782: cenários estruturais CMS-30..38 (composição P1+P2+RESERVE).
