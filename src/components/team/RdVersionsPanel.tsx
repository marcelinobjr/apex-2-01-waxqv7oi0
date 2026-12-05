import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  fetchCareerSpecifications,
  toViewSpec,
  type ComponentSpecificationRecord,
  type RdVersionsState,
} from '@/components/team/rdProjectsViews'

/**
 * Painel D2-B2 — Versões de Projeto.
 * Mostra as especificações técnicas reais da carreira/equipe/temporada
 * (coleção component_specifications, hoje vazia) — sem dados fictícios.
 */
export function RdVersionsPanel({
  careerId,
  teamId,
  seasonYear,
}: {
  careerId: string
  teamId?: string
  seasonYear?: number
}) {
  const [state, setState] = useState<RdVersionsState>({
    status: 'loading',
    specs: [],
    errorMessage: '',
  })
  const [reloadToken, setReloadToken] = useState(0)

  const load = useCallback(() => {
    setState({ status: 'loading', specs: [], errorMessage: '' })
    fetchCareerSpecifications({ careerId, teamId, seasonYear })
      .then((next) => setState(next))
      .catch(() => {
        setState({
          status: 'error',
          specs: [],
          errorMessage: 'Falha ao consultar especificações técnicas. Tente novamente.',
        })
      })
  }, [careerId, teamId, seasonYear])

  useEffect(() => {
    void load()
  }, [load, reloadToken])

  if (state.status === 'loading') {
    return (
      <div className="apx2rd-state" role="status" aria-live="polite">
        <p className="apx2rd-state__title">Carregando versões de projeto…</p>
        <p className="apx2rd-state__text">Consultando especificações da carreira.</p>
      </div>
    )
  }
  if (state.status === 'error') {
    return (
      <div className="apx2rd-state apx2rd-state--error" role="alert">
        <p className="apx2rd-state__title">Falha na consulta de especificações</p>
        <p className="apx2rd-state__text">{state.errorMessage}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="apx2rd-state__retry"
          onClick={() => setReloadToken((t) => t + 1)}
        >
          Tentar novamente
        </Button>
      </div>
    )
  }
  if (state.status === 'empty') {
    return (
      <div className="apx2rd-state" role="status">
        <p className="apx2rd-state__title">Nenhuma especificação registrada</p>
        <p className="apx2rd-state__text">
          Os projetos de P&amp;D desta carreira ainda não geraram versões técnicas de componentes.
        </p>
      </div>
    )
  }
  return (
    <div className="apx2rd-versions-grid">
      {state.specs.map((spec) => (
        <SpecificationCard key={spec.id} spec={spec} />
      ))}
    </div>
  )
}

export function SpecificationCard({ spec }: { spec: ComponentSpecificationRecord }) {
  const view = toViewSpec(spec)
  const cost = view.fabricationCostSource === 'unavailable' ? null : view.fabricationCost
  return (
    <article
      className={cn(
        'apx2rd-spec-card',
        view.releaseState === 'LIBERADA' && 'apx2rd-spec-card--released',
      )}
    >
      <div className="apx2rd-spec-card__media">
        <img
          src={view.imageUrl}
          alt={`Imagem técnica original — ${view.familyLabel}`}
          width={320}
          height={200}
          loading="lazy"
        />
      </div>
      <div className="apx2rd-spec-card__body">
        <header className="apx2rd-spec-card__head">
          <span className="apx2rd-spec-card__version">{view.versionLabel}</span>
          <h4 className="apx2rd-spec-card__name">{view.familyLabel}</h4>
        </header>
        <dl className="apx2rd-spec-card__grid">
          <div>
            <dt>Projeto de origem</dt>
            <dd>{view.originProjectId ? 'Projeto de P&D concluído' : '—'}</dd>
          </div>
          <div>
            <dt>Estado de liberação</dt>
            <dd>{view.releaseStateLabel}</dd>
          </div>
          <div>
            <dt>Resultado técnico</dt>
            <dd>{view.technicalResultText || 'Não informado'}</dd>
          </div>
          <div>
            <dt>Custo nominal unitário de fabricação</dt>
            <dd>{cost != null ? `Cr$ ${cost.toLocaleString('pt-BR')}` : 'Indisponível'}</dd>
          </div>
        </dl>
      </div>
    </article>
  )
}
