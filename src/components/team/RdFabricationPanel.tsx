import { useEffect, useState } from 'react'
import { Lock } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  fetchSpecificationsActivation,
  formatCost,
  SPECIFICATION_FAMILY_LABELS,
  technicalImageUrl,
} from '@/components/team/rdProjectsViews'
import {
  CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS,
  type ChassisComponentCostKey,
} from '@/config/economyComponentCosts'

/**
 * Painel D2-B2 — Fabricação (informativo).
 * Nenhuma ordem de fabricação é criada nesta etapa — apenas o custo nominal
 * por unidade (config canônica) e o aviso de comando indisponível até a etapa E.
 */
export function RdFabricationPanel({ careerId }: { careerId: string }) {
  const [activation, setActivation] = useState<{
    ok: boolean
    enabled: boolean
    reason?: string
  } | null>(null)

  useEffect(() => {
    let alive = true
    fetchSpecificationsActivation().then((res) => {
      if (alive) setActivation(res)
    })
    return () => {
      alive = false
    }
  }, [careerId])

  const families = Object.entries(CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS) as [
    ChassisComponentCostKey,
    number,
  ][]

  return (
    <div className="apx2rd-fab">
      <div className="apx2rd-fab__notice" role="status">
        <p className="apx2rd-fab__notice-title">Fabricação ainda não integrada</p>
        <p className="apx2rd-fab__notice-text">
          O comando de fabricação fica indisponível até a conclusão da etapa E do plano
          APEX&nbsp;2.01. Nenhuma ordem ou despesa é criada nesta tela — abaixo, apenas o custo
          nominal de referência por unidade de cada família.
        </p>
      </div>
      <div className="apx2rd-fab__grid">
        {families.map(([key, cost]) => {
          const imageUrl = technicalImageUrl(key)
          return (
            <article key={key} className="apx2rd-fab__card">
              <div className="apx2rd-fab__media">
                <img
                  src={imageUrl}
                  alt={`Imagem técnica original — ${SPECIFICATION_FAMILY_LABELS[key] ?? key}`}
                  width={280}
                  height={160}
                  loading="lazy"
                />
              </div>
              <div className="apx2rd-fab__body">
                <h4 className="apx2rd-fab__name">{SPECIFICATION_FAMILY_LABELS[key] ?? key}</h4>
                <p className="apx2rd-fab__cost">{formatCost(cost)}</p>
                <p className="apx2rd-fab__cost-hint">custo nominal por unidade</p>
              </div>
            </article>
          )
        })}
      </div>
      <div className="apx2rd-fab__command" aria-live="polite">
        <Button type="button" disabled className="apx2rd-fab__command-btn" aria-disabled="true">
          <Lock className="apx2rd-fab__command-icon" aria-hidden="true" />
          Fabricar componente — indisponível
        </Button>
        <p className="apx2rd-fab__command-hint">
          {activation && !activation.enabled
            ? 'Pipeline de especificações desativado no ambiente (flag do servidor).'
            : 'Aguardando a etapa E para liberar o comando de fabricação.'}
        </p>
      </div>
    </div>
  )
}
