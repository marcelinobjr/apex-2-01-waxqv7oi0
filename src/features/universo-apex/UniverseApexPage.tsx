import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useUniverseData } from './useUniverseData'
import { filterUniverseRows } from './universeGridModel'
import { paginateUniverseRows, universeContextLabel } from './universeGridView'
import { UniverseApexSubnav } from './UniverseApexSubnav'
import { UniverseTeamCard } from './UniverseTeamCard'
import { TeamDialogById } from './TeamDialogById'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

export function UniverseApexPage() {
  const { status, data, rows, error, reload, summary, contextKey } = useUniverseData()
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [dialogTeamId, setDialogTeamId] = useState<string | null>(null)
  const filtered = useMemo(() => filterUniverseRows(rows, search), [rows, search])
  const pagination = useMemo(() => paginateUniverseRows(filtered, page), [filtered, page])
  const selectedRow = rows.find((row) => row.id === dialogTeamId)
  const career = data?.career
  const hasGrid = status === 'ready' && !!career && !summary.gridUnavailable

  useEffect(() => {
    setSearch('')
    setPage(1)
    setDialogTeamId(null)
  }, [contextKey])

  return (
    <div className="unv-shell">
      <header className="unv-head">
        <div>
          <p className="unv-head__eyebrow">Explore o mundo do automobilismo</p>
          <h1 className="unv-head__title">Universo APEX</h1>
          <p className="unv-head__desc">Equipes, pilotos, motores e circuitos do seu universo.</p>
        </div>
        {career && <span className="unv-context">{universeContextLabel(career)}</span>}
      </header>

      <UniverseApexSubnav section="grid" />

      <section
        aria-labelledby="unv-grid-title"
        className="unv-gridsec"
        aria-busy={status === 'loading'}
      >
        <div className="unv-toolbar">
          <div className="unv-grid-heading">
            <h2 id="unv-grid-title">Grid da Temporada</h2>
            {hasGrid && (
              <p className="unv-summary" aria-live="polite">
                {summary.teamCount} equipes · {summary.driverCount} pilotos titulares
                {summary.isPartial ? ' identificados' : ''} · {summary.supplierCount} fornecedores
                de motor
                {summary.isPartial ? ' identificados' : ''}
              </p>
            )}
          </div>
          {hasGrid && (
            <div className="unv-searchwrap">
              <Input
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
                placeholder="Buscar equipe, piloto ou motor…"
                aria-label="Buscar por equipe, código, país, piloto, sigla ou motor"
                className="unv-search"
              />
              {search && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearch('')
                    setPage(1)
                  }}
                >
                  Limpar
                </Button>
              )}
            </div>
          )}
        </div>

        {status === 'loading' && (
          <div className="unv-loadingwrap" role="status">
            <p className="sr-only">Carregando o grid da carreira…</p>
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="unv-skel" />
            ))}
          </div>
        )}

        {status === 'error' && (
          <div className="unv-errorwrap" role="alert">
            <h3 className="unv-errorwrap__title">Não foi possível carregar o Grid</h3>
            <p className="unv-errorwrap__desc">{error}</p>
            <Button type="button" variant="outline" onClick={reload}>
              Tentar novamente
            </Button>
          </div>
        )}

        {status === 'ready' && !career && (
          <div className="unv-empty">
            <h3 className="unv-empty__title">Selecione uma carreira para ver o Grid</h3>
            <p className="unv-empty__desc">
              Os catálogos acima continuam disponíveis para consulta.
            </p>
            <Button asChild variant="outline">
              <Link to="/carreiras">Abrir Carreiras</Link>
            </Button>
          </div>
        )}

        {status === 'ready' && career && summary.gridUnavailable && (
          <div className="unv-empty" role="status">
            <h3 className="unv-empty__title">Grid da temporada indisponível</h3>
            <p className="unv-empty__desc">
              Não foi possível identificar a lista de participantes desta carreira.
            </p>
            <Button type="button" variant="outline" onClick={reload}>
              Tentar novamente
            </Button>
          </div>
        )}

        {hasGrid && (
          <>
            {summary.isPartial && (
              <p className="unv-notice" role="status">
                Alguns dados da carreira estão incompletos. Pilotos e motores pendentes estão
                identificados nos cartões.
              </p>
            )}
            {search.trim() && (
              <p className="unv-count" aria-live="polite">
                {filtered.length}{' '}
                {filtered.length === 1 ? 'equipe encontrada' : 'equipes encontradas'} para esta
                busca.
              </p>
            )}
            {filtered.length === 0 ? (
              <div className="unv-empty">
                <h3 className="unv-empty__title">Nenhuma equipe encontrada</h3>
                <p className="unv-empty__desc">
                  Tente outro nome, sigla, país ou fornecedor de motor.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setSearch('')
                    setPage(1)
                  }}
                >
                  Limpar busca
                </Button>
              </div>
            ) : (
              <>
                <ul className="unv-grid">
                  {pagination.rows.map((row) => (
                    <UniverseTeamCard
                      key={`${contextKey}:${row.id}`}
                      row={row}
                      managedTeamId={career?.managed_team_id ?? null}
                      onViewTeam={() => setDialogTeamId(row.id)}
                    />
                  ))}
                </ul>
                <nav className="unv-pager" aria-label="Paginação de equipes">
                  <span className="unv-pager__range" aria-live="polite">
                    Equipes {pagination.first}–{pagination.last} de {pagination.total}
                  </span>
                  <div className="unv-pager__controls">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPage(pagination.page - 1)}
                      disabled={pagination.page === 1}
                    >
                      Anterior
                    </Button>
                    <span className="unv-pager__label">
                      Página {pagination.page} de {pagination.totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPage(pagination.page + 1)}
                      disabled={pagination.page === pagination.totalPages}
                    >
                      Próxima
                    </Button>
                  </div>
                </nav>
              </>
            )}
          </>
        )}
      </section>

      {status === 'ready' && data && career && selectedRow?.team && (
        <TeamDialogById
          key={`${contextKey}:${selectedRow.id}`}
          row={selectedRow}
          data={data}
          onClose={() => setDialogTeamId(null)}
        />
      )}
    </div>
  )
}
