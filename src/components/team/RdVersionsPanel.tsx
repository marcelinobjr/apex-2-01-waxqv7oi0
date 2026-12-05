import { useCallback, useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { SPECIFICATION_RELEASE_STATE_LABELS } from '@/services/componentSpecificationRegistry'
import { rdTargetComponentLabels } from '@/services/rdTargetComponentPolicy'
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import { technicalImageUrl } from '@/services/assetsResolver'
import {
  fetchCareerSpecifications,
  fetchSpecificationsActivation,
  formatCost,
  toViewSpec,
  RdSpecsEmptyState,
  RdSpecsErrorState,
  RdSpecsLoadingState,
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

  useEffect(() => {
    let alive = true
    setState({ status: 'loading', specs: [], errorMessage: '' })
    fetchCareerSpecifications({ careerId, teamId, seasonYear })
      .then((next) => {
        if (alive) setState(next)
      })
      .catch(() => {
        if (alive) {
          setState({
            status: 'error',
            specs: [],
            errorMessage: 'Falha ao consultar especificações técnicas. Tente novamente.',
          })
        }
      })
    return () => {
      alive = false
    }
  }, [careerId, teamId, seasonYear, reloadToken])

  if (state.status === 'loading') {
    return <RdSpecsLoadingState message="Consultando especificações da carreira…" />
  }
  if (state.status === 'error') {
    return (
      <RdSpecsErrorState
        message={state.errorMessage}
        onRetry={() => setReloadToken((t) => t + 1)}
      />
    )
  }
  if (state.status === 'empty') {
    return (
      <RdSpecsEmptyState
        title="Nenhuma especificação registrada"
        message="Os projetos de P&D desta carreira ainda não geraram versões técnicas de componentes."
      />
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
            <dd>{cost != null ? formatCost(cost) : 'Indisponível'}</dd>
          </div>
        </dl>
      </div>
    </article>
  )
}
