import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight, RefreshCw, UserCheck, X } from 'lucide-react'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import { CountryFlag } from '@/components/career/CountryFlag'
import { UniverseApexSubnav } from './UniverseApexSubnav'
import { useUniverseData } from './useUniverseData'
import type { UniverseTeamRow } from './universeGridModel'
import {
  TEAMS_CATALOG_PAGE_SIZE,
  applyOutComplement,
  applyRegistryEngines,
  buildTeamsCatalog,
  countByParticipation,
  filterTeamsCatalog,
  paginateTeamsCatalog,
  type TeamsCatalogEntry,
  type TeamsCatalogFilter,
} from './teamsCatalogModel'
import { engines, teams } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { pb } from '@/lib/pocketbase/client'

const FILTER_OPTIONS: { value: TeamsCatalogFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'in', label: 'Nesta temporada' },
  { value: 'out', label: 'Fora desta temporada' },
]

interface DialogState {
  entry: TeamsCatalogEntry
}

export function TeamsCatalogPage() {
  const { status, data, rows, error, reload, contextKey } = useUniverseData()

  const [filter, setFilter] = useState<TeamsCatalogFilter>('all')
  const [query, setQuery] = useState('')
  const [country, setCountry] = useState('')
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<DialogState | null>(null)

  // Troca de carreira/temporada descarta o contexto anterior e fecha a ficha.
  useEffect(() => {
    setDialog(null)
    setFilter('all')
    setQuery('')
    setCountry('')
    setPage(1)
  }, [contextKey])

  const entries = useMemo(() => {
    const base = buildTeamsCatalog({
      teams,
      universeRows: rows,
      managedTeamId: data?.career?.managed_team_id ?? null,
    })
    applyOutComplement(base, rows)
    applyRegistryEngines(
      base,
      new Map(engines.map((engine) => [engine.id, `${engine.nome} (${engine.pais})`])),
    )
    return base
  }, [rows, data?.career?.managed_team_id])

  const counts = useMemo(() => countByParticipation(entries), [entries])

  const countries = useMemo(
    () =>
      [...new Set(entries.map((entry) => entry.pais).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'pt-BR'),
      ),
    [entries],
  )

  const filtered = useMemo(
    () => filterTeamsCatalog({ entries, filter, query, country }),
    [entries, filter, query, country],
  )

  const pagination = useMemo(() => paginateTeamsCatalog(filtered, page), [filtered, page])

  const contextReady = status === 'ready' && !!data?.career
  const hasCareer = status === 'ready' && !!data?.career

  return (
    <div className="unv-page unv-catalog">
      <UniverseApexSubnav section="teams" />

      <header className="unv-header">
        <p className="unv-eyebrow">UNIVERSO APEX</p>
        <h1 className="unv-title">Equipes</h1>
        <p className="unv-description">
          Catálogo completo das equipes do APEX — participantes da carreira ativa e demais
          construtores registrados na base oficial.
        </p>
      </header>

      <section className="unv-context" aria-live="polite">
        {status === 'loading' && (
          <p className="unv-context-note">Carregando contexto da carreira…</p>
        )}
        {status === 'error' && (
          <div className="unv-context-error">
            <p>{error ?? 'Não foi possível carregar o contexto da carreira.'}</p>
            <Button type="button" variant="outline" size="sm" onClick={reload}>
              <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
            </Button>
          </div>
        )}
        {status === 'ready' && !data?.career && (
          <div className="unv-context-note">
            <p>Selecione uma carreira para consultar a participação na temporada.</p>
            <Button asChild variant="outline" size="sm">
              <Link to="/carreiras">Ir para Carreiras</Link>
            </Button>
          </div>
        )}
        {hasCareer && data?.career && (
          <p className="unv-context-note">
            Carreira <strong>{data.career.name}</strong> · temporada {data.career.current_year}
          </p>
        )}
      </section>

      <section className="unv-toolbar" aria-label="Filtros do catálogo de equipes">
        <div className="unv-filters" role="group" aria-label="Participação na temporada">
          {FILTER_OPTIONS.map((option) => {
            const disabled = option.value !== 'all' && !contextReady
            const count =
              option.value === 'all'
                ? counts.all
                : option.value === 'in'
                  ? counts.inSeason
                  : counts.outOfSeason
            return (
              <button
                key={option.value}
                type="button"
                className={`unv-filter-chip${filter === option.value ? ' is-active' : ''}`}
                disabled={disabled}
                aria-pressed={filter === option.value}
                onClick={() => {
                  setFilter(option.value)
                  setPage(1)
                }}
              >
                {option.label}
                {count !== null && <span className="unv-filter-count">{count}</span>}
              </button>
            )
          })}
        </div>

        <div className="unv-search-row">
          <label className="unv-search-field">
            <span className="sr-only">Buscar equipe</span>
            <input
              type="search"
              value={query}
              placeholder="Buscar por nome, código, país ou motor"
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              aria-label="Buscar equipe por nome, código, país ou motor"
            />
          </label>
          <label className="unv-country-field">
            <span className="sr-only">Filtrar por país</span>
            <select
              value={country}
              onChange={(event) => {
                setCountry(event.target.value)
                setPage(1)
              }}
              aria-label="Filtrar por país"
            >
              <option value="">Todos os países</option>
              {countries.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section aria-live="polite" className="unv-results-meta">
        <p>
          {filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'}
          {filter !== 'all' && contextReady
            ? ` · ${filter === 'in' ? 'nesta temporada' : 'fora desta temporada'}`
            : ''}
        </p>
        <p className="unv-page-info">
          Página {pagination.page} de {pagination.totalPages}
        </p>
      </section>

      {filtered.length === 0 ? (
        <div className="unv-empty">
          <p>Nenhuma equipe encontrada com estes filtros.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setFilter('all')
              setQuery('')
              setCountry('')
              setPage(1)
            }}
          >
            Limpar filtros
          </Button>
        </div>
      ) : (
        <ul className="unv-team-grid">
          {pagination.items.map((entry) => (
            <li key={entry.id}>
              <TeamCatalogCard
                entry={entry}
                onOpen={() => setDialog({ entry })}
                contextReady={contextReady}
              />
            </li>
          ))}
        </ul>
      )}

      {pagination.totalPages > 1 && (
        <nav className="unv-pagination" aria-label="Paginação do catálogo">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            <ChevronLeft className="h-4 w-4" /> Anterior
          </Button>
          <span className="unv-pagination-status">
            Página {pagination.page} de {pagination.totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagination.page >= pagination.totalPages}
            onClick={() => setPage((value) => Math.min(pagination.totalPages, value + 1))}
          >
            Próxima <ChevronRight className="h-4 w-4" />
          </Button>
        </nav>
      )}

      {dialog && (
        <TeamCatalogDialog
          key={`${contextKey}:${dialog.entry.id}`}
          entry={dialog.entry}
          rows={rows}
          career={data?.career ?? null}
          state={data?.state ?? null}
          contracts={data?.contracts ?? []}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

function TeamCatalogCard({
  entry,
  onOpen,
  contextReady,
}: {
  entry: TeamsCatalogEntry
  onOpen: () => void
  contextReady: boolean
}) {
  const participationLabel =
    entry.participation === 'in'
      ? 'Nesta temporada'
      : entry.participation === 'out'
        ? 'Fora desta temporada'
        : contextReady
          ? 'Participação a confirmar'
          : null

  return (
    <article className="unv-card">
      <div className="unv-card-head">
        <img
          className="unv-card-logo"
          src={assetsResolver.teamSmallLogo(entry.id)}
          alt={`Logo reduzido de ${entry.nome}`}
          width={48}
          height={48}
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = assetsResolver.teamEmblem(entry.id)
          }}
        />
        <div className="unv-card-titlebox">
          <h2 className="unv-card-name">{entry.nome}</h2>
          <p className="unv-card-country">
            <CountryFlag codigo={entry.codigoPais} /> {entry.pais}
          </p>
        </div>
        {entry.managedByUser && (
          <span className="unv-card-managed">
            <UserCheck className="h-3 w-3" /> Sua equipe
          </span>
        )}
      </div>

      <div className="unv-card-car">
        <img
          src={assetsResolver.teamCar(entry.id)}
          alt={`Carro da equipe ${entry.nome}`}
          loading="lazy"
          onError={(event) => {
            event.currentTarget.src = assetsResolver.teamEmblem(entry.id)
          }}
        />
      </div>

      <div className="unv-card-meta">
        <span className="unv-card-code">Código {entry.codigo}</span>
        {participationLabel && (
          <span className={`unv-card-participation is-${entry.participation}`}>
            {participationLabel}
          </span>
        )}
        {entry.engineLabel && (
          <span className="unv-card-engine">
            Motor:{' '}
            {entry.engineLabelSource === 'registry' ? (
              <em>{entry.engineLabel} (cadastro)</em>
            ) : (
              entry.engineLabel
            )}
          </span>
        )}
      </div>

      <Button type="button" className="unv-card-action" onClick={onOpen}>
        Ver equipe
      </Button>
    </article>
  )
}

function TeamCatalogDialog({
  entry,
  rows,
  career,
  state,
  contracts,
  onClose,
}: {
  entry: TeamsCatalogEntry
  rows: UniverseTeamRow[]
  career: import('@/services/career').CareerRecord | null
  state: import('@/services/career').CareerStateRecord | null
  contracts: import('@/services/driverMarketService').DriverContractRecord[]
  onClose: () => void
}) {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const row = rows.find((candidate) => candidate.id === entry.id) ?? null
  const participating = entry.participation === 'in' && row !== null
  const selectedSeat = row?.seats.find(
    (seat) => seat.status === 'confirmed' && seat.driver?.id === selectedDriverId,
  )
  const isReserve = row?.lineupOverride.reserveDriver?.id === selectedDriverId
  const selectedDriver =
    selectedSeat?.driver ?? (isReserve ? row?.lineupOverride.reserveDriver : null)
  const selectedContract =
    selectedSeat?.contract ?? (isReserve ? row?.lineupOverride.reserveDriverContract : undefined)

  useEffect(() => {
    if (selectedDriverId && !selectedDriver) setSelectedDriverId(null)
  }, [selectedDriverId, selectedDriver])

  const engineLabel = participating
    ? row?.engineSupplier || 'Motor não informado'
    : entry.engineLabel
      ? entry.engineLabelSource === 'registry'
        ? `${entry.engineLabel} (cadastro)`
        : entry.engineLabel
      : 'Motor (cadastro) não informado'

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
        <DialogTitle className="sr-only">Ficha de {entry.nome}</DialogTitle>
        <DialogDescription className="sr-only">
          {career
            ? participating
              ? `Participante da temporada ${career.current_year} da carreira ${career.name}.`
              : 'Não participa desta temporada da carreira ativa — consulta de cadastro.'
            : 'Consulta de catálogo, sem carreira ativa.'}
        </DialogDescription>

        {!participating && (
          <p className="unv-dialog-note">
            {career
              ? 'Não participa desta temporada'
              : 'Modo catálogo: selecione uma carreira para consultar participação e escalação.'}
          </p>
        )}

        <TeamTechnicalCard
          team={entry.team}
          career={participating ? career : null}
          contracts={participating ? contracts : []}
          careerState={participating ? state : null}
          engineLabel={engineLabel}
          lineupOverride={participating ? row?.lineupOverride : undefined}
          readOnly
          disableAutoLoad={!participating}
          onClose={onClose}
          onSelectDriver={(driver) => setSelectedDriverId(driver.id)}
        />

        {participating && selectedDriver && row && (
          <div className="space-y-4">
            <Button type="button" variant="outline" onClick={() => setSelectedDriverId(null)}>
              <ArrowLeftIcon /> Voltar à equipe
            </Button>
            <DriverTechnicalCard
              key={selectedDriver.id}
              driver={selectedDriver}
              career={career}
              contracts={contracts}
              careerState={state}
              lineupOverride={{
                driverId: selectedDriver.id,
                currentTeamId: row.id,
                currentTeamName: row.nome,
                currentTeamCode: row.codigo,
                currentTeamColor: row.corPrimaria,
                role: isReserve ? 'RESERVE' : selectedSeat?.slot === 1 ? 'PRIMARY_1' : 'PRIMARY_2',
                statusLabel: 'Contratado',
                isContracted: true,
                contractSummary:
                  selectedContract &&
                  Number.isFinite(selectedContract.salary_annual) &&
                  Number.isFinite(selectedContract.start_season) &&
                  Number.isFinite(selectedContract.end_season)
                    ? {
                        salaryAnnual: selectedContract.salary_annual,
                        durationYears:
                          selectedContract.end_season - selectedContract.start_season + 1,
                        endSeason: selectedContract.end_season,
                        buyoutClause: Number.isFinite(selectedContract.buyout_clause)
                          ? selectedContract.buyout_clause
                          : undefined,
                      }
                    : undefined,
              }}
              readOnly
              onClose={onClose}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function ArrowLeftIcon() {
  return <ChevronLeft className="mr-2 h-4 w-4" />
}
