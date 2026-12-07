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
import {
  resolveEmergencyAvailability,
  type EmergencyWindowFacts,
  type EmergencyQueueOrderLike,
} from '@/services/emergencyFabricationAvailability'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { CareerStateRecord } from '@/services/career'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'

/**
 * APEX 2.01 — E4.3B.2a — RESUMO DA FABRICAÇÃO EMERGENCIAL (somente leitura).
 *
 * Apresenta, com detalhes em ÂMBAR, a modalidade emergencial da Política
 * Industrial V1: imagem técnica, família, especificação liberada, quantidade
 * FIXA de 1 unidade, custo convencional, acréscimo de 50% e custo emergencial
 * total (sempre via planEmergencyFabrication/industrialPolicy — nenhuma
 * constante financeira duplicada), entrega imediata, 0 pontos de capacidade,
 * limite de 1 por equipe por GP e incidência integral no teto.
 *
 * MUDANÇA DESTA ETAPA (E4.3B.2a): as condições deixaram de ser "a verificar"
 * fixo. Agora vêm de resolveEmergencyAvailability, que só marca uma condição
 * como atendida quando há EVIDÊNCIA REAL no estado carregado pela tela-mãe
 * (estoque físico, fila industrial do GP, calendário). Sem evidência, continua
 * "a verificar" — o que não é presumido não é afirmado.
 *
 * NENHUMA chamada, ordem, débito ou unidade nesta etapa: o botão apenas abre
 * o diálogo de revisão. O acionamento é a E4.3B.2b.
 */

export interface RdEmergencyFabricationSummaryProps {
  family: ChassisComponentCostKey | null
  selectedSpec: RdVersionsState['specs'][number] | null
  specsLoading: boolean
  specsUnavailable: boolean
  careerState: CareerStateRecord | null
  gateDisabled: boolean
  /** Estoque físico real da família (null = inventário não consultado). */
  hasEligibleReserve: boolean | null
  /** Fila industrial real do GP (null = não consultável com o gate atual). */
  queue: readonly EmergencyQueueOrderLike[] | null
  /** Janela operacional derivada do calendário real (null = não consultado). */
  window: EmergencyWindowFacts | null
  /** Parque fechado declarado pela tela-mãe. */
  parcFerme: boolean
  /** Abre o diálogo de confirmação (E4.3B.2a — apenas visual). */
  onOpenConfirm?: () => void
}

export function RdEmergencyFabricationSummary({
  family,
  selectedSpec,
  specsLoading,
  specsUnavailable,
  careerState,
  gateDisabled,
  hasEligibleReserve,
  queue,
  window,
  parcFerme,
  onOpenConfirm,
}: RdEmergencyFabricationSummaryProps) {
  const familyLabel = family ? SPECIFICATION_FAMILY_LABELS[family] : null
  const imageUrl = family ? technicalImageUrl(family) : null

  // Custos EXCLUSIVAMENTE pelo motor canônico (industrialPolicy).
  const conventionalCost = family ? getUnitFabricationCost(family) : null

  // Elegibilidade a partir de EVIDÊNCIA real (E4.3B.2a) — nunca de contexto
  // chumbado. Sem dado, a condição é "a verificar"; nenhuma é presumida.
  const availability = useMemo(
    () =>
      resolveEmergencyAvailability({
        hasEligibleReserve,
        queue,
        window,
        specificationSelected: Boolean(selectedSpec),
        parcFerme,
        specificationsLoading: specsLoading,
        specificationsUnavailable: specsUnavailable,
      }),
    [hasEligibleReserve, queue, window, selectedSpec, parcFerme, specsLoading, specsUnavailable],
  )

  const emergencyPlan = useMemo(
    () =>
      family
        ? planEmergencyFabrication({
            componentType: family,
            context: availability.context satisfies EmergencyFabricationContext,
          })
        : null,
    [family, availability],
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

  // Condições EXIBIDAS a partir da resolução por evidência (E4.3B.2a).
  const conditions: Array<{ label: string; state: 'ok' | 'blocked' | 'unknown' }> = [
    ...availability.conditions,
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

  // Só abre a revisão quando há família + especificação e o diálogo existe.
  const canOpenConfirm = Boolean(family && selectedSpec && onOpenConfirm && !gateDisabled)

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
          Revisão da operação
        </Label>
        <ButtonWrapper
          disabled={!canOpenConfirm}
          onClick={canOpenConfirm ? onOpenConfirm : undefined}
        />
        <p id="apx2rd-emg-command" className="apx2rd-emg__command-hint">
          {canOpenConfirm
            ? 'Abre a revisão dos valores e das condições. O acionamento operacional será habilitado na E4.3B.2b.'
            : 'Selecione a família e a especificação liberada para revisar a operação.'}
        </p>
      </div>
    </div>
  )
}

/**
 * Botão da modalidade emergencial (E4.3B.2a).
 *
 * Habilita apenas a ABERTURA do diálogo de revisão — não o acionamento
 * operacional, que continua bloqueado até a E4.3B.2b.
 */
function ButtonWrapper({ disabled, onClick }: { disabled: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      id="apx2rd-emg-command-btn"
      className="apx2rd-emg__command-btn"
      disabled={disabled}
      onClick={onClick}
    >
      Revisar fabricação emergencial
    </button>
  )
}
