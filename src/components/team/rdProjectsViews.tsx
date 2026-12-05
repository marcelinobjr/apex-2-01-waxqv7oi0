import { useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  SPECIFICATION_COMPONENT_TYPES,
  type ComponentSpecification,
} from '@/services/componentSpecificationRegistry'
import {
  listComponentSpecifications,
  type ComponentSpecificationRecord,
} from '@/services/componentSpecificationPersistence'
import { rdTargetComponentLabels } from '@/services/rdTargetComponentPolicy'
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'
import { technicalImageUrl } from '@/services/assetsResolver'
import { SPECIFICATION_RELEASE_STATE_LABELS } from '@/services/componentSpecificationRegistry'

/** Chaves de atributos canônicas com rótulo APEX (mesma terminologia do P&D). */
const ATTRIBUTE_LABELS: Record<string, string> = {
  aerodynamics: 'Aerodinâmica',
  aero: 'Aerodinâmica',
  chassis: 'Chassi',
  power: 'Potência',
  reliability: 'Confiabilidade',
  handling: 'Dirigibilidade',
  brakes: 'Freios',
  front_wing: 'Asa dianteira',
  rear_wing: 'Asa traseira',
  sidepods: 'Laterais e radiadores',
  floor: 'Assoalho',
  diffuser: 'Difusor traseiro',
  gearbox: 'Transmissão',
  suspension: 'Suspensão',
}

export function attributeLabel(key: string): string {
  return ATTRIBUTE_LABELS[key] ?? key
}

/** Estados de carregamento/erro/vazio compartilhados pelos painéis D2-B2. */
export function RdSpecsLoadingState({ message }: { message: string }) {
  return (
    <div className="apx2rd-empty" role="status">
      <span className="apx2rd-empty__pulse" aria-hidden="true" />
      <p>{message}</p>
    </div>
  )
}

export function RdSpecsErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="apx2rd-empty apx2rd-empty--error" role="alert">
      <p>{message}</p>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="apx2rd-btn-cyan"
          onClick={onRetry}
        >
          Tentar novamente
        </Button>
      ) : null}
    </div>
  )
}

export function RdSpecsEmptyState({ title, message }: { title: string; message: string }) {
  return (
    <div className="apx2rd-empty" aria-live="polite">
      <p className="apx2rd-empty__title">{title}</p>
      <p className="apx2rd-empty__hint">{message}</p>
    </div>
  )
}

/** Chapa compacta de especificação (página 6 do PDF: cartão compacto, versão identificada). */
export function SpecificationCard({ spec }: { spec: ComponentSpecificationRecord }) {
  const releaseState = spec.releaseState
  const cost =
    CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[spec.componentType as ChassisComponentCostKey]
  const imageUrl = technicalImageUrl(spec.componentType as ChassisComponentCostKey)

  return (
    <article
      className={cn(
        'apx2rd-spec-card',
        releaseState === 'LIBERADA' && 'apx2rd-spec-card--released',
      )}
    >
      <div className="apx2rd-spec-card__media">
        <img
          src={imageUrl}
          alt={`Imagem técnica original — ${spec.componentLabel}`}
          width={320}
          height={200}
          loading="lazy"
        />
      </div>
      <div className="apx2rd-spec-card__body">
        <header className="apx2rd-spec-card__head">
          <span className="apx2rd-spec-card__version">{spec.versionLabel}</span>
          <h4 className="apx2rd-spec-card__name">{spec.componentLabel}</h4>
        </header>
        <dl className="apx2rd-spec-card__grid">
          <div>
            <dt>Projeto de origem</dt>
            <dd>{spec.originProjectId ? 'Projeto de P&D concluído' : '—'}</dd>
          </div>
          <div>
            <dt>Especificação predecessora</dt>
            <dd>{spec.previousSpecificationId ? 'Sim' : '—'}</dd>
          </div>
          <div>
            <dt>Estado de liberação</dt>
            <dd>{SPECIFICATION_RELEASE_STATE_LABELS[releaseState]}</dd>
          </div>
          <div>
            <dt>Investimento em desenvolvimento</dt>
            <dd>
              {spec.developmentInvestment != null
                ? `Cr$ ${spec.developmentInvestment.toLocaleString('pt-BR')}`
                : 'Indisponível'}
            </dd>
          </div>
          <div>
            <dt>Custo nominal de fabricação</dt>
            <dd>{cost != null ? `Cr$ ${cost.toLocaleString('pt-BR')}` : 'Indisponível'}</dd>
          </div>
          <div>
            <dt>Unidades físicas</dt>
            <dd>Indisponível (vínculo na etapa E)</dd>
          </div>
        </dl>
        {spec.affectedAttributes.length > 0 ? (
          <div className="apx2rd-spec-card__attrs">
            <span className="apx2rd-spec-card__attrs-label">Atributos afetados</span>
            <ul>
              {spec.affectedAttributes.map((key) => (
                <li key={key}>{attributeLabel(key)}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </article>
  )
}
