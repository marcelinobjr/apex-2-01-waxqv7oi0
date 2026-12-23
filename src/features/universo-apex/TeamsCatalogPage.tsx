// UX-UNI-01B.1 — Universo APEX / Catálogo de Equipes (/equipes).
// Consulta somente-leitura: o contexto da carreira ativa vem de useUniverseData
// (GETs diretos tipados — nunca getCareerState/listContracts, que inicializam
// F2/F3 ou engolem erros). Participação apenas por teams_config_frozen (ID
// estável); desconhecido nunca vira "fora". Nenhuma ação aqui grava dados.
// CSS exclusivo: classes .unvc-* em src/design-system/universo-apex-catalog.css.
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { ChevronLeft, ChevronRight, RefreshCw, UserCheck } from 'lucide-react'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import { CountryFlag } from '@/components/career/CountryFlag'
import { UniverseApexSubnav } from './UniverseApexSubnav'
import { useUniverseData } from './useUniverseData'
import type { UniverseTeamRow } from './universeGridModel'
import {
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
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { DriverContractRecord } from '@/services/driverMarketService'

const FILTER_OPTIONS: { value: TeamsCatalogFilter; label: string }[] = [
  { value: 'all', label: 'Todas' },
  { value: 'in', label: 'Nesta temporada' },
  { value: 'out', label: 'Fora desta temporada' },
]

export function TeamsCatalogPage() {
  const { status, data, rows, error, reload } = useUniverseData()

  const [filter, setFilter] = useState<TeamsCatalogFilter>('all')
  const [query, setQuery] = useState('')
  const [country, setCountry] = useState('')
  const [page, setPage] = useState(1)
  const [dialog, setDialog] = useState<TeamsCatalogEntry | null>(null)

  // E9: troca de carreira/temporada descarta o contexto anterior (fecha ficha e
  // limpa filtros); fechar a ficha sozinha NÃO passa por aqui.
  const careerKey = data?.career ? `${data.career.id}:${data.career.current_year}` : ''
  useEffect(() => {
    setDialog(null)
    setFilter('all')
    setQuery('')
    setCountry('')
    setPage(1)
  }, [careerKey])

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

  const hasCareer = status === 'ready' && !!data?.career

  return (
    <div className="unvc-page">
      <UniverseApexSubnav section="teams" />

      <header className="unvc-header">
        <p className="unvc-eyebrow">UNIVERSO APEX</p>
        <h1 className="unvc-title">Equipes</h1>
        <p className="unvc-description">
          Catálogo completo das equipes do APEX — participantes da carreira ativa e demais
          construtores registrados na base oficial.
        </p>
      </header>

      <section className="unvc-context" aria-live="polite">
        {status === 'loading' && (
          <p className="unvc-context-note">Carregando contexto da carreira…</p>
        )}
        {status === 'error' && (
          <div className="unvc-context-error">
            <p>{error ?? 'Não foi possível carregar o contexto da carreira.'}</p>
            <Button type="button" variant="outline" size="sm" onClick={reload}>
              <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
            </Button>
          </div>
        )}
        {status === 'ready' && !data?.career && (
          <div className="unvc-context-note">
            <p>Selecione uma carreira para consultar a participação na temporada.</p>
            <Button asChild variant="outline" size="sm">
              <Link to="/carreiras">Ir para Carreiras</Link>
            </Button>
          </div>
        )}
        {hasCareer && data?.career && (
          <p className="unvc-context-note">
            Carreira <strong>{data.career.name}</strong> · temporada {data.career.current_year}
          </p>
        )}
      </section>

      <section className="unvc-toolbar" aria-label="Filtros do catálogo de equipes">
        <div className="unvc-filters" role="group" aria-label="Participação na temporada">
          {FILTER_OPTIONS.map((option) => {
            const disabled = option.value !== 'all' && !hasCareer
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
                className={`unvc-filter-chip${filter === option.value ? ' is-active' : ''}`}
                disabled={disabled}
                aria-pressed={filter === option.value}
                onClick={() => {
                  setFilter(option.value)
                  setPage(1)
                }}
              >
                {option.label}
                {count !== null && <span className="unvc-filter-count">{count}</span>}
              </button>
            )
          })}
        </div>

        <div className="unvc-search-row">
          <label className="unvc-search-field">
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
          <label className="unvc-country-field">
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

      <section aria-live="polite" className="unvc-results-meta">
        <p>
          {filtered.length} {filtered.length === 1 ? 'resultado' : 'resultados'}
          {filter !== 'all' && hasCareer
            ? ` · ${filter === 'in' ? 'nesta temporada' : 'fora desta temporada'}`
            : ''}
        </p>
        <p className="unvc-page-info">
          Página {pagination.page} de {pagination.totalPages}
        </p>
      </section>

      {filtered.length === 0 ? (
        <div className="unvc-empty">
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
        <ul className="unvc-team-grid">
          {pagination.items.map((entry) => (
            <li key={entry.id}>
              <TeamCatalogCard
                entry={entry}
                onOpen={() => setDialog(entry)}
                hasCareer={hasCareer}
              />
            </li>
          ))}
        </ul>
      )}

      {pagination.totalPages > 1 && (
        <nav className="unvc-pagination" aria-label="Paginação do catálogo">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pagination.page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            <ChevronLeft className="h-4 w-4" /> Anterior
          </Button>
          <span className="unvc-pagination-status">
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
          key={`${careerKey}:${dialog.id}`}
          entry={dialog}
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
  hasCareer,
}: {
  entry: TeamsCatalogEntry
  onOpen: () => void
  hasCareer: boolean
}) {
  const participationLabel =
    entry.participation === 'in'
      ? 'Nesta temporada'
      : entry.participation === 'out'
        ? 'Fora desta temporada'
        : null // desconhecido nunca é rotulado como "fora"

  return (
    <article className={`unvc-card${entry.managedByUser ? ' is-managed' : ''}`}>
      <div className="unvc-card-head">
        <img
          className="unvc-card-logo"
          src={assetsResolver.teamSmallLogo(entry.id)}
          alt={`Logo reduzido de ${entry.nome}`}
          width={44}
          height={44}
          loading="lazy"
        />
        <div className="unvc-card-titlebox">
          <h2 className="unvc-card-name">{entry.nome}</h2>
          <p className="unvc-card-country">
            <CountryFlag codigo={entry.codigoPais} /> {entry.pais}
          </p>
        </div>
        {entry.managedByUser && (
          <span className="unvc-card-managed">
            <UserCheck className="h-3 w-3" /> Sua equipe
          </span>
        )}
      </div>

      <div className="unvc-card-car">
        <img
          src={assetsResolver.teamCar(entry.id)}
          alt={`Carro da equipe ${entry.nome}`}
          loading="lazy"
        />
      </div>

      <div className="unvc-card-meta">
        <span className="unvc-card-code">Código {entry.codigo}</span>
        {participationLabel && hasCareer && (
          <span className={`unvc-card-participation is-${entry.participation}`}>
            {participationLabel}
          </span>
        )}
        {entry.engineLabel && (
          <span className="unvc-card-engine">
            {entry.engineLabelSource === 'registry'
              ? `Motor (cadastro): ${entry.engineLabel}`
              : `Motor: ${entry.engineLabel}`}
          </span>
        )}
      </div>

      <Button type="button" className="unvc-card-action" onClick={onOpen}>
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
  career: CareerRecord | null
  state: CareerStateRecord | null
  contracts: DriverContractRecord[]
  onClose: () => void
}) {
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null)
  const row = rows.find((candidate) => candidate.id === entry.id) ?? null
  const participating = entry.participation === 'in' && row !== null && career !== null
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

  // Participante: motor efetivo da temporada; não participante: rótulo
  // explícito de cadastro — nunca motor de carreira emprestado.
  const engineLabel = participating
    ? row?.engineSupplier || 'Motor não informado'
    : entry.engineLabel
      ? `Motor (cadastro): ${entry.engineLabel}`
      : 'Motor (cadastro) não informado'

  const note = participating
    ? null
    : entry.participation === 'out'
      ? 'Não participa desta temporada'
      : career
        ? 'Participação não confirmada — o snapshot da temporada está incompleto.'
        : 'Modo catálogo: selecione uma carreira para consultar participação e escalação.'

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-4xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
        <DialogTitle className="sr-only">Ficha de {entry.nome}</DialogTitle>
        <DialogDescription className="sr-only">
          {career
            ? participating
              ? `Participante da temporada ${career.current_year} da carreira ${career.name}.`
              : 'Consulta de cadastro — sem vínculo confirmado com esta temporada.'
            : 'Consulta de catálogo, sem carreira ativa.'}
        </DialogDescription>

        {note && <p className="unvc-dialog-note">{note}</p>}

        <TeamTechnicalCard
          team={entry.team}
          career={career}
          contracts={career ? contracts : []}
          careerState={career ? state : null}
          engineLabel={engineLabel}
          lineupOverride={participating ? row?.lineupOverride : undefined}
          disableAutoLoad
          onClose={onClose}
          onSelectDriver={participating ? (driver) => setSelectedDriverId(driver.id) : undefined}
        />

        {participating && selectedDriver && row && (
          <div className="unvc-driver-section">
            <Button type="button" variant="outline" onClick={() => setSelectedDriverId(null)}>
              <ChevronLeft className="mr-2 h-4 w-4" /> Voltar à equipe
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
