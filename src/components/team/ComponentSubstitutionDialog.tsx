/**
 * APEX 2.01 — Engenharia V2, Etapa C3 (prancha 04.03.M03-N — Confirmação de
 * Substituição): comparação lado a lado entre a unidade instalada no cockpit
 * de destino e a reserva selecionada no banco do componente, validação prévia
 * de elegibilidade física (B2) e confirmação BLOQUEADA.
 *
 * F1A-VIS-06B — modo "direct": o botão Substituir do cartão abre ESTE MESMO
 * diálogo direto (sem passar pela ficha técnica). Nesse modo a coluna direita
 * lista as unidades sobressalentes INDIVIDUALMENTE (seletor único, nº de
 * série, versão, integridade, km) e a peça selecionada fica destacada.
 *
 * IND-02 — confirmação ATIVA: o botão "Confirmar substituição" chama o hook
 * transacional POST /backend/v1/engineering/v2/physical-installation
 * (requestPhysicalInstallation). A validação FINAL é SEMPRE do servidor
 * (titularidade, escopo, especificação LIBERADA, regulamento, idempotência);
 * a elegibilidade B2 aqui é prévia e orientativa. Instalação de unidade já
 * fabricada e paga custa US$ 0 (nenhuma cobrança de fabricação).
 *
 * Entrada: unidade selecionada no ComponentBankSheet (ficha do banco) OU
 * chamada direta do cartão + escopo da TeamCarPage. NÃO cria rota, inventário
 * ou regra nova: reusa assessSharedStockPhysicalEligibility (B2),
 * CHASSIS_COMPONENT_SPECS (catálogo canônico) e a régua de condição da página.
 * SUBSTITUTION_LOCKED_REASON permanece como motivo legível quando a operação
 * não pode ser habilitada (sem reserva elegível/escopo). Mensagens sempre em
 * pt-BR (diretriz I18N-ERRORS).
 */

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowDownUp,
  CheckCircle2,
  Info,
  Loader2,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import type { CarComponentRecord } from '@/services/teamManagement'
import {
  assessSharedStockPhysicalEligibility,
  type PhysicalComponentInput,
  type PhysicalInventoryUnit,
  type SharedStockPhysicalEligibility,
} from '@/services/physicalComponentInventory'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'
import {
  chassisConditionTone,
  type ChassisComponentSpec,
} from '@/components/team/ChassisComponentCard'
import {
  buildInstallationIdempotencyKey,
  requestPhysicalInstallation,
} from '@/services/physicalInstallationV2'

export const SUBSTITUTION_LOCKED_REASON =
  'Nova operação de estoque disponível após a integração da fabricação e das regras financeiras.'

export type SubstitutionTargetCar = 1 | 2

/** 'confirm' = fluxo da ficha (reserva pré-selecionada); 'direct' = cartão (seletor). */
export type SubstitutionDialogMode = 'confirm' | 'direct'

export interface SubstitutionDialogSpec {
  /** Família canônica (catálogo 04.03-R) da ficha que abriu a confirmação. */
  family: ChassisComponentSpec
  seasonYear: number
  /** Unidade de reserva pré-selecionada — null no modo direto (seleção no box). */
  reserveUnit: PhysicalInventoryUnit | null
}

export interface ComponentSubstitutionDialogProps {
  open: boolean
  spec: SubstitutionDialogSpec | null
  /** Unidades da família/temporada (ficha do banco reusa o mesmo organizer). */
  familyUnits: PhysicalInventoryUnit[]
  /** Piloto real por cockpit (driver_contracts ACTIVE), do escopo da página. */
  carDriverNames: { 1: string | null; 2: string | null }
  /** Temporada encerrada — consulta em modo somente leitura (padrão C2). */
  readOnly: boolean
  /** Restrições operacionais da página (sessão em curso / parque fechado). */
  isSessionInProgress: boolean
  isParcFerme: boolean
  /** Unidade da família instalada no cockpit de DESTINO (dado real da página). */
  installedInTarget?: PhysicalInventoryUnit | null
  /** Modo de abertura: confirmação da ficha (padrão) ou box direto do cartão. */
  mode?: SubstitutionDialogMode
  /** Sobressalentes disponíveis da família (modo direto — organizer B2). */
  availableUnits?: PhysicalInventoryUnit[]
  /** Falha de consulta do estoque: mensagem própria, sem painel vazio. */
  stockUnavailable?: boolean
  /** Escopo da carreira ativa — exigido para confirmar a instalação (IND-02). */
  careerId?: string
  teamId?: string
  /** Recarrega o inventário da página após instalação confirmada pelo servidor. */
  onInstalledSuccess?: () => void | Promise<void>
  onOpenChange: (open: boolean) => void
  /** Retorno à ficha técnica: o hospedeiro fecha este modal ANTES de reabri-la. */
  onBackToSheet: () => void
}

/** Rótulo do estado persistido — mesma régua operacional da página. */
function operationalLabel(unit: PhysicalInventoryUnit): string {
  switch (unit.status) {
    case 'ACTIVE_INSTALLED':
      return 'Operacional'
    case 'AVAILABLE_BENCH':
      return 'Em banco'
    case 'MAINTENANCE':
      return 'Em manutenção'
    case 'RETIRED':
      return 'Aposentada'
    default:
      return unit.isInstalled ? 'Operacional' : 'Em banco'
  }
}

/** Cartão lateral da comparação (mesma paleta e régua de condição da ficha). */
function ComparisonSide({
  title,
  subtitle,
  spec,
  unit,
  isInstalled,
}: {
  title: string
  subtitle: string
  spec: ChassisComponentSpec
  unit: PhysicalInventoryUnit
  isInstalled: boolean
}) {
  const tone = chassisConditionTone(unit.conditionPct)
  const serial = unit.serial || unit.id

  return (
    <article className={`apx2car-sub-side${isInstalled ? ' is-installed' : ''}`}>
      <header className="apx2car-sub-side-head">
        <span className="apx2car-sub-side-tag">{title}</span>
        <span className="apx2car-sub-side-sub">{subtitle}</span>
      </header>

      <div className="apx2car-sub-side-media">
        <img
          src={spec.imageUrl}
          alt={`Imagem técnica de ${spec.name}`}
          loading="lazy"
          width={120}
          height={120}
          onError={(e) => {
            // Sem mídia quando o arquivo não existe no catálogo canônico —
            // nunca placeholder de IA (APEX-ASSET-CANON-01).
            e.currentTarget.style.display = 'none'
          }}
        />
      </div>

      <h4 className="apx2car-sub-side-name">{spec.name}</h4>

      <dl className="apx2car-sub-side-stats">
        <div className="apx2car-sub-side-stat">
          <dt>Número de série</dt>
          <dd>{serial}</dd>
        </div>
        <div className="apx2car-sub-side-stat">
          <dt>Especificação técnica</dt>
          <dd>{unit.specLevel ? `Espec. ${unit.specLevel}` : 'Sem especificação conhecida'}</dd>
        </div>
        <div className="apx2car-sub-side-stat">
          <dt>Estado operacional</dt>
          <dd>{operationalLabel(unit)}</dd>
        </div>
        <div className="apx2car-sub-side-stat">
          <dt>Quilometragem</dt>
          <dd>{unit.mileageKm.toLocaleString('pt-BR')} km</dd>
        </div>
      </dl>

      {/* Integridade condicional (verde/âmbar/vermelho) — régua canônica */}
      <div
        className="apx2car-sub-side-meter"
        role="img"
        aria-label={`Integridade: ${unit.conditionPct}%`}
      >
        <span className="apx2car-sub-side-meter-track">
          <span
            className={`apx2car-sub-side-meter-fill ${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, unit.conditionPct))}%` }}
          />
        </span>
        <span className="apx2car-sub-side-meter-text">Integridade {unit.conditionPct}%</span>
      </div>
    </article>
  )
}

export function ComponentSubstitutionDialog({
  open,
  spec,
  familyUnits,
  carDriverNames,
  readOnly,
  isSessionInProgress,
  isParcFerme,
  installedInTarget,
  mode = 'confirm',
  availableUnits = [],
  stockUnavailable = false,
  careerId,
  teamId,
  onInstalledSuccess,
  onOpenChange,
  onBackToSheet,
}: ComponentSubstitutionDialogProps) {
  const [targetCar, setTargetCar] = useState<SubstitutionTargetCar>(1)
  // Modo direto: seleção do sobressalente VIVE aqui (um seletor individual;
  // limpo ao fechar para não vazar entre famílias).
  const [selectedReserveId, setSelectedReserveId] = useState<string | null>(null)
  // IND-02: envio da instalação ao hook transacional + retorno ao usuário.
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'fail'; message: string } | null>(null)

  useEffect(() => {
    if (!open) {
      setSelectedReserveId(null)
      setFeedback(null)
    }
  }, [open])

  // Alvos derivados de dados reais: reserva sempre; instalada é OPCIONAL (a
  // família pode não ter unidade no cockpit escolhido).
  const reserveUnit = mode === 'direct' ? null : (spec?.reserveUnit ?? null)
  const family = spec?.family ?? null
  const seasonYear = spec?.seasonYear ?? null
  const familyType = reserveUnit?.componentType ?? family?.type ?? null

  // Unidade da MESMA FAMÍLIA instalada no cockpit escolhido (dado real do
  // organizer B2; nunca atribuída por inferência).
  const installedUnit = useMemo(() => {
    if (!familyType) return null
    return (
      familyUnits.find(
        (u) => u.isInstalled && u.carIndex === targetCar && u.componentType === familyType,
      ) ?? null
    )
  }, [familyUnits, familyType, targetCar])

  // Sobressalente ativo: pré-selecionado (ficha) ou escolhido no seletor (box).
  const activeReserve = useMemo(() => {
    if (mode !== 'direct') return reserveUnit
    if (!selectedReserveId) return null
    return availableUnits.find((u) => u.id === selectedReserveId) ?? null
  }, [mode, reserveUnit, selectedReserveId, availableUnits])

  // Unidade instalada no OUTRO cockpit — bloqueio de instalação simultânea (B2).
  const otherCar: SubstitutionTargetCar = targetCar === 1 ? 2 : 1
  const installedInOther = useMemo(() => {
    if (!familyType) return null
    return (
      familyUnits.find(
        (u) => u.isInstalled && u.carIndex === otherCar && u.componentType === familyType,
      ) ?? null
    )
  }, [familyUnits, familyType, otherCar])

  // Adaptação de CHAMADA (não de contrato): a B2 espera o registro em formato
  // canônico (snake_case, PhysicalComponentInput) — conversão local da unidade
  // já classificada pelo organizer; o contrato assessSharedStockPhysicalEligibility
  // permanece intocado.
  const toPhysicalComponentInput = (u: PhysicalInventoryUnit): PhysicalComponentInput => ({
    id: u.id,
    component_type: u.componentType,
    career_id: u.careerId,
    team_id: u.teamId,
  })
  const installedInTargetRecord = installedInTarget
    ? toPhysicalComponentInput(installedInTarget)
    : null
  const installedInOtherRecord = installedInOther
    ? toPhysicalComponentInput(installedInOther)
    : null

  // Elegibilidade FÍSICA prévia (B2 — assessSharedStockPhysicalEligibility):
  // carreira, equipe, temporada, família, disponibilidade física e ausência de
  // instalação simultânea. Reavaliada por cockpit; nada é gravado aqui.
  const eligibility = useMemo<SharedStockPhysicalEligibility | null>(() => {
    if (!activeReserve || !family || seasonYear === null) return null
    return assessSharedStockPhysicalEligibility({
      unit: activeReserve,
      target: {
        careerId: activeReserve.careerId,
        teamId: activeReserve.teamId,
        seasonYear,
        componentType: activeReserve.componentType as ChassisComponentCostKey,
        targetCarIndex: targetCar,
      },
      currentlyInstalledInTarget: installedInTargetRecord ?? null,
      currentlyInstalledInOtherCockpit: installedInOtherRecord ?? null,
    })
  }, [
    activeReserve,
    family,
    seasonYear,
    targetCar,
    installedInTargetRecord,
    installedInOtherRecord,
  ])

  if (!open || !spec || !family) return null

  const integrityDelta =
    installedUnit !== null && activeReserve !== null
      ? Math.round((activeReserve.conditionPct - installedUnit.conditionPct) * 10) / 10
      : null

  // Destino previsto da unidade removida — derivado SOMENTE da condição real
  // (limiar 40 = início do vermelho da régua canônica; sem regra nova).
  const removedUnitFate =
    installedUnit === null
      ? null
      : (installedUnit.conditionPct ?? 0) >= 40
        ? 'retorno ao estoque como reserva reutilizável'
        : 'aposentadoria (integridade insuficiente para retorno ao estoque)'

  // Autorização operacional (distinta da elegibilidade física): restrições
  // existentes — histórico (readOnly) e estado da página (sessão/parque).
  const operationalRestrictions = [
    ...(readOnly ? ['Temporada encerrada — inventário em modo somente leitura.'] : []),
    ...(isSessionInProgress ? ['Sessão em andamento — substituição não autorizada.'] : []),
    ...(isParcFerme ? ['Parque fechado — substituição não autorizada.'] : []),
  ]

  // IND-02: a confirmação fica disponível quando há reserva elegível e nenhuma
  // restrição operacional. A validação FINAL (gates, escopo, especificação
  // LIBERADA, regulamento, idempotência) é SEMPRE do servidor transacional.
  const canConfirm =
    !!activeReserve &&
    !!careerId &&
    !!teamId &&
    seasonYear !== null &&
    !!eligibility?.eligible &&
    operationalRestrictions.length === 0 &&
    !submitting

  const handleConfirmSubstitution = async () => {
    if (!canConfirm || !activeReserve || !family || seasonYear === null) return
    setSubmitting(true)
    setFeedback(null)
    try {
      // Chave de idempotência DESTA operação (F1A-17): estável por estado — o
      // mesmo reenvio devolve o recibo original; uma nova substituição legítima
      // (após a instalação) muda de estado e recebe chave distinta.
      const idempotencyKey = buildInstallationIdempotencyKey({
        careerId,
        teamId,
        seasonYear,
        family: familyType ?? '',
        targetCockpit: targetCar,
        newUnitId: activeReserve.id,
        previousUnitId: installedUnit?.id ?? null,
        sequence: activeReserve.installationHistory.length + 1,
      })
      const response = await requestPhysicalInstallation({
        careerId,
        teamId,
        seasonYear,
        family: familyType ?? '',
        targetCockpit: targetCar,
        newUnitId: activeReserve.id,
        currentUnitId: installedUnit?.id ?? null,
        idempotencyKey,
      })
      if (response.ok) {
        setFeedback({
          tone: 'ok',
          message:
            response.message ??
            'Substituição concluída: a reserva foi instalada e a peça anterior retirada conforme o estado físico (US$ 0 — nenhuma cobrança de fabricação).',
        })
        await onInstalledSuccess?.()
      } else {
        setFeedback({
          tone: 'fail',
          message:
            response.message ??
            'A instalação não foi autorizada pelo servidor. Nada foi gravado — verifique o inventário e tente novamente.',
        })
      }
    } catch (err: unknown) {
      setFeedback({
        tone: 'fail',
        message:
          err instanceof Error && err.message
            ? err.message
            : 'Falha de comunicação com o servidor. Nada foi gravado — tente novamente.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section
      className="apx2car-sub"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apx2car-sub-title"
      data-testid="component-substitution-dialog"
    >
      {/* Conteúdo rolável; rodapé (ações) fixo fora da rolagem quando o box
          é exibido no modal amplo (apx2car-wide-modal). */}
      <div className="apx2car-sub-scroll">
        {/* Título no formato da prancha 04.03.M03-N: a AÇÃO como título
            ("Instalar asa dianteira") e o cockpit de destino logo abaixo. */}
        <header className="apx2car-sub-head">
          <p className="apx2car-sub-kicker">
            {mode === 'direct' ? 'Substituir componente' : 'Confirmação de substituição'}
          </p>
          <h3 id="apx2car-sub-title" className="apx2car-sub-title">
            {mode === 'direct'
              ? `Substituir ${family.name.toLowerCase()}`
              : `Instalar ${family.name.toLowerCase()}`}
          </h3>
          <p className="apx2car-sub-meta">
            Carro #{targetCar} ·{' '}
            {(carDriverNames[targetCar] ?? 'Piloto não definido').toUpperCase()}
          </p>
        </header>

        {/* 1. Cockpit de destino — pilotos reais dos contratos (TeamCarPage) */}
        <div className="apx2car-sub-cockpits" role="radiogroup" aria-label="Cockpit de destino">
          {([1, 2] as const).map((car) => (
            <button
              key={car}
              type="button"
              role="radio"
              aria-checked={targetCar === car}
              className={`apx2car-sub-cockpit${targetCar === car ? ' is-active' : ''}`}
              onClick={() => setTargetCar(car)}
              disabled={readOnly}
            >
              <span className="apx2car-sub-cockpit-car">Carro {car}</span>
              <span className="apx2car-sub-cockpit-driver">
                {carDriverNames[car] ?? 'Piloto não definido'}
              </span>
            </button>
          ))}
        </div>

        {/* 2. Instalada + reserva: ficha = comparação lado a lado; box direto =
            instalada à esquerda e seletor de sobressalentes à direita. */}
        {mode === 'direct' ? (
          <div className="apx2car-sub-grid">
            <div className="apx2car-sub-grid-left">
              {installedUnit ? (
                <ComparisonSide
                  title="Componente instalado"
                  subtitle={`Carro ${targetCar} · ${carDriverNames[targetCar] ?? 'Piloto não definido'}`}
                  spec={family}
                  unit={installedUnit}
                  isInstalled
                />
              ) : (
                <p className="apx2car-sub-state" role="status">
                  <Info size={14} aria-hidden="true" />
                  {`Nenhuma unidade desta família instalada no Carro ${targetCar} nesta temporada. Após a ativação da operação, a reserva poderá ser instalada diretamente.`}
                </p>
              )}
            </div>

            <div className="apx2car-sub-grid-right">
              <h4 className="apx2car-pick-title">
                Sobressalentes disponíveis
                {!stockUnavailable && (
                  <span className="apx2car-pick-count">
                    {availableUnits.length} {availableUnits.length === 1 ? 'unidade' : 'unidades'}
                  </span>
                )}
              </h4>

              {stockUnavailable ? (
                <p className="apx2car-sub-state" role="alert">
                  <AlertTriangle size={14} aria-hidden="true" />
                  Não foi possível consultar o estoque.
                </p>
              ) : availableUnits.length === 0 ? (
                <p className="apx2car-sub-state" role="status">
                  <Info size={14} aria-hidden="true" />
                  Nenhuma peça sobressalente disponível para substituição.
                </p>
              ) : (
                <div
                  className="apx2car-pick"
                  role="radiogroup"
                  aria-label="Sobressalentes disponíveis"
                >
                  {availableUnits.map((unit) => {
                    const tone = chassisConditionTone(unit.conditionPct)
                    const selected = unit.id === selectedReserveId
                    return (
                      <button
                        key={unit.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`apx2car-pick-item${selected ? ' is-selected' : ''}`}
                        onClick={() => setSelectedReserveId(unit.id)}
                      >
                        <span className="apx2car-pick-serial">
                          {unit.serial || unit.id}
                          {selected && <span className="apx2car-pick-flag">Selecionada</span>}
                        </span>
                        <span className="apx2car-pick-meta">
                          <span>
                            {unit.specLevel ? `Espec. ${unit.specLevel}` : 'Sem especificação'}
                          </span>
                          <span>{unit.mileageKm.toLocaleString('pt-BR')} km</span>
                          <span className={`apx2car-pick-cond ${tone}`}>
                            Integridade {Math.round(unit.conditionPct)}%
                          </span>
                          <span>{operationalLabel(unit)}</span>
                        </span>
                        <span className="apx2car-pick-meter-track" aria-hidden="true">
                          <span
                            className={`apx2car-pick-meter-fill ${tone}`}
                            style={{
                              width: `${Math.max(0, Math.min(100, unit.conditionPct))}%`,
                            }}
                          />
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {!stockUnavailable && availableUnits.length > 0 && !activeReserve && (
                <p className="apx2car-sub-note">
                  Selecione uma peça sobressalente para comparar com a instalada.
                </p>
              )}
            </div>
          </div>
        ) : installedUnit && reserveUnit ? (
          <div className="apx2car-sub-compare">
            <ComparisonSide
              title="Peça atual"
              subtitle={`Carro ${targetCar} · ${carDriverNames[targetCar] ?? 'Piloto não definido'}`}
              spec={family}
              unit={installedUnit}
              isInstalled
            />

            <div className="apx2car-sub-divider" aria-hidden="true">
              <ArrowDownUp size={16} />
            </div>

            <ComparisonSide
              title="Peça selecionada"
              subtitle="Unidade selecionada no estoque"
              spec={family}
              unit={reserveUnit}
              isInstalled={false}
            />
          </div>
        ) : (
          <p className="apx2car-sub-state" role="status">
            <Info size={14} aria-hidden="true" />
            {`Nenhuma unidade desta família instalada no Carro ${targetCar} nesta temporada. Após a ativação da operação, a reserva poderá ser instalada diretamente.`}
          </p>
        )}

        {/* Diferença de integridade em pontos percentuais (dado real) */}
        {integrityDelta !== null && (
          <p className="apx2car-sub-delta" aria-live="polite">
            <ArrowDownUp size={14} aria-hidden="true" />
            {integrityDelta >= 0
              ? `A reserva tem ${integrityDelta.toLocaleString('pt-BR')} ponto(s) percentual(is) a mais de integridade que a peça instalada.`
              : `A reserva tem ${Math.abs(integrityDelta).toLocaleString('pt-BR')} ponto(s) percentual(is) a menos de integridade que a peça instalada.`}
          </p>
        )}

        {/* 3. Validação prévia — elegibilidade física (B2), só com peça ativa */}
        {activeReserve && (
          <div className="apx2car-sub-block">
            <h4 className="apx2car-sub-block-title">
              <ShieldAlert size={14} aria-hidden="true" />
              Elegibilidade física
            </h4>
            {eligibility?.eligible ? (
              <p className="apx2car-sub-check ok">
                <CheckCircle2 size={14} aria-hidden="true" />
                A unidade atende a todos os requisitos físicos de substituição neste cockpit.
              </p>
            ) : (
              <>
                <p className="apx2car-sub-check fail">
                  <XCircle size={14} aria-hidden="true" />
                  A substituição está impedida:
                </p>
                <ul className="apx2car-sub-reasons">
                  <li className="apx2car-sub-reason">
                    <AlertTriangle size={13} aria-hidden="true" />
                    {eligibility?.rejectionMessage ?? 'Elegibilidade não pôde ser avaliada.'}
                  </li>
                </ul>
                <p className="apx2car-sub-note">
                  Elegibilidade física ≠ autorização operacional: as restrições da temporada e da
                  sessão continuam valendo.
                </p>
              </>
            )}
          </div>
        )}

        {/* 3b. Autorização operacional — restrições existentes, sem regra nova */}
        {operationalRestrictions.length > 0 && (
          <div className="apx2car-sub-block">
            <h4 className="apx2car-sub-block-title">
              <Lock size={14} aria-hidden="true" />
              Autorização operacional
            </h4>
            <ul className="apx2car-sub-reasons">
              {operationalRestrictions.map((restriction) => (
                <li key={restriction} className="apx2car-sub-reason warn">
                  <AlertTriangle size={13} aria-hidden="true" />
                  {restriction}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 4. Operação futura — destino da peça removida + política financeira futura */}
        {activeReserve && (
          <div className="apx2car-sub-block">
            <h4 className="apx2car-sub-block-title">
              <ArrowDownUp size={14} aria-hidden="true" />
              Efeitos da operação
            </h4>
            {removedUnitFate && (
              <p className="apx2car-sub-check neutral">
                <CheckCircle2 size={14} aria-hidden="true" />
                Destino da unidade removida: {removedUnitFate}. Serial, versão, desgaste e histórico
                permanecem preservados.
              </p>
            )}
            <p className="apx2car-sub-check ok">
              <CheckCircle2 size={14} aria-hidden="true" />
              Política financeira ativa: a instalação de uma unidade já produzida e paga não gera
              nova cobrança de fabricação — custo da operação US$ 0 (teto 0, 0 pontos industriais).
            </p>
          </div>
        )}

        {/* IND-02: retorno da instalação (sucesso / rejeição do servidor) */}
        {feedback && (
          <div className="apx2car-sub-block" role="status" aria-live="polite">
            <p className={`apx2car-sub-check ${feedback.tone === 'ok' ? 'ok' : 'fail'}`}>
              {feedback.tone === 'ok' ? (
                <CheckCircle2 size={14} aria-hidden="true" />
              ) : (
                <XCircle size={14} aria-hidden="true" />
              )}
              {feedback.message}
            </p>
          </div>
        )}
      </div>

      {/* 5. Rodapé fixo — retorno + confirmação ATIVA (IND-02): habilitada com
          reserva elegível e sem restrição operacional; a validação FINAL é do
          servidor transacional (hook F1A). Sem reserva/escopo, segue travado
          com o motivo legível no lugar da antiga trava permanente. */}
      <footer className="apx2car-sub-footer">
        <button
          type="button"
          className="apx2car-sub-back"
          onClick={() => {
            if (mode === 'direct') {
              onOpenChange(false)
              return
            }
            onOpenChange(false)
            onBackToSheet()
          }}
        >
          {mode === 'direct' ? 'Cancelar' : 'Voltar à ficha técnica'}
        </button>
        <button
          type="button"
          className="apx2car-sub-confirm"
          disabled={!canConfirm}
          aria-disabled={!canConfirm}
          title={canConfirm ? undefined : SUBSTITUTION_LOCKED_REASON}
          onClick={() => void handleConfirmSubstitution()}
        >
          {submitting ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <Lock size={14} aria-hidden="true" />
          )}
          {submitting ? 'Processando substituição…' : 'Confirmar substituição'}
        </button>
        <p className="apx2car-sub-lock-reason" role="note">
          {canConfirm ? (
            <>
              <CheckCircle2 size={12} aria-hidden="true" />
              Pronto para instalar {activeReserve.serial || 'a reserva selecionada'} no Carro{' '}
              {targetCar} — custo US$ 0.
            </>
          ) : (
            <>
              <Lock size={12} aria-hidden="true" />
              {operationalRestrictions[0] ??
                eligibility?.rejectionMessage ??
                (activeReserve
                  ? 'Escopo da carreira indisponível — reabra a ficha técnica e tente novamente.'
                  : SUBSTITUTION_LOCKED_REASON)}
            </>
          )}
        </p>
      </footer>
    </section>
  )
}
