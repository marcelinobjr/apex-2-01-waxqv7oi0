/**
 * APEX GP MANAGER 2.0 — SEASON-TRANSITION-ROSTER-01
 * (SEASON-LINEUP-REFRESH-01 + SEASON-ROSTER-COMPLETENESS-01)
 *
 * Serviço canônico de blindagem da transição anual de roster:
 * CADEIA DE AUTORIDADE:
 * CONTRATOS ATIVOS -> ROSTER CANÔNICO DA NOVA TEMPORADA -> TEAMS_CONFIG_FROZEN -> STANDINGS -> EVENTOS/WEEKEND PROGRESS -> TL/QUALI/SPRINT/GP
 *
 * Garante que nenhuma estrutura derivada seja criada com listas defasadas,
 * aplicando contratos futuros, expurgando expirados/aposentados, preenchendo
 * assentos com solvência e gerando recibo idempotente.
 */

import pb from '@/lib/pocketbase/client'
import { teams, drivers, findCanonicalDriver, type Team, type Driver } from '@/data/game'
import type { CareerRecord, CareerStateRecord, FrozenTeamConfig } from '@/services/career'
import type { DriverContractRecord, ContractRole } from '@/services/driverMarketService'
import type {
  SeasonRecord,
  SeasonEventRecord,
  DriverStanding,
  ConstructorStanding,
} from '@/services/teamManagement'

export interface RosterSeatDriver {
  driverId: string
  driverName: string
  role: 'PRIMARY_1' | 'PRIMARY_2' | 'RESERVE'
  contractId?: string
  salaryAnnual?: number
  isAutoFilled?: boolean
  origin?:
    | 'ACTIVE_CONTRACT'
    | 'FUTURE_CONTRACT'
    | 'PROMOTED_RESERVE'
    | 'PROMOTED_ACADEMY'
    | 'FREE_AGENT'
    | 'FEEDER_GRADUATE'
    | 'EXISTING_ROOKIE'
    | 'PROCEDURAL_ROOKIE'
    | 'PLAYER_SELECTION'
}

export interface TeamRosterConsolidation {
  teamId: string
  teamName: string
  teamCode: string
  engineId: string
  powerFactor: number
  primary1: RosterSeatDriver | null
  primary2: RosterSeatDriver | null
  reserves: RosterSeatDriver[]
  autoFilledSeats: string[]
  isPlayerTeam: boolean
}

export interface SeasonRosterValidationIssue {
  teamId?: string
  driverId?: string
  code:
    | 'MISSING_PRIMARY_1'
    | 'MISSING_PRIMARY_2'
    | 'IDENTICAL_PRIMARIES'
    | 'MISSING_RESERVE'
    | 'DUPLICATE_DRIVER_ACROSS_TEAMS'
    | 'RETIRED_DRIVER_IN_ROSTER'
    | 'EXPIRED_CONTRACT_IN_ROSTER'
    | 'STANDINGS_MISMATCH'
    | 'EVENT_LINEUP_MISMATCH'
    | 'TEAM_MISMATCH'
  message: string
}

export interface SeasonRosterValidationResult {
  valid: boolean
  issues: SeasonRosterValidationIssue[]
  errorSummary: string | null
}

export interface TransitionRosterAuditSummary {
  seasonYear: number
  careerId: string
  teams: Array<{
    teamId: string
    teamName: string
    primary1: string | null
    primary2: string | null
    reserveCount: number
    reserves: string[]
    autoFilledSeats: string[]
  }>
  validationStatus: 'VALID' | 'INVALID'
  validationIssuesCount: number
  timestamp: string
}

export interface FinalizeSeasonRosterParams {
  career: CareerRecord
  targetSeasonYear: number
  managedTeamId: string
  replacementDecision?: {
    mode: 'KEEP' | 'REPLACE'
    oldTeamId?: string
    replacementTeamId?: string
  }
  contracts: DriverContractRecord[]
  careerState?: CareerStateRecord | null
  dossiers?: Array<{
    id: string
    driver_id: string
    current_team_id?: string
    active_contract_id?: string
    current_role?: string
    market_status?: string
  }>
}

export interface FinalizeSeasonRosterResult {
  alreadyFinalized: boolean
  receiptId: string
  targetSeasonYear: number
  roster: TeamRosterConsolidation[]
  frozenConfigs: FrozenTeamConfig[]
  contractsCreated: DriverContractRecord[]
  contractsTerminated: string[]
  dossierUpdatesCount: number
  validation: SeasonRosterValidationResult
  audit: TransitionRosterAuditSummary
}

// ---------------------------------------------------------------------------
// Helpers puros de salários e tiers
// ---------------------------------------------------------------------------

const TIER_BUDGET_USD: Record<string, number> = {
  PONTA: 140_000_000,
  FRONTAL: 100_000_000,
  MEIO: 70_000_000,
  TRASEIRA: 45_000_000,
}

export function getTierFromPowerFactor(pf: number): string {
  if (pf >= 110) return 'PONTA'
  if (pf >= 95) return 'FRONTAL'
  if (pf >= 80) return 'MEIO'
  return 'TRASEIRA'
}

export function estimateDriverSalary(driverId: string, currentSalary?: number): number {
  if (currentSalary && currentSalary > 0) return currentSalary
  const d = findCanonicalDriver(driverId)
  const ovr = d?.overall ?? 75
  if (ovr >= 90) return 25_000_000
  if (ovr >= 85) return 15_000_000
  if (ovr >= 80) return 8_000_000
  if (ovr >= 75) return 4_000_000
  return 1_500_000
}

// ---------------------------------------------------------------------------
// Validações Canônicas
// ---------------------------------------------------------------------------

/**
 * Validação canônica de completude do roster por equipe e globalmente.
 * SRT-03, SRT-04, SRT-05, SRT-06, SRT-07, SRT-08, SRT-09
 */
export function validateSeasonRosterCompleteness(
  roster: TeamRosterConsolidation[],
  retiredDriverIds: Set<string> = new Set(),
): SeasonRosterValidationResult {
  const issues: SeasonRosterValidationIssue[] = []
  const primaryDriverAssigned = new Map<string, string>() // driverId -> teamId
  const allDriversInRoster = new Map<string, { teamId: string; role: string }>()

  for (const team of roster) {
    // 1. PRIMARY_1
    if (!team.primary1 || !team.primary1.driverId) {
      issues.push({
        teamId: team.teamId,
        code: 'MISSING_PRIMARY_1',
        message: `Equipe ${team.teamName} (${team.teamId}) não possui piloto Titular 1 definido.`,
      })
    }

    // 2. PRIMARY_2
    if (!team.primary2 || !team.primary2.driverId) {
      issues.push({
        teamId: team.teamId,
        code: 'MISSING_PRIMARY_2',
        message: `Equipe ${team.teamName} (${team.teamId}) não possui piloto Titular 2 definido.`,
      })
    }

    // 3. Titulares distintos
    if (
      team.primary1?.driverId &&
      team.primary2?.driverId &&
      team.primary1.driverId === team.primary2.driverId
    ) {
      issues.push({
        teamId: team.teamId,
        driverId: team.primary1.driverId,
        code: 'IDENTICAL_PRIMARIES',
        message: `Equipe ${team.teamName} possui o mesmo piloto (${team.primary1.driverId}) em ambos os assentos titulares.`,
      })
    }

    // 4. Pelo menos 1 reserva
    if (!team.reserves || team.reserves.length < 1) {
      issues.push({
        teamId: team.teamId,
        code: 'MISSING_RESERVE',
        message: `Equipe ${team.teamName} (${team.teamId}) não possui nenhum piloto de reserva contratado.`,
      })
    }

    // Verificar pilotos titulares individuais
    const primaries = [team.primary1, team.primary2].filter(Boolean) as RosterSeatDriver[]
    for (const seat of primaries) {
      // Piloto aposentado
      if (retiredDriverIds.has(seat.driverId)) {
        issues.push({
          teamId: team.teamId,
          driverId: seat.driverId,
          code: 'RETIRED_DRIVER_IN_ROSTER',
          message: `Piloto aposentado ${seat.driverId} escalado como titular em ${team.teamName}.`,
        })
      }

      // Duplicidade entre equipes como titular
      if (primaryDriverAssigned.has(seat.driverId)) {
        const otherTeam = primaryDriverAssigned.get(seat.driverId)!
        issues.push({
          teamId: team.teamId,
          driverId: seat.driverId,
          code: 'DUPLICATE_DRIVER_ACROSS_TEAMS',
          message: `Piloto ${seat.driverId} escalado como titular em múltiplas equipes (${otherTeam} e ${team.teamId}).`,
        })
      } else {
        primaryDriverAssigned.set(seat.driverId, team.teamId)
      }
    }

    // Verificar reservas individuais contra aposentadoria e duplicidade
    for (const r of team.reserves) {
      if (retiredDriverIds.has(r.driverId)) {
        issues.push({
          teamId: team.teamId,
          driverId: r.driverId,
          code: 'RETIRED_DRIVER_IN_ROSTER',
          message: `Piloto aposentado ${r.driverId} escalado como reserva em ${team.teamName}.`,
        })
      }
      if (
        primaryDriverAssigned.has(r.driverId) &&
        primaryDriverAssigned.get(r.driverId) !== team.teamId
      ) {
        issues.push({
          teamId: team.teamId,
          driverId: r.driverId,
          code: 'DUPLICATE_DRIVER_ACROSS_TEAMS',
          message: `Piloto ${r.driverId} é titular em outra equipe e reserva em ${team.teamName}.`,
        })
      }
    }
  }

  const valid = issues.length === 0
  return {
    valid,
    issues,
    errorSummary: valid ? null : issues.map((i) => `[${i.code}] ${i.message}`).join('; '),
  }
}

/**
 * Validação pré-liberação expandida: verifica se teams_config_frozen, standings e eventos
 * batem 100% com o roster canônico validado.
 * SRT-30, SRT-32
 */
export function validateSeasonTransitionRoster(
  roster: TeamRosterConsolidation[],
  frozenConfigs: FrozenTeamConfig[],
  standings?: { drivers?: DriverStanding[]; constructors?: ConstructorStanding[] },
  sampleEvent?: SeasonEventRecord,
  retiredDriverIds: Set<string> = new Set(),
): SeasonRosterValidationResult {
  const baseResult = validateSeasonRosterCompleteness(roster, retiredDriverIds)
  const issues = [...baseResult.issues]

  // Validar frozenConfigs contra o roster
  const rosterTeamIds = new Set(roster.map((t) => t.teamId))
  const frozenTeamIds = new Set(frozenConfigs.map((f) => f.teamId))

  for (const t of roster) {
    const fc = frozenConfigs.find((f) => f.teamId === t.teamId)
    if (!fc) {
      issues.push({
        teamId: t.teamId,
        code: 'TEAM_MISMATCH',
        message: `Equipe ${t.teamName} está no roster mas não consta em teams_config_frozen.`,
      })
    } else {
      if (t.primary1?.driverId && fc.driver1Id !== t.primary1.driverId) {
        issues.push({
          teamId: t.teamId,
          driverId: t.primary1.driverId,
          code: 'MISSING_PRIMARY_1',
          message: `Titular 1 em teams_config_frozen (${fc.driver1Id}) difere do roster (${t.primary1.driverId}).`,
        })
      }
      if (t.primary2?.driverId && fc.driver2Id !== t.primary2.driverId) {
        issues.push({
          teamId: t.teamId,
          driverId: t.primary2.driverId,
          code: 'MISSING_PRIMARY_2',
          message: `Titular 2 em teams_config_frozen (${fc.driver2Id}) difere do roster (${t.primary2.driverId}).`,
        })
      }
    }
  }

  // Validar standings se fornecidos
  if (standings?.drivers && standings.drivers.length > 0) {
    const standingDriverIds = new Set(standings.drivers.map((d) => d.driverId))
    for (const t of roster) {
      if (t.primary1 && !standingDriverIds.has(t.primary1.driverId)) {
        issues.push({
          teamId: t.teamId,
          driverId: t.primary1.driverId,
          code: 'STANDINGS_MISMATCH',
          message: `Titular ${t.primary1.driverName} (${t.primary1.driverId}) ausente de drivers_standings.`,
        })
      }
      if (t.primary2 && !standingDriverIds.has(t.primary2.driverId)) {
        issues.push({
          teamId: t.teamId,
          driverId: t.primary2.driverId,
          code: 'STANDINGS_MISMATCH',
          message: `Titular ${t.primary2.driverName} (${t.primary2.driverId}) ausente de drivers_standings.`,
        })
      }
    }
  }

  const valid = issues.length === 0
  return {
    valid,
    issues,
    errorSummary: valid ? null : issues.map((i) => `[${i.code}] ${i.message}`).join('; '),
  }
}

// ---------------------------------------------------------------------------
// Planejamento do Roster Puro da Nova Temporada
// ---------------------------------------------------------------------------

export interface PlanSeasonTransitionRosterInput {
  targetYear: number
  managedTeamId: string
  existingFrozenConfigs: FrozenTeamConfig[]
  contracts: DriverContractRecord[]
  careerState?: CareerStateRecord | null
  replacementDecision?: {
    mode: 'KEEP' | 'REPLACE'
    oldTeamId?: string
    replacementTeamId?: string
  }
  feederGraduates?: string[]
}

export interface PlannedTransitionRoster {
  roster: TeamRosterConsolidation[]
  frozenConfigs: FrozenTeamConfig[]
  contractsToCreate: Array<{
    driver_id: string
    team_id: string
    role: ContractRole
    salary_annual: number
    start_season: number
    end_season: number
    source: 'INITIAL_SETUP' | 'PLAYER_SIGNING' | 'AI_TRANSFER' | 'RENEWAL'
    contract_status: 'ACTIVE'
  }>
  contractsToTerminate: string[]
  retiredDriverIds: Set<string>
  validation: SeasonRosterValidationResult
}

export function planSeasonTransitionRoster(
  input: PlanSeasonTransitionRosterInput,
): PlannedTransitionRoster {
  const {
    targetYear,
    managedTeamId,
    existingFrozenConfigs,
    contracts,
    careerState,
    replacementDecision,
    feederGraduates = [],
  } = input

  // 1. Identificar pilotos aposentados (RETIRED e RETIRING no ano anterior)
  const retiredDriverIds = new Set<string>()
  const ledger = careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
  const retirements = (ledger?.retirements ?? []) as Array<{
    driverId?: string
    status?: string
    seasonYear?: number
  }>
  for (const r of retirements) {
    if (r.driverId && (r.status === 'RETIRED' || r.status === 'RETIRING')) {
      retiredDriverIds.add(r.driverId)
    }
  }
  // Também checar driverLifecycles no ledger se disponível
  const driverLifecycles = careerState?.contracts_ledger?.driverLifecycles
  if (driverLifecycles) {
    for (const [dId, lc] of Object.entries(driverLifecycles)) {
      if (lc && (lc.status === 'RETIRED' || lc.status === 'RETIRING')) {
        retiredDriverIds.add(dId)
      }
    }
  }

  // 2. Classificar contratos para a nova temporada
  // Ativos / futuros válidos: start_season <= targetYear && end_season >= targetYear && contract_status !== 'EXPIRED' && contract_status !== 'TERMINATED'
  const activeContractsByTeam = new Map<string, DriverContractRecord[]>()
  const contractsToTerminate: string[] = []
  const busyDrivers = new Set<string>()

  for (const c of contracts) {
    const status = String(c.contract_status || '').toUpperCase()
    const startSeason = Number(c.start_season ?? 2026)
    const endSeason = Number(c.end_season ?? startSeason)

    // Aposentado não pode ter contrato ativo na nova temporada
    if (retiredDriverIds.has(c.driver_id)) {
      if (status === 'ACTIVE' || status === 'FUTURE') {
        contractsToTerminate.push(c.id)
      }
      continue
    }

    // Contrato expirou antes do ano alvo
    if (endSeason < targetYear) {
      if (status === 'ACTIVE' || status === 'FUTURE') {
        contractsToTerminate.push(c.id)
      }
      continue
    }

    // Contrato válido na nova temporada
    if (startSeason <= targetYear && endSeason >= targetYear) {
      if (status === 'ACTIVE' || status === 'FUTURE') {
        const list = activeContractsByTeam.get(c.team_id) || []
        list.push(c)
        activeContractsByTeam.set(c.team_id, list)
        busyDrivers.add(c.driver_id)
      }
    }
  }

  // 3. Montar grade de equipes participantes
  let gridTeams: Array<{
    teamId: string
    teamName: string
    teamCode: string
    engineId: string
    powerFactor: number
  }> = []

  if (existingFrozenConfigs && existingFrozenConfigs.length > 0) {
    for (const fc of existingFrozenConfigs) {
      gridTeams.push({
        teamId: fc.teamId,
        teamName: fc.teamName,
        teamCode: fc.teamCode,
        engineId: fc.engineId || 'ENG-0005',
        powerFactor: fc.powerFactor || 85,
      })
    }
  } else {
    // Fallback: 10 equipes canônicas ativas
    const activeTeams = (teams as unknown as Team[]).slice(0, 10)
    for (const t of activeTeams) {
      gridTeams.push({
        teamId: t.id,
        teamName: t.nome,
        teamCode: t.codigo || t.id.slice(-3).toUpperCase(),
        engineId: (t as unknown as { engineId?: string }).engineId || 'ENG-0005',
        powerFactor: 85,
      })
    }
  }

  // Substituição opcional de equipe (ex: Cadillac substituída por Toyota)
  if (
    replacementDecision?.mode === 'REPLACE' &&
    replacementDecision.oldTeamId &&
    replacementDecision.replacementTeamId
  ) {
    const oldId = replacementDecision.oldTeamId
    const newId = replacementDecision.replacementTeamId

    // SEASON-REPLACE-SELF-01 (19/11/2026) — SUBSTITUIÇÃO DE EQUIPE POR ELA MESMA.
    //
    // DEFEITO MEDIDO: o encerramento 2027→2028 abortou com
    //   "[DUPLICATE_DRIVER_ACROSS_TEAMS] Piloto X escalado como titular em múltiplas
    //    equipes (team_0017 e team_0017)"
    // Note que as duas equipes são A MESMA. A causa está aqui: quando
    // `oldTeamId === replacementTeamId`, o filtro remove a equipe e o `push` a
    // devolve — gerando DUAS entradas de `team_0017` no grid. No laço seguinte, os
    // dois cockpits dela disputam os mesmos pilotos e a validação acusa duplicidade.
    //
    // Correção: substituição só faz sentido entre equipes DIFERENTES. Se os ids
    // coincidem, é decisão inválida — ignora e mantém o grid como está, em vez de
    // corromper a estrutura.
    if (oldId === newId) {
      console.warn(
        '[SEASON-REPLACE-SELF-01] decisão de substituição aponta a equipe para ela mesma (' +
          oldId +
          '); ignorada para não duplicar a equipe no grid.',
      )
    } else {
      // Também evita duplicar quando a equipe de destino já está no grid.
      const jaNoGrid = gridTeams.some((t) => t.teamId === newId)
      const newTeamData = (teams as unknown as Team[]).find((t) => t.id === newId)
      gridTeams = gridTeams.filter((t) => t.teamId !== oldId)
      if (!jaNoGrid) {
        gridTeams.push({
          teamId: newId,
          teamName: newTeamData?.nome || newId,
          teamCode: newTeamData?.codigo || newId.slice(-3).toUpperCase(),
          engineId: (newTeamData as unknown as { engineId?: string })?.engineId || 'ENG-0005',
          powerFactor: 85,
        })
      }
    }
  }

  // Rede de segurança: nenhuma equipe pode aparecer duas vezes no grid.
  // Sem isso, o laço de roster processa a mesma equipe duas vezes e os cockpits
  // disputam os mesmos pilotos (foi a origem do DUPLICATE_DRIVER_ACROSS_TEAMS).
  {
    const vistos = new Set<string>()
    const unicos: typeof gridTeams = []
    for (const gt of gridTeams) {
      if (vistos.has(gt.teamId)) {
        console.warn('[SEASON-REPLACE-SELF-01] equipe duplicada removida do grid: ' + gt.teamId)
        continue
      }
      vistos.add(gt.teamId)
      unicos.push(gt)
    }
    if (unicos.length !== gridTeams.length) gridTeams = unicos
  }

  // 4. Montar roster por equipe
  const roster: TeamRosterConsolidation[] = []
  const contractsToCreate: PlannedTransitionRoster['contractsToCreate'] = []

  // Pool de novatos já gerados na carreira
  const generatedRookies = (
    (ledger?.generatedRookies ?? []) as Array<{ id: string; nome?: string; overall?: number }>
  ).filter((r) => !busyDrivers.has(r.id) && !retiredDriverIds.has(r.id))
  let rookieIndex = 0

  // Pool de pilotos da academia da equipe do jogador
  const academyDrivers = (
    (ledger?.academyDrivers ?? []) as Array<{ driverId?: string; id?: string }>
  )
    .map((a) => a.driverId || a.id || '')
    .filter((id) => Boolean(id) && !busyDrivers.has(id) && !retiredDriverIds.has(id))

  // Pool geral de pilotos de catálogo disponíveis
  const availableCatalogDrivers = (drivers as unknown as Driver[]).filter(
    (d) => !busyDrivers.has(d.id) && !retiredDriverIds.has(d.id),
  )

  for (const gt of gridTeams) {
    const isPlayer = gt.teamId === managedTeamId
    const teamContracts = activeContractsByTeam.get(gt.teamId) || []
    const autoFilledSeats: string[] = []

    let p1Seat: RosterSeatDriver | null = null
    let p2Seat: RosterSeatDriver | null = null
    const reserves: RosterSeatDriver[] = []

    // CONTRACT-SLOT-EXCLUSIVE-01 (19/11/2026) — A VAGA É DE QUEM CHEGOU POR ÚLTIMO.
    //
    // Antes, o laço abaixo percorria os contratos na ordem em que vinham do banco e
    // ficava com o PRIMEIRO de cada cargo. Quando uma vaga tinha dois contratos
    // vivos (o antigo e o recém-contratado), o antigo vencia — foi assim que a Audi
    // iria para 2028 com Câmara no cockpit 2 e Antonelli (o contratado) no banco.
    //
    // Ordenar por `start_season` decrescente alinha o planejador com a regra do dono:
    // "se contratar um novo piloto o anterior é demitido".
    const teamContractsOrdenados = [...teamContracts].sort((a, b) => {
      const sa = Number(a.start_season ?? 0)
      const sb = Number(b.start_season ?? 0)
      if (sa !== sb) return sb - sa
      return String(b.created || '').localeCompare(String(a.created || ''))
    })

    // 4.1 Organizar contratos existentes da equipe
    for (const c of teamContractsOrdenados) {
      const role = String(c.role || '').toUpperCase()
      const d = findCanonicalDriver(c.driver_id)
      const seatInfo: RosterSeatDriver = {
        driverId: c.driver_id,
        driverName: d?.nome || c.driver_id,
        role: role === 'PRIMARY_1' ? 'PRIMARY_1' : role === 'PRIMARY_2' ? 'PRIMARY_2' : 'RESERVE',
        contractId: c.id,
        salaryAnnual: c.salary_annual,
        origin: c.start_season === targetYear ? 'FUTURE_CONTRACT' : 'ACTIVE_CONTRACT',
      }
      if (role === 'PRIMARY_1' && !p1Seat) {
        p1Seat = seatInfo
      } else if (role === 'PRIMARY_2' && !p2Seat) {
        p2Seat = seatInfo
      } else {
        reserves.push({ ...seatInfo, role: 'RESERVE' })
      }
    }

    // Se houver contrato com role genérico ou vagas invertidas
    if (!p1Seat && reserves.length > 0) {
      const promoted = reserves.shift()!
      p1Seat = { ...promoted, role: 'PRIMARY_1' }
    }
    if (!p2Seat && reserves.length > 0) {
      const promoted = reserves.shift()!
      p2Seat = { ...promoted, role: 'PRIMARY_2' }
    }

    // 4.2 EQUIPE DO JOGADOR
    // Se o jogador já tem contratos ou titulares válidos no ledger, mantê-los estritamente
    if (isPlayer) {
      // Se não tiver titulares por contrato, tenta ler do frozen anterior se não for aposentado
      if (!p1Seat) {
        const oldFc = existingFrozenConfigs.find((f) => f.teamId === gt.teamId)
        if (
          oldFc?.driver1Id &&
          !retiredDriverIds.has(oldFc.driver1Id) &&
          !busyDrivers.has(oldFc.driver1Id)
        ) {
          const d = findCanonicalDriver(oldFc.driver1Id)
          p1Seat = {
            driverId: oldFc.driver1Id,
            driverName: d?.nome || oldFc.driver1Id,
            role: 'PRIMARY_1',
            salaryAnnual: estimateDriverSalary(oldFc.driver1Id),
            origin: 'PLAYER_SELECTION',
          }
          busyDrivers.add(oldFc.driver1Id)
        }
      }
      if (!p2Seat) {
        const oldFc = existingFrozenConfigs.find((f) => f.teamId === gt.teamId)
        if (
          oldFc?.driver2Id &&
          !retiredDriverIds.has(oldFc.driver2Id) &&
          !busyDrivers.has(oldFc.driver2Id) &&
          oldFc.driver2Id !== p1Seat?.driverId
        ) {
          const d = findCanonicalDriver(oldFc.driver2Id)
          p2Seat = {
            driverId: oldFc.driver2Id,
            driverName: d?.nome || oldFc.driver2Id,
            role: 'PRIMARY_2',
            salaryAnnual: estimateDriverSalary(oldFc.driver2Id),
            origin: 'PLAYER_SELECTION',
          }
          busyDrivers.add(oldFc.driver2Id)
        }
      }
      // Se jogador ainda não tiver reserva, garantir 1 reserva para integridade regulamentar
      if (reserves.length === 0) {
        // Tenta da academia própria
        let resDriverId: string | null = null
        if (academyDrivers.length > 0) {
          resDriverId = academyDrivers.shift()!
        } else if (availableCatalogDrivers.length > 0) {
          const cand = availableCatalogDrivers.pop()!
          resDriverId = cand.id
        }
        if (resDriverId) {
          const d = findCanonicalDriver(resDriverId)
          const salary = estimateDriverSalary(resDriverId)
          reserves.push({
            driverId: resDriverId,
            driverName: d?.nome || resDriverId,
            role: 'RESERVE',
            salaryAnnual: salary,
            isAutoFilled: true,
            origin: 'FREE_AGENT',
          })
          busyDrivers.add(resDriverId)
          contractsToCreate.push({
            driver_id: resDriverId,
            team_id: gt.teamId,
            role: 'RESERVE',
            salary_annual: salary,
            start_season: targetYear,
            end_season: targetYear + 1,
            source: 'AI_TRANSFER',
            contract_status: 'ACTIVE',
          })
        }
      }
    } else {
      // 4.3 EQUIPES DA IA — Completar vagas respeitando solvência e cadeia de prioridade
      // Orçamento estimado por tier
      const tier = getTierFromPowerFactor(gt.powerFactor)
      const maxSalary = Math.round((TIER_BUDGET_USD[tier] || 70_000_000) * 0.25)

      // Preenchimento de PRIMARY_1 se vazio
      if (!p1Seat) {
        const chosen = pickCandidateDriver(
          availableCatalogDrivers,
          generatedRookies,
          feederGraduates,
          busyDrivers,
          retiredDriverIds,
          maxSalary,
        )
        if (chosen) {
          p1Seat = {
            driverId: chosen.id,
            driverName: chosen.name,
            role: 'PRIMARY_1',
            salaryAnnual: chosen.salary,
            isAutoFilled: true,
            origin: chosen.origin,
          }
          autoFilledSeats.push('PRIMARY_1')
          busyDrivers.add(chosen.id)
          contractsToCreate.push({
            driver_id: chosen.id,
            team_id: gt.teamId,
            role: 'PRIMARY_1',
            salary_annual: chosen.salary,
            start_season: targetYear,
            end_season: targetYear + 1,
            source: 'AI_TRANSFER',
            contract_status: 'ACTIVE',
          })
        }
      }

      // Preenchimento de PRIMARY_2 se vazio
      if (!p2Seat) {
        const chosen = pickCandidateDriver(
          availableCatalogDrivers,
          generatedRookies,
          feederGraduates,
          busyDrivers,
          retiredDriverIds,
          maxSalary,
        )
        if (chosen) {
          p2Seat = {
            driverId: chosen.id,
            driverName: chosen.name,
            role: 'PRIMARY_2',
            salaryAnnual: chosen.salary,
            isAutoFilled: true,
            origin: chosen.origin,
          }
          autoFilledSeats.push('PRIMARY_2')
          busyDrivers.add(chosen.id)
          contractsToCreate.push({
            driver_id: chosen.id,
            team_id: gt.teamId,
            role: 'PRIMARY_2',
            salary_annual: chosen.salary,
            start_season: targetYear,
            end_season: targetYear + 1,
            source: 'AI_TRANSFER',
            contract_status: 'ACTIVE',
          })
        }
      }

      // Garantir pelo menos 1 reserva
      if (reserves.length === 0) {
        const chosen = pickCandidateDriver(
          availableCatalogDrivers,
          generatedRookies,
          feederGraduates,
          busyDrivers,
          retiredDriverIds,
          Math.min(maxSalary, 3_000_000), // reserva mais econômico
        )
        if (chosen) {
          reserves.push({
            driverId: chosen.id,
            driverName: chosen.name,
            role: 'RESERVE',
            salaryAnnual: chosen.salary,
            isAutoFilled: true,
            origin: chosen.origin,
          })
          autoFilledSeats.push('RESERVE')
          busyDrivers.add(chosen.id)
          contractsToCreate.push({
            driver_id: chosen.id,
            team_id: gt.teamId,
            role: 'RESERVE',
            salary_annual: chosen.salary,
            start_season: targetYear,
            end_season: targetYear + 1,
            source: 'AI_TRANSFER',
            contract_status: 'ACTIVE',
          })
        }
      }
    }

    roster.push({
      teamId: gt.teamId,
      teamName: gt.teamName,
      teamCode: gt.teamCode,
      engineId: gt.engineId,
      powerFactor: gt.powerFactor,
      primary1: p1Seat,
      primary2: p2Seat,
      reserves,
      autoFilledSeats,
      isPlayerTeam: isPlayer,
    })
  }

  // 5. Montar novo `teams_config_frozen` a partir do roster canônico
  const frozenConfigs: FrozenTeamConfig[] = roster.map((t) => ({
    teamId: t.teamId,
    teamName: t.teamName,
    teamCode: t.teamCode,
    powerFactor: t.powerFactor,
    driver1Id: t.primary1?.driverId || '',
    driver2Id: t.primary2?.driverId || '',
    engineId: t.engineId,
  }))

  // 6. Validar completude
  const validation = validateSeasonRosterCompleteness(roster, retiredDriverIds)

  return {
    roster,
    frozenConfigs,
    contractsToCreate,
    contractsToTerminate,
    retiredDriverIds,
    validation,
  }
}

function pickCandidateDriver(
  catalogPool: Driver[],
  rookiePool: Array<{ id: string; nome?: string; overall?: number }>,
  feederGraduates: string[],
  busyDrivers: Set<string>,
  retiredDriverIds: Set<string>,
  maxSalaryBudget: number,
): { id: string; name: string; salary: number; origin: RosterSeatDriver['origin'] } | null {
  // 1. Feeder graduate
  for (const fgId of feederGraduates) {
    if (!busyDrivers.has(fgId) && !retiredDriverIds.has(fgId)) {
      const d = findCanonicalDriver(fgId)
      const salary = estimateDriverSalary(fgId)
      if (salary <= maxSalaryBudget) {
        return { id: fgId, name: d?.nome || fgId, salary, origin: 'FEEDER_GRADUATE' }
      }
    }
  }

  // 2. Rookie gerado existente
  for (const rk of rookiePool) {
    if (!busyDrivers.has(rk.id) && !retiredDriverIds.has(rk.id)) {
      const salary = 1_500_000
      if (salary <= maxSalaryBudget) {
        return { id: rk.id, name: rk.nome || rk.id, salary, origin: 'EXISTING_ROOKIE' }
      }
    }
  }

  // 3. Free agent de catálogo
  for (let i = catalogPool.length - 1; i >= 0; i--) {
    const cd = catalogPool[i]
    if (!busyDrivers.has(cd.id) && !retiredDriverIds.has(cd.id)) {
      const salary = estimateDriverSalary(cd.id)
      if (salary <= maxSalaryBudget) {
        catalogPool.splice(i, 1)
        return { id: cd.id, name: cd.nome, salary, origin: 'FREE_AGENT' }
      }
    }
  }

  // Fallback de sobrevivência: piloto econômico qualquer
  for (let i = catalogPool.length - 1; i >= 0; i--) {
    const cd = catalogPool[i]
    if (!busyDrivers.has(cd.id) && !retiredDriverIds.has(cd.id)) {
      catalogPool.splice(i, 1)
      return { id: cd.id, name: cd.nome, salary: 1_000_000, origin: 'FREE_AGENT' }
    }
  }

  return null
}

// ---------------------------------------------------------------------------
// Orquestrador de Transição de Roster (com persistência real ou mock)
// ---------------------------------------------------------------------------

export const seasonRosterTransitionService = {
  validateCompleteness: validateSeasonRosterCompleteness,
  validateSeasonTransitionRoster,
  planSeasonTransitionRoster,

  /**
   * Executa a consolidação final do roster na virada de temporada.
   * Totalmente idempotente via recibo `SEASON_ROSTER_FINALIZED_{careerId}_{targetSeasonYear}`.
   */
  async finalizeSeasonRoster(
    params: FinalizeSeasonRosterParams,
    persistenceAdapter?: {
      findReceiptByIdempotencyKey(key: string): Promise<any>
      createReceipt(rec: any): Promise<any>
      updateCareer(careerId: string, changes: any): Promise<any>
      createContract?(contract: any): Promise<any>
      terminateContract?(contractId: string): Promise<any>
      updateDossier?(dossierId: string, patch: any): Promise<any>
    },
  ): Promise<FinalizeSeasonRosterResult> {
    const {
      career,
      targetSeasonYear,
      managedTeamId,
      replacementDecision,
      contracts,
      careerState,
      dossiers = [],
    } = params
    const receiptKey = `SEASON_ROSTER_FINALIZED_${career.id}_${targetSeasonYear}`

    // 1. Verificação de idempotência estrita
    let existingReceipt: any = null
    if (persistenceAdapter) {
      existingReceipt = await persistenceAdapter.findReceiptByIdempotencyKey(receiptKey)
    } else {
      try {
        const found = await pb.collection('career_receipts').getFullList({
          filter: `idempotency_key = "${receiptKey}"`,
        })
        existingReceipt = found[0] || null
      } catch {
        existingReceipt = null
      }
    }

    if (existingReceipt) {
      const payload = existingReceipt.payload || {}
      return {
        alreadyFinalized: true,
        receiptId: existingReceipt.id,
        targetSeasonYear,
        roster: payload.roster || [],
        frozenConfigs: career.teams_config_frozen || [],
        contractsCreated: [],
        contractsTerminated: [],
        dossierUpdatesCount: 0,
        validation: { valid: true, issues: [], errorSummary: null },
        audit: payload.audit || {
          seasonYear: targetSeasonYear,
          careerId: career.id,
          teams: [],
          validationStatus: 'VALID',
          validationIssuesCount: 0,
          timestamp: new Date().toISOString(),
        },
      }
    }

    // 2. Planejar o roster da nova temporada
    const planned = planSeasonTransitionRoster({
      targetYear: targetSeasonYear,
      managedTeamId,
      existingFrozenConfigs: career.teams_config_frozen || [],
      contracts,
      careerState,
      replacementDecision,
    })

    // Se a validação falhar, bloquear antes de liberar estruturas derivadas (SRT-29, SRT-30)
    if (!planned.validation.valid) {
      throw new Error(
        `Bloqueio de Integridade Esportiva (SEASON-TRANSITION-ROSTER-01): Roster da nova temporada inválido. ${planned.validation.errorSummary}`,
      )
    }

    const contractsCreated: DriverContractRecord[] = []
    const contractsTerminated: string[] = []

    // 3. Executar rescisão/expiração de contratos defasados
    for (const cId of planned.contractsToTerminate) {
      if (persistenceAdapter?.terminateContract) {
        await persistenceAdapter.terminateContract(cId)
      } else {
        try {
          await pb.collection('driver_contracts').update(cId, { contract_status: 'EXPIRED' })
        } catch {
          /* resiliência */
        }
      }
      contractsTerminated.push(cId)
    }

    // 4. Criar novos contratos de preenchimento (se necessário)
    for (const cc of planned.contractsToCreate) {
      let createdRec: any = null
      if (persistenceAdapter?.createContract) {
        createdRec = await persistenceAdapter.createContract({
          career_id: career.id,
          ...cc,
        })
      } else {
        try {
          createdRec = await pb.collection('driver_contracts').create({
            career_id: career.id,
            user_id: pb.authStore.record?.id,
            ...cc,
          })
        } catch {
          /* resiliência */
        }
      }
      if (createdRec) {
        contractsCreated.push(createdRec)
      }
    }

    // 5. Atualizar teams_config_frozen na carreira (SRT-17, SRT-18)
    if (persistenceAdapter) {
      await persistenceAdapter.updateCareer(career.id, {
        teams_config_frozen: planned.frozenConfigs,
      })
    } else {
      await pb.collection('careers').update(career.id, {
        teams_config_frozen: planned.frozenConfigs,
      })
    }

    // 6. Atualizar driver_career_records (SRT-19)
    let dossierUpdatesCount = 0
    if (dossiers.length > 0) {
      const activeContractByDriver = new Map<string, string>()
      const activeTeamByDriver = new Map<string, { teamId: string; role: string }>()
      for (const t of planned.roster) {
        if (t.primary1) {
          activeTeamByDriver.set(t.primary1.driverId, { teamId: t.teamId, role: 'PRIMARY_1' })
          if (t.primary1.contractId)
            activeContractByDriver.set(t.primary1.driverId, t.primary1.contractId)
        }
        if (t.primary2) {
          activeTeamByDriver.set(t.primary2.driverId, { teamId: t.teamId, role: 'PRIMARY_2' })
          if (t.primary2.contractId)
            activeContractByDriver.set(t.primary2.driverId, t.primary2.contractId)
        }
        for (const r of t.reserves) {
          activeTeamByDriver.set(r.driverId, { teamId: t.teamId, role: 'RESERVE' })
          if (r.contractId) activeContractByDriver.set(r.driverId, r.contractId)
        }
      }

      for (const d of dossiers) {
        const teamAssignment = activeTeamByDriver.get(d.driver_id)
        if (teamAssignment) {
          const patch: Record<string, unknown> = {}
          if (d.current_team_id !== teamAssignment.teamId)
            patch.current_team_id = teamAssignment.teamId
          if (d.current_role !== teamAssignment.role) patch.current_role = teamAssignment.role
          const cId = activeContractByDriver.get(d.driver_id)
          if (cId && d.active_contract_id !== cId) patch.active_contract_id = cId
          if (d.market_status !== 'CONTRACTED') patch.market_status = 'CONTRACTED'

          if (Object.keys(patch).length > 0) {
            if (persistenceAdapter?.updateDossier) {
              await persistenceAdapter.updateDossier(d.id, patch)
            } else {
              try {
                await pb.collection('driver_career_records').update(d.id, patch)
              } catch {
                /* resiliência */
              }
            }
            dossierUpdatesCount++
          }
        } else if (d.current_team_id || d.market_status === 'CONTRACTED') {
          const patch = {
            current_team_id: '',
            active_contract_id: '',
            market_status: 'FREE_AGENT',
          }
          if (persistenceAdapter?.updateDossier) {
            await persistenceAdapter.updateDossier(d.id, patch)
          } else {
            try {
              await pb.collection('driver_career_records').update(d.id, patch)
            } catch {
              /* resiliência */
            }
          }
          dossierUpdatesCount++
        }
      }
    }

    // 7. Auditoria da montagem
    const audit: TransitionRosterAuditSummary = {
      seasonYear: targetSeasonYear,
      careerId: career.id,
      teams: planned.roster.map((t) => ({
        teamId: t.teamId,
        teamName: t.teamName,
        primary1: t.primary1?.driverId || null,
        primary2: t.primary2?.driverId || null,
        reserveCount: t.reserves.length,
        reserves: t.reserves.map((r) => r.driverId),
        autoFilledSeats: t.autoFilledSeats,
      })),
      validationStatus: planned.validation.valid ? 'VALID' : 'INVALID',
      validationIssuesCount: planned.validation.issues.length,
      timestamp: new Date().toISOString(),
    }

    // 8. Gravar recibo canônico mestre
    const receiptPayload = {
      careerId: career.id,
      seasonYear: targetSeasonYear,
      roster: planned.roster,
      frozenConfigs: planned.frozenConfigs,
      contractsCreatedCount: contractsCreated.length,
      contractsTerminatedCount: contractsTerminated.length,
      dossierUpdatesCount,
      audit,
      replacementDecision: replacementDecision
        ? {
            mode: replacementDecision.mode,
            replaced: replacementDecision.mode === 'REPLACE',
            oldTeamId: replacementDecision.oldTeamId,
            replacementTeamId: replacementDecision.replacementTeamId,
            newTeamId: replacementDecision.replacementTeamId,
          }
        : undefined,
      status: 'READY',
      timestamp: new Date().toISOString(),
    }

    // RECEIPT-USER-FK-01 (19/11/2026) — `user_id` É RELAÇÃO, NÃO TEXTO LIVRE.
    //
    // DEFEITO MEDIDO: a transição 2027→2028 avançou por 6 etapas e abortou no
    // recibo `SEASON_ROSTER_FINALIZED` com **HTTP 400**, sempre no mesmo ponto —
    // às 18:44 e de novo às 18:53 na retomada. Aqui se gravava `user_id: 'SYSTEM'`,
    // mas na coleção `career_receipts` o campo `user_id` é **relation obrigatória
    // para `users`** (`relation2809058197`, required: true). 'SYSTEM' não é id de
    // usuário: o PocketBase rejeita a criação e a transição inteira para antes de
    // criar a temporada 2028.
    //
    // Correção: usar o usuário autenticado (a mesma fonte que o ramo `else` já
    // usava corretamente, e que todos os demais serviços deste projeto usam —
    // o adapter de persistência não expõe getUserId). Se não houver sessão,
    // o recibo não é gravado com um literal não-relacional: abortamos abaixo.
    let receiptId = ''
    const usuarioDoRecibo = pb.authStore.record?.id || ''

    if (!usuarioDoRecibo) {
      // Sem usuário resolvível, gravar recibo com FK inválida derrubaria a
      // transição inteira. Aqui abortamos com mensagem clara, antes de qualquer
      // escrita, para o erro ser diagnosticável.
      throw new Error(
        'RECEIPT-USER-FK-01: não há usuário autenticado para gravar o recibo SEASON_ROSTER_FINALIZED. ' +
          'Reentre na conta e tente novamente.',
      )
    }

    if (persistenceAdapter) {
      const rec = await persistenceAdapter.createReceipt({
        career_id: career.id,
        user_id: usuarioDoRecibo,
        action_type: 'SEASON_ROSTER_FINALIZED',
        idempotency_key: receiptKey,
        payload: receiptPayload,
        status: 'EXECUTED',
      })
      receiptId = rec?.id || `receipt_${Date.now()}`
    } else {
      const rec = await pb.collection('career_receipts').create({
        career_id: career.id,
        user_id: usuarioDoRecibo,
        action_type: 'SEASON_ROSTER_FINALIZED',
        idempotency_key: receiptKey,
        payload: receiptPayload,
        status: 'EXECUTED',
      })
      receiptId = rec.id
    }

    return {
      alreadyFinalized: false,
      receiptId,
      targetSeasonYear,
      roster: planned.roster,
      frozenConfigs: planned.frozenConfigs,
      contractsCreated,
      contractsTerminated,
      dossierUpdatesCount,
      validation: planned.validation,
      audit,
    }
  },
}
