import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus } from 'lucide-react'
import { RdEmergencyFabricationSummary } from './RdEmergencyFabricationSummary'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  formatCost,
  fetchCareerSpecifications,
  SPECIFICATION_FAMILY_LABELS,
  technicalImageUrl,
  type RdVersionsState,
} from '@/components/team/rdProjectsViews'
import {
  INDUSTRIAL_COMPONENT_TYPES,
  getFabricationPoints,
  getUnitFabricationCost,
} from '@/services/industrialPolicy'
import { calculateEffectiveAvailableCash } from '@/services/rookieQuotaDebtLiquidationService'
import { probeEligibleReserve } from '@/services/emergencyFabricationReserveProbe'
import type {
  EmergencyQueueOrderLike,
  EmergencyWindowFacts,
} from '@/services/emergencyFabricationAvailability'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import type { CareerStateRecord } from '@/services/career'
import { INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE } from '@/services/industrialStates'

/**
 * APEX 2.01 — E4.2A — rascunho de solicitação de fabricação convencional.
 * Preenchido exclusivamente com dados já validados localmente (família
 * homologada, especificação REAL liberada, quantidade inteira positiva) e
 * valores calculados pela industrialPolicy. O servidor é a autoridade
 * definitiva sobre elegibilidade e valores finais.
 */
export interface RdFabricationRequestDraft {
  careerId: string
  teamId: string
  seasonYear: number
  family: ChassisComponentCostKey
  familyLabel: string
  specId: string
  specVersionLabel: string
  quantity: number
  unitCost: number
  totalCost: number
  totalPoints: number
  imageUrl: string | null
  forecastText: string | null
}

/**
 * APEX 2.01 — E4.1B — PAINEL LATERAL DE NOVA FABRICAÇÃO (somente leitura).
 *
 * Configuração LOCAL de uma futura ordem de fabricação: família (exclusivamente
 * as 8 famílias homologadas da Política Industrial V1 — NUNCA unidades de
 * potência), especificação REAL liberada da equipe/temporada
 * (componentSpecificationPersistence via fetchCareerSpecifications — nenhuma
 * versão inventada) e quantidade com controles +/−.
 *
 * Custos e pontos NUNCA são constantes locais: vêm de industrialPolicy
 * (getUnitFabricationCost / getFabricationPoints). Disponibilidade financeira
 * só é apresentada quando comprovada pelos serviços existentes
 * (calculateEffectiveAvailableCash sobre o careerState real).
 *
 * NENHUMA ordem é criada ou persistida aqui — o botão "Solicitar fabricação"
 * permanece visível e DESABILITADO enquanto a Engenharia V2 estiver desativada.
 */

export interface RdNewFabricationPanelProps {
  careerId: string
  teamId: string | null
  seasonYear: number | null
  /** Capacidade produtiva prevista por GP (computeIndustrialCapacity). */
  projectedCapacity: number | null
  /** Pontos pendentes da fila atual (null = fila não consultável). */
  queuePendingPoints: number | null
  /** Gate industrial desativado: consultas bloqueadas, interface visível. */
  gateDisabled: boolean
  careerState: CareerStateRecord | null
  /**
   * E4.2A — envia o rascunho pronto para confirmação (a tela-mãe abre o
   * diálogo e chama o serviço canônico). Opcional: sem ele, o painel segue
   * somente leitura — botão desabilitado (comportamento com gate desativado).
   */
  onRequestSubmit?: (draft: RdFabricationRequestDraft) => void
  /**
   * E4.3B.2a — abre o diálogo de revisão da fabricação emergencial.
   * Opcional: sem ele, o resumo emergencial fica somente leitura.
   */
  onRequestEmergency?: (selection: RdEmergencySelection) => void
  /** Fila industrial real do GP (null = não consultável com o gate atual). */
  industrialQueue?: readonly EmergencyQueueOrderLike[] | null
  /** Janela operacional derivada do calendário real (null = não consultado). */
  emergencyWindow?: EmergencyWindowFacts | null
  /** Parque fechado declarado pela tela-mãe (isParcFerme canônico). */
  parcFerme?: boolean
}

/** Seleção mínima para abrir o diálogo emergencial (custo é do motor). */
export interface RdEmergencySelection {
  family: ChassisComponentCostKey
  familyLabel: string
  specId: string
  specVersionLabel: string
  hasEligibleReserve: boolean | null
}

const MIN_QUANTITY = 1
const MAX_QUANTITY = 99

const GATE_HINT = 'Operações industriais disponíveis após a ativação da Engenharia V2.'

function clampQuantity(value: number): number {
  if (!Number.isFinite(value)) return MIN_QUANTITY
  return Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, Math.floor(value)))
}

export function RdNewFabricationPanel({
  careerId,
  teamId,
  seasonYear,
  projectedCapacity,
  queuePendingPoints,
  gateDisabled,
  careerState,
  onRequestSubmit,
  onRequestEmergency,
  industrialQueue = null,
  emergencyWindow = null,
  parcFerme = false,
}: RdNewFabricationPanelProps) {
  // E4.3B.2a — estoque físico REAL da família (null = não verificado).
  const [reserveProbe, setReserveProbe] = useState<{
    family: ChassisComponentCostKey
    hasEligibleReserve: boolean | null
  } | null>(null)

  const [mode, setMode] = useState<'conventional' | 'emergency'>('conventional')
  const [family, setFamily] = useState<ChassisComponentCostKey | null>(null)
  const [specId, setSpecId] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(MIN_QUANTITY)
  const [specsState, setSpecsState] = useState<RdVersionsState | null>(null)
  const [specsLoading, setSpecsLoading] = useState(false)

  const scopeReady = Boolean(careerId && teamId && typeof seasonYear === 'number')

  // Especificações REAIS da equipe/temporada — consulta bloqueada quando o
  // gate está desativado (estado de indisponibilidade, sem dados fictícios).
  useEffect(() => {
    if (gateDisabled || !scopeReady) {
      setSpecsState(null)
      setSpecsLoading(false)
      return
    }
    let cancelled = false
    setSpecsLoading(true)
    fetchCareerSpecifications({
      careerId,
      teamId: teamId ?? undefined,
      seasonYear: seasonYear ?? undefined,
    })
      .then((state) => {
        if (!cancelled) setSpecsState(state)
      })
      .finally(() => {
        if (!cancelled) setSpecsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [careerId, teamId, seasonYear, gateDisabled, scopeReady])

  // E4.3B.2a — sonda da reserva elegível. Sem leitura confiável o resultado é
  // null ("a verificar"), nunca "sem reserva".
  useEffect(() => {
    if (gateDisabled || !scopeReady || !family || typeof seasonYear !== 'number' || !teamId) {
      setReserveProbe(null)
      return
    }
    let cancelled = false
    void probeEligibleReserve({
      careerId,
      teamId,
      seasonYear,
      componentType: family,
    }).then((result) => {
      if (cancelled) return
      setReserveProbe({
        family,
        hasEligibleReserve: result === null ? null : result.hasEligibleReserve,
      })
    })
    return () => {
      cancelled = true
    }
  }, [careerId, teamId, seasonYear, family, gateDisabled, scopeReady])

  const hasEligibleReserve =
    reserveProbe && reserveProbe.family === family ? reserveProbe.hasEligibleReserve : null

  const releasedSpecsByFamily = useMemo(() => {
    const map = new Map<ChassisComponentCostKey, RdVersionsState['specs']>()
    for (const spec of specsState?.specs ?? []) {
      if (spec.release_state !== 'LIBERADA') continue
      const key = spec.component_type as ChassisComponentCostKey
      if (!(INDUSTRIAL_COMPONENT_TYPES as readonly string[]).includes(key)) continue
      const list = map.get(key) ?? []
      list.push(spec)
      map.set(key, list)
    }
    return map
  }, [specsState])

  const familySpecs = family ? (releasedSpecsByFamily.get(family) ?? []) : []
  const selectedSpec = familySpecs.find((s) => s.id === specId) ?? null

  // Custos e pontos exclusivamente pelo motor canônico (industrialPolicy).
  const unitCost = family ? getUnitFabricationCost(family) : null
  const pointsPerUnit = family ? getFabricationPoints(family) : null
  const totalCost = unitCost !== null ? unitCost * quantity : null
  const totalPoints = pointsPerUnit !== null ? pointsPerUnit * quantity : null

  // Estimativa de conclusão considerando a fila (quando calculável) —
  // PREVISÃO, nunca garantia.
  const completionText = useMemo(() => {
    if (family === null || totalPoints === null) return null
    if (projectedCapacity === null || projectedCapacity <= 0) return null
    if (gateDisabled) return null
    if (queuePendingPoints !== null) {
      const cycles = Math.ceil((queuePendingPoints + totalPoints) / projectedCapacity)
      return `≈ ${cycles} GP(s) após a solicitação (fila atual: ${queuePendingPoints} pts) — estimativa, não garantia.`
    }
    const cycles = Math.ceil(totalPoints / projectedCapacity)
    return `≈ ${cycles} GP(s) sem considerar a fila (dados indisponíveis) — estimativa, não garantia.`
  }, [family, totalPoints, projectedCapacity, queuePendingPoints, gateDisabled])

  // Disponibilidade financeira SOMENTE quando comprovada pelo careerState real.
  const effectiveCash = useMemo(() => {
    if (!careerState) return null
    return calculateEffectiveAvailableCash({
      cashBalance: careerState.cash_balance ?? 0,
      reservedCash: careerState.reserved_cash ?? 0,
    }).effectiveAvailableCash
  }, [careerState])

  const cashComparison =
    effectiveCash !== null && totalCost !== null
      ? totalCost <= effectiveCash
        ? 'Custo total dentro do caixa efetivo disponível.'
        : 'Custo total excede o caixa efetivo disponível.'
      : null

  const familyLabel = family ? SPECIFICATION_FAMILY_LABELS[family] : null
  const imageUrl = family ? technicalImageUrl(family) : null

  // E4.2A — rascunho completo (tudo válido e calculado pelos serviços canônicos).
  const draftReady = Boolean(
    careerId &&
    teamId &&
    typeof seasonYear === 'number' &&
    seasonYear > 0 &&
    family &&
    selectedSpec &&
    quantity >= MIN_QUANTITY &&
    unitCost !== null &&
    totalCost !== null &&
    totalPoints !== null,
  )

  const submitDraft = () => {
    if (!draftReady || !onRequestSubmit) return
    onRequestSubmit({
      careerId,
      teamId: teamId as string,
      seasonYear: seasonYear as number,
      family: family as ChassisComponentCostKey,
      familyLabel: familyLabel as string,
      specId: (selectedSpec as NonNullable<typeof selectedSpec>).id,
      specVersionLabel: (selectedSpec as NonNullable<typeof selectedSpec>).version_label,
      quantity,
      unitCost: unitCost as number,
      totalCost: totalCost as number,
      totalPoints: totalPoints as number,
      imageUrl,
      forecastText: completionText,
    })
  }

  const specsMessage = (() => {
    if (gateDisabled) {
      return (
        'Consulta de especificações indisponível — ' +
        INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE.toLowerCase()
      )
    }
    if (!scopeReady) {
      return 'Consulta de especificações indisponível — equipe ou temporada não identificadas.'
    }
    if (specsLoading) return 'Consultando especificações liberadas da equipe…'
    if (!specsState) return null
    if (specsState.status === 'error') return specsState.errorMessage
    if (specsState.status === 'empty') return 'Nenhuma especificação registrada nesta temporada.'
    if (!family) return 'Selecione uma família para listar as especificações liberadas.'
    if (familySpecs.length === 0) {
      return 'Nenhuma especificação liberada para esta família nesta temporada.'
    }
    return null
  })()

  return (
    <aside aria-label="Painel de nova fabricação" className="apx2rd-fab-side">
      <div className="apx2rd-fab-side__head">
        <h4 className="apx2rd-fab-side__title">Nova fabricação</h4>
        <p className="apx2rd-fab-side__sub">
          Configuração local — nenhuma ordem é criada nesta etapa. Apenas as 8 famílias homologadas
          da Política Industrial V1 (unidades de potência fora do escopo).
        </p>
      </div>

      <div className="apx2rd-fab-side__body">
        <div className="apx2rd-fab-side__field">
          <Label htmlFor="apx2rd-fab-side-mode" className="apx2rd-fab-side__label">
            Modalidade
          </Label>
          <Select
            value={mode}
            onValueChange={(value) => setMode(value === 'emergency' ? 'emergency' : 'conventional')}
          >
            <SelectTrigger id="apx2rd-fab-side-mode" className="w-full">
              <SelectValue placeholder="Selecione a modalidade" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="conventional">Fabricação convencional</SelectItem>
              <SelectItem value="emergency">Fabricação emergencial</SelectItem>
            </SelectContent>
          </Select>
          {mode === 'emergency' && (
            <p className="apx2rd-fab-side__note apx2rd-fab-side__note--emergency">
              Uso excepcional: 150% do custo convencional, incidência integral no teto, 1 unidade
              por equipe por GP.
            </p>
          )}
        </div>

        {mode === 'conventional' && (
          <>
            <div className="apx2rd-fab-side__media">
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt={`Imagem técnica — ${familyLabel}`}
                  width={640}
                  height={360}
                  loading="lazy"
                />
              ) : (
                <span aria-hidden="true">selecione uma família</span>
              )}
            </div>

            <div className="apx2rd-fab-side__field">
              <Label htmlFor="apx2rd-fab-side-family" className="apx2rd-fab-side__label">
                Família
              </Label>
              <Select
                value={family ?? ''}
                onValueChange={(value) => {
                  setFamily(value === '' ? null : (value as ChassisComponentCostKey))
                  setSpecId(null)
                }}
              >
                <SelectTrigger id="apx2rd-fab-side-family" className="w-full">
                  <SelectValue placeholder="Selecione a família" />
                </SelectTrigger>
                <SelectContent>
                  {INDUSTRIAL_COMPONENT_TYPES.map((key) => (
                    <SelectItem key={key} value={key}>
                      {SPECIFICATION_FAMILY_LABELS[key]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="apx2rd-fab-side__field">
              <Label htmlFor="apx2rd-fab-side-spec" className="apx2rd-fab-side__label">
                Especificação liberada
              </Label>
              {family && familySpecs.length > 0 && !gateDisabled ? (
                <Select
                  value={specId ?? ''}
                  onValueChange={(value) => setSpecId(value === '' ? null : value)}
                >
                  <SelectTrigger id="apx2rd-fab-side-spec" className="w-full">
                    <SelectValue placeholder="Selecione a especificação" />
                  </SelectTrigger>
                  <SelectContent>
                    {familySpecs.map((spec) => (
                      <SelectItem key={spec.id} value={spec.id}>
                        {spec.version_label} ·{' '}
                        {SPECIFICATION_FAMILY_LABELS[
                          spec.component_type as ChassisComponentCostKey
                        ] ?? spec.component_label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <p className="apx2rd-fab-side__note" role="status">
                  {specsMessage ?? '—'}
                </p>
              )}
              {selectedSpec && (
                <p className="apx2rd-fab-side__note">
                  Selecionada: {selectedSpec.version_label} — liberada para fabricação.
                </p>
              )}
            </div>

            <div className="apx2rd-fab-side__field">
              <Label htmlFor="apx2rd-fab-side-qty" className="apx2rd-fab-side__label">
                Quantidade
              </Label>
              <div className="apx2rd-fab-side__qty">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Reduzir quantidade em uma unidade"
                  disabled={quantity <= MIN_QUANTITY}
                  onClick={() => setQuantity((q) => clampQuantity(q - 1))}
                >
                  <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <Input
                  id="apx2rd-fab-side-qty"
                  className="apx2rd-fab-side__qty-input"
                  type="number"
                  inputMode="numeric"
                  min={MIN_QUANTITY}
                  max={MAX_QUANTITY}
                  value={quantity}
                  onChange={(e) => setQuantity(clampQuantity(Number(e.target.value)))}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Aumentar quantidade em uma unidade"
                  disabled={quantity >= MAX_QUANTITY}
                  onClick={() => setQuantity((q) => clampQuantity(q + 1))}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
                <span className="apx2rd-fab-side__note">1 a {MAX_QUANTITY} unidades</span>
              </div>
            </div>

            <dl className="apx2rd-fab-side__metrics">
              <div>
                <dt>Custo unitário</dt>
                <dd>{unitCost !== null ? formatCost(unitCost) : '—'}</dd>
              </div>
              <div>
                <dt>Custo total</dt>
                <dd>{totalCost !== null ? formatCost(totalCost) : '—'}</dd>
              </div>
              <div>
                <dt>Pontos por unidade</dt>
                <dd>{pointsPerUnit !== null ? String(pointsPerUnit) : '—'}</dd>
              </div>
              <div>
                <dt>Pontos totais</dt>
                <dd>{totalPoints !== null ? String(totalPoints) : '—'}</dd>
              </div>
              <div>
                <dt>Capacidade por GP (prevista)</dt>
                <dd>
                  {projectedCapacity !== null && !gateDisabled ? String(projectedCapacity) : '—'}
                </dd>
              </div>
              <div>
                <dt>Disponibilidade financeira</dt>
                <dd>{effectiveCash !== null && !gateDisabled ? formatCost(effectiveCash) : '—'}</dd>
              </div>
            </dl>

            {cashComparison && <p className="apx2rd-fab-side__note">{cashComparison}</p>}

            <p className="apx2rd-fab-side__note apx2rd-fab-side__note--forecast">
              {completionText
                ? `Conclusão estimada: ${completionText}`
                : 'Conclusão estimada indisponível — selecione família, especificação e verifique a capacidade prevista.'}
            </p>

            <div className="apx2rd-fab__command">
              <Button
                type="button"
                className="apx2rd-fab__command-btn w-full"
                disabled={gateDisabled || !draftReady || !onRequestSubmit}
                aria-describedby="apx2rd-fab-side-gate-hint"
                onClick={submitDraft}
              >
                Solicitar fabricação
              </Button>
              <p id="apx2rd-fab-side-gate-hint" className="apx2rd-fab__command-hint">
                {gateDisabled
                  ? GATE_HINT
                  : 'A confirmação final ocorre em um diálogo antes do registro.'}
              </p>
            </div>
          </>
        )}

        {mode === 'emergency' && (
          <RdEmergencyFabricationSummary
            family={family}
            selectedSpec={selectedSpec}
            specsLoading={specsLoading}
            specsUnavailable={gateDisabled || !scopeReady}
            careerState={careerState}
            gateDisabled={gateDisabled}
            hasEligibleReserve={hasEligibleReserve}
            queue={industrialQueue}
            window={emergencyWindow}
            parcFerme={parcFerme}
            onOpenConfirm={
              onRequestEmergency && family && selectedSpec
                ? () =>
                    onRequestEmergency({
                      family,
                      familyLabel: SPECIFICATION_FAMILY_LABELS[family] ?? family,
                      specId: selectedSpec.id,
                      specVersionLabel: selectedSpec.version_label,
                      hasEligibleReserve,
                    })
                : undefined
            }
          />
        )}
      </div>
    </aside>
  )
}
