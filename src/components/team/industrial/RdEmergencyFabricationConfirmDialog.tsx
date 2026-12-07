import { Loader2, Siren } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatCost, SPECIFICATION_FAMILY_LABELS } from '@/components/team/rdProjectsViews'
import { planEmergencyFabrication } from '@/services/industrialPolicy'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'

/**
 * APEX 2.01 — E4.3B.2 — DIÁLOGO DE CONFIRMAÇÃO DA FABRICAÇÃO EMERGENCIAL.
 *
 * Padrão visual dos diálogos da E4.2B, com identidade ÂMBAR para a modalidade
 * emergencial. Exibe componente, especificação, quantidade (1 unidade), custo
 * convencional, acréscimo emergencial de 50%, custo total, saldo financeiro
 * disponível, saldo projetado, impacto no teto orçamentário, prazo (entrega
 * imediata), pontos industriais (0) e a atenção destacada sobre o consumo da
 * disponibilidade emergencial da equipe neste GP.
 *
 * Nenhum valor é inventado: custos via planEmergencyFabrication
 * (industrialPolicy, fonte única), saldo e teto somente quando comprovados
 * pelo careerState real — sem evidência, o campo fica "a verificar".
 */

export interface RdEmergencyFabricationConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  family: ChassisComponentCostKey
  specLabel: string
  careerStateCash: {
    cashBalance: number
    reservedCash: number
    costCapBudget: number
    costCapSpent: number
    reservedCostCap: number
  } | null
  submitting: boolean
  errorMessage: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function RdEmergencyFabricationConfirmDialog({
  open,
  onOpenChange,
  family,
  specLabel,
  careerStateCash,
  submitting,
  errorMessage,
  onConfirm,
  onCancel,
}: RdEmergencyFabricationConfirmDialogProps) {
  const familyLabel = SPECIFICATION_FAMILY_LABELS[family] ?? family

  // Custos EXCLUSIVAMENTE pelo motor canônico — nenhuma constante duplicada.
  const plan = planEmergencyFabrication({
    componentType: family,
    context: {
      emergencyAlreadyUsedThisGp: false,
      hasEligibleReserve: false,
      specificationReleased: true,
      operationalWindowOpen: true,
      parcFermé: false,
    },
  })
  const conventionalCost = plan.unitCost - plan.emergencySurcharge
  const totalCost = plan.unitCost

  const effectiveCash = careerStateCash
    ? calculateEffectiveAvailableCash({
        cashBalance: careerStateCash.cashBalance,
        reservedCash: careerStateCash.reservedCash,
      }).effectiveAvailableCash
    : null
  const projectedCash = effectiveCash !== null ? effectiveCash - totalCost : null

  const availableCap = careerStateCash
    ? careerStateCash.costCapBudget -
      careerStateCash.costCapSpent -
      (careerStateCash.reservedCostCap ?? 0)
    : null
  const capImpactText =
    availableCap === null
      ? null
      : totalCost <= availableCap
        ? `Dentro do teto — após a operação restaria ${formatCost(Math.max(availableCap - totalCost, 0))} de margem.`
        : 'Excede a margem do teto orçamentário — o servidor recusará a operação.'

  const emergencyAvailabilityText =
    'Esta operação consome a disponibilidade de fabricação emergencial da equipe neste GP ' +
    '(1 por equipe por GP) — após a confirmação, não haverá nova fabricação emergencial até o próximo GP.'

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!submitting) onOpenChange(next)
      }}
    >
      <DialogContent className="apx2rd-emg-dialog">
        <DialogHeader>
          <DialogTitle className="apx2rd-emg-dialog__title">
            <Siren className="h-4 w-4" aria-hidden="true" />
            Fabricação emergencial
          </DialogTitle>
          <DialogDescription>
            Revisão final antes do acionamento operacional. A confirmação registra a ordem
            EXCLUSIVAMENTE pelo endpoint canônico do servidor — débito, recibo, entrega da unidade e
            estados são atômicos no backend.
          </DialogDescription>
        </DialogHeader>

        <dl className="apx2rd-emg-dialog__metrics">
          <div>
            <dt>Componente</dt>
            <dd>{familyLabel}</dd>
          </div>
          <div>
            <dt>Especificação técnica</dt>
            <dd>{specLabel || 'não informada'}</dd>
          </div>
          <div>
            <dt>Quantidade</dt>
            <dd>1 unidade</dd>
          </div>
          <div>
            <dt>Custo convencional</dt>
            <dd>{formatCost(conventionalCost)}</dd>
          </div>
          <div>
            <dt>Acréscimo emergencial (+50%)</dt>
            <dd>+{formatCost(plan.emergencySurcharge)}</dd>
          </div>
          <div className="apx2rd-emg-dialog__total">
            <dt>Custo total</dt>
            <dd>{formatCost(totalCost)}</dd>
          </div>
          <div>
            <dt>Saldo financeiro disponível</dt>
            <dd>{effectiveCash !== null ? formatCost(effectiveCash) : 'a verificar'}</dd>
          </div>
          <div>
            <dt>Saldo projetado após a operação</dt>
            <dd>{projectedCash !== null ? formatCost(projectedCash) : 'a verificar'}</dd>
          </div>
          <div>
            <dt>Impacto no teto orçamentário</dt>
            <dd>{capImpactText ?? 'a verificar'}</dd>
          </div>
          <div>
            <dt>Prazo</dt>
            <dd>Entrega imediata</dd>
          </div>
          <div>
            <dt>Pontos industriais</dt>
            <dd>0 pontos</dd>
          </div>
          <div>
            <dt>Disponibilidade emergencial no GP</dt>
            <dd>Consumida por esta operação (1 por equipe por GP)</dd>
          </div>
        </dl>

        <p className="apx2rd-emg-dialog__warning" role="note">
          Atenção: {emergencyAvailabilityText}
        </p>

        {errorMessage && (
          <p className="apx2rd-emg-dialog__error" role="alert">
            {errorMessage}
          </p>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="apx2rd-emg-dialog__cancel"
            disabled={submitting}
            onClick={onCancel}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            className="apx2rd-emg-dialog__confirm"
            disabled={submitting}
            onClick={onConfirm}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Processando…' : 'Confirmar fabricação emergencial'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default RdEmergencyFabricationConfirmDialog
