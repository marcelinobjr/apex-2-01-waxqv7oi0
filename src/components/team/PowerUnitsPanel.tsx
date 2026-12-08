import React from 'react'
import {
  Gauge,
  CheckCircle2,
  AlertTriangle,
  History,
  ShieldCheck,
  ShieldAlert,
  Zap,
  Activity,
  Cpu,
  PlusCircle,
  Coins,
  Lock,
  Wrench,
} from 'lucide-react'
import { CarComponentRecord, ComponentUsageEvent } from '@/services/teamManagement'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { findCanonicalDriver, drivers, engines } from '@/data/game'
import { assetsResolver, buildAssetUrl } from '@/services/assetsResolver'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/data/driverResolver'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { teamManagementService } from '@/services/teamManagement'
import { toast } from 'sonner'

export interface PowerUnitsPanelRef {
  openInstallDialog: (targetComp: CarComponentRecord, carNumber?: 1 | 2) => void
}

export interface EngineInstallationEligibility {
  isEligible: boolean
  ineligibleReason: string | null
  isInstalled: boolean
  isInstalledOnOtherCar: boolean
  isInoperative: boolean
  isBlockedByWeekend: boolean
}

/**
 * Validação canônica de elegibilidade de instalação de unidade de potência.
 * Centraliza as regras para consumo no PowerUnitsPanel e na Oficina do TeamCarPage.
 */
export function checkEngineInstallationEligibility(params: {
  comp: CarComponentRecord
  carNumber: 1 | 2
  components: CarComponentRecord[]
  isParcFerme?: boolean
  isSessionInProgress?: boolean
}): EngineInstallationEligibility {
  const { comp, carNumber, components, isParcFerme = false, isSessionInProgress = false } = params
  const isInstalled = Boolean(comp.is_installed)
  const condition = comp.condition_pct ?? 100
  const otherCarNumber = carNumber === 1 ? 2 : 1
  const isInstalledOnOtherCar = components.some(
    (c) => c.id === comp.id && c.is_installed && c.car_index === otherCarNumber,
  )
  const isRetired = comp.status === 'RETIRED'
  const isZeroCondition = condition <= 0
  const isInoperative = isRetired || isZeroCondition
  const isBlockedByWeekend = isParcFerme || isSessionInProgress

  let ineligibleReason: string | null = null
  if (isInstalledOnOtherCar) {
    ineligibleReason = `Instalado no Carro #${otherCarNumber}`
  } else if (isInoperative) {
    ineligibleReason = 'Unidade Inoperante'
  } else if (isBlockedByWeekend) {
    ineligibleReason = isParcFerme ? 'Parque Fechado' : 'Sessão em Andamento'
  }

  const isEligible = !isInstalled && !ineligibleReason

  return {
    isEligible,
    ineligibleReason,
    isInstalled,
    isInstalledOnOtherCar,
    isInoperative,
    isBlockedByWeekend,
  }
}

export interface PowerUnitsPanelProps {
  career: CareerRecord
  state: CareerStateRecord
  components: CarComponentRecord[]
  seasonYear: number
  isSessionInProgress?: boolean
  isParcFerme?: boolean
  onViewHistory?: (comp: CarComponentRecord) => void
  onEngineSubstituted?: () => Promise<void> | void
  /** Reparo de integridade da unidade (mesmo handler do cartão da Oficina).
   *  Portado para cá em 07/12/2026 porque o bloco duplicado da página, que
   *  tinha esta ação, foi removido — a ação não podia desaparecer. */
  onRequestRepair?: (comp: CarComponentRecord) => void
  /** Id da unidade em revisão, para o botão mostrar "Revisando...". */
  repairingId?: string | null
  readOnly?: boolean
  targetTeamId?: string
  carFocus?: 1 | 2
}

interface ReliabilityInfo {
  label: string
  badgeColor: string
  textColor: string
  description: string
}

function computeReliability(conditionPct: number): ReliabilityInfo {
  if (conditionPct < 15) {
    return {
      label: 'Risco Crítico',
      badgeColor: 'bg-rose-500/20 text-rose-400 border-rose-500/40',
      textColor: 'text-rose-400',
      description: 'Perda severa de potência e risco elevado de quebra mecânica súbita.',
    }
  }
  if (conditionPct < 30) {
    return {
      label: 'Risco Elevado',
      badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
      textColor: 'text-amber-400',
      description: 'Perda perceptível de potência e risco moderado de falha de ignição.',
    }
  }
  if (conditionPct < 50) {
    return {
      label: 'Risco Moderado',
      badgeColor: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40',
      textColor: 'text-yellow-400',
      description: 'Leve perda de rendimento em altas rotações.',
    }
  }
  if (conditionPct < 75) {
    return {
      label: 'Operação Estável',
      badgeColor: 'bg-blue-500/20 text-blue-300 border-blue-500/40',
      textColor: 'text-blue-400',
      description: 'Desgaste regular, sem perda perceptível de potência.',
    }
  }
  return {
    label: 'Confiabilidade Ótima',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    textColor: 'text-emerald-400',
    description: 'Integridade máxima: desgaste mínimo e falha de ignição improvável.',
  }
}

function parseUsageHistory(comp: CarComponentRecord): ComponentUsageEvent[] {
  return teamManagementService.getEngineUsageHistory(comp)
}

function computeLifespanEstimate(conditionPct: number): string {
  if (conditionPct <= 0) {
    return '0 km (Esgotada)'
  }
  // Calibração canônica do modelo (teamManagement.ts: baseWearPerKm = 0.055, ~20% por GP de ~380km)
  const remainingKm = Math.round(conditionPct / 0.055)
  const remainingGps = Math.round((conditionPct / 20) * 10) / 10
  return `~${remainingKm.toLocaleString('pt-BR')} km (~${remainingGps} GPs)`
}

/* 04-B2.1 — Modal de instalação de PU (prancha 04.02.M01) */

const USAGE_SESSION_LABEL: Record<ComponentUsageEvent['sessionType'], string> = {
  FP: 'Treino Livre',
  QUALIFYING: 'Classificação',
  SPRINT: 'Sprint',
  RACE: 'Corrida',
  TEST: 'Teste',
}

type ConditionTone = 'green' | 'amber' | 'red'

/** Tom condicional da barra de integridade (verde/âmbar/vermelho). */
function conditionTone(conditionPct: number): ConditionTone {
  if (conditionPct > 70) return 'green'
  if (conditionPct > 40) return 'amber'
  return 'red'
}

/** Resumo do histórico de utilização em pista (sessões, fins de semana e km acumulados). */
function summarizeUsage(history: ComponentUsageEvent[]): {
  sessions: number
  weekends: number
  distanceKm: number
} {
  const weekendSet = new Set<string | number>()
  let distanceKm = 0
  history.forEach((evt) => {
    if (evt.round !== undefined && evt.round !== null) {
      weekendSet.add(`r_${evt.round}`)
    } else if (evt.circuitId) {
      weekendSet.add(`c_${evt.circuitId}`)
    } else if (evt.eventId) {
      weekendSet.add(`e_${evt.eventId}`)
    }
    distanceKm += evt.distanceKm || 0
  })
  return { sessions: history.length, weekends: weekendSet.size, distanceKm }
}

function PuInstallUnitCard(props: { label: string; selected: boolean; comp: CarComponentRecord }) {
  const { label, selected, comp } = props
  const unitNumber = comp.engine_unit_number || 1
  const condition = comp.condition_pct ?? 100
  const tone = conditionTone(condition)
  const mileageKm = comp.mileage_km || 0

  return (
    <div className={`apx2car-pu-card${selected ? ' selected' : ''}`}>
      <span className={`apx2car-pu-card-label${selected ? ' selected' : ''}`}>{label}</span>
      <div className="apx2car-pu-card-head">
        <span className="apx2car-pu-id">
          PU #{unitNumber}
          {unitNumber >= 5 && ' (Extra)'}
        </span>
        <span className={`apx2car-pu-cond ${tone}`}>{condition}%</span>
      </div>
      <p className="apx2car-pu-name">{comp.component_name}</p>
      <p className="apx2car-pu-serial">Serial: {comp.physical_serial || '—'}</p>
      <div className="apx2car-pu-meter" role="img" aria-label={`Integridade: ${condition}%`}>
        <span className="apx2car-pu-meter-track">
          <span
            className={`apx2car-pu-meter-fill ${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
          />
        </span>
        <span className="apx2car-pu-meter-text">Integridade {condition}%</span>
      </div>
      <p className="apx2car-pu-km">
        Rodagem: <strong>{mileageKm.toLocaleString('pt-BR')}</strong> km
      </p>
    </div>
  )
}

/**
 * 04-B2.1 — Corpo do modal de instalação de PU (prancha 04.02.M01):
 * unidade instalada × selecionada lado a lado, integridade condicional,
 * quilometragem, histórico de pista da selecionada e enquadramento
 * regulamentar conforme a cota EFETIVA da carreira (rules_frozen).
 * Somente leitura: nenhum handler aqui altera o inventário.
 */
function PuInstallContent(props: {
  carNumber: 1 | 2
  driverName: string
  seasonYear: number
  targetComp: CarComponentRecord
  currentInstalled: CarComponentRecord | null
  poolSize: number
  effectiveQuota: number
  fifthPenalty: number
  subsequentPenalty: number
  submitting: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const {
    carNumber,
    driverName,
    seasonYear,
    targetComp,
    currentInstalled,
    poolSize,
    effectiveQuota,
    fifthPenalty,
    subsequentPenalty,
    submitting,
    onCancel,
    onConfirm,
  } = props

  const targetUnitNumber = targetComp.engine_unit_number || 1
  const withinQuota = targetUnitNumber <= effectiveQuota
  const penaltyPositions = targetUnitNumber === 5 ? fifthPenalty : subsequentPenalty
  const history = parseUsageHistory(targetComp)
  const usageSummary = summarizeUsage(history)
  const hasHistory = history.length > 0
  const lastEvents = [...history].slice(-3).reverse()

  return (
    <>
      <DialogHeader>
        <DialogTitle className="apx2car-pu-title">Instalação de Unidade de Potência</DialogTitle>
        <DialogDescription className="apx2car-pu-sub">
          Carro #{carNumber} · {driverName} · Temporada {seasonYear}
        </DialogDescription>
      </DialogHeader>

      <div className="apx2car-pu-body">
        {/* Comparativo lado a lado (empilhado no mobile via CSS) */}
        <div className="apx2car-pu-grid">
          {currentInstalled ? (
            <PuInstallUnitCard label="Unidade Instalada" selected={false} comp={currentInstalled} />
          ) : (
            <div className="apx2car-pu-card empty">
              <span className="apx2car-pu-card-label">Unidade Instalada</span>
              <p className="apx2car-pu-none">
                Nenhuma unidade de potência instalada neste carro no momento.
              </p>
            </div>
          )}
          <PuInstallUnitCard label="Unidade Selecionada" selected comp={targetComp} />
        </div>

        {/* Histórico de utilização em pista da unidade selecionada */}
        <div className="apx2car-pu-history">
          <span className="apx2car-pu-history-title">
            Utilização em pista (PU #{targetUnitNumber})
          </span>
          {hasHistory ? (
            <>
              <dl className="apx2car-pu-stats">
                <div className="apx2car-pu-stat">
                  <dt>Sessões</dt>
                  <dd>{usageSummary.sessions}</dd>
                </div>
                <div className="apx2car-pu-stat">
                  <dt>Fins de semana</dt>
                  <dd>{usageSummary.weekends}</dd>
                </div>
                <div className="apx2car-pu-stat">
                  <dt>Distância</dt>
                  <dd>{Math.round(usageSummary.distanceKm).toLocaleString('pt-BR')} km</dd>
                </div>
              </dl>
              <ul className="apx2car-pu-events">
                {lastEvents.map((evt, idx) => (
                  <li key={evt.idempotencyKey || `${evt.timestamp}-${idx}`}>
                    <span className="apx2car-pu-event-session">
                      {USAGE_SESSION_LABEL[evt.sessionType]}
                    </span>
                    <span className="apx2car-pu-event-track">
                      {evt.trackName || `Rodada ${evt.round ?? '—'}`}
                    </span>
                    <span className="apx2car-pu-event-km">
                      {(evt.distanceKm || 0).toLocaleString('pt-BR')} km ·{' '}
                      {evt.wearDeltaPct > 0 ? `-${evt.wearDeltaPct}` : evt.wearDeltaPct}% desgaste
                    </span>
                  </li>
                ))}
              </ul>
              {history.length > lastEvents.length && (
                <p className="apx2car-pu-events-more">
                  + {history.length - lastEvents.length} registro(s) anterior(es) na telemetria
                  completa.
                </p>
              )}
            </>
          ) : (
            <p className="apx2car-pu-history-empty">
              Sem registros de utilização em pista — unidade ainda não introduzida em um evento
              oficial nesta carreira.
            </p>
          )}
        </div>

        {/* Enquadramento regulamentar conforme a cota efetiva da carreira */}
        <div className={`apx2car-pu-frame ${withinQuota ? 'ok' : 'warn'}`}>
          <span className="apx2car-pu-frame-head">
            {withinQuota
              ? 'Enquadramento regulamentar: dentro da cota homologada'
              : 'Enquadramento regulamentar: unidade excedente'}
          </span>
          <p className="apx2car-pu-frame-text">
            {withinQuota
              ? `A substituição ocorre dentro da cota regulamentar desta carreira (${effectiveQuota} unidade(s) de potência por piloto). Nenhuma penalidade desportiva será gerada pela introdução da PU #${targetUnitNumber}.`
              : `A PU #${targetUnitNumber} excede a cota regulamentar desta carreira (${effectiveQuota} unidade(s) por piloto). A introdução em evento oficial gera sanção de ${penaltyPositions} posição(ões) no grid, registrada no ledger da FIA.`}
          </p>
          <p className="apx2car-pu-frame-meta">
            Cota efetiva da carreira: {effectiveQuota} PU/piloto · Pool físico atual: {poolSize}{' '}
            unidade(s)
          </p>
        </div>
      </div>

      <DialogFooter className="apx2car-pu-footer">
        <button
          type="button"
          className="apx2car-pu-btn ghost"
          disabled={submitting}
          onClick={onCancel}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="apx2car-pu-btn primary"
          disabled={submitting}
          onClick={onConfirm}
        >
          {submitting ? 'Instalando…' : 'Confirmar instalação'}
        </button>
      </DialogFooter>
    </>
  )
}

/** F1A-VIS-05 — Painel técnico da unidade instalada, ao lado do card da PU.
 *  Somente dados reais do registro: fornecedor, identificação compacta,
 *  serial físico, integridade, quilometragem, vida útil (cálculo canônico
 *  computeLifespanEstimate) e estado de confiabilidade (computeReliability).
 *  Imagem: estruturas/PU.jpg do repo canônico, integral (object-fit: contain). */
function PuTechnicalPanel(props: {
  comp: CarComponentRecord
  carNumber: 1 | 2
  supplier: string | null
}) {
  const { comp, carNumber, supplier } = props
  const unitNumber = comp.engine_unit_number || 1
  const condition = comp.condition_pct ?? 100
  const tone = conditionTone(condition)
  const mileageKm = comp.mileage_km || 0
  const reliability = computeReliability(condition)
  const lifespanEstimate = computeLifespanEstimate(condition)

  return (
    <dl
      className="apx2car-putechnical-stats"
      aria-label="Painel técnico da unidade de potência instalada"
    >
      <div>
        <dt>Fornecedor</dt>
        <dd>{supplier || '—'}</dd>
      </div>
      <div>
        <dt>Unidade instalada</dt>
        <dd>
          PU #{unitNumber} · Carro #{carNumber}
        </dd>
      </div>
      <div>
        <dt>Número de série físico</dt>
        <dd>{comp.physical_serial || '—'}</dd>
      </div>
      <div>
        <dt>Integridade atual</dt>
        <dd className={`apx2car-putechnical-${tone}`}>{condition}%</dd>
      </div>
      <div>
        <dt>Quilometragem</dt>
        <dd>{mileageKm.toLocaleString('pt-BR')} km</dd>
      </div>
      <div>
        <dt>Vida útil restante</dt>
        <dd>{lifespanEstimate}</dd>
      </div>
      <div>
        <dt>Confiabilidade</dt>
        <dd>{reliability.label}</dd>
      </div>
    </dl>
  )
}

export const PowerUnitsPanel = React.forwardRef<PowerUnitsPanelRef, PowerUnitsPanelProps>(
  function PowerUnitsPanel(
    {
      career,
      state,
      components,
      seasonYear,
      isSessionInProgress = false,
      isParcFerme = false,
      onViewHistory,
      onEngineSubstituted,
      onRequestRepair,
      repairingId = null,
      readOnly = false,
      targetTeamId,
      carFocus,
    },
    ref,
  ) {
    // Estado local para controle do Dialog de confirmação de instalação
    const [pendingInstall, setPendingInstall] = React.useState<{
      targetComp: CarComponentRecord
      carNumber: 1 | 2
      driverName: string
      currentInstalled: CarComponentRecord | null
    } | null>(null)
    const [submitting, setSubmitting] = React.useState(false)

    // Estado local para controle do Dialog de aquisição de nova PU extra
    const [pendingAcquisition, setPendingAcquisition] = React.useState<{
      carNumber: 1 | 2
      driverName: string
      driverId: string
      nextUnitNumber: number
      costUsd: number
      penaltyPositions: number
    } | null>(null)
    const [acquiring, setAcquiring] = React.useState(false)

    // 1. Resolução dos pilotos da equipe (gerenciada por padrão ou consultada)
    const effectiveTeamId = targetTeamId || career.managed_team_id
    const isManaged = effectiveTeamId === career.managed_team_id

    const teamConfig = career.teams_config_frozen?.find((tc) => tc.teamId === effectiveTeamId)
    const d1Id =
      (isManaged ? state.contracts_ledger?.driver1?.driverId : undefined) || teamConfig?.driver1Id
    const d2Id =
      (isManaged ? state.contracts_ledger?.driver2?.driverId : undefined) || teamConfig?.driver2Id

    const driver1 =
      findCanonicalDriver(d1Id) || (d1Id ? drivers.find((d) => d.id === d1Id) : undefined)
    const driver2 =
      findCanonicalDriver(d2Id) || (d2Id ? drivers.find((d) => d.id === d2Id) : undefined)

    const driver1Name =
      driver1?.nome || (teamConfig?.driver1Id ? `Piloto 1 (${effectiveTeamId})` : 'Piloto 1')
    const driver2Name =
      driver2?.nome || (teamConfig?.driver2Id ? `Piloto 2 (${effectiveTeamId})` : 'Piloto 2')

    // 2. Filtragem estrita dos motores pertencentes à temporada selecionada e à equipe em foco
    const activeEngines = components.filter(
      (c) =>
        c.component_type === 'engine' &&
        (c.season_year || career.current_year) === seasonYear &&
        (c.team_id ? c.team_id === effectiveTeamId : isManaged),
    )

    const enginesCar1 = activeEngines
      .filter((c) => c.car_index === 1 || (d1Id && c.driver_id === d1Id))
      .sort((a, b) => (a.engine_unit_number || 0) - (b.engine_unit_number || 0))

    const enginesCar2 = activeEngines
      .filter((c) => c.car_index === 2 || (d2Id && c.driver_id === d2Id && c.car_index !== 1))
      .sort((a, b) => (a.engine_unit_number || 0) - (b.engine_unit_number || 0))

    // Parâmetros regulamentares canônicos vigentes (extraídos do snapshot congelado da carreira)
    const rules = career.rules_frozen
    const costPerExtraUnit =
      rules?.engineExtraUnitCostUsd ?? (career.rules_frozen?.engineExtraUnitCostUsd || 4_500_000)
    const fifthPenalty = rules?.fifthEngineGridPenalty ?? 10
    const subsequentPenalty = rules?.subsequentEngineGridPenalty ?? 5

    // 04-B2.1 — Cota EFETIVA de PU da carreira (não fixa em 4; cada carreira congela
    // a própria alocação em rules_frozen). Pool físico = unidades ativas do carro em foco.
    const effectiveQuota = rules?.engineAllocationPerDriver ?? 4
    const poolSize =
      (pendingInstall?.carNumber === 1 ? enginesCar1 : enginesCar2).length ||
      activeEngines.filter((c) => c.car_index === (pendingInstall?.carNumber ?? 1)).length

    // 04-B2.2 — Parecer regulamentar (prancha 04.02.M02): visão de apresentação
    // do carro em foco na aquisição (derivada do pool existente; sem nova lógica).
    const advisoryCarEngines = pendingAcquisition
      ? pendingAcquisition.carNumber === 1
        ? enginesCar1
        : enginesCar2
      : []
    const advisoryPoolSize = advisoryCarEngines.length
    const advisoryUsedInTrack = advisoryCarEngines.filter((e) => (e.mileage_km || 0) > 0).length

    const nextUnitCar1 =
      (enginesCar1.reduce((max, u) => Math.max(max, u.engine_unit_number || 0), 4) || 4) + 1
    const penaltyCar1 = nextUnitCar1 === 5 ? fifthPenalty : subsequentPenalty

    const nextUnitCar2 =
      (enginesCar2.reduce((max, u) => Math.max(max, u.engine_unit_number || 0), 4) || 4) + 1
    const penaltyCar2 = nextUnitCar2 === 5 ? fifthPenalty : subsequentPenalty

    const currentCash = state.cash_balance ?? 0
    const reservedCash = state.reserved_cash ?? 0
    const effectiveCash = currentCash - reservedCash
    const hasCashCar1 = effectiveCash >= costPerExtraUnit
    const hasCashCar2 = effectiveCash >= costPerExtraUnit

    const handleOpenAcquisitionDialog = (carNumber: 1 | 2) => {
      if (readOnly || !isManaged) return
      const driverName = carNumber === 1 ? driver1Name : driver2Name
      const driverId = (carNumber === 1 ? d1Id : d2Id) || ''
      const nextUnitNumber = carNumber === 1 ? nextUnitCar1 : nextUnitCar2
      const penaltyPositions = carNumber === 1 ? penaltyCar1 : penaltyCar2

      setPendingAcquisition({
        carNumber,
        driverName,
        driverId,
        nextUnitNumber,
        costUsd: costPerExtraUnit,
        penaltyPositions,
      })
    }

    const handleOpenInstallDialogForTarget = React.useCallback(
      (targetComp: CarComponentRecord, carNumber?: 1 | 2) => {
        if (readOnly || !isManaged) return
        const targetCarNumber: 1 | 2 = carNumber ?? ((targetComp.car_index === 2 ? 2 : 1) as 1 | 2)
        const driverName = targetCarNumber === 1 ? driver1Name : driver2Name
        const currentInstalled =
          (targetCarNumber === 1 ? enginesCar1 : enginesCar2).find((e) => e.is_installed) || null
        setPendingInstall({
          targetComp,
          carNumber: targetCarNumber,
          driverName,
          currentInstalled,
        })
      },
      [driver1Name, driver2Name, enginesCar1, enginesCar2, isManaged, readOnly],
    )

    React.useImperativeHandle(
      ref,
      () => ({
        openInstallDialog: handleOpenInstallDialogForTarget,
      }),
      [handleOpenInstallDialogForTarget],
    )

    const handleConfirmAcquisition = async () => {
      if (!pendingAcquisition) return
      try {
        setAcquiring(true)
        const newUnit = await teamManagementService.allocateExtraEngineUnit({
          careerId: career.id,
          carIndex: pendingAcquisition.carNumber,
          driverId: pendingAcquisition.driverId || undefined,
          cost: pendingAcquisition.costUsd,
        })

        toast.success(
          `Nova PU #${newUnit.engine_unit_number} adquirida com sucesso para ${pendingAcquisition.driverName}! Alocada no banco de reservas.`,
        )
        setPendingAcquisition(null)
        if (onEngineSubstituted) {
          await onEngineSubstituted()
        }
      } catch (err: unknown) {
        toast.error(
          err instanceof Error ? err.message : 'Falha ao solicitar nova unidade de potência',
        )
      } finally {
        setAcquiring(false)
      }
    }

    const renderEngineUnitCard = (comp: CarComponentRecord, carNumber: 1 | 2) => {
      const isInstalled = Boolean(comp.is_installed)
      const unitNumber = comp.engine_unit_number || 1
      const condition = comp.condition_pct ?? 100
      const wearAccumulated = Math.max(0, Math.round((100 - condition) * 10) / 10)
      const mileageKm = comp.mileage_km || 0
      const history = parseUsageHistory(comp)
      const sessionsCount = history.length

      // Contagem distinta de fins de semana (GPs)
      const weekendSet = new Set<string | number>()
      history.forEach((evt) => {
        if (evt.round !== undefined && evt.round !== null) {
          weekendSet.add(`r_${evt.round}`)
        } else if (evt.circuitId) {
          weekendSet.add(`c_${evt.circuitId}`)
        } else if (evt.eventId) {
          weekendSet.add(`e_${evt.eventId}`)
        }
      })
      const weekendsCount = weekendSet.size

      let weekendDisplay = '—'
      let sessionDisplay = '—'
      if (sessionsCount > 0) {
        sessionDisplay = `${sessionsCount}`
        weekendDisplay = weekendsCount > 0 ? `${weekendsCount}` : '—'
      } else if (mileageKm === 0) {
        sessionDisplay = '0'
        weekendDisplay = '0'
      }

      const reliability = computeReliability(condition)
      const lifespanEstimate = computeLifespanEstimate(condition)
      const isFifthOrHigher = unitNumber >= 5

      // Estado operacional canônico
      let stateLabel = 'Disponível (Banco)'
      let stateBadgeVariant = 'bg-secondary text-secondary-foreground border-border/50'

      if (isInstalled) {
        stateLabel = `INSTALADO NO CARRO #${carNumber}`
        stateBadgeVariant =
          'bg-emerald-500/20 text-emerald-400 border-emerald-500/40 font-black shadow-sm'
      } else if (comp.status === 'RETIRED') {
        stateLabel = 'Aposentado (Arquivado)'
        stateBadgeVariant = 'bg-muted/80 text-muted-foreground border-border/30'
      } else if (comp.status === 'MAINTENANCE') {
        stateLabel = 'Em Manutenção'
        stateBadgeVariant = 'bg-amber-500/20 text-amber-400 border-amber-500/40'
      }

      // Validação canônica de elegibilidade para instalação conforme especificação
      const { isEligible, ineligibleReason } = checkEngineInstallationEligibility({
        comp,
        carNumber,
        components,
        isParcFerme,
        isSessionInProgress,
      })

      const handleOpenInstallDialog = () => {
        handleOpenInstallDialogForTarget(comp, carNumber)
      }

      return (
        <div
          key={comp.id}
          className={`rounded-2xl border p-5 backdrop-blur flex flex-col justify-between space-y-4 transition-all relative overflow-hidden ${
            isInstalled
              ? 'border-emerald-500/60 bg-gradient-to-b from-emerald-500/10 via-card/70 to-card/90 shadow-xl shadow-emerald-500/10 ring-1 ring-emerald-500/40'
              : 'border-border/50 bg-card/40 hover:border-border/80'
          }`}
        >
          {/* Glow de destaque de unidade instalada */}
          {isInstalled && (
            <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />
          )}

          <div>
            {/* Cabeçalho da Unidade: Identificação e Estado */}
            <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-border/30">
              <div className="flex items-center gap-2">
                <span
                  className={`text-xs font-mono font-black px-2.5 py-0.5 rounded-md border ${
                    isInstalled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : isFifthOrHigher
                        ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                        : 'bg-primary/20 text-primary border-primary/30'
                  }`}
                >
                  PU #{unitNumber} {isFifthOrHigher && '(Extra)'}
                </span>

                {isInstalled ? (
                  <span className="text-[11px] font-mono font-black px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 border border-emerald-500/50 flex items-center gap-1 shadow-sm shadow-emerald-500/20">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    INSTALADO
                  </span>
                ) : (
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded-md border ${stateBadgeVariant}`}
                  >
                    {stateLabel}
                  </span>
                )}
              </div>

              <div className="text-right">
                <span
                  className={`text-lg font-black font-mono tracking-tight ${
                    condition > 70
                      ? 'text-emerald-400'
                      : condition > 40
                        ? 'text-amber-400'
                        : 'text-rose-400'
                  }`}
                >
                  {condition}%
                </span>
              </div>
            </div>

            {/* Identificação compacta da unidade (F1A-VIS-05-R2) */}
            <div className="mt-3">
              <h4 className="font-extrabold text-sm text-foreground tracking-tight">
                PU #{unitNumber} · Carro #{carNumber}
              </h4>
              <p className="text-[11px] font-mono text-muted-foreground mt-0.5 truncate">
                {comp.component_name}
              </p>
              <p className="text-[11px] font-mono text-muted-foreground mt-0.5 truncate">
                Serial físico: {comp.physical_serial || '—'}
              </p>
            </div>

            {/* Barra de Integridade Visual */}
            <div className="w-full h-2 rounded-full bg-secondary/80 overflow-hidden mt-3">
              <div
                className={`h-full transition-all duration-500 ${
                  condition > 70
                    ? 'bg-emerald-500'
                    : condition > 40
                      ? 'bg-amber-500'
                      : 'bg-rose-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
              />
            </div>

            {/* Grid de Métricas do Motor */}
            <div className="grid grid-cols-2 gap-2 mt-4 pt-2 border-t border-border/30 text-xs font-mono">
              <div className="bg-background/40 p-2 rounded-lg border border-border/20">
                <span className="text-[10px] uppercase text-muted-foreground block">Desgaste</span>
                <span className="font-bold text-foreground">
                  {wearAccumulated > 0 ? `-${wearAccumulated}%` : '0.0%'}
                </span>
              </div>

              <div className="bg-background/40 p-2 rounded-lg border border-border/20">
                <span className="text-[10px] uppercase text-muted-foreground block">Rodagem</span>
                <span className="font-bold text-foreground">
                  {mileageKm.toLocaleString('pt-BR')} km
                </span>
              </div>

              <div className="bg-background/40 p-2 rounded-lg border border-border/20">
                <span className="text-[10px] uppercase text-muted-foreground block">Sessões</span>
                <span className="font-bold text-foreground">{sessionDisplay}</span>
              </div>

              <div className="bg-background/40 p-2 rounded-lg border border-border/20">
                <span className="text-[10px] uppercase text-muted-foreground block">
                  Fins de Semana
                </span>
                <span className="font-bold text-foreground">{weekendDisplay}</span>
              </div>
            </div>

            {/* Vida Útil Estimada */}
            <div className="mt-2.5 p-2 rounded-lg bg-background/50 border border-border/30 text-xs font-mono">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase text-muted-foreground">
                  Vida Útil Restante
                </span>
                <span className="font-bold text-foreground text-[11px]">{lifespanEstimate}</span>
              </div>
            </div>

            {/* Risco de Falha / Confiabilidade */}
            <div className="mt-2.5 p-2.5 rounded-lg bg-background/50 border border-border/30 text-xs font-mono space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase text-muted-foreground flex items-center gap-1">
                  {condition < 30 ? (
                    <ShieldAlert className="w-3 h-3 text-rose-400" />
                  ) : (
                    <ShieldCheck className="w-3 h-3 text-emerald-400" />
                  )}
                  Confiabilidade
                </span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${reliability.badgeColor}`}
                >
                  {reliability.label}
                </span>
              </div>
              <p className="text-[10px] text-muted-foreground leading-tight pt-0.5">
                {reliability.description}
              </p>
            </div>
          </div>

          {/* Rodapé: Acesso aos logs de telemetria canônica e ação de instalação */}
          <div className="pt-2 border-t border-border/30 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono text-muted-foreground">
                {isInstalled ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Instalada no carro
                  </span>
                ) : (
                  <span>Banco de unidades</span>
                )}
              </span>

              {onViewHistory && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs font-mono text-primary hover:text-primary hover:bg-primary/10 px-2"
                  onClick={() => onViewHistory(comp)}
                >
                  <History className="w-3.5 h-3.5 mr-1" /> Telemetria
                </Button>
              )}
            </div>

            {/* Revisar: mesma ação que existia no bloco "Oficina" da página.
                Portada para cá para que a remoção daquele bloco não retire do
                jogador a possibilidade de revisar a integridade da unidade. */}
            {!readOnly && onRequestRepair && (
              <Button
                size="sm"
                variant="outline"
                disabled={comp.condition_pct >= 99 || repairingId === comp.id}
                className="w-full h-8 text-xs font-mono mt-1"
                onClick={() => onRequestRepair(comp)}
              >
                <Wrench className="w-3.5 h-3.5 mr-1.5" />
                {repairingId === comp.id ? 'Revisando...' : 'Revisar PU'}
              </Button>
            )}

            {/* Botão de instalação canônico conforme especificação (oculto e bloqueado se modo somente leitura) */}
            {!readOnly && !isInstalled && (
              <div className="pt-1">
                {isEligible ? (
                  <Button
                    size="sm"
                    className="w-full h-8 text-xs font-bold font-mono bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                    onClick={handleOpenInstallDialog}
                  >
                    <Zap className="w-3.5 h-3.5 mr-1.5" /> Instalar PU
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled
                    className="w-full h-8 text-xs font-mono opacity-60 cursor-not-allowed border-border/50 text-muted-foreground"
                    title={ineligibleReason || 'Unidade não elegível para instalação'}
                  >
                    <AlertTriangle className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                    {ineligibleReason || 'Instalação Bloqueada'}
                  </Button>
                )}
              </div>
            )}
            {readOnly && !isInstalled && (
              <div className="pt-1">
                <span className="text-[11px] font-mono text-muted-foreground block text-center py-1 bg-secondary/30 rounded border border-border/30">
                  Unidade no banco — somente consulta
                </span>
              </div>
            )}
          </div>
        </div>
      )
    }

    const handleConfirmInstallation = async () => {
      if (readOnly || !isManaged) return
      if (!pendingInstall) return
      try {
        setSubmitting(true)
        const result = await teamManagementService.substituteEngineUnit({
          careerId: career.id,
          carIndex: pendingInstall.carNumber,
          targetComponentId: pendingInstall.targetComp.id,
          teamId: career.managed_team_id,
          reason: `Substituição estratégica para sessão de pista no Carro #${pendingInstall.carNumber}`,
        })

        if (result.penaltyEvent?.incurred) {
          toast.warning(
            `Atenção FIA: Introdução da PU #${result.penaltyEvent.unitNumber} gerou evento de penalidade regulamentar! (${result.penaltyEvent.sanctionDescription})`,
            { duration: 8000 },
          )
        } else {
          toast.success(
            `PU #${pendingInstall.targetComp.engine_unit_number} instalada com sucesso no Carro #${pendingInstall.carNumber}!`,
          )
        }

        setPendingInstall(null)
        if (onEngineSubstituted) {
          await onEngineSubstituted()
        }
      } catch (err: unknown) {
        toast.error(err instanceof Error ? err.message : 'Falha ao trocar motor')
      } finally {
        setSubmitting(false)
      }
    }

    // 04-B1.1 — Visão derivada do pool por cockpit (somente apresentação:
    // não altera handlers, custos, validações nem penalidades existentes).
    const buildCockpitPoolView = (engines: CarComponentRecord[]) => {
      const installed = engines.find((e) => e.is_installed) || null
      const bank = engines.filter((e) => !e.is_installed)
      const usedInTrack = engines.filter((e) => (e.mileage_km || 0) > 0)
      const bankFresh = bank.filter((e) => (e.mileage_km || 0) === 0).length
      return { installed, bank, usedInTrack, bankFresh }
    }

    /* 04-B1.1 — Prancha 04.02: três blocos por cockpit —
       (1) unidade instalada em destaque, (2) controle regulamentar com a
       cota EFETIVA da carreira (effectiveQuota, nunca fixa em 4) e
       (3) banco de unidades disponíveis. Reutiliza renderEngineUnitCard. */
    /* F1A-VIS-05 — Fornecedor real da PU instalada do cockpit: contracts_ledger.
       engineSupplier.engineId resolvido no catálogo canônico de motores (sem fallback fictício). */
    const supplierLabel = React.useMemo(() => {
      const engineId =
        state.contracts_ledger?.engineSupplier?.engineId || teamConfig?.engineId || null
      const eng = engineId ? engines.find((e) => e.id === engineId) : undefined
      return eng?.nome || null
    }, [state.contracts_ledger?.engineSupplier?.engineId, teamConfig?.engineId])

    const renderCockpitSection = (carNumber: 1 | 2) => {
      const engines = carNumber === 1 ? enginesCar1 : enginesCar2
      const pool = buildCockpitPoolView(engines)
      const installedComp = pool.installed
      const driverId = carNumber === 1 ? d1Id : d2Id
      const driver = carNumber === 1 ? driver1 : driver2
      const driverName = carNumber === 1 ? driver1Name : driver2Name
      const driverOv = carNumber === 1 ? driver1?.overall || 80 : driver2?.overall || 75
      const nextUnit = carNumber === 1 ? nextUnitCar1 : nextUnitCar2
      const penalty = carNumber === 1 ? penaltyCar1 : penaltyCar2
      const overQuota = engines.length > effectiveQuota

      return (
        <section
          className="apx2car-panel space-y-6"
          aria-labelledby={`apx2car-pu-cockpit-${carNumber}`}
        >
          {/* Cabeçalho do cockpit */}
          <div
            id={`apx2car-pu-cockpit-${carNumber}`}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/30"
          >
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={assetsResolver.driver(driverId)}
                alt={driverName}
                className="w-12 h-12 rounded-xl object-cover object-top border border-border/50 bg-black/40 shadow-md shrink-0"
                onError={(e) => {
                  e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                }}
              />
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/20 text-primary border border-primary/30">
                    Carro #{carNumber} · Cockpit Titular
                  </span>
                  <span className="text-xs font-mono text-muted-foreground">OVR {driverOv}</span>
                </div>
                <h3 className="text-xl font-extrabold tracking-tight mt-1 text-foreground truncate">
                  {driverName}
                </h3>
              </div>
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenAcquisitionDialog(carNumber)}
                  disabled={acquiring}
                  className="text-xs font-mono font-bold whitespace-normal text-left border-amber-500/40 text-amber-300 hover:bg-amber-500/10 hover:text-amber-200 shadow-sm"
                >
                  <PlusCircle className="w-3.5 h-3.5 mr-1.5 text-amber-400 shrink-0" />
                  Solicitar nova PU
                </Button>
              </div>
            )}
          </div>

          {/* F1A-VIS-05-R2 — grade horizontal aprovada: PU instalada (57%) |
              Controle regulamentar (43%); banco ocupa a largura inteira abaixo. */}
          <div className="apx2car-pu-maingrid">
            {/* PAINEL ESQUERDO — unidade de potência instalada (card único) */}
            <div className="space-y-3 min-w-0">
              <div className="apx2car-section-head">
                <span className="apx2car-section-title">Unidade de potência instalada</span>
                <span className="apx2car-card-sub">
                  Carro #{carNumber} · {driverName} — instalada no carro
                </span>
              </div>
              {installedComp ? (
                <article className="apx2car-pu-installed-card">
                  <div className="apx2car-pu-installed-media">
                    <img
                      src={buildAssetUrl('estruturas/PU.jpg')}
                      alt="Unidade de potência — imagem técnica de referência"
                      width={640}
                      height={640}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  </div>
                  <div className="apx2car-pu-installed-body">
                    <PuTechnicalPanel
                      comp={installedComp}
                      carNumber={carNumber}
                      supplier={supplierLabel}
                    />
                    <div className="apx2car-pu-installed-foot">
                      <span className="apx2car-pu-installed-state">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Instalada no Carro #{carNumber} ·{' '}
                        {computeReliability(installedComp.condition_pct ?? 100).label}
                      </span>
                      <div className="apx2car-pu-installed-actions">
                        {onViewHistory && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs font-mono text-primary hover:text-primary hover:bg-primary/10"
                            onClick={() => onViewHistory(installedComp)}
                          >
                            <History className="w-3.5 h-3.5 mr-1" /> Telemetria
                          </Button>
                        )}
                        {!readOnly && onRequestRepair && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={
                              installedComp.condition_pct >= 99 || repairingId === installedComp.id
                            }
                            className="h-7 text-xs font-mono"
                            onClick={() => onRequestRepair(installedComp)}
                          >
                            <Wrench className="w-3.5 h-3.5 mr-1.5" />
                            {repairingId === installedComp.id ? 'Revisando...' : 'Revisar PU'}
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              ) : (
                <p className="apx2car-empty">
                  Nenhuma unidade de potência instalada no Carro #{carNumber} no momento — selecione
                  uma unidade do banco abaixo para instalar.
                </p>
              )}
            </div>

            {/* PAINEL DIREITO — controle regulamentar (indicadores + situação) */}
            <div className="space-y-3 min-w-0">
              <div className="apx2car-section-head">
                <span className="apx2car-section-title">Controle regulamentar</span>
                <span className="apx2car-card-sub">
                  Situação das unidades de potência em relação à cota regulamentar da temporada.
                </span>
              </div>
              <dl className="apx2car-indicators">
                <div className="apx2car-indicator">
                  <dt>Cota da temporada</dt>
                  <dd>
                    <span className="apx2car-indicator-value">{effectiveQuota}</span>
                    <span className="apx2car-indicator-extra">PU por piloto</span>
                  </dd>
                </div>
                <div className="apx2car-indicator">
                  <dt>Total de unidades</dt>
                  <dd>
                    <span className="apx2car-indicator-value">{engines.length}</span>
                    <span className="apx2car-indicator-extra">
                      {engines.length > effectiveQuota
                        ? `${engines.length - effectiveQuota} extra(s) · pool físico`
                        : 'no pool físico'}
                    </span>
                  </dd>
                </div>
                <div className="apx2car-indicator">
                  <dt>Instalada no carro</dt>
                  <dd>
                    <span className="apx2car-indicator-value">{installedComp ? 1 : 0}</span>
                    <span className="apx2car-indicator-extra">
                      {installedComp
                        ? `PU #${installedComp.engine_unit_number || 1} instalada`
                        : 'nenhuma instalada'}
                    </span>
                  </dd>
                </div>
                <div className="apx2car-indicator">
                  <dt>No banco</dt>
                  <dd>
                    <span className="apx2car-indicator-value">{pool.bank.length}</span>
                    <span className="apx2car-indicator-extra">
                      {pool.bank.length === 1 ? 'unidade disponível' : 'unidades disponíveis'}
                    </span>
                  </dd>
                </div>
              </dl>
              <div className={`apx2car-pending-item${overQuota ? ' critico' : ''}`}>
                <span className="apx2car-pending-label">
                  {overQuota ? 'Cota Excedida' : 'Dentro da Cota'}
                </span>
                <span className="apx2car-pending-text">
                  {overQuota
                    ? `${engines.length} unidades adquiridas para uma cota de ${effectiveQuota} PU/piloto. A introdução da próxima unidade extra (PU #${nextUnit}) em evento oficial gera sanção de ${penalty} posição(ões) no grid (FIA Art. 28.3).`
                    : `${pool.bank.length === 1 ? '1 unidade disponível' : `${pool.bank.length} unidades disponíveis`} para instalação · ${pool.usedInTrack.length} utilizada(s) em pista.`}
                </span>
              </div>
            </div>
          </div>

          {/* BLOCO 3 — Banco de unidades disponíveis */}
          <div className="space-y-3 min-w-0">
            <div className="apx2car-section-head">
              <span className="apx2car-section-title">Banco de unidades de potência</span>
              <span className="apx2car-card-sub">
                {pool.bank.length === 1
                  ? '1 unidade disponível para instalação.'
                  : `${pool.bank.length} unidades disponíveis para instalação.`}
              </span>
            </div>
            {pool.bank.length === 0 ? (
              <p className="apx2car-empty">
                {readOnly
                  ? `Inventário indisponível para o Carro #${carNumber} desta equipe.`
                  : engines.length === 0
                    ? `Nenhuma unidade de potência registrada para o Carro #${carNumber} na temporada ${seasonYear}.`
                    : `Todas as unidades do Carro #${carNumber} estão instaladas ou fora do banco.`}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                {pool.bank.map((comp) => renderEngineUnitCard(comp, carNumber))}
              </div>
            )}
          </div>
        </section>
      )
    }

    return (
      <div className="space-y-6">
        {/* 04-B1.1 — Cabeçalho do Painel Unidades de Potência (cota efetiva, não fixa em 4) */}
        <div className="apx2car-panel space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
                <Gauge className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-2xl font-black tracking-tight">Unidades de Potência</h2>
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  Gerencie as unidades de potência do cockpit selecionado. Acompanhe desgaste,
                  quilometragem, confiabilidade e disponibilidade dentro da cota regulamentar.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-xs font-mono px-3 py-1 rounded-lg bg-background/60 border border-border/40 text-muted-foreground whitespace-nowrap">
                Temporada: <strong className="text-foreground">{seasonYear}</strong>
              </span>
            </div>
          </div>
        </div>

        {/* 04-B1.1 — BLOCO 1: PILOTO 1 (três blocos da prancha 04.02) */}
        {(!carFocus || carFocus === 1) && renderCockpitSection(1)}

        {/* 04-B1.1 — BLOCO 2: PILOTO 2 (três blocos da prancha 04.02) */}
        {(!carFocus || carFocus === 2) && renderCockpitSection(2)}

        {/* Dialog Canônico de Solicitação de Nova Unidade de Potência Extra */}
        <Dialog
          open={!!pendingAcquisition}
          onOpenChange={(open) => !open && !acquiring && setPendingAcquisition(null)}
        >
          <DialogContent className="apx2car-pu-modal">
            <DialogHeader>
              <DialogTitle className="apx2car-pu-title flex items-center gap-2">
                <PlusCircle className="w-4 h-4 shrink-0" aria-hidden="true" /> Aquisição de Unidade
                de Potência Extra
              </DialogTitle>
              <DialogDescription className="apx2car-pu-sub">
                Aquisição física de PU adicional · Regulamento FIA Art. 28.3 · Temporada{' '}
                {seasonYear}
              </DialogDescription>
            </DialogHeader>

            {pendingAcquisition && (
              <div className="apx2car-pu-advisory">
                {/* 1. Identificação da operação: cockpit, piloto e unidade */}
                <section className="apx2car-pu-op">
                  <dl className="apx2car-pu-stats">
                    <div className="apx2car-pu-stat">
                      <dt>Piloto / Cockpit</dt>
                      <dd className="apx2car-pu-op-driver">
                        {pendingAcquisition.driverName}
                        <span className="apx2car-pu-op-extra">
                          Carro #{pendingAcquisition.carNumber}
                        </span>
                      </dd>
                    </div>
                    <div className="apx2car-pu-stat">
                      <dt>Unidade em Aquisição</dt>
                      <dd className="apx2car-pu-op-unit">
                        PU #{pendingAcquisition.nextUnitNumber}
                        <span className="apx2car-pu-op-extra">unidade física adicional</span>
                      </dd>
                    </div>
                  </dl>
                  <p className="apx2car-pu-op-note">
                    <strong>Aquisição</strong> — a compra coloca a unidade física no banco de
                    reservas; <strong>instalação</strong> e <strong>primeiro uso em pista</strong>{' '}
                    são etapas posteriores e separadas, cada uma com seu próprio enquadramento.
                  </p>
                </section>

                {/* 2. Enquadramento regulamentar (dados efetivos da carreira) */}
                <section className="apx2car-pu-frame warn">
                  <span className="apx2car-pu-frame-head">
                    Enquadramento regulamentar: unidade excedente à cota
                  </span>
                  <dl className="apx2car-pu-stats">
                    <div className="apx2car-pu-stat">
                      <dt>Cota efetiva da carreira</dt>
                      <dd>{effectiveQuota} PU/piloto</dd>
                    </div>
                    <div className="apx2car-pu-stat">
                      <dt>Utilizadas em pista</dt>
                      <dd>{advisoryUsedInTrack}</dd>
                    </div>
                  </dl>
                  <p className="apx2car-pu-frame-text">
                    A PU #{pendingAcquisition.nextUnitNumber} excede a cota regulamentar homologada
                    desta carreira ({effectiveQuota} unidade(s) por piloto) — pool físico atual:
                    {advisoryPoolSize} unidade(s) no Carro #{pendingAcquisition.carNumber}.
                  </p>
                </section>

                {/* 3. Penalidade prevista + momento de aplicação (mecanismo existente) */}
                <section
                  className={`apx2car-pu-penalty${pendingAcquisition.nextUnitNumber > 5 ? ' subsequent' : ''}`}
                  aria-label="Penalidade regulamentar prevista"
                >
                  <div className="apx2car-pu-penalty-head">
                    <ShieldAlert className="apx2car-pu-penalty-icon" aria-hidden="true" />
                    <span className="apx2car-pu-penalty-title">
                      Penalidade prevista: +{pendingAcquisition.penaltyPositions} posição(ões) no
                      grid
                    </span>
                  </div>
                  <p className="apx2car-pu-penalty-text">
                    {pendingAcquisition.nextUnitNumber === 5
                      ? `FIA Art. 28.3: a 1ª utilização da 5ª unidade física acarreta a perda de ${pendingAcquisition.penaltyPositions} posições no grid de largada.`
                      : `FIA Art. 28.3: a utilização da unidade subsequente PU #${pendingAcquisition.nextUnitNumber} acarreta a perda de ${pendingAcquisition.penaltyPositions} posições no grid de largada.`}
                  </p>
                  <div className="apx2car-pu-penalty-moment">
                    <strong>Momento de aplicação:</strong> a sanção não é aplicada no momento da
                    compra nem na Corrida Sprint. Ela será aplicada na{' '}
                    <strong>
                      primeira utilização regulamentarmente relevante — no grid oficial de largada
                      do Grande Prêmio (GP)
                    </strong>
                    , quando o motor for instalado para uma sessão oficial de classificação/corrida.
                  </div>
                </section>

                {/* 4. Quadro financeiro (preservado, identidade visual da prancha) */}
                <section className="apx2car-pu-fin" aria-label="Quadro financeiro da aquisição">
                  <dl className="apx2car-pu-stats">
                    <div className="apx2car-pu-stat">
                      <dt>
                        <Coins className="apx2car-pu-fin-icon" aria-hidden="true" /> Custo de
                        aquisição
                      </dt>
                      <dd>US$ {(pendingAcquisition.costUsd / 1_000_000).toFixed(2)} mi</dd>
                    </div>
                    <div className="apx2car-pu-stat">
                      <dt>Saldo disponível</dt>
                      <dd
                        className={
                          effectiveCash >= pendingAcquisition.costUsd
                            ? 'apx2car-pu-fin-ok'
                            : 'apx2car-pu-fin-no'
                        }
                      >
                        US$ {(effectiveCash / 1_000_000).toFixed(2)} mi
                        {reservedCash > 0 && (
                          <span className="apx2car-pu-op-extra">
                            reservas: US$ {(reservedCash / 1_000_000).toFixed(2)} mi
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  {effectiveCash < pendingAcquisition.costUsd && (
                    <div className="apx2car-pu-fin-alert">
                      <AlertTriangle className="apx2car-pu-fin-icon" aria-hidden="true" />
                      <span>
                        Saldo em caixa insuficiente para realizar a aquisição (requer US${' '}
                        {(pendingAcquisition.costUsd / 1_000_000).toFixed(2)} mi).
                      </span>
                    </div>
                  )}
                </section>
              </div>
            )}

            <DialogFooter className="apx2car-pu-footer">
              <button
                type="button"
                className="apx2car-pu-btn ghost"
                disabled={acquiring}
                onClick={() => setPendingAcquisition(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="apx2car-pu-btn primary"
                disabled={
                  acquiring || !pendingAcquisition || effectiveCash < pendingAcquisition.costUsd
                }
                onClick={handleConfirmAcquisition}
              >
                {acquiring ? 'Processando…' : 'Confirmar aquisição'}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* 04-B2.1 — Modal de instalação de PU (prancha 04.02.M01).
            Abertura somente leitura: setPendingInstall não altera o inventário;
            a persistência continua exclusivamente em handleConfirmInstallation. */}
        <Dialog
          open={!!pendingInstall}
          onOpenChange={(open) => !open && !submitting && setPendingInstall(null)}
        >
          <DialogContent className="apx2car-pu-modal">
            {pendingInstall && (
              <PuInstallContent
                carNumber={pendingInstall.carNumber}
                driverName={pendingInstall.driverName}
                seasonYear={seasonYear}
                targetComp={pendingInstall.targetComp}
                currentInstalled={pendingInstall.currentInstalled}
                poolSize={poolSize}
                effectiveQuota={effectiveQuota}
                fifthPenalty={fifthPenalty}
                subsequentPenalty={subsequentPenalty}
                submitting={submitting}
                onCancel={() => setPendingInstall(null)}
                onConfirm={handleConfirmInstallation}
              />
            )}
          </DialogContent>
        </Dialog>
      </div>
    )
  },
)
