import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { type CareerRecord } from '@/services/career'
import { RdNextSeasonTab } from '@/components/team/rd/RdNextSeasonTab'
import { RdFabricationTab } from '@/components/team/rd/RdFabricationTab'
import { RdProjectsTab } from '@/components/team/rd/RdProjectsTab'
import { RdVersionsTab } from '@/components/team/rd/RdVersionsTab'

import { rdService, type RdStateResponse } from '@/services/rdService'

type RdProjectsArea = 'projetos' | 'versoes' | 'fabricacao' | 'proxima-temporada'

interface TeamProjectsPageProps {
  career: CareerRecord | null
}

export function TeamProjectsPage({ career }: TeamProjectsPageProps) {
  const navigate = useNavigate()
  const [data, setData] = useState<RdStateResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [area, setArea] = useState<RdProjectsArea>('projetos')

  const refresh = useCallback(async () => {
    if (!career) return
    setLoading(true)
    try {
      const state = await rdService.getState(career.id)
      setData(state)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao carregar o pipeline de P&D.')
    } finally {
      setLoading(false)
    }
  }, [career])

  useEffect(() => {
    void refresh()
  }, [refresh])

  if (loading && !data) {
    return <p className="text-sm text-muted-foreground">Carregando pipeline de P&D…</p>
  }

  const areas: Array<{ id: RdProjectsArea; label: string }> = [
    { id: 'projetos', label: 'Projetos' },
    { id: 'versoes', label: 'Versões de Projeto' },
    { id: 'fabricacao', label: 'Fabricação' },
    { id: 'proxima-temporada', label: 'Próxima Temporada' },
  ]

  return (
    <div className="space-y-4">
      <nav className="apx2car-projects-nav" aria-label="Áreas de engenharia">
        {areas.map((a) => (
          <button
            key={a.id}
            type="button"
            className={cn('apx2car-projects-nav__btn', area === a.id && 'is-active')}
            aria-current={area === a.id ? 'page' : undefined}
            onClick={() => setArea(a.id)}
          >
            {a.label}
          </button>
        ))}
        <button
          type="button"
          className="apx2car-projects-nav__btn apx2car-projects-nav__btn--back"
          onClick={() => navigate('/equipe')}
          aria-label="Voltar para Minha Equipe"
          style={{ marginLeft: 'auto' }}
        >
          <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
          Minha Equipe
        </button>
      </nav>

      {area === 'versoes' && (
        <section className="apx2car-projects-area" aria-label="Versões de Projeto">
          {career ? (
            <RdVersionsTab careerId={career.id} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Carreira indisponível — não é possível consultar versões de projeto.
            </p>
          )}
        </section>
      )}

      {area === 'proxima-temporada' && (
        <section className="apx2car-projects-area" aria-label="Próxima Temporada">
          {career ? (
            <RdNextSeasonTab careerId={career.id} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Carreira indisponível — não é possível consultar a próxima temporada.
            </p>
          )}
        </section>
      )}

      {area === 'fabricacao' && (
        <section className="apx2car-projects-area" aria-label="Fabricação">
          {career ? (
            <RdFabricationTab careerId={career.id} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Carreira indisponível — não é possível exibir custos de fabricação.
            </p>
          )}
        </section>
      )}

      {area === 'projetos' && (
        <section className="apx2car-projects-area" aria-label="Projetos">
          {career ? (
            <RdProjectsTab careerId={career.id} />
          ) : (
            <p className="text-sm text-muted-foreground">
              Carreira indisponível — não é possível consultar projetos de P&D.
            </p>
          )}
        </section>
      )}
    </div>
  )
}
