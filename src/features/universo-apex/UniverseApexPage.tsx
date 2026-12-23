import { useMemo, useState } from 'react'
import { useUniverseData } from './useUniverseData'
import { UniverseApexSubnav, type UniverseApexSection } from './UniverseApexSubnav'
import { UniverseTeamCard } from './UniverseTeamCard'
import { UniversePlaceholder } from './UniversePlaceholder'
import { TeamDialogById } from './TeamDialogById'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

const PAGE_SIZE = 6

interface UniverseApexPageProps {
  initialSection?: UniverseApexSection
}

export function UniverseApexPage({ initialSection = 'grid' }: UniverseApexPageProps) {
  const { status, data, rows, error } = useUniverseData()
  const [section, setSection] = useState<UniverseApexSection>(initialSection)
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [dialogTeamId, setDialogTeamId] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((r) => r.nome.toLowerCase().includes(q))
  }, [rows, search])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pageRows = useMemo(
    () => filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtered, safePage],
  )

  useEffect(() => {
    setPage(1)
  }, [search])

  if (status === 'loading') {
    return (
      <div className="unv-shell motion-safe:animate-in fade-in" aria-busy="true" aria-live="polite">
        <div className="unv-loadingwrap">
          <Skeleton className="unv-skel" />
          <Skeleton className="unv-skel" />
          <Skeleton className="unv-skel" />
        </div>
        <p className="sr-only">Carregando Universo APEX…</p>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="unv-shell" role="alert">
        <div className="unv-errorwrap">
          <h2 className="unv-errorwrap__title">Falha ao carregar o Universo APEX</h2>
          <p className="unv-errorwrap__desc">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div className="unv-shell">
      <header className="unv-head">
        <p className="unv-head__eyebrow">Universo APEX</p>
        <h1 className="unv-head__title">
          {section === 'grid' ? 'Grid da Temporada' : sectionLabel(section)}
        </h1>
        <p className="unv-head__desc">{sectionDesc(section, data)}</p>
      </header>

      <UniverseApexSubnav section={section} onSectionChange={setSection} />

      {section === 'grid' && (
        <section aria-label="Grid da Temporada" className="unv-gridsec">
          <div className="unv-toolbar">
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar equipe pelo nome…"
              aria-label="Buscar equipe pelo nome"
              className="unv-search"
            />
            <span className="unv-count" aria-live="polite">
              {filtered.length} {filtered.length === 1 ? 'equipe' : 'equipes'}
              {data?.career ? ` · ${data.career.career_name ?? 'Carreira ativa'}` : ''}
            </span>
          </div>

          {filtered.length === 0 ? (
            <div className="unv-empty">
              <p className="unv-empty__title">Nenhuma equipe encontrada</p>
              <p className="unv-empty__desc">
                Ajuste a busca ou verifique se há uma carreira ativa.
              </p>
            </div>
          ) : (
            <ul className="unv-grid">
              {pageRows.map((row) => (
                <UniverseTeamCard
                  key={row.id}
                  row={row}
                  managedTeamId={data?.career?.managed_team_id ?? null}
                  onViewTeam={() => setDialogTeamId(row.id)}
                />
              ))}
            </ul>
          )}

          {totalPages > 1 && (
            <nav className="unv-pager" aria-label="Paginação de equipes">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage === 1}
              >
                Anterior
              </Button>
              <span className="unv-pager__label">
                Página {safePage} de {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage === totalPages}
              >
                Próxima
              </Button>
            </nav>
          )}
        </section>
      )}

      {section !== 'grid' && <UniversePlaceholder section={section} />}

      {dialogTeamId && (
        <TeamDialogById teamId={dialogTeamId} onClose={() => setDialogTeamId(null)} />
      )}
    </div>
  )
}

function sectionLabel(section: UniverseApexSection): string {
  switch (section) {
    case 'grid':
      return 'Grid da Temporada'
    case 'teams':
      return 'Equipes'
    case 'drivers':
      return 'Pilotos'
    case 'engines':
      return 'Motores'
    case 'circuits':
      return 'Circuitos'
    default:
      return 'Universo APEX'
  }
}

function sectionDesc(
  section: UniverseApexSection,
  data: ReturnType<typeof useUniverseData>['data'],
): string {
  if (section === 'grid') {
    return data?.career
      ? `As equipes do grid da carreira ${data.career.career_name ?? 'ativa'}.`
      : 'As equipes do grid desta temporada. Inicie ou selecione uma carreira para ver os dados da sua sessão.'
  }
  return 'Seção em preparação para as próximas rodadas do Universo APEX.'
}
