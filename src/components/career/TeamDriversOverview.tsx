import type { SyntheticEvent } from 'react'
import { ArrowRightLeft, FileSignature, History, UserRound, UserRoundPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Driver } from '@/data/game'
import type { ContractRole, DriverContractRecord } from '@/services/driverMarketService'
import { assetsResolver, DRIVER_PORTRAIT_PLACEHOLDER } from '@/services/assetsResolver'

export type TeamDriverSeat = {
  role: ContractRole
  driver: Driver | null
  driverId?: string
  contract?: DriverContractRecord
  salaryAnnual: number | null
  morale?: { morale: number; headline: string }
  injured: boolean
}

export type TeamDriversOverviewProps = {
  seats: TeamDriverSeat[]
  currentYear: number
  contracts: DriverContractRecord[]
  resolveDriver: (id: string) => Driver | undefined
  onProfile: (driver: Driver) => void
  onManage: (seat: TeamDriverSeat) => void
  onReplace: (role: ContractRole) => void
  onHistory: (id: string) => void
  onViewContracts: () => void
  onViewMorale: () => void
  onCompare: () => void
}

const SEAT_ROLES: ContractRole[] = ['PRIMARY_1', 'PRIMARY_2', 'RESERVE']
const ROLE_LABELS: Record<ContractRole, string> = {
  PRIMARY_1: 'Piloto 1',
  PRIMARY_2: 'Piloto 2',
  RESERVE: 'Piloto reserva',
  ACADEMY: 'Academia',
}
const MONEY_EXACT = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const MONEY_MILLIONS = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

function canonicalDriverId(id: string) {
  return id.replace(/^driver_(\d+)$/, 'pil_$1')
}

function handlePortraitError(event: SyntheticEvent<HTMLImageElement>) {
  const image = event.currentTarget
  if (image.dataset.fallbackApplied === 'true') return
  image.dataset.fallbackApplied = 'true'
  image.src = DRIVER_PORTRAIT_PLACEHOLDER
}

function getContractStatus(contract: DriverContractRecord | undefined, year: number) {
  if (!contract) return 'Vínculo não informado'
  if (contract.contract_status === 'FUTURE') return 'Assinado'
  if (contract.contract_status === 'ACTIVE') {
    if (contract.end_season < year) return 'Prazo encerrado'
    if (contract.start_season > year) return `Início em ${contract.start_season}`
    return 'Em vigor'
  }
  const labels: Record<DriverContractRecord['contract_status'], string> = {
    PROPOSED: 'Proposto',
    NEGOTIATING: 'Em negociação',
    ACCEPTED: 'Aceito',
    ACTIVE: 'Em vigor',
    FUTURE: 'Assinado',
    EXPIRED: 'Encerrado',
    TERMINATED: 'Rescindido',
    REJECTED: 'Recusado',
    CANCELLED: 'Cancelado',
  }
  return labels[contract.contract_status]
}

export function TeamDriversOverview({
  seats,
  currentYear,
  contracts,
  resolveDriver,
  onProfile,
  onManage,
  onReplace,
  onHistory,
  onViewContracts,
  onViewMorale,
  onCompare,
}: TeamDriversOverviewProps) {
  const displayedSeats = SEAT_ROLES.map(
    (role): TeamDriverSeat =>
      seats.find((seat) => seat.role === role) ?? {
        role,
        driver: null,
        salaryAnnual: null,
        injured: false,
      },
  )
  const years = [currentYear, currentYear + 1, currentYear + 2]
  // The caller scopes these records to the current career and team. Keep the
  // persisted contract status: an ACTIVE multi-year deal is not a FUTURE signing.
  const relevantContracts = Array.from(
    new Map(
      contracts
        .filter((contract) => ['ACTIVE', 'FUTURE'].includes(contract.contract_status))
        .map((contract) => [contract.id, contract]),
    ).values(),
  )
  const contractDriverIds = Array.from(
    new Set([
      ...displayedSeats
        .map((seat) => seat.driverId ?? seat.driver?.id)
        .filter((id): id is string => Boolean(id))
        .map(canonicalDriverId),
      ...relevantContracts
        .filter(
          (contract) =>
            contract.contract_status === 'FUTURE' &&
            contract.start_season <= currentYear + 2 &&
            contract.end_season >= currentYear,
        )
        .map((contract) => canonicalDriverId(contract.driver_id)),
    ]),
  ).filter((id): id is string => Boolean(id))

  return (
    <div className="apx2pc-overview">
      <div className="apx2pc-section-heading">
        <h2>ESCALAÇÃO ATUAL</h2>
        <Button type="button" variant="outline" size="sm" onClick={onCompare}>
          <ArrowRightLeft size={15} aria-hidden="true" />
          Comparar pilotos
        </Button>
      </div>

      <div className="apx2pc-cards-grid">
        {displayedSeats.map((seat) => {
          const { driver, contract } = seat
          const originalDriverId = seat.driverId ?? driver?.id
          const driverId = originalDriverId ? canonicalDriverId(originalDriverId) : undefined
          const isReserve = seat.role === 'RESERVE'
          const hasDriver = Boolean(driverId)
          const salary =
            seat.salaryAnnual != null && Number.isFinite(seat.salaryAnnual)
              ? seat.salaryAnnual
              : null
          const morale =
            seat.morale && Number.isFinite(seat.morale.morale) ? seat.morale.morale : null
          const moraleTone =
            morale == null ? '' : morale >= 70 ? 'good' : morale >= 50 ? 'warn' : 'low'

          return (
            <article
              key={seat.role}
              className={`apx2pc-card${isReserve ? ' apx2pc-card--reserva' : ''}`}
              aria-label={`${ROLE_LABELS[seat.role]}: ${driver?.nome ?? (hasDriver ? 'ficha indisponível' : 'vaga disponível')}`}
            >
              <header className="apx2pc-card-head">
                <span className="apx2pc-card-label">
                  {isReserve ? 'Piloto reserva' : seat.role === 'PRIMARY_1' ? 'Carro 1' : 'Carro 2'}
                </span>
                <span className={isReserve ? 'apx2pc-badge-reserva' : 'apx2pc-badge-titular'}>
                  {isReserve ? 'Reserva' : 'Titular'}
                </span>
              </header>

              {hasDriver ? (
                <>
                  <div className="apx2pc-driver-row">
                    <button
                      type="button"
                      className="apx2pc-portrait-button"
                      onClick={() => driver && onProfile(driver)}
                      disabled={!driver}
                      aria-label={
                        driver ? `Ver ficha de ${driver.nome}` : 'Ficha do piloto indisponível'
                      }
                    >
                      <img
                        key={driverId}
                        className="apx2pc-portrait"
                        src={assetsResolver.driver(driverId, driver?.imagem)}
                        alt={driver?.nome ?? 'Retrato do piloto vinculado'}
                        onError={handlePortraitError}
                      />
                    </button>
                    <div className="apx2pc-driver-info">
                      <h3 className="apx2pc-driver-name">{driver?.nome ?? 'Ficha indisponível'}</h3>
                      <p className="apx2pc-driver-country">
                        {driver?.pais ||
                          (driver ? 'País não informado' : 'Piloto vinculado à equipe')}
                      </p>
                    </div>
                    <div className="apx2pc-stats">
                      <div className="apx2pc-stat">
                        <span>OVR</span>
                        <strong>
                          {driver && Number.isFinite(driver.overall) ? driver.overall : '—'}
                        </strong>
                      </div>
                      <div className="apx2pc-stat">
                        <span>Moral</span>
                        <strong>{morale ?? '—'}</strong>
                      </div>
                      <div className="apx2pc-stat">
                        <span>Condição</span>
                        <strong className={seat.injured ? 'apx2pc-bad' : 'apx2pc-ok'}>
                          {seat.injured ? 'Lesionado' : 'Apto'}
                        </strong>
                      </div>
                    </div>

                    {driver?.numeroPreferido != null && (
                      <span
                        className="apx2pc-driver-number"
                        aria-label={`Número ${driver.numeroPreferido}`}
                      >
                        #{driver.numeroPreferido}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    className={`apx2pc-morale${moraleTone ? ` apx2pc-morale--${moraleTone}` : ''}`}
                    onClick={onViewMorale}
                    aria-label={`Ver moral da equipe: ${seat.morale?.headline || 'moral indisponível'}`}
                  >
                    {seat.morale?.headline || 'Moral indisponível'}
                  </button>

                  <div className="apx2pc-financials">
                    <div className="apx2pc-salary">
                      <span>Salário anual</span>
                      <strong
                        title={
                          salary != null ? MONEY_EXACT.format(salary) : 'Salário não informado'
                        }
                        aria-label={
                          salary != null
                            ? `Salário anual: ${MONEY_EXACT.format(salary)}`
                            : 'Salário não informado'
                        }
                      >
                        {salary != null
                          ? `US$ ${MONEY_MILLIONS.format(salary / 1_000_000)} M`
                          : '—'}
                      </strong>
                    </div>
                    <div className="apx2pc-contract-status">
                      <span>
                        {contract
                          ? `Contrato até ${contract.end_season}`
                          : 'Contrato não informado'}
                      </span>
                      <span>{getContractStatus(contract, currentYear)}</span>
                    </div>
                  </div>

                  <div className="apx2pc-card-actions">
                    <Button
                      type="button"
                      variant="outline"
                      className="apx2pc-btn-outline"
                      onClick={() => driver && onProfile(driver)}
                      disabled={!driver}
                    >
                      <UserRound size={15} aria-hidden="true" />
                      Ver ficha
                    </Button>
                    <Button
                      type="button"
                      className="apx2pc-btn-cyan"
                      onClick={() => onManage(seat)}
                    >
                      Gerenciar contrato
                    </Button>
                  </div>
                  <div className="apx2pc-secondary-actions">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onReplace(seat.role)}
                    >
                      <ArrowRightLeft size={14} aria-hidden="true" />
                      Substituir
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => driverId && onHistory(driverId)}
                    >
                      <History size={14} aria-hidden="true" />
                      Histórico
                    </Button>
                  </div>
                </>
              ) : (
                <div className="apx2pc-reserve-empty">
                  <UserRoundPlus size={46} aria-hidden="true" />
                  <strong>Vaga disponível</strong>
                  <span>
                    {isReserve ? 'Nenhum reserva contratado' : 'Nenhum titular vinculado'}
                  </span>
                  <small>Escolha um piloto no mercado para ocupar este posto.</small>
                  <Button
                    type="button"
                    className="apx2pc-btn-cyan"
                    onClick={() => onReplace(seat.role)}
                  >
                    {isReserve ? 'Contratar reserva' : 'Contratar piloto'}
                  </Button>
                </div>
              )}
            </article>
          )
        })}
      </div>

      <section className="apx2pc-matrix-card" aria-labelledby="team-driver-contracts-heading">
        <div className="apx2pc-section-heading">
          <h2 id="team-driver-contracts-heading">VÍNCULOS POR TEMPORADA</h2>
          <Button type="button" variant="outline" size="sm" onClick={onViewContracts}>
            <FileSignature size={15} aria-hidden="true" />
            Ver contratos
          </Button>
        </div>
        <div className="apx2pc-contract-table-wrap">
          <table className="apx2pc-contract-table">
            <caption className="sr-only">
              Vínculos dos pilotos da equipe de {currentYear} a {currentYear + 2}
            </caption>
            <thead>
              <tr>
                <th scope="col">Piloto</th>
                {years.map((year) => (
                  <th key={year} scope="col">
                    {year}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {contractDriverIds.map((driverId) => {
                const driver =
                  resolveDriver(driverId) ??
                  displayedSeats.find((seat) => {
                    const seatDriverId = seat.driverId ?? seat.driver?.id
                    return seatDriverId ? canonicalDriverId(seatDriverId) === driverId : false
                  })?.driver
                return (
                  <tr key={driverId}>
                    <th scope="row">{driver?.nome ?? 'Ficha indisponível'}</th>
                    {years.map((year) => {
                      const matches = relevantContracts.filter(
                        (contract) =>
                          canonicalDriverId(contract.driver_id) === driverId &&
                          contract.start_season <= year &&
                          contract.end_season >= year,
                      )
                      const conflict = matches.length > 1
                      const state = conflict
                        ? 'conflict'
                        : matches[0]?.contract_status === 'ACTIVE'
                          ? 'active'
                          : matches[0]?.contract_status === 'FUTURE'
                            ? 'future'
                            : 'none'
                      const label = conflict
                        ? 'Conflito de vínculos'
                        : state === 'active'
                          ? 'Vigente'
                          : state === 'future'
                            ? 'Assinado'
                            : 'Sem vínculo'
                      return (
                        <td key={year}>
                          <span
                            className={`apx2pc-contract-state apx2pc-contract-state--${state}`}
                            title={
                              matches.length
                                ? matches
                                    .map(
                                      (contract) =>
                                        `${ROLE_LABELS[contract.role]} · ${contract.start_season}–${contract.end_season} · ${MONEY_EXACT.format(contract.salary_annual)}/ano`,
                                    )
                                    .join('; ')
                                : `Nenhum vínculo registrado para ${year}`
                            }
                          >
                            {label}
                          </span>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
              {contractDriverIds.length === 0 && (
                <tr>
                  <td colSpan={4}>Nenhum vínculo contratual registrado para a equipe.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="apx2pc-legend" aria-label="Legenda dos vínculos">
          <span>
            <i className="apx2pc-contract-state--active" aria-hidden="true" />
            Vigente
          </span>
          <span>
            <i className="apx2pc-contract-state--future" aria-hidden="true" />
            Assinado: contrato futuro confirmado
          </span>
          <span>
            <i className="apx2pc-contract-state--none" aria-hidden="true" />
            Sem vínculo no ano
          </span>
        </div>
      </section>
    </div>
  )
}
