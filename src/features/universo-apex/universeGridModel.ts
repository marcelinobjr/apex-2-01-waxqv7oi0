import type { Driver, Engine, Team } from '@/data/game'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'
import type { TeamLineupStatus } from '@/services/lineupResolver'

export interface UniverseCareerData {
  career: CareerRecord | null
  state: CareerStateRecord | null
  contracts: DriverContractRecord[]
}

export type UniverseSeatStatus = 'confirmed' | 'vacant' | 'unresolved' | 'unavailable' | 'conflict'

export interface UniverseSeat {
  slot: 1 | 2
  status: UniverseSeatStatus
  driverId: string | null
  driver: Driver | null
  nome: string
  sigla: string
  codigoPais: string
  label: string
  contract?: DriverContractRecord
}

export interface UniverseTeamRow {
  id: string
  nome: string
  codigo: string
  pais: string
  codigoPais: string
  corPrimaria: string
  corSecundaria: string
  isParticipating: boolean
  lineupState: string
  lineupDescription: string
  team: Team | null
  seats: UniverseSeat[]
  drivers: Driver[]
  lineupOverride: TeamLineupStatus
  reserveLabel: string
  engineId: string | null
  engineSupplier: string
  isPartial: boolean
}

export interface UniverseSummary {
  teamCount: number
  driverCount: number
  supplierCount: number
  isPartial: boolean
  gridUnavailable: boolean
}

export interface UniverseCatalog {
  teams: readonly Team[]
  drivers: readonly Driver[]
  engines: readonly Engine[]
}

interface GridSnapshot {
  teamId: string
  teamName: string
  teamCode: string
  driver1Id: unknown
  driver2Id: unknown
  reserveDriverId: unknown
  engineId: unknown
}

interface ResolvedAssignment {
  status: UniverseSeatStatus
  driverId: string | null
  driver: Driver | null
  label: string
  contract?: DriverContractRecord
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function canonicalDriverId(id: string): string {
  return /^driver_\d{4}$/.test(id) ? id.replace('driver_', 'pil_') : id
}

const driverNumbers = ['displayIndex', 'overall', 'ritmo', 'consistencia', 'ultrapassagem']
const driverStrings = [
  'id',
  'nome',
  'primeiroNome',
  'sobrenome',
  'sigla',
  'pais',
  'codigoPais',
  'equipe',
  'imagem',
]
const attributeNumbers = [
  'qualifyingPace',
  'racePace',
  'consistency',
  'starts',
  'overtaking',
  'defending',
  'wetWeather',
  'tyreManagement',
  'adaptability',
  'technicalFeedback',
  'pressureControl',
  'teamwork',
  'potentialMax',
  'developmentRate',
]

/** A partial candidate is not expanded into a fictitious technical sheet. */
function isCompleteDriver(value: unknown): value is Driver {
  if (!isObject(value) || !isObject(value.atributos)) return false
  const attributes = value.atributos
  return (
    driverStrings.every((key) => typeof value[key] === 'string') &&
    text(value.id).length > 0 &&
    text(value.nome).length > 0 &&
    driverNumbers.every((key) => typeof value[key] === 'number' && Number.isFinite(value[key])) &&
    attributeNumbers.every(
      (key) => typeof attributes[key] === 'number' && Number.isFinite(attributes[key]),
    ) &&
    ['equilibrado', 'analitico', 'competitivo', 'agressivo', 'disciplinado'].includes(
      text(attributes.personality),
    )
  )
}

function absent(
  status: Exclude<UniverseSeatStatus, 'confirmed'>,
  driverId: string | null = null,
): ResolvedAssignment {
  const labels = {
    vacant: 'Vaga disponível',
    unresolved: 'Piloto não identificado',
    unavailable: 'Escalação indisponível',
    conflict: 'Escalação em conflito',
  }
  return { status, driverId, driver: null, label: labels[status] }
}

function summary(
  rows: UniverseTeamRow[],
  isPartial: boolean,
  gridUnavailable = false,
): UniverseSummary {
  return {
    teamCount: rows.length,
    driverCount: new Set(
      rows.flatMap((row) => row.drivers.map((driver) => canonicalDriverId(driver.id))),
    ).size,
    supplierCount: new Set(rows.flatMap((row) => (row.engineId ? [row.engineId] : []))).size,
    isPartial: isPartial || rows.some((row) => row.isPartial),
    gridUnavailable,
  }
}

/** Pure projection. It never uses the mutable global generated-driver registry. */
export function buildUniverseGrid(
  data: UniverseCareerData | null,
  catalog: UniverseCatalog,
): {
  rows: UniverseTeamRow[]
  summary: UniverseSummary
} {
  const career = data?.career
  if (!career) return { rows: [], summary: summary([], false) }
  if (
    !Number.isInteger(career.current_year) ||
    career.current_year < 1 ||
    !Array.isArray(career.teams_config_frozen) ||
    career.teams_config_frozen.length === 0
  ) {
    return { rows: [], summary: summary([], true, true) }
  }
  const year = career.current_year
  let partial = false
  const snapshots: GridSnapshot[] = []
  const seenTeamIds = new Set<string>()
  for (const value of career.teams_config_frozen) {
    if (!isObject(value) || !text(value.teamId)) {
      partial = true
      continue
    }
    const teamId = text(value.teamId)
    if (seenTeamIds.has(teamId)) {
      partial = true
      continue
    }
    seenTeamIds.add(teamId)
    snapshots.push({
      teamId,
      teamName: text(value.teamName),
      teamCode: text(value.teamCode),
      driver1Id: value.driver1Id,
      driver2Id: value.driver2Id,
      reserveDriverId: value.reserveDriverId,
      engineId: value.engineId,
    })
  }
  if (!snapshots.length) return { rows: [], summary: summary([], true, true) }

  const suppliedState = data?.state
  const state =
    suppliedState?.career_id === career.id && suppliedState.user_id === career.user_id
      ? suppliedState
      : null
  if (!state || !isObject(state.contracts_ledger)) partial = true
  const ledger = state && isObject(state.contracts_ledger) ? state.contracts_ledger : null
  const contracts = (data?.contracts ?? []).filter((contract) => {
    const valid =
      contract.career_id === career.id &&
      contract.user_id === career.user_id &&
      Boolean(text(contract.driver_id) && text(contract.team_id)) &&
      Number.isInteger(contract.start_season) &&
      Number.isInteger(contract.end_season) &&
      contract.start_season <= contract.end_season &&
      ['PRIMARY_1', 'PRIMARY_2', 'RESERVE', 'ACADEMY'].includes(contract.role) &&
      [
        'PROPOSED',
        'NEGOTIATING',
        'ACCEPTED',
        'ACTIVE',
        'FUTURE',
        'EXPIRED',
        'TERMINATED',
        'REJECTED',
        'CANCELLED',
      ].includes(contract.contract_status)
    if (!valid) partial = true
    return valid
  })
  const active = contracts.filter(
    (contract) =>
      contract.contract_status === 'ACTIVE' &&
      contract.start_season <= year &&
      contract.end_season >= year,
  )
  const catalogDrivers = new Map(
    catalog.drivers
      .filter((driver) => !driver.id.startsWith('gen_'))
      .map((driver) => [canonicalDriverId(driver.id), driver]),
  )
  const generatedDrivers = new Map<string, Driver>()
  // Existing generators persist these explicit, career-scoped seed variants.
  const careerSeed = career.master_seed || `CAREER_${career.id}`
  const localSeeds = new Set([
    careerSeed,
    career.id,
    `${careerSeed}_feeder_F2`,
    `${careerSeed}_feeder_F3`,
  ])
  if (ledger) {
    for (const candidate of Array.isArray(ledger.generatedRookies) ? ledger.generatedRookies : []) {
      if (
        isCompleteDriver(candidate) &&
        candidate.id.startsWith('gen_') &&
        localSeeds.has(candidate.careerSeed)
      )
        generatedDrivers.set(candidate.id, candidate)
    }
    for (const entry of Array.isArray(ledger.academyDrivers) ? ledger.academyDrivers : []) {
      if (!isObject(entry)) continue
      const candidate = entry.driverSnapshot
      if (
        isCompleteDriver(candidate) &&
        candidate.id.startsWith('gen_') &&
        text(entry.driverId || entry.id) === candidate.id &&
        !generatedDrivers.has(candidate.id) &&
        (!('careerSeed' in candidate) || localSeeds.has(text(candidate.careerSeed)))
      ) {
        generatedDrivers.set(candidate.id, candidate)
      }
    }
  }

  const resolveDriver = (id: string): Driver | null =>
    id.startsWith('gen_')
      ? (generatedDrivers.get(id) ?? null)
      : (catalogDrivers.get(canonicalDriverId(id)) ?? null)
  const sameDriver = (a: string, b: string) => canonicalDriverId(a) === canonicalDriverId(b)
  const retired = (id: string) => {
    const lifecycle =
      ledger?.driverLifecycles?.[id] ?? ledger?.driverLifecycles?.[canonicalDriverId(id)]
    return (
      lifecycle?.status === 'RETIRED' &&
      (lifecycle.retiredAtSeason === undefined || lifecycle.retiredAtSeason <= year)
    )
  }
  const closed = (contract: DriverContractRecord) =>
    contract.start_season <= year &&
    (contract.contract_status === 'TERMINATED' ||
      contract.contract_status === 'EXPIRED' ||
      (contract.contract_status === 'ACTIVE' && contract.end_season < year))

  function resolveAssignment(
    teamId: string,
    role: DriverContractRecord['role'],
    fallback: unknown,
  ): ResolvedAssignment {
    const slotActive = active.filter(
      (contract) => contract.team_id === teamId && contract.role === role,
    )
    const ids = new Set(slotActive.map((contract) => canonicalDriverId(contract.driver_id)))
    if (ids.size > 1) return absent('conflict')
    if (slotActive.length) {
      // Renewals for the same person/seat are selected deterministically, never by API order.
      const contract = [...slotActive].sort(
        (a, b) =>
          b.start_season - a.start_season ||
          b.end_season - a.end_season ||
          (b.signed_at || b.updated || '').localeCompare(a.signed_at || a.updated || '') ||
          a.id.localeCompare(b.id),
      )[0]
      const id = canonicalDriverId(contract.driver_id)
      if (
        active.some(
          (other) =>
            sameDriver(other.driver_id, id) && (other.team_id !== teamId || other.role !== role),
        ) ||
        retired(id)
      )
        return absent('conflict', id)
      const driver = resolveDriver(id)
      return driver
        ? { status: 'confirmed', driverId: driver.id, driver, label: driver.nome, contract }
        : absent('unresolved', id)
    }
    if (typeof fallback !== 'string') return absent('unavailable')
    const id = canonicalDriverId(fallback.trim())
    if (!id) return absent('vacant')
    // A frozen/ledger assignment is evidence only while no current or closed contract contradicts it.
    if (
      active.some(
        (contract) =>
          sameDriver(contract.driver_id, id) &&
          (contract.team_id !== teamId || contract.role !== role),
      ) ||
      retired(id) ||
      contracts.some((contract) => sameDriver(contract.driver_id, id) && closed(contract))
    ) {
      return absent('vacant')
    }
    if (
      contracts.some(
        (contract) => contract.team_id === teamId && contract.role === role && closed(contract),
      )
    ) {
      return absent('unavailable')
    }
    const driver = resolveDriver(id)
    return driver
      ? { status: 'confirmed', driverId: driver.id, driver, label: driver.nome }
      : absent('unresolved', id)
  }

  const rows = snapshots.map((snapshot): UniverseTeamRow => {
    const team = catalog.teams.find((entry) => entry.id === snapshot.teamId) ?? null
    const managedLedger = snapshot.teamId === career.managed_team_id ? ledger : null
    const fallback = (slot: 1 | 2) => {
      const key = slot === 1 ? 'driver1' : 'driver2'
      if (managedLedger && key in managedLedger) {
        const value = managedLedger[key]
        if (value === null) return ''
        return isObject(value) ? value.driverId : undefined
      }
      return slot === 1 ? snapshot.driver1Id : snapshot.driver2Id
    }
    const seats: UniverseSeat[] = ([1, 2] as const).map((slot) => {
      const assignment = resolveAssignment(
        snapshot.teamId,
        slot === 1 ? 'PRIMARY_1' : 'PRIMARY_2',
        fallback(slot),
      )
      return {
        ...assignment,
        slot,
        nome: assignment.driver?.nome ?? '',
        sigla: assignment.driver?.sigla ?? '',
        codigoPais: assignment.driver?.codigoPais ?? '',
      }
    })
    const reserveFallback =
      managedLedger && 'reserveDriver' in managedLedger
        ? managedLedger.reserveDriver === null
          ? ''
          : managedLedger.reserveDriver?.driverId
        : snapshot.reserveDriverId
    const reserve = resolveAssignment(snapshot.teamId, 'RESERVE', reserveFallback)
    const engineValue =
      managedLedger && 'engineSupplier' in managedLedger
        ? managedLedger.engineSupplier?.engineId
        : snapshot.engineId
    const engine = catalog.engines.find((entry) => entry.id === text(engineValue))
    const confirmedDrivers = seats.flatMap((seat) => (seat.driver ? [seat.driver] : []))
    const lineupDescription = seats.map((seat) => `Piloto ${seat.slot}: ${seat.label}`).join(' · ')
    const lineupState: TeamLineupStatus['lineupState'] =
      confirmedDrivers.length === 2
        ? 'FULL'
        : confirmedDrivers.length === 1
          ? 'ONE_SEAT_OPEN'
          : 'NO_DRIVERS'
    return {
      id: snapshot.teamId,
      nome: team?.nome || snapshot.teamName || 'Equipe não identificada',
      codigo: team?.codigo || snapshot.teamCode || '—',
      pais: team?.pais || 'País não informado',
      codigoPais: team?.codigoPais || '',
      corPrimaria: team?.corPrimaria || '#64748b',
      corSecundaria: team?.corSecundaria || '#0f172a',
      team,
      seats,
      drivers: confirmedDrivers,
      isParticipating: true,
      lineupState,
      lineupDescription,
      reserveLabel: reserve.label,
      lineupOverride: {
        teamId: snapshot.teamId,
        driver1: seats[0].driver,
        driver2: seats[1].driver,
        driver1Contract: seats[0].contract,
        driver2Contract: seats[1].contract,
        reserveDriver: reserve.driver,
        reserveDriverContract: reserve.contract,
        isParticipatingInCareer: true,
        lineupState,
        lineupDescription,
      },
      engineId: engine?.id ?? null,
      engineSupplier: engine?.nome ?? 'Motor não informado',
      isPartial:
        !team || !engine || seats.some((seat) => !['confirmed', 'vacant'].includes(seat.status)),
    }
  })

  // Conflicting snapshots must not put one person in two cockpits or inflate the totals.
  const assignments = new Map<string, UniverseSeat[]>()
  for (const row of rows)
    for (const seat of row.seats)
      if (seat.driver) {
        const id = canonicalDriverId(seat.driver.id)
        assignments.set(id, [...(assignments.get(id) ?? []), seat])
      }
  for (const repeated of assignments.values())
    if (repeated.length > 1) {
      for (const seat of repeated) {
        Object.assign(seat, absent('conflict', seat.driverId), {
          nome: '',
          sigla: '',
          codigoPais: '',
          contract: undefined,
        })
      }
    }
  for (const row of rows) {
    row.drivers = row.seats.flatMap((seat) => (seat.driver ? [seat.driver] : []))
    row.lineupDescription = row.seats
      .map((seat) => `Piloto ${seat.slot}: ${seat.label}`)
      .join(' · ')
    row.lineupState =
      row.drivers.length === 2 ? 'FULL' : row.drivers.length === 1 ? 'ONE_SEAT_OPEN' : 'NO_DRIVERS'
    row.isPartial ||= row.seats.some((seat) => !['confirmed', 'vacant'].includes(seat.status))
    row.lineupOverride = {
      ...row.lineupOverride,
      driver1: row.seats[0].driver,
      driver2: row.seats[1].driver,
      driver1Contract: row.seats[0].contract,
      driver2Contract: row.seats[1].contract,
      lineupState:
        row.drivers.length === 2
          ? 'FULL'
          : row.drivers.length === 1
            ? 'ONE_SEAT_OPEN'
            : 'NO_DRIVERS',
      lineupDescription: row.lineupDescription,
    }
  }
  return { rows, summary: summary(rows, partial) }
}

export function normalizeUniverseSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLocaleLowerCase()
}

/** Apply to the whole grid before slicing pages. */
export function filterUniverseRows(
  rows: readonly UniverseTeamRow[],
  query: string,
): UniverseTeamRow[] {
  const normalized = normalizeUniverseSearch(query)
  if (!normalized) return [...rows]
  return rows.filter((row) =>
    normalizeUniverseSearch(
      [
        row.nome,
        row.codigo,
        row.pais,
        row.codigoPais,
        row.engineSupplier,
        ...row.seats.flatMap((seat) => [seat.nome, seat.sigla]),
      ].join(' '),
    ).includes(normalized),
  )
}
