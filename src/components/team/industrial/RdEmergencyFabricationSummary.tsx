import { useMemo } from 'react'
import { Siren } from 'lucide-react'
import { Label } from '@/components/ui/label'
import {
  formatCost,
  SPECIFICATION_FAMILY_LABELS,
  technicalImageUrl,
  type RdVersionsState,
} from '@/components/team/rdProjectsViews'
import {
  planEmergencyFabrication,
  getUnitFabricationCost,
  type EmergencyFabricationContext,
} from '@/services/industrialPolicy'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { CareerStateRecord } from '@/services/career'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'

/**
 * APEX 2.01 — E4.3B.1 — RESUMO DA FABRICAÇÃO EMERGENCIAL (somente leitura).
 *
 * Apresenta, com detalhes em ÂMBAR, a modalidade emergencial da Política
 * Industrial V1: imagem técnica, família, especificação liberada, quantidade
 * FIXA de 1 unidade, custo convencional, acréscimo de 150% (1,5×) e custo
 * emergencial total (sempre via planEmergencyFabrication/industrialPolicy —
 * nenhuma constante financeira duplicada), entrega imediata, 0 pontos de
 * capacidade, limite de 1 por equipe por GP e incidência integral no teto.
 *
 * Elegibilidade EXIBIDA (nunca presumida): cada condição é marcada apenas
 * quando evidenciada pelos dados reais disponíveis; sem evidências, fica
 * "a verificar" (o servidor é a autoridade definitiva).
 *
 * NENHUMA chamada, ordem, débito ou unidade nesta etapa — o botão operacional
 * fica DESABILITADO (acionamento efetivo será a E4.3B.2).
 */

export interface RdEmergencyFabricationSummaryProps {
  family: ChassisComponentCostKey | null
  selectedSpec: RdVersionsState['specs'][number] | null
  specsLoading: boolean
  specsUnavailable: boolean
  careerState: CareerStateRecord | null
  gateDisabled: boolean
}

export function RdEmergencyFabricationSummary({
  family,
  selectedSpec,
  specsLoading,
  specsUnavailable,
  careerState,
  gateDisabled,
}: RdEmergencyFabricationSummaryProps) {
  const familyLabel = family ? SPECIFICATION_FAMILY_LABELS[family] : null
  const imageUrl = family ? technicalImageUrl(family) : null

  // Custos EXCLUSIVAMENTE pelo motor canônico (industrialPolicy) — o custo
  // emergencial é 150% do convencional (ex.: asa dianteira 150.000 → 225.000).
  const conventionalCost = family ? getUnitFabricationCost(family) : null
  const emergencyPlan = useMemo(
    () =>
      family
        ? planEmergencyFabrication({
            componentType: family,
            context: {
              emergencyAlreadyUsedThisGp: false,
              hasEligibleReserve: false,
              specificationReleased: Boolean(selectedSpec),
              operationalWindowOpen: false, // janela real só na E4.3B.2 (sem presumir)
              parcFermé: false,
            } satisfies EmergencyFabricationContext,
          })
        : null,
    [family, selectedSpec],
  )

  // Disponibilidade financeira SOMENTE quando comprovada pelo careerState real.
  const effectiveCash = useMemo(() => {
    if (!careerState) return null
    return calculateEffectiveAvailableCash({
      cashBalance: careerState.cash_balance ?? 0,
      reservedCash: careerState.reserved_cash ?? 0,
    }).effectiveAvailableCash
  }, [careerState])

  const emergencyCost = emergencyPlan?.unitCost ?? null
  const financialOk =
    effectiveCash !== null && emergencyCost !== null && effectiveCash >= emergencyCost

  const conditions: Array<{ label: string; state: 'ok' | 'blocked' | 'unknown' }> = [
    {
      label: 'Especificação técnica previamente liberada',
      state: specsUnavailable
        ? 'unknown'
        : selectedSpec
          ? 'ok'
          : specsLoading
            ? 'unknown'
            : 'blocked',
    },
    {
      label: 'Sem reserva elegível da família no estoque compartilhado',
      state: 'unknown', // inventário físico real só é provado pelo servidor
    },
    {
      label: 'Limite emergencial disponível no GP (1 por equipe por GP)',
      state: 'unknown', // ordens persistidas do GP só são provadas pelo servidor
    },
    {
      label: 'Janela operacional anterior ao início do fim de semana',
      state: 'unknown', // estado persistido da carreira/GP é provado pelo servidor
    },
    {
      label: 'Equipe fora de parque fechado',
      state: 'unknown',
    },
    {
      label: 'Disponibilidade financeira (caixa efetivo) comprovada',
      state: effectiveCash === null || gateDisabled ? 'unknown' : financialOk ? 'ok' : 'blocked',
    },
    {
      label: 'Margem no teto orçamentário para o custo emergencial',
      state:
        careerState?.cost_cap_budget != null && careerState?.cost_cap_spent != null
          ? careerState.cost_cap_budget - careerState.cost_cap_spent >= (emergencyCost ?? 0)
            ? 'ok'
            : 'blocked'
          : 'unknown',
    },
  ]

  return (
    <div className="apx2rd-emg" data-family={family}>
      <div className="apx2rd-emg__badge">
        <Siren className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Modalidade emergencial — Política Industrial V1</span>
      </div>

      <div className="apx2rd-emg__media">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt={`Imagem técnica — ${familyLabel}`}
            width={640}
            height={360}
            loading="lazy"
          />
        ) : (
          <span aria-hidden="true">sem imagem técnica</span>
        )}
      </div>

      <dl className="apx2rd-emg__metrics">
        <div>
          <dt>Família</dt>
          <dd>{familyLabel ?? '—'}</dd>
        </div>
        <div>
          <dt>Especificação liberada</dt>
          <dd>{selectedSpec ? selectedSpec.version_label : '—'}</dd>
        </div>
        <div>
          <dt>Quantidade (fixa)</dt>
          <dd>1 unidade</dd>
        </div>
        <div>
          <dt>Custo convencional</dt>
          <dd>{conventionalCost !== null ? formatCost(conventionalCost) : '—'}</dd>
        </div>
        <div>
          <dt>Acréscimo emergencial (+50%)</dt>
          <dd>
            {emergencyCost !== null && conventionalCost !== null
              ? `+${formatCost(emergencyCost - conventionalCost)}`
              : '—'}
          </dd>
        </div>
        <div className="apx2rd-emg__metrics-total">
          <dt>Custo emergencial total</dt>
          <dd>{emergencyCost !== null ? formatCost(emergencyCost) : '—'}</dd>
        </div>
        <div>
          <dt>Prazo</dt>
          <dd>Entrega imediata</dd>
        </div>
        <div>
          <dt>Capacidade industrial consumida</dt>
          <dd>0 pontos</dd>
        </div>
        <div>
          <dt>Limite</dt>
          <dd>1 unidade por equipe por GP</dd>
        </div>
        <div>
          <dt>Teto orçamentário</dt>
          <dd>Incidência integral</dd>
        </div>
        <div>
          <dt>Caixa efetivo disponível</dt>
          <dd>{effectiveCash !== null && !gateDisabled ? formatCost(effectiveCash) : '—'}</dd>
        </div>
      </dl>

      <div className="apx2rd-emg__conditions">
        <p className="apx2rd-emg__conditions-title">Condições da modalidade</p>
        <ul>
          {conditions.map((condition) => (
            <li
              key={condition.label}
              className={`apx2rd-emg__cond apx2rd-emg__cond--${condition.state}`}
            >
              <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
              <span>{condition.label}</span>
              <span className="apx2rd-emg__cond-tag">
                {condition.state === 'ok'
                  ? 'atendida'
                  : condition.state === 'blocked'
                    ? 'não atendida'
                    : 'a verificar'}
              </span>
            </li>
          ))}
        </ul>
        <p className="apx2rd-emg__conditions-note">
          A elegibilidade definitiva é avaliada pelo servidor na autorização — nada é presumido
          aqui. Unidades de potência estão fora do escopo da modalidade emergencial.
        </p>
      </div>

      <div className="apx2rd-emg__command">
        <Label htmlFor="apx2rd-emg-command" className="apx2rd-emg__command-label">
          Acionamento operacional
        </Label>
        <ButtonWrapper disabled={true} />
        <p id="apx2rd-emg-command" className="apx2rd-emg__command-hint">
          A confirmação financeira e o acionamento do serviço serão habilitados na etapa E4.3B.2.
        </p>
      </div>
    </div>
  )
}

/** Botão operacional da modalidade emergencial — DESABILITADO na E4.3B.1. */
function ButtonWrapper({ disabled }: { disabled: boolean }) {
  return (
    <button
      type="button"
      id="apx2rd-emg-command-btn"
      className="apx2rd-emg__command-btn"
      disabled={disabled}
    >
      Fabricar emergencialmente
    </button>
  )
}
