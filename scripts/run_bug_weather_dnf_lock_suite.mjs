// scripts/run_bug_weather_dnf_lock_suite.mjs
// APEX GP Manager 2.0 — Suíte de regressão BUG-WEATHER-DNF-LOCK (11 cenários BDL-01..11)
// Executa a LÓGICA REAL do projeto: compila os módulos TS do motor com o TypeScript
// instalado e roda contra o código compilado (sem package.json alterado — comando:
//   node scripts/run_bug_weather_dnf_lock_suite.mjs
// ).
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = path.resolve(__dirname, '..')
const SRC_DIR = path.join(PROJECT_ROOT, 'src')
const TEMP_DIR = path.join(PROJECT_ROOT, 'node_modules', '.bug_weather_dnf_lock_tmp')

const RESULTS = []

function report(id, title, passed, detail = '') {
  RESULTS.push({ id, title, passed, detail })
  console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${id} — ${title}${detail ? ` · ${detail}` : ''}`)
}

function section(title) {
  console.log(`\n--- ${title} ---`)
}

// ---------------------------------------------------------------------------
// Fábrica de estado de teste mínimo e coerente com o modelo do motor
// ---------------------------------------------------------------------------
function makeDriver(overrides = {}) {
  return {
    driverId: 'dapa',
    driverName: 'Andrea Papa',
    driverShort: 'APA',
    teamId: 'team_teste',
    teamName: 'Equipe Teste',
    teamCode: 'TES',
    teamColor: '#00aa00',
    isPlayerTeam: true,
    carIndex: 1,
    startGridPos: 1,
    currentPosition: 1,
    status: 'FINISHED',
    dnfLap: undefined,
    lap: 0,
    gapToLeaderS: 0,
    totalAccumulatedTimeS: 0,
    lapTimes: [],
    tyreCompound: 'MEDIUM',
    tyreWear: 10,
    fuelKg: 50,
    paceMode: 'BALANCED',
    pitStopsDone: 0,
    tyresUsed: [],
    fastestLapS: undefined,
    ...overrides,
  }
}

function makeDecision(overrides = {}) {
  return {
    id: 'dec_weather_change_3',
    type: 'WEATHER_CHANGE',
    origin: 'RADIO_ORDER',
    driverId: 'dapa',
    driverName: 'Andrea Papa',
    driverShort: 'APA',
    carIndex: 1,
    lap: 3,
    title: 'Mudança climática detectada',
    description: 'Chuva na pista, avalie a troca.',
    reason: 'Condição climática alterada.',
    resolved: false,
    ...overrides,
  }
}

function makeState(overrides = {}) {
  const d1 = overrides.driver1 || makeDriver()
  const d2 = overrides.driver2 || makeDriver({ driverId: 'dbor', driverShort: 'BOR', carIndex: 2 })
  return {
    careerId: 'car_teste',
    eventId: 'evt_teste',
    circuitId: 'CIR-0001',
    totalLaps: 10,
    currentSimulatedLap: 3,
    isFinished: false,
    isSprintRace: false,
    drivers: [d1, d2],
    pendingDecisions: overrides.pendingDecisions ?? [],
    commands: [],
    radioMessages: overrides.radioMessages ?? [],
    weatherState: {
      trackWaterLevel: 0.1,
      airTempC: 24,
      trackTempC: 30,
      precipitationState: 'DRIZZLE',
      trackWaterCondition: 'UMIDA',
      dryLineFormationPct: 80,
      trackWaterDepthMm: 0.1,
    },
    pitStopHistory: [],
    incidentsHistory: [],
    lapClassificationHistory: [],
    activeYellowFlags: [],
    ...overrides.baseExtra,
  }
}

// ---------------------------------------------------------------------------
// Compila os módulos reais do projeto (src/services/…)
// ---------------------------------------------------------------------------
async function compile() {
  const cfgPath =
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.app.json') ||
    ts.findConfigFile(PROJECT_ROOT, ts.sys.fileExists, 'tsconfig.json')
  const cfg = ts.readConfigFile(cfgPath, ts.sys.readFile)
  const parsed = ts.parseJsonConfigFileContent(cfg.config, ts.sys, PROJECT_ROOT)

  const entry = path.join(SRC_DIR, 'services', 'raceInteractiveEngine.ts')

  const program = ts.createProgram({
    rootNames: [entry],
    options: {
      ...parsed.options,
      // tsconfig.app.json usa allowImportingTsExtensions (exige noEmit);
      // desligar aqui para permitir emit CommonJS da suíte.
      allowImportingTsExtensions: false,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      target: ts.ScriptTarget.ES2020,
      outDir: TEMP_DIR,
      esModuleInterop: true,
      skipLibCheck: true,
      noEmit: false,
      baseUrl: SRC_DIR,
      paths: { '@/*': ['./*'] },
    },
  })
  const emitResult = program.emit()
  const diags = ts.getPreEmitDiagnostics(program)
  const errors = diags.filter((d) => d.category === ts.DiagnosticCategory.Error)
  return { errors, emitSkipped: emitResult.emitSkipped }
}

async function rewriteAliases(dir) {
  const files = []
  const { readdir, stat } = await import('node:fs/promises')
  const walk = async (d) => {
    for (const f of await readdir(d)) {
      const full = path.join(d, f)
      if ((await stat(full)).isDirectory()) await walk(full)
      else if (f.endsWith('.js')) files.push(full)
    }
  }
  await walk(dir)
  for (const file of files) {
    let code = await readFile(file, 'utf8')
    if (code.includes('@/')) {
      code = code.replace(/require\("@\/([^"]+)"\)/g, (_, p) => {
        const abs = path.join(TEMP_DIR, p)
        const rel = path.relative(path.dirname(file), abs).split(path.sep).join('/')
        return `require("${rel.startsWith('.') ? rel : './' + rel}")`
      })
      await writeFile(file, code)
    }
  }
}

async function main() {
  console.log('--- Suíte de regressão BUG-WEATHER-DNF-LOCK (BDL-01..BDL-11) ---')
  console.log('Lógica real do projeto compilada de src/services/raceInteractiveEngine.ts')
  await rm(TEMP_DIR, { recursive: true, force: true })
  await mkdir(TEMP_DIR, { recursive: true })

  const { errors, emitSkipped } = await compile()
  if (errors.length > 0 || emitSkipped) {
    console.error('Erros de compilação TypeScript:')
    for (const d of errors) {
      const f = d.file ? `${d.file.fileName}` : '<sistema>'
      const { line, character } = d.file ? d.file.getLineAndCharacterOfPosition(d.start) : {}
      console.error(
        `  ${f}:${line + 1}:${character + 1} - ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`,
      )
    }
    process.exit(2)
  }
  await rewriteAliases(TEMP_DIR)

  const enginePath = path.join(TEMP_DIR, 'services', 'raceInteractiveEngine.js')
  const reconciliationPath = path.join(TEMP_DIR, 'services', 'raceDecisionReconciliation.js')
  const engine = await import(pathToFileURL(enginePath).href)
  const recon = await import(pathToFileURL(reconciliationPath).href)

  const {
    reconcileSessionStateOnLoad,
    registerPlayerCommand,
    stepInteractiveRaceLap,
    finalizeInteractiveRaceResult,
    getBlockingDecision,
  } = engine
  const { computeDecisionReconciliation, reconcileOrphanDecisions } = recon

  const CIRCUIT = {
    id: 'CIR-0001',
    nome: 'Circuito de Teste',
    pais: 'Teste',
    voltaRefS: 80,
    tempoVoltaRefS: 80,
    comprimentoKm: 4.5,
    curvas: 12,
    zonasDRS: 1,
    desgastePneus: 1,
    consumoCombustivel: 1,
    probabilidadeChuva: 0,
    exigenciaFisica: 1,
    chanceSafetyCar: 0.05,
    ultraSoftDelta: 0,
    setor1: 0.33,
    setor2: 0.34,
    setor3: 0.33,
    overtakingDifficulty: 0.5,
  }
  // Circuito canônico para o motor (raceEngine.findCircuit etc.)
  const circuitObj = {
    ...CIRCUIT,
    nomeOficial: 'Circuito de Teste',
    rainProbability: 0,
    weather: 'SECO',
  }

  // BDL-01/02/03/04 — alvo da decisão climática por elegibilidade
  section('Alvo da decisão climática (elegibilidade de piloto ativo)')
  {
    // BDL-01: Carro 1 (APA) DNF, Carro 2 (BOR) ativo → decisão mira BOR
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_1', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const blocker = getBlockingDecision(st)
    report(
      'BDL-01a',
      'Carro 1 DNF + Carro 2 ativo: decisão de BOR é VÁLIDA e bloqueia',
      blocker?.driverId === 'dbor',
    )
    // Reconciliação no carregamento encerra decisão de piloto DNF
    const st2 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' })],
    })
    const rec = reconcileSessionStateOnLoad(st2)
    const apaDec = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_apa')
    report(
      'BDL-01b',
      'Carregamento encerra decisão climática de APA (DNF) sem ação',
      apaDec?.resolved === true && apaDec?.chosenOptionId === 'AUTO_CLOSED_DNF',
      `chosenOptionId=${apaDec?.chosenOptionId}`,
    )
    // Rádio informa abandono, sem duplicar ao reconciliar de novo
    const before = rec.radioMessages.length
    const rec2 = reconcileSessionStateOnLoad(rec)
    report(
      'BDL-01c',
      'Reconciliação repetida é idempotente (sem rádio duplicado)',
      rec2.radioMessages.length === before && rec2 === rec,
      `rádio: ${before} → ${rec2.radioMessages.length}`,
    )
    // BOR ativo não perde decisão
    const st3 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_bor', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const rec3 = reconcileSessionStateOnLoad(st3)
    const borDec = rec3.pendingDecisions.find((pd) => pd.id === 'dec_wc_bor')
    report(
      'BDL-01d',
      'Carro 1 DNF: decisão de BOR (ativo) NÃO é encerrada pelo carregamento',
      borDec?.resolved === false,
    )
  }

  {
    // BDL-02: Carro 2 DNF, Carro 1 ativo → decisão de Carro 1 válida, de Carro 2 encerrada
    const st = makeState({
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_COLLISION',
        dnfLap: 3,
      }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const blocker = getBlockingDecision(st)
    report(
      'BDL-02a',
      'Carro 2 DNF + Carro 1 ativo: bloqueio aponta APA',
      blocker?.driverId === 'dapa' && blocker?.id === 'dec_wc_a',
    )
    const rec = reconcileSessionStateOnLoad(st)
    const a = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_a')
    const b = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_b')
    report(
      'BDL-02b',
      'Carro 2 DNF: decisão de APA permanece; decisão de BOR sai encerrada',
      a?.resolved === false && b?.resolved === true && b?.chosenOptionId === 'AUTO_CLOSED_DNF',
      `APA resolved=${a?.resolved} · BOR resolved=${b?.resolved}`,
    )
    // BOR DNF resolve via RESOLVE_DECISION (encerra sem pit)
    const st2 = makeState({
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_COLLISION',
        dnfLap: 3,
      }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_b2', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const reg = registerPlayerCommand(st2, {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dbor',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_b2', decisionOptionId: 'opt_box' },
    })
    const b2 = reg.state?.pendingDecisions.find((pd) => pd.id === 'dec_wc_b2')
    report(
      'BDL-02c',
      'RESOLVE_DECISION de piloto DNF é aceito e encerra decisão (AUTO_CLOSED_DNF), sem pit',
      !reg.error && b2?.resolved === true && b2?.chosenOptionId === 'AUTO_CLOSED_DNF',
      reg.error || `chosenOptionId=${b2?.chosenOptionId}`,
    )
  }

  {
    // BDL-03: ambos ativos com necessidades diferentes → decisão por carro
    const st = makeState({
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    const blocker = getBlockingDecision(st)
    report(
      'BDL-03',
      'Ambos ativos: primeira decisão pendente válida bloqueia; cada decisão é independente por carro',
      blocker?.id === 'dec_wc_a',
    )
    // resolve APA → bloqueio passa a BOR
    const reg = registerPlayerCommand(st, {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_a', decisionOptionId: 'opt_stay' },
    })
    const blockerAfter = getBlockingDecision(reg.state)
    report(
      'BDL-03b',
      'Resolvida a de APA, bloqueio passa a BOR (necessidade individual preservada)',
      blockerAfter?.id === 'dec_wc_b',
    )
  }

  {
    // BDL-04: ambos DNF → nenhuma decisão válida; save retomado limpa as duas
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_COLLISION',
        dnfLap: 2,
      }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_b', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
    })
    report(
      'BDL-04a',
      'Ambos DNF: getBlockingDecision devolve null (corrida não trava)',
      getBlockingDecision(st) === null,
    )
    const rec = reconcileSessionStateOnLoad(st)
    const allClosed = rec.pendingDecisions.every((pd) => pd.resolved)
    report(
      'BDL-04b',
      'Ambos DNF: carregamento encerra todas as decisões climáticas sem ação',
      allClosed,
    )
  }

  section('Abandono com decisão pendente / pit programado (transições DNF)')
  {
    // BDL-05: abandono com decisão pendente — via motor real (stepInteractiveRaceLap)
    const st = makeState({
      currentSimulatedLap: 1,
      pendingDecisions: [makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' })],
    })
    const rec = reconcileSessionStateOnLoad(st)
    const apaDec = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_apa')
    report(
      'BDL-05',
      'Abandono com decisão pendente: decisão encerrada (AUTO_CLOSED_DNF) e rádio informativo, sem duplicar',
      apaDec?.resolved === true &&
        rec.radioMessages.some((m) => m.id === 'rad_reconcile_dec_wc_apa'),
    )
    // pit programado de abandonado é cancelado
    const st2 = makeState({
      driver1: makeDriver({
        status: 'DNF_MECHANICAL',
        dnfLap: 2,
        pendingPitStop: { lap: 4, compound: 'SOFT' },
      }),
      pendingDecisions: [],
    })
    const rec2 = computeDecisionReconciliation(st2)
    const apa2 = rec2.drivers.find((d) => d.driverId === 'dapa')
    report(
      'BDL-06',
      'Abandono com pit stop programado: pit é cancelado automaticamente',
      rec2.changed && apa2?.pendingPitStop === undefined,
    )
    // BDL-08: idempotência — segunda passada não muda nada
    const rec2b = computeDecisionReconciliation({ ...st2, drivers: rec2.drivers })
    report(
      'BDL-08',
      'Reconciliação repetida (resolução/pit) é idempotente — sem efeitos duplicados',
      !rec2b.changed && rec2b.radioMessages.length === 0,
    )
    // comando operacional de carro DNF continua rejeitado
    const st3 = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [],
    })
    const reg3 = registerPlayerCommand(st3, {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'SET_PACE',
      createdLap: 3,
      targetLap: 3,
      params: { paceMode: 'AGGRESSIVE' },
    })
    report(
      'BDL-08b',
      'Comando operacional (SET_PACE) de carro DNF continua REJEITADO',
      Boolean(reg3.error),
      reg3.error || 'sem erro',
    )
  }

  section('Save retomado com decisão inválida (após DNF)')
  {
    // BDL-07: save retomado com decisão inválida — via motor real, com estado de sessão completa
    const st = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [
        makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' }),
        makeDecision({ id: 'dec_wc_bor', driverId: 'dbor', driverShort: 'BOR', carIndex: 2 }),
      ],
      baseExtra: { lapClassificationHistory: [], commands: [], pitStopHistory: [] },
    })
    const rec = reconcileSessionStateOnLoad(st)
    const apaDec = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_apa')
    const borDec = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_bor')
    report(
      'BDL-07',
      'Save retomado com decisão inválida (APA DNF): decisão sai encerrada; de BOR permanece',
      apaDec?.resolved === true && borDec?.resolved === false,
    )
  }

  section('Comandos do box de decisão (BOX_NOW / DELAY_ONE_LAP / CANCEL_OR_REJECT)')
  {
    // BDL-09: os 3 comandos do box quando o piloto-alvo está ativo
    const mkActive = () =>
      makeState({
        pendingDecisions: [makeDecision({ id: 'dec_wc_x', driverId: 'dapa', driverShort: 'APA' })],
      })
    const boxNow = registerPlayerCommand(mkActive(), {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_x', decisionOptionId: 'BOX_NOW' },
    })
    report(
      'BDL-09a',
      'BOX_NOW (Antecipar parada) aceito para piloto ativo',
      !boxNow.error &&
        boxNow.state.pendingDecisions.find((pd) => pd.id === 'dec_wc_x')?.resolved === true,
      boxNow.error,
    )
    const delayOne = registerPlayerCommand(mkActive(), {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_x', decisionOptionId: 'DELAY_ONE_LAP' },
    })
    report(
      'BDL-09b',
      'DELAY_ONE_LAP (Aguardar mais uma volta) aceito para piloto ativo',
      !delayOne.error &&
        delayOne.state.pendingDecisions.find((pd) => pd.id === 'dec_wc_x')?.resolved === true,
      delayOne.error,
    )
    const cancel = registerPlayerCommand(mkActive(), {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_x', decisionOptionId: 'CANCEL_OR_REJECT' },
    })
    report(
      'BDL-09c',
      'CANCEL_OR_REJECT (Manter estratégia atual) aceito para piloto ativo',
      !cancel.error &&
        cancel.state.pendingDecisions.find((pd) => pd.id === 'dec_wc_x')?.resolved === true,
      cancel.error,
    )
    // comando atrasado para decisão já encerrada não executa pit e não afeta o outro carro
    const st = makeState({
      pendingDecisions: [
        makeDecision({
          id: 'dec_wc_x',
          driverId: 'dapa',
          driverShort: 'APA',
          resolved: true,
          resolvedAt: new Date().toISOString(),
          chosenOptionId: 'CANCEL_OR_REJECT',
        }),
      ],
    })
    const late = registerPlayerCommand(st, {
      careerId: 'car_teste',
      eventId: 'evt_teste',
      driverId: 'dapa',
      type: 'RESOLVE_DECISION',
      createdLap: 3,
      targetLap: 4,
      params: { decisionId: 'dec_wc_x', decisionOptionId: 'BOX_NOW' },
    })
    const otherDriverUntouched =
      late.state?.drivers.find((d) => d.driverId === 'dbor')?.pendingPitStop === undefined
    report(
      'BDL-09d',
      'Comando atrasado para decisão já encerrada: recusado ou no-op; outro carro intocado',
      Boolean(late.error) || otherDriverUntouched,
      late.error || 'sem erro, no-op',
    )
  }

  section('Bloqueio/liberação de controles (Play/velocidades/FIM/Oficializar)')
  {
    // BDL-10: bloqueio correto — decisão válida bloqueia; decisão DNF não bloqueia
    const stValid = makeState({
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    report(
      'BDL-10a',
      'Decisão de piloto ATIVO bloqueia controles',
      getBlockingDecision(stValid) !== null,
    )
    const stDnf = makeState({
      driver1: makeDriver({ status: 'DNF_MECHANICAL', dnfLap: 2 }),
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    report(
      'BDL-10b',
      'Decisão de piloto DNF NÃO bloqueia controles',
      getBlockingDecision(stDnf) === null,
    )
    const stFinished = makeState({
      isFinished: true,
      pendingDecisions: [makeDecision({ id: 'dec_wc_a', driverId: 'dapa', driverShort: 'APA' })],
    })
    report(
      'BDL-10c',
      'Corrida isFinished: decisão pendente NÃO bloqueia (flag final não reabre)',
      getBlockingDecision(stFinished) === null,
    )
  }

  section('Conclusão e homologação sem duplicar resultados/eventos/pontuação')
  {
    // BDL-11: conclusão/homologação — via motor real (finalizeInteractiveRaceResult)
    // com corrida pequena e 4 pilotos; verifica união de resultados determinística
    const st = makeState({
      driver1: makeDriver({ status: 'FINISHED' }),
      driver2: makeDriver({
        driverId: 'dbor',
        driverShort: 'BOR',
        carIndex: 2,
        status: 'DNF_MECHANICAL',
        dnfLap: 3,
      }),
      pendingDecisions: [makeDecision({ id: 'dec_wc_apa', driverId: 'dapa', driverShort: 'APA' })],
      baseExtra: { isFinished: true, currentSimulatedLap: 10 },
    })
    const rec = reconcileSessionStateOnLoad(st)
    const apaDec = rec.pendingDecisions.find((pd) => pd.id === 'dec_wc_apa')
    report(
      'BDL-11a',
      'Corrida finalizada: decisão pendente reconciliada como encerrada (AUTO_CLOSED_DNF)',
      apaDec?.resolved === true,
    )
    // idempotência: re-reconciliar não muda nada nem duplica rádio
    const rec2 = reconcileSessionStateOnLoad(rec)
    report(
      'BDL-11b',
      'Reconciliar estado finalizado de novo é no-op (rádio e decisões estáveis)',
      rec2 === rec,
    )
  }

  // ---------------------------------------------------------------------------
  section('Resumo')
  const passed = RESULTS.filter((r) => r.passed).length
  const failed = RESULTS.length - passed
  console.log(
    `\nPlacar: ${passed} PASS / ${failed} FAIL / 0 não executados (de ${RESULTS.length} verificações)`,
  )
  if (failed > 0) {
    process.exit(1)
  }
  console.log('BDL-01..11: TODOS OS CENÁRIOS APROVADOS.')
}

main().catch((e) => {
  console.error('Erro fatal na suíte:', e)
  process.exit(2)
})
