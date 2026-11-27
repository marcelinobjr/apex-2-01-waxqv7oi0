/**
 * isolatedRdBlockFixTests.ts — APEX GP Manager 2.0 (RD-BLOCK-FIX-01)
 *
 * Suíte de testes isolados de blindagem de P&D no fechamento do GP e idempotência:
 * (1) PATCH de rd_projects inválido não aborta fechamento oficial do GP.
 * (2) Fechamento idempotente ao reprocessar (recibo RACE_COMPLETED impede nova execução).
 * (3) Evento COMPLETED + temporada avançada para a rodada seguinte.
 */

export interface RdBlockFixScenarioResult {
  code: string
  title: string
  passed: boolean
  message: string
  details?: Record<string, unknown>
}

export interface RdBlockFixTestSuiteReport {
  suiteName: string
  version: string
  timestamp: string
  passed: boolean
  checksPassed: number
  totalChecks: number
  scenarios: RdBlockFixScenarioResult[]
}

export interface MockRdProject {
  id: string
  name: string
  career_id: string
  status: string
  status_canonical: string
  rounds_remaining: number
}

export interface MockEvent {
  id: string
  career_id: string
  round: number
  status: 'SCHEDULED' | 'COMPLETED'
  results?: Record<string, unknown>
}

export interface MockSeason {
  id: string
  career_id: string
  current_round: number
  total_rounds: number
  status: 'IN_PROGRESS' | 'COMPLETED'
}

export interface MockReceipt {
  id: string
  career_id: string
  action_type: string
  idempotency_key: string
  payload: Record<string, unknown>
  status: string
}

export class MockPocketBaseClosingPipeline {
  public projects: MockRdProject[] = []
  public events: MockEvent[] = []
  public seasons: MockSeason[] = []
  public receipts: MockReceipt[] = []
  public failPatchProjectId: string | null = null
  public patchAttempts: { id: string; data: Record<string, unknown> }[] = []

  constructor(opts?: { failPatchProjectId?: string }) {
    if (opts?.failPatchProjectId) {
      this.failPatchProjectId = opts.failPatchProjectId
    }
  }

  /**
   * Simula o passo 4, 5, 6 e 7 de advanceNextRound com a blindagem RD-BLOCK-FIX-01
   */
  async simulateOfficialRaceClosing(
    careerId: string,
    eventId: string,
  ): Promise<{
    success: boolean
    closedRound: number
    nextRound: number
    eventStatus: string
    receiptCreated: boolean
    rdUpdated: boolean
  }> {
    const event = this.events.find((e) => e.id === eventId && e.career_id === careerId)
    if (!event) throw new Error(`Evento ${eventId} não encontrado`)

    const season = this.seasons.find((s) => s.career_id === careerId)
    if (!season) throw new Error(`Temporada da carreira ${careerId} não encontrada`)

    // Verificação de idempotência canônica
    const idempotencyKey = `RACE_OFFICIAL_${careerId}_${season.id}_R${event.round}`
    const existingReceipt = this.receipts.find((r) => r.idempotency_key === idempotencyKey)
    if (existingReceipt) {
      return {
        success: true,
        closedRound: event.round,
        nextRound: season.current_round,
        eventStatus: event.status,
        receiptCreated: false,
        rdUpdated: false,
      }
    }

    // Passo 4: Progresso de P&D com blindagem por try/catch granular (RD-BLOCK-FIX-01)
    let rdUpdated = false
    try {
      const activeProjects = this.projects.filter(
        (p) => p.career_id === careerId && p.status === 'IN_PROGRESS' && p.status_canonical !== '',
      )

      for (const proj of activeProjects) {
        try {
          const canonical = proj.status_canonical || ''
          const nextRemaining = Math.max(0, (proj.rounds_remaining ?? 1) - 1)

          this.patchAttempts.push({ id: proj.id, data: { rounds_remaining: nextRemaining } })

          // Simula falha 400 do servidor se configurado
          if (this.failPatchProjectId === proj.id) {
            const pbErr = new Error('Failed to update record') as Error & { response: unknown }
            pbErr.response = {
              code: 400,
              message: 'Failed to update record',
              data: { rounds_remaining: { code: 'validation_required' } },
            }
            throw pbErr
          }

          if (nextRemaining > 0) {
            proj.rounds_remaining = nextRemaining
            rdUpdated = true
            continue
          }

          proj.rounds_remaining = 0
          rdUpdated = true

          if (canonical === 'RESEARCHING') {
            proj.status_canonical = 'DESIGNED'
          } else if (canonical === 'MANUFACTURING') {
            proj.status_canonical = 'INVENTORY'
          }
        } catch (projErr: unknown) {
          // Log do erro real sem abortar o fechamento do GP
          console.error(
            `[RD-BLOCK-FIX-01 Test] Falha isolada simulada no projeto ${proj.id}:`,
            projErr,
          )
        }
      }
    } catch (listErr) {
      console.error('[RD-BLOCK-FIX-01 Test] Falha ao listar projetos:', listErr)
    }

    // Passo 5: Atualizar evento do calendário
    event.status = 'COMPLETED'
    event.results = { winner: 'driver_verstappen' }

    // Passo 6: Atualizar temporada
    const nextRound = season.current_round + 1
    const isSeasonCompleted = nextRound > season.total_rounds
    season.current_round = Math.min(nextRound, season.total_rounds)
    if (isSeasonCompleted) {
      season.status = 'COMPLETED'
    }

    // Passo 7: Gravar recibo oficial
    this.receipts.push({
      id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      career_id: careerId,
      action_type: 'RACE_COMPLETED',
      idempotency_key: idempotencyKey,
      payload: { round: event.round },
      status: 'EXECUTED',
    })

    return {
      success: true,
      closedRound: event.round,
      nextRound: season.current_round,
      eventStatus: event.status,
      receiptCreated: true,
      rdUpdated,
    }
  }
}

export async function executeRdBlockFixTestSuite(): Promise<RdBlockFixTestSuiteReport> {
  const scenarios: RdBlockFixScenarioResult[] = []

  function register(
    code: string,
    title: string,
    passed: boolean,
    message: string,
    details?: Record<string, unknown>,
  ) {
    scenarios.push({ code, title, passed, message, details })
  }

  // =========================================================================
  // RD-BF-01: PATCH de rd_projects com erro 400 não aborta fechamento do GP
  // =========================================================================
  {
    const pipeline = new MockPocketBaseClosingPipeline({ failPatchProjectId: 'proj_corrupt_400' })
    pipeline.projects = [
      {
        id: 'proj_corrupt_400',
        name: 'Projeto Asas Travado',
        career_id: 'car_test_1',
        status: 'IN_PROGRESS',
        status_canonical: 'RESEARCHING',
        rounds_remaining: 1,
      },
      {
        id: 'proj_normal_ok',
        name: 'Projeto Motor Saudável',
        career_id: 'car_test_1',
        status: 'IN_PROGRESS',
        status_canonical: 'RESEARCHING',
        rounds_remaining: 2,
      },
    ]
    pipeline.events = [
      {
        id: 'evt_round_4',
        career_id: 'car_test_1',
        round: 4,
        status: 'SCHEDULED',
      },
    ]
    pipeline.seasons = [
      {
        id: 'seas_2026',
        career_id: 'car_test_1',
        current_round: 4,
        total_rounds: 24,
        status: 'IN_PROGRESS',
      },
    ]

    let thrown = false
    let result = null
    try {
      result = await pipeline.simulateOfficialRaceClosing('car_test_1', 'evt_round_4')
    } catch {
      thrown = true
    }

    const event = pipeline.events[0]
    const season = pipeline.seasons[0]
    const normalProj = pipeline.projects[1]

    const passed =
      !thrown &&
      result !== null &&
      result.success === true &&
      event.status === 'COMPLETED' &&
      season.current_round === 5 &&
      normalProj.rounds_remaining === 1 &&
      pipeline.receipts.length === 1 &&
      pipeline.receipts[0].action_type === 'RACE_COMPLETED'

    register(
      'RD-BF-01',
      'Blindagem estrutural: PATCH 400 em rd_projects não aborta fechamento oficial do GP',
      passed,
      passed
        ? 'APROVADO: Falha 400 no projeto de P&D foi isolada, evento virou COMPLETED, temporada avançou para round 5 e recibo foi gravado.'
        : `FALHA: thrown=${thrown}, eventStatus=${event.status}, round=${season.current_round}, receipts=${pipeline.receipts.length}`,
      { result, eventStatus: event.status, seasonRound: season.current_round },
    )
  }

  // =========================================================================
  // RD-BF-02: Idempotência do fechamento ao reprocessar
  // =========================================================================
  {
    const pipeline = new MockPocketBaseClosingPipeline()
    pipeline.projects = [
      {
        id: 'proj_idemp',
        name: 'Projeto P&D Idempotência',
        career_id: 'car_test_2',
        status: 'IN_PROGRESS',
        status_canonical: 'RESEARCHING',
        rounds_remaining: 2,
      },
    ]
    pipeline.events = [
      {
        id: 'evt_round_4_idemp',
        career_id: 'car_test_2',
        round: 4,
        status: 'SCHEDULED',
      },
    ]
    pipeline.seasons = [
      {
        id: 'seas_2026_2',
        career_id: 'car_test_2',
        current_round: 4,
        total_rounds: 24,
        status: 'IN_PROGRESS',
      },
    ]

    // 1ª execução
    const res1 = await pipeline.simulateOfficialRaceClosing('car_test_2', 'evt_round_4_idemp')
    // 2ª execução (reprocessamento simulando clique duplo ou retry)
    const res2 = await pipeline.simulateOfficialRaceClosing('car_test_2', 'evt_round_4_idemp')
    // 3ª execução
    const res3 = await pipeline.simulateOfficialRaceClosing('car_test_2', 'evt_round_4_idemp')

    const receipts = pipeline.receipts.filter((r) => r.career_id === 'car_test_2')
    const season = pipeline.seasons[0]

    const passed =
      res1.receiptCreated === true &&
      res2.receiptCreated === false &&
      res3.receiptCreated === false &&
      receipts.length === 1 &&
      season.current_round === 5

    register(
      'RD-BF-02',
      'Fechamento idempotente: reprocessar rodada com recibo existente não duplica efeitos nem avanço',
      passed,
      passed
        ? 'APROVADO: 3 chamadas sucessivas resultaram em exatamente 1 recibo e temporada mantida na rodada correta.'
        : `FALHA: res1Rec=${res1.receiptCreated}, res2Rec=${res2.receiptCreated}, receipts=${receipts.length}, currentRound=${season.current_round}`,
      { receiptsCount: receipts.length, finalRound: season.current_round },
    )
  }

  // =========================================================================
  // RD-BF-03: Evento COMPLETED + temporada avançada para round seguinte
  // =========================================================================
  {
    const pipeline = new MockPocketBaseClosingPipeline()
    pipeline.projects = []
    pipeline.events = [
      {
        id: 'evt_round_4_advance',
        career_id: 'car_test_3',
        round: 4,
        status: 'SCHEDULED',
      },
    ]
    pipeline.seasons = [
      {
        id: 'seas_2026_3',
        career_id: 'car_test_3',
        current_round: 4,
        total_rounds: 24,
        status: 'IN_PROGRESS',
      },
    ]

    const res = await pipeline.simulateOfficialRaceClosing('car_test_3', 'evt_round_4_advance')
    const event = pipeline.events[0]
    const season = pipeline.seasons[0]
    const receipt = pipeline.receipts.find((r) => r.career_id === 'car_test_3')

    const passed =
      res.success === true &&
      event.status === 'COMPLETED' &&
      season.current_round === 5 &&
      receipt !== undefined &&
      receipt.idempotency_key === 'RACE_OFFICIAL_car_test_3_seas_2026_3_R4'

    register(
      'RD-BF-03',
      'Avanço canônico: evento vira COMPLETED, temporada avança round 4->5 e recibo canônico é persistido',
      passed,
      passed
        ? 'APROVADO: Fluxo canônico validado com evento COMPLETED, round 5 e chave canônica de idempotência.'
        : `FALHA: eventStatus=${event.status}, round=${season.current_round}, receiptKey=${receipt?.idempotency_key}`,
      {
        eventStatus: event.status,
        round: season.current_round,
        receiptKey: receipt?.idempotency_key,
      },
    )
  }

  const checksPassed = scenarios.filter((s) => s.passed).length
  const totalChecks = scenarios.length
  const passed = checksPassed === totalChecks

  return {
    suiteName: 'RD-BLOCK-FIX-01 Acceptance Suite',
    version: 'v0.0.332',
    timestamp: new Date().toISOString(),
    passed,
    checksPassed,
    totalChecks,
    scenarios,
  }
}
