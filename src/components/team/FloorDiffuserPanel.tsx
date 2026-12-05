import { useState } from 'react'
import { Layers, ShieldAlert, History, Wrench, Lock } from 'lucide-react'
import { CarComponentRecord, teamManagementService } from '@/services/teamManagement'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { findCanonicalDriver, drivers } from '@/data/game'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { toast } from 'sonner'

export interface FloorDiffuserPanelProps {
  career: CareerRecord
  state: CareerStateRecord
  components: CarComponentRecord[]
  seasonYear: number
  activeCarTab: 1 | 2
  isSessionInProgress?: boolean
  isParcFerme?: boolean
  onViewHistory?: (comp: CarComponentRecord) => void
  onComponentSubstituted?: () => Promise<void> | void
  onRepairComponent?: (comp: CarComponentRecord) => Promise<void> | void
  repairingId?: string | null
  readOnly?: boolean
  targetTeamId?: string
}

interface PendingSubstitution {
  targetComp: CarComponentRecord
  currentInstalled: CarComponentRecord | null
  carNumber: 1 | 2
  driverName: string
}

/**
 * 04-C1 — Prancha 04.03: imagem técnica canônica do repositório oficial de
 * assets (APEX-ASSET-CANON-01). Imagens técnicas usam object-fit: contain
 * (o recorte APEX-PORTRAIT-01 é para retratos, não peças). Quando o arquivo
 * não existir no catálogo, a mídia desaparece gracefully (onError).
 */
const COMPONENT_IMAGE_BASE =
  'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main'
const COMPONENT_IMAGES: Record<'floor' | 'diffuser', string> = {
  floor: `${COMPONENT_IMAGE_BASE}/componentes/assoalho.jpg`,
  diffuser: `${COMPONENT_IMAGE_BASE}/componentes/difusor.jpg`,
}

/** Tono condicional da barra de integridade (mesma gramática do 04-B). */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition > 70) return 'green'
  if (condition > 40) return 'amber'
  return 'red'
}

const OPERATIONAL_LABEL: Record<string, string> = {
  ACTIVE: 'Operacional',
  INSTALLED: 'Operacional',
  IN_USE: 'Operacional',
  IN_STOCK: 'Em estoque',
  STANDBY: 'Em reserva',
  DAMAGED: 'Danificada',
  RETIRED: 'Aposentada',
}

function operationalLabel(comp: CarComponentRecord): string {
  if (comp.status) return OPERATIONAL_LABEL[comp.status] ?? comp.status
  const c = comp.condition_pct ?? 100
  if (c > 70) return 'Operacional'
  if (c > 40) return 'Atenção (desgaste elevado)'
  return 'Estado crítico'
}

export function FloorDiffuserPanel({
  career,
  state,
  components,
  seasonYear,
  activeCarTab,
  isSessionInProgress = false,
  isParcFerme = false,
  onViewHistory,
  onComponentSubstituted,
  onRepairComponent,
  repairingId = null,
  readOnly = false,
  targetTeamId,
}: FloorDiffuserPanelProps) {
  const [pendingSubstitution, setPendingSubstitution] = useState<PendingSubstitution | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const effectiveTeamId = targetTeamId || career.managed_team_id
  const isManaged = effectiveTeamId === career.managed_team_id

  // 1. Resolução do piloto associado ao carro ativo
  const teamConfig = career.teams_config_frozen?.find((tc) => tc.teamId === effectiveTeamId)
  const d1Id =
    (isManaged ? state.contracts_ledger?.driver1?.driverId : undefined) || teamConfig?.driver1Id
  const d2Id =
    (isManaged ? state.contracts_ledger?.driver2?.driverId : undefined) || teamConfig?.driver2Id
  const currentDriverId = activeCarTab === 1 ? d1Id : d2Id

  const currentDriver =
    findCanonicalDriver(currentDriverId) ||
    (currentDriverId ? drivers.find((d) => d.id === currentDriverId) : undefined)
  const driverName =
    currentDriver?.nome ||
    (teamConfig ? `Piloto ${activeCarTab} (${effectiveTeamId})` : `Piloto ${activeCarTab}`)

  const isHistoricYear = seasonYear !== career.current_year
  const otherCarIndex: 1 | 2 = activeCarTab === 1 ? 2 : 1

  // 2. Componentes deste carro na temporada ativa e equipe em foco
  const carComponents = components.filter(
    (c) =>
      c.car_index === activeCarTab &&
      (c.season_year || career.current_year) === seasonYear &&
      (c.component_type === 'floor' || c.component_type === 'diffuser') &&
      (c.team_id ? c.team_id === effectiveTeamId : isManaged),
  )

  const handleOpenSubstitutionDialog = (
    targetComp: CarComponentRecord,
    currentInstalled: CarComponentRecord | null,
  ) => {
    if (readOnly || !isManaged) return
    setPendingSubstitution({
      targetComp,
      currentInstalled,
      carNumber: activeCarTab,
      driverName,
    })
  }

  const handleConfirmSubstitution = async () => {
    if (readOnly || !isManaged) return
    if (!pendingSubstitution) return
    try {
      setSubmitting(true)
      const partTypeName =
        pendingSubstitution.targetComp.component_type === 'floor' ? 'Assoalho' : 'Difusor'

      await teamManagementService.substitutePhysicalComponent({
        careerId: career.id,
        carIndex: pendingSubstitution.carNumber,
        targetComponentId: pendingSubstitution.targetComp.id,
        reason: `Substituição técnica de ${partTypeName} no Carro #${pendingSubstitution.carNumber}`,
      })

      toast.success(
        `${pendingSubstitution.targetComp.component_name} instalado com sucesso no Carro #${pendingSubstitution.carNumber}!`,
      )
      setPendingSubstitution(null)
      if (onComponentSubstituted) {
        await onComponentSubstituted()
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na substituição do componente')
    } finally {
      setSubmitting(false)
    }
  }

  const renderMeter = (condition: number) => {
    const tone = conditionTone(condition)
    return (
      <div className="apx2car-pu-meter" role="img" aria-label={`Integridade: ${condition}%`}>
        <span className="apx2car-pu-meter-track">
          <span
            className={`apx2car-pu-meter-fill ${tone}`}
            style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
          />
        </span>
        <span className="apx2car-pu-meter-text">Integridade {condition}%</span>
      </div>
    )
  }

  const renderPartSection = (partType: 'floor' | 'diffuser') => {
    const isFloor = partType === 'floor'
    const title = isFloor ? 'Assoalho Venturi' : 'Difusor Traseiro'
    const description = isFloor
      ? 'Geração de pressão negativa e sucção de efeito solo pelos túneis inferiores (Art. 3.5 FIA).'
      : 'Expansão do fluxo de ar do assoalho para estabilidade aerodinâmica em alta velocidade.'

    const parts = carComponents.filter((c) => c.component_type === partType)
    const installedPart = parts.find((c) => c.is_installed) || null
    const benchParts = parts.filter((c) => !c.is_installed)

    return (
      <section
        className="apx2car-panel apx2car-floor-panel space-y-4"
        aria-labelledby={`apx2car-floor-${partType}-title`}
      >
        {/* Cabeçalho da seção da peça */}
        <div className="apx2car-section-head">
          <span id={`apx2car-floor-${partType}-title`} className="apx2car-section-title">
            {title}
          </span>
          <span className="apx2car-card-sub">{description}</span>
          <span className="apx2car-floor-count">
            Pool físico: {parts.length} peça(s) · Carro #{activeCarTab}
          </span>
        </div>

        {/* BLOCO 1 — Componente instalado no chassi (destaque) */}
        <div className="apx2car-floor-block">
          <span className="apx2car-floor-block-label">Componente Instalado no Chassi</span>
          {installedPart ? (
            <article className="apx2car-floor-installed">
              <div className="apx2car-floor-media">
                <img
                  src={COMPONENT_IMAGES[partType]}
                  alt={`Imagem técnica do ${title.toLowerCase()}`}
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
                <span className="apx2car-floor-badge-installed">INSTALADO</span>
              </div>
              <div className="apx2car-floor-info">
                <h4 className="apx2car-floor-name">{installedPart.component_name}</h4>
                <p className="apx2car-pu-serial">
                  Serial: {installedPart.physical_serial || '—'} · Nível {installedPart.level}
                </p>
                {renderMeter(installedPart.condition_pct)}
                <dl className="apx2car-floor-stats">
                  <div className="apx2car-floor-stat">
                    <dt>Rodagem acumulada</dt>
                    <dd>{(installedPart.mileage_km || 0).toLocaleString('pt-BR')} km</dd>
                  </div>
                  <div className="apx2car-floor-stat">
                    <dt>Desgaste</dt>
                    <dd>
                      -{Math.max(0, Math.round((100 - installedPart.condition_pct) * 10) / 10)}%
                    </dd>
                  </div>
                  <div className="apx2car-floor-stat">
                    <dt>Estado operacional</dt>
                    <dd>{operationalLabel(installedPart)}</dd>
                  </div>
                </dl>
                <div className="apx2car-floor-actions">
                  {onViewHistory && (
                    <button
                      type="button"
                      className="apx2car-pu-btn ghost"
                      onClick={() => onViewHistory(installedPart)}
                    >
                      <History className="apx2car-pu-icon-inline" aria-hidden="true" />
                      Histórico
                    </button>
                  )}
                  {!readOnly && onRepairComponent && (
                    <button
                      type="button"
                      className="apx2car-pu-btn ghost"
                      disabled={
                        installedPart.condition_pct >= 99 || repairingId === installedPart.id
                      }
                      onClick={() => onRepairComponent(installedPart)}
                    >
                      <Wrench className="apx2car-pu-icon-inline" aria-hidden="true" />
                      {repairingId === installedPart.id ? 'Revisando...' : 'Revisar Peça'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ) : (
            <p className="apx2car-empty">
              Nenhuma unidade de {title.toLowerCase()} instalada no Carro #{activeCarTab} —
              selecione uma peça do banco de reservas abaixo.
            </p>
          )}
        </div>

        {/* BLOCO 2 — Banco de componentes de reserva */}
        <div className="apx2car-floor-block">
          <span className="apx2car-floor-block-label">Banco de Reservas ({benchParts.length})</span>
          {benchParts.length === 0 ? (
            <p className="apx2car-empty">
              Nenhuma peça sobressalente de {title.toLowerCase()} no estoque para o Carro #
              {activeCarTab}.
            </p>
          ) : (
            <div className="apx2car-floor-grid">
              {benchParts.map((benchPart) => {
                const condition = benchPart.condition_pct ?? 100
                const wear = Math.max(0, Math.round((100 - condition) * 10) / 10)
                const tone = conditionTone(condition)

                // Validação de regras e motivo de bloqueio (mecânica preservada)
                const isInstalledOnOtherCar = components.some(
                  (c) => c.id === benchPart.id && c.is_installed && c.car_index === otherCarIndex,
                )
                const isZeroCondition = condition <= 0
                const isBlockedByWeekend = isParcFerme || isSessionInProgress

                let ineligibleReason: string | null = null
                if (isHistoricYear) {
                  ineligibleReason = 'Temporada Arquivada'
                } else if (isInstalledOnOtherCar) {
                  ineligibleReason = `Instalada no Carro #${otherCarIndex}`
                } else if (isZeroCondition) {
                  ineligibleReason = 'Peça Danificada (0%)'
                } else if (isBlockedByWeekend) {
                  ineligibleReason = isParcFerme
                    ? 'Bloqueio de Parque Fechado'
                    : 'Sessão em Andamento'
                }

                const isEligible = !benchPart.is_installed && !ineligibleReason

                return (
                  <div key={benchPart.id} className="apx2car-pu-card">
                    <span className="apx2car-pu-card-label">Reserva no Estoque</span>
                    <div className="apx2car-pu-card-head">
                      <span className="apx2car-pu-id">{benchPart.component_name}</span>
                      <span className={`apx2car-pu-cond ${tone}`}>{condition}%</span>
                    </div>
                    <p className="apx2car-pu-serial">
                      Serial: {benchPart.physical_serial || '—'} · Nível {benchPart.level}
                    </p>
                    {renderMeter(condition)}
                    <p className="apx2car-floor-availability">
                      {isEligible
                        ? `Disponível · Rodagem ${(benchPart.mileage_km || 0).toLocaleString('pt-BR')} km · Desgaste -${wear}%`
                        : `Indisponível: ${ineligibleReason} · Rodagem ${(benchPart.mileage_km || 0).toLocaleString('pt-BR')} km`}
                    </p>
                    <div className="apx2car-floor-actions">
                      {onViewHistory && (
                        <button
                          type="button"
                          className="apx2car-pu-btn ghost"
                          onClick={() => onViewHistory(benchPart)}
                        >
                          <History className="apx2car-pu-icon-inline" aria-hidden="true" />
                          Histórico
                        </button>
                      )}
                      {!readOnly && onRepairComponent && (
                        <button
                          type="button"
                          className="apx2car-pu-btn ghost"
                          disabled={benchPart.condition_pct >= 99 || repairingId === benchPart.id}
                          onClick={() => onRepairComponent(benchPart)}
                        >
                          <Wrench className="apx2car-pu-icon-inline" aria-hidden="true" />
                          {repairingId === benchPart.id ? 'Revisando...' : 'Revisar'}
                        </button>
                      )}
                      {!readOnly ? (
                        isEligible ? (
                          <button
                            type="button"
                            className="apx2car-pu-btn primary"
                            onClick={() => handleOpenSubstitutionDialog(benchPart, installedPart)}
                          >
                            <Wrench className="apx2car-pu-icon-inline" aria-hidden="true" />
                            Substituir
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="apx2car-pu-btn ghost"
                            disabled
                            title={ineligibleReason || 'Peça indisponível para instalação'}
                          >
                            <Lock className="apx2car-pu-icon-inline" aria-hidden="true" />
                            {ineligibleReason || 'Bloqueada'}
                          </button>
                        )
                      ) : (
                        <span className="apx2car-floor-readonly-tag">Reserva (Consulta)</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>
    )
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho do painel Assoalho & Difusor */}
      <div className="apx2car-panel apx2car-floor-header space-y-2">
        <div className="apx2car-section-head">
          <span className="apx2car-section-title">Assoalho &amp; Difusor</span>
          <span className="apx2car-card-sub">
            Carro #{activeCarTab} · {driverName} — gestão de inventário físico de efeito solo
          </span>
        </div>
        <div className="apx2car-floor-flags">
          {(isParcFerme || isSessionInProgress) && (
            <span className="apx2car-floor-flag">
              <ShieldAlert className="apx2car-pu-icon-inline" aria-hidden="true" />
              {isSessionInProgress ? 'Sessão em Andamento' : 'Parque Fechado (FIA)'}
            </span>
          )}
          <span className="apx2car-floor-flag neutral">Temporada: {seasonYear}</span>
        </div>
        <p className="apx2car-card-sub">
          Substituição operacional de peças de efeito solo da garagem. A troca preserva
          integralmente condição, quilometragem e histórico de instalação de ambas as unidades, sem
          criação de peças extras ou recuperação artificial de integridade.
        </p>
      </div>

      {/* Grid com as duas seções: Assoalho e Difusor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {renderPartSection('floor')}
        {renderPartSection('diffuser')}
      </div>

      {/* Dialog Canônico de Confirmação de Substituição de Peça Física (mecânica preservada) */}
      <Dialog
        open={!!pendingSubstitution}
        onOpenChange={(open) => !open && !submitting && setPendingSubstitution(null)}
      >
        <DialogContent className="max-w-lg border-border/60 bg-card/95 backdrop-blur-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Wrench className="w-5 h-5 text-primary" /> Confirmar Substituição de{' '}
              {pendingSubstitution?.targetComp.component_type === 'floor' ? 'Assoalho' : 'Difusor'}
            </DialogTitle>
            <DialogDescription className="text-xs font-mono">
              Cockpit do Carro #{pendingSubstitution?.carNumber} · {pendingSubstitution?.driverName}{' '}
              · Chassi e Efeito Solo · Temporada {seasonYear}
            </DialogDescription>
          </DialogHeader>

          {pendingSubstitution && (
            <div className="space-y-4 py-2 text-xs font-mono">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Peça Atual Instalada */}
                <div className="rounded-xl border border-border/40 bg-background/50 p-3 space-y-2">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                    Peça Atual no Chassi
                  </span>
                  {pendingSubstitution.currentInstalled ? (
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-foreground truncate">
                          {pendingSubstitution.currentInstalled.component_name}
                        </span>
                        <span
                          className={`font-bold ${
                            pendingSubstitution.currentInstalled.condition_pct > 70
                              ? 'text-emerald-400'
                              : pendingSubstitution.currentInstalled.condition_pct > 40
                                ? 'text-amber-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {pendingSubstitution.currentInstalled.condition_pct}%
                        </span>
                      </div>
                      <p className="text-[10px] text-muted-foreground truncate mt-1">
                        Serial: {pendingSubstitution.currentInstalled.physical_serial || '—'}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Rodagem:{' '}
                        {(pendingSubstitution.currentInstalled.mileage_km || 0).toLocaleString(
                          'pt-BR',
                        )}{' '}
                        km
                      </p>
                      <span className="text-[10px] text-amber-300/80 block mt-1.5 pt-1 border-t border-border/30">
                        ↳ Retornará ao estoque preservando condição e rodagem intactas.
                      </span>
                    </div>
                  ) : (
                    <p className="text-muted-foreground italic text-[11px] py-2">
                      Nenhuma unidade instalada no momento.
                    </p>
                  )}
                </div>

                {/* Nova Peça a Instalar */}
                <div className="rounded-xl border border-primary/50 bg-primary/10 p-3 space-y-2">
                  <span className="text-[10px] uppercase font-bold text-primary block">
                    Nova Peça Selecionada
                  </span>
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-foreground truncate">
                        {pendingSubstitution.targetComp.component_name}
                      </span>
                      <span
                        className={`font-bold ${
                          pendingSubstitution.targetComp.condition_pct > 70
                            ? 'text-emerald-400'
                            : pendingSubstitution.targetComp.condition_pct > 40
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }`}
                      >
                        {pendingSubstitution.targetComp.condition_pct}%
                      </span>
                    </div>
                    <p className="text-[10px] text-muted-foreground truncate mt-1">
                      Serial: {pendingSubstitution.targetComp.physical_serial || '—'}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      Rodagem:{' '}
                      {(pendingSubstitution.targetComp.mileage_km || 0).toLocaleString('pt-BR')} km
                    </p>
                    <span className="text-[10px] text-emerald-300/80 block mt-1.5 pt-1 border-t border-primary/20">
                      ↳ Será instalada como componente operacional ativo.
                    </span>
                  </div>
                </div>
              </div>

              {/* Parecer Regulamentar e Custo Econômico REC-02 */}
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-emerald-300 space-y-1">
                <div className="flex items-center justify-between font-bold text-xs">
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
                    Regulamento Técnico: Substituição Autorizada
                  </span>
                  <span className="font-mono text-amber-300 font-extrabold text-[11px]">
                    Custo: US$ 300.000
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-emerald-300/90">
                  A troca física preserva 100% da quilometragem e integridade prévias de cada peça.
                  Taxa operacional de fabricação/instalação de US$ 300k debitada no livro-razão
                  (REC-02).
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setPendingSubstitution(null)}
              className="text-xs font-mono"
            >
              Cancelar
            </Button>
            <Button
              disabled={submitting}
              onClick={handleConfirmSubstitution}
              className="text-xs font-mono font-bold bg-primary hover:bg-primary/90 text-primary-foreground"
            >
              {submitting ? 'Instalando Peça...' : 'Confirmar Substituição'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
