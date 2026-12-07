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
import {
  planEmergencyFabrication,
  getUnitFabricationCost,
  type EmergencyFabricationContext,
} from '@/services/industrialPolicy'
import {
  resolveEmergencyAvailability,
  listEvidencedBlockers,
  type EmergencyWindowFacts,
  type EmergencyQueueOrderLike,
} from '@/services/emergencyFabricationAvailability'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'

/**
 * APEX 2.01 — E4.3B.2b — DIÁLOGO DE CONFIRMAÇÃO DA FABRICAÇÃO EMERGENCIAL.
 *
 * Padrão visual da E4.3B.1, com identidade ÂMBAR para a modalidade emergencial.
 *
 * REGRA CENTRAL: nenhum valor é afirmado sem evidência. A E4.3B.1 e a rodada
 * anterior alimentavam planEmergencyFabrication com contexto CHUMBADO
 * (emergencyAlreadyUsedThisGp:false, operationalWindowOpen:true, ...), isto é,
 * exibiam custo e elegibilidade sobre um estado que ninguém tinha consultado.
 * Agora o contexto vem de resolveEmergencyAvailability, que só marca uma
 * condição como atendida quando há evidência REAL; sem evidência o custo é
 * apresentado como referência ("a verificar").
 *
 * O ACRÉSCIMO é DERIVADO do motor canônico:
 *   convencional = getUnitFabricationCost(family)   ← fonte única do valor cheio
 *   total        = plan.unitCost                    ← já arredondado pelo servidor
 *   acréscimo    = total - convencional
 * NUNCA convencional = total / 1,5 (reintroduziria o arredondamento no valor).
 * Este era exatamente o defeito do TS2339: o arquivo lia plan.emergencySurcharge,
 * propriedade que NÃO existe na união EmergencyFabricationDecision.
 *
 * E4.3B.2b: o botão de confirmação é habilitado pela tela-mãe via `canConfirm`,
 * que só passa true com os feature gates abertos E o GP corrente identificado.
 * Durante o processamento (`submitting`) ele trava, impedindo clique duplicado
 * — proteção COMPLEMENTAR, nunca substituta da idempotência do servidor.
 *
 * Saldo: calculateEffectiveAvailableCash é chamada SEM política de proteção de
 * caixa porque o projeto não possui uma canônica em produção (o
 * minimumCashFloorUsd só existe em suítes isoladas). O diálogo declara isso
 * explicitamente, em vez de sugerir uma disponibilidade mais precisa do que é.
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
  /** Estoque físico real da família (null = inventário não consultado). */
  hasEligibleReserve: boolean | null
  /** Fila industrial real do GP (null = não consultável). */
  queue: readonly EmergencyQueueOrderLike[] | null
  /** Janela operacional derivada do calendário (null = calendário não consultado). */
  window: EmergencyWindowFacts | null
  /** Parque fechado declarado pela tela-mãe. */
  parcFerme: boolean
  submitting: boolean
  errorMessage: string | null
  /**
   * E4.3B.2b — habilita a confirmação operacional. A tela-mãe só passa true
   * quando os feature gates estão abertos E o GP corrente foi identificado.
   * Padrão false: o componente nunca habilita por conta própria.
   */
  canConfirm?: boolean
  /**
   * E4.3B.2c.2 — disponibilidade emergencial do GP derivada do ESTADO
   * PERSISTIDO (fila de industrial_orders), não de estado de sessão:
   *   true   → já consumida neste GP (1 por equipe por GP);
   *   false  → provada livre;
   *   null   → não confirmada (fila não consultada / em carregamento / erro).
   * `null` NUNCA é tratado como "livre".
   */
  emergencyUsedThisGp?: boolean | null
  /** True enquanto a fila persistida está sendo (re)consultada. */
  queueLoading?: boolean
  /**
   * E4.3B.2c.3 — resultado da tentativa anterior ficou INDETERMINADO (timeout
   * não reconciliado). Enquanto true, a confirmação permanece bloqueada: só
   * sai por reconciliação que prove CONCLUIDA ou AUSENTE.
   */
  resultIndeterminate?: boolean
  /**
   * Chave de idempotência registrada antes da chamada. Mostrada ao jogador
   * para que ele saiba que uma repetição usa a MESMA chave e não gera segundo
   * débito (o servidor devolve os registros originais).
   */
  preservedIdempotencyKey?: string | null
  onConfirm: () => void
  onCancel: () => void
}

function conditionTone(state: 'ok' | 'blocked' | 'unknown'): string {
  if (state === 'ok') return 'apx2rd-emg__cond apx2rd-emg__cond--ok'
  if (state === 'blocked') return 'apx2rd-emg__cond apx2rd-emg__cond--blocked'
  return 'apx2rd-emg__cond'
}

function conditionTag(state: 'ok' | 'blocked' | 'unknown'): string {
  if (state === 'ok') return 'atendida'
  if (state === 'blocked') return 'não atendida'
  return 'a verificar'
}

export function RdEmergencyFabricationConfirmDialog({
  open,
  onOpenChange,
  family,
  specLabel,
  careerStateCash,
  hasEligibleReserve,
  queue,
  window,
  parcFerme,
  submitting,
  errorMessage,
  canConfirm = false,
  emergencyUsedThisGp = null,
  queueLoading = false,
  resultIndeterminate = false,
  preservedIdempotencyKey = null,
  onConfirm,
  onCancel,
}: RdEmergencyFabricationConfirmDialogProps) {
  const familyLabel = SPECIFICATION_FAMILY_LABELS[family] ?? family

  // Elegibilidade a partir de EVIDÊNCIA real — nunca de contexto chumbado.
  const availability = resolveEmergencyAvailability({
    hasEligibleReserve,
    queue,
    window,
    specificationSelected: Boolean(specLabel),
    parcFerme,
  })

  const context = availability.context satisfies EmergencyFabricationContext

  // Custos EXCLUSIVAMENTE pelo motor canônico — nenhuma constante local.
  const plan = planEmergencyFabrication({ componentType: family, context })

  const conventionalCost = getUnitFabricationCost(family)
  const totalCost = plan.unitCost
  const surcharge = totalCost - conventionalCost

  // O custo só pode ser AFIRMADO quando todas as condições estão provadas.
  // Sem evidência completa, é referência de valor, não condição garantida.
  const costIsAffirmable = availability.fullyEvidenced && plan.eligible
  const blockers = listEvidencedBlockers(availability)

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
      ? 'a verificar'
      : totalCost <= availableCap
        ? `Dentro do teto — após a operação restaria ${formatCost(Math.max(availableCap - totalCost, 0))} de margem.`
        : 'Excede a margem do teto orçamentário — o servidor recusará a operação.'

  // `reason` existe SOMENTE na variante inelegível da união. A comparação
  // precisa ser `=== true`: o teste "truthy" não estreita esta união.
  const planReason = plan.eligible === true ? null : plan.reason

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
            Revisão final antes da confirmação. A confirmação envia a solicitação ao endpoint
            canônico do servidor, que decide custo, limite, janela e aplica débito, recibo, entrega
            e teto DENTRO de uma única transação.
          </DialogDescription>
        </DialogHeader>

        {!costIsAffirmable && (
          <p className="apx2rd-emg-dialog__warning" role="note">
            <strong>Valores de referência.</strong>{' '}
            {planReason
              ? planReason
              : 'Nem todas as condições da modalidade puderam ser verificadas nesta tela — os valores abaixo são referência de cálculo, não uma operação autorizada.'}
          </p>
        )}

        <dl className="apx2rd-emg-dialog__metrics">
          <div>
            <dt>Componente</dt>
            <dd>{familyLabel}</dd>
          </div>
          <div>
            <dt>Especificação técnica</dt>
            <dd>{specLabel || 'a verificar'}</dd>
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
            <dd>+{formatCost(surcharge)}</dd>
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
            <dd>{capImpactText}</dd>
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
            <dd>
              {availability.gpId
                ? `1 por equipe por GP — GP corrente ${availability.gpId}`
                : '1 por equipe por GP — GP corrente a verificar'}
            </dd>
          </div>
        </dl>

        <div className="apx2rd-emg__conditions">
          <p className="apx2rd-emg__conditions-title">Condições da modalidade</p>
          <ul>
            {availability.conditions.map((condition) => (
              <li key={condition.label} className={conditionTone(condition.state)}>
                <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
                <span>{condition.label}</span>
                <span className="apx2rd-emg__cond-tag">{conditionTag(condition.state)}</span>
              </li>
            ))}
          </ul>
        </div>

        {/*
          E4.3B.2c.2 — DISPONIBILIDADE DERIVADA DO ESTADO PERSISTIDO.
          Quatro estados explícitos; nenhum deles inventa disponibilidade.
          A proteção definitiva contra concorrência entre abas é do backend
          (índice único + revalidação transacional no hook emergencial).
        */}
        <div className="apx2rd-emg__conditions">
          <p className="apx2rd-emg__conditions-title">Disponibilidade emergencial do GP</p>
          <ul>
            {emergencyUsedThisGp === true && (
              <li className="apx2rd-emg__cond apx2rd-emg__cond--blocked">
                <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
                <span>Fabricação emergencial já utilizada neste GP</span>
                <span className="apx2rd-emg__cond-tag">consumida</span>
              </li>
            )}
            {emergencyUsedThisGp === false && !queueLoading && (
              <li className="apx2rd-emg__cond apx2rd-emg__cond--ok">
                <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
                <span>Fabricação emergencial disponível</span>
                <span className="apx2rd-emg__cond-tag">disponível</span>
              </li>
            )}
            {(queueLoading || emergencyUsedThisGp === null) && (
              <li className="apx2rd-emg__cond">
                <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
                <span>
                  {queueLoading
                    ? 'Verificando disponibilidade...'
                    : 'Disponibilidade não confirmada'}
                </span>
                <span className="apx2rd-emg__cond-tag">
                  {queueLoading ? 'verificando' : 'a verificar'}
                </span>
              </li>
            )}
          </ul>
          {emergencyUsedThisGp !== false && !queueLoading && (
            <p className="apx2rd-emg__conditions-note">
              A confirmação permanece bloqueada enquanto a disponibilidade não estiver provada no
              estado persistido. A liberação só ocorre depois que a fila industrial é reconsultada e
              nenhuma ordem emergencial do GP corrente aparece.
            </p>
          )}
        </div>

        {/*
          E4.3B.2c.3 — RESULTADO DESCONHECIDO: a chave fica visível e a
          operação não é repetível às cegas enquanto o estado for indeterminado.
        */}
        {(resultIndeterminate || preservedIdempotencyKey) && (
          <div className="apx2rd-emg__conditions">
            <p className="apx2rd-emg__conditions-title">Chave de idempotência</p>
            <ul>
              <li
                className={
                  resultIndeterminate
                    ? 'apx2rd-emg__cond apx2rd-emg__cond--blocked'
                    : 'apx2rd-emg__cond apx2rd-emg__cond--ok'
                }
              >
                <span className="apx2rd-emg__cond-dot" aria-hidden="true" />
                <span className="apx2rd-emg-dialog__key">
                  {preservedIdempotencyKey ?? 'a verificar'}
                </span>
                <span className="apx2rd-emg__cond-tag">
                  {resultIndeterminate ? 'indeterminado' : 'preservada'}
                </span>
              </li>
            </ul>
            <p className="apx2rd-emg__conditions-note">
              A chave é derivada do escopo (carreira, equipe, temporada, GP e componente) e é por
              isso que não se perde: uma nova tentativa com o mesmo escopo usa exatamente esta
              chave, e o servidor devolve os registros originais em vez de debitar duas vezes.
            </p>
          </div>
        )}

        {blockers.length > 0 && (
          <p className="apx2rd-emg-dialog__error" role="alert">
            O servidor recusará esta operação: {blockers.join('; ')}.
          </p>
        )}

        <p className="apx2rd-emg-dialog__warning" role="note">
          Atenção: esta modalidade consome a disponibilidade emergencial da equipe neste GP (1 por
          equipe por GP) — após a confirmação, não haverá nova fabricação emergencial até o próximo
          GP.
        </p>

        <p className="apx2rd-emg__conditions-note">
          O saldo exibido considera caixa efetivo menos reservas. O projeto ainda não possui piso
          mínimo de caixa nem buffer operacional canônicos em produção, portanto esses descontos não
          são aplicados aqui.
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
          {/*
            E4.3B.2b: habilita somente quando a tela-mãe comprova gates abertos
            e GP corrente identificado. Durante o processamento fica travado,
            impedindo clique duplicado (complementar à idempotência do servidor).
          */}
          <Button
            type="button"
            className="apx2rd-emg-dialog__confirm"
            disabled={!canConfirm || submitting}
            title={canConfirm ? undefined : 'Acionamento operacional bloqueado pelos feature gates'}
            aria-describedby="apx2rd-emg-dialog-gate"
            onClick={(event) => {
              event.preventDefault()
              if (canConfirm && !submitting) onConfirm()
            }}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {submitting ? 'Processando…' : 'Confirmar fabricação emergencial'}
          </Button>
        </DialogFooter>
        <p id="apx2rd-emg-dialog-gate" className="apx2rd-emg__command-hint">
          {canConfirm
            ? 'A confirmação envia a solicitação ao servidor, que decide custo, limite e janela.'
            : 'Acionamento bloqueado: a Engenharia V2 está desativada ou o GP corrente não foi identificado.'}
        </p>
      </DialogContent>
    </Dialog>
  )
}

export default RdEmergencyFabricationConfirmDialog
