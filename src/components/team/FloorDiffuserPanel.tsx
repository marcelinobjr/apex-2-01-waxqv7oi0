import React, { useState } from 'react'
import {
  Layers,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  History,
  Wrench,
  RotateCw,
  Lock,
  ArrowRight,
  Boxes,
} from 'lucide-react'
import { CarComponentRecord, teamManagementService } from '@/services/teamManagement'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { findCanonicalDriver, drivers } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/data/driverResolver'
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

  const renderComponentSection = (partType: 'floor' | 'diffuser') => {
    const isFloor = partType === 'floor'
    const title = isFloor ? 'Assoalho Venturi' : 'Difusor Traseiro'
    const description = isFloor
      ? 'Geração de pressão negativa e sucção de efeito solo pelos túneis inferiores (Art. 3.5 FIA).'
      : 'Expansão do fluxo de ar do assoalho para estabilidade aerodinâmica em alta velocidade.'

    const parts = carComponents.filter((c) => c.component_type === partType)
    const installedPart = parts.find((c) => c.is_installed) || null
    const benchParts = parts.filter((c) => !c.is_installed)

    return (
      <div className="rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur space-y-4">
        {/* Cabeçalho da Seção da Peça */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-border/30">
          <div>
            <h3 className="text-lg font-black tracking-tight flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" /> {title} — Carro #{activeCarTab}
            </h3>
            <p className="text-xs font-mono text-muted-foreground mt-0.5">{description}</p>
          </div>
          <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-secondary text-secondary-foreground border border-border/40 w-fit">
            Cota Física: {parts.length} peças
          </span>
        </div>

        {/* 1. PEÇA INSTALADA NO CHASSI */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[11px] font-bold text-muted-foreground uppercase flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Peça Instalada no Chassi
            </span>
            {installedPart && (
              <span className="text-[10px] text-muted-foreground">Nível {installedPart.level}</span>
            )}
          </div>

          {installedPart ? (
            <div className="rounded-xl border border-emerald-500/60 bg-gradient-to-b from-emerald-500/10 via-card/60 to-card/90 p-4 shadow-lg shadow-emerald-500/5 ring-1 ring-emerald-500/30 space-y-3 relative overflow-hidden">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-mono font-black px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-300 border border-emerald-500/50 flex items-center gap-1 shadow-sm shadow-emerald-500/20">
                      <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                      INSTALADO NO CHASSI #{activeCarTab}
                    </span>
                    <span className="text-[11px] font-mono font-bold text-foreground">
                      {installedPart.component_name}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-muted-foreground mt-1 truncate">
                    Serial: {installedPart.physical_serial || '—'}
                  </p>
                </div>

                <div className="text-right sm:shrink-0">
                  <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                    Condição
                  </span>
                  <span
                    className={`text-xl font-black font-mono tracking-tight ${
                      installedPart.condition_pct > 70
                        ? 'text-emerald-400'
                        : installedPart.condition_pct > 40
                          ? 'text-amber-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {installedPart.condition_pct}%
                  </span>
                </div>
              </div>

              {/* Barra de integridade */}
              <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
                <div
                  className={`h-full transition-all duration-500 ${
                    installedPart.condition_pct > 70
                      ? 'bg-emerald-500'
                      : installedPart.condition_pct > 40
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                  }`}
                  style={{ width: `${Math.max(0, Math.min(100, installedPart.condition_pct))}%` }}
                />
              </div>

              {/* Métricas e Botões da peça instalada */}
              <div className="pt-2 border-t border-border/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
                <div className="flex items-center gap-4 text-muted-foreground">
                  <span>
                    Rodagem:{' '}
                    <strong className="text-foreground">
                      {(installedPart.mileage_km || 0).toLocaleString('pt-BR')} km
                    </strong>
                  </span>
                  <span>•</span>
                  <span>
                    Desgaste:{' '}
                    <strong className="text-foreground">
                      {Math.max(0, Math.round((100 - installedPart.condition_pct) * 10) / 10)}%
                    </strong>
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {onViewHistory && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs font-mono text-primary hover:text-primary hover:bg-primary/10 px-2"
                      onClick={() => onViewHistory(installedPart)}
                    >
                      <History className="w-3.5 h-3.5 mr-1" /> Telemetria
                    </Button>
                  )}
                  {!readOnly && onRepairComponent && (
                    <Button
                      size="sm"
                      variant={installedPart.condition_pct < 60 ? 'default' : 'outline'}
                      className="h-7 text-xs font-mono"
                      disabled={
                        installedPart.condition_pct >= 99 || repairingId === installedPart.id
                      }
                      onClick={() => onRepairComponent(installedPart)}
                    >
                      {repairingId === installedPart.id ? 'Revisando...' : 'Revisar Peça'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl border border-dashed border-rose-500/40 bg-rose-500/10 text-xs font-mono text-rose-300 text-center">
              Nenhuma unidade de {title.toLowerCase()} instalada no Carro #{activeCarTab}. Selecione
              uma peça do estoque abaixo.
            </div>
          )}
        </div>

        {/* 2. PEÇAS DISPONÍVEIS NO ESTOQUE */}
        <div className="space-y-2 pt-2">
          <div className="flex items-center justify-between text-xs font-mono">
            <span className="text-[11px] font-bold text-muted-foreground uppercase flex items-center gap-1.5">
              <Boxes className="w-3.5 h-3.5 text-primary" /> Unidades Sobressalentes no Estoque (
              {benchParts.length})
            </span>
            <span className="text-[10px] text-muted-foreground">
              Banco de Reservas C{activeCarTab}
            </span>
          </div>

          {benchParts.length === 0 ? (
            <div className="p-4 rounded-xl border border-dashed border-border/40 text-xs font-mono text-muted-foreground text-center">
              Nenhuma peça sobressalente de {title.toLowerCase()} no estoque para o Carro #
              {activeCarTab}.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {benchParts.map((benchPart) => {
                const condition = benchPart.condition_pct ?? 100
                const wear = Math.max(0, Math.round((100 - condition) * 10) / 10)
                const mileage = benchPart.mileage_km || 0

                // Validação de regras e motivo de bloqueio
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
                  <div
                    key={benchPart.id}
                    className="rounded-xl border border-border/50 bg-card/60 p-4 backdrop-blur space-y-3 transition-all hover:border-border/80"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-md border bg-secondary text-secondary-foreground border-border/40 font-bold">
                            RESERVA NO ESTOQUE
                          </span>
                          <span className="text-xs font-mono font-bold text-foreground">
                            {benchPart.component_name}
                          </span>
                        </div>
                        <p className="text-[11px] font-mono text-muted-foreground mt-1 truncate">
                          Serial: {benchPart.physical_serial || '—'}
                        </p>
                      </div>

                      <div className="text-right sm:shrink-0">
                        <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                          Condição
                        </span>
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

                    {/* Barra de integridade */}
                    <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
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

                    {/* Detalhes e Ações */}
                    <div className="pt-2 border-t border-border/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs font-mono">
                      <div className="flex items-center gap-3 text-muted-foreground">
                        <span>
                          Rodagem: <strong className="text-foreground">{mileage} km</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Desgaste: <strong className="text-foreground">-{wear}%</strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {onViewHistory && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-xs font-mono text-primary hover:text-primary hover:bg-primary/10 px-2"
                            onClick={() => onViewHistory(benchPart)}
                          >
                            <History className="w-3.5 h-3.5 mr-1" /> Telemetria
                          </Button>
                        )}
                        {!readOnly && onRepairComponent && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs font-mono"
                            disabled={benchPart.condition_pct >= 99 || repairingId === benchPart.id}
                            onClick={() => onRepairComponent(benchPart)}
                          >
                            {repairingId === benchPart.id ? 'Revisando...' : 'Revisar'}
                          </Button>
                        )}

                        {/* Botão Principal de Instalação (oculto em modo somente leitura) */}
                        {!readOnly ? (
                          isEligible ? (
                            <Button
                              size="sm"
                              className="h-7 text-xs font-mono font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm"
                              onClick={() => handleOpenSubstitutionDialog(benchPart, installedPart)}
                            >
                              <Wrench className="w-3.5 h-3.5 mr-1.5" /> INSTALAR PEÇA
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled
                              className="h-7 text-xs font-mono opacity-60 cursor-not-allowed border-border/50 text-muted-foreground"
                              title={ineligibleReason || 'Peça indisponível para instalação'}
                            >
                              <Lock className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                              {ineligibleReason || 'Instalação Bloqueada'}
                            </Button>
                          )
                        ) : (
                          <span className="text-[10px] font-mono text-muted-foreground py-1 px-2 bg-secondary/30 rounded border border-border/30">
                            Reserva (Consulta)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Painel Assoalho & Difusor */}
      <div className="rounded-2xl border border-border/50 bg-card/60 p-6 backdrop-blur space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={assetsResolver.driver(currentDriverId)}
              alt={driverName}
              className="w-12 h-12 rounded-xl object-cover border border-border/50 bg-black/40 shadow-md"
              onError={(e) => {
                e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
              }}
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-primary/20 text-primary border border-primary/30">
                  Carro #{activeCarTab} · Aerodinâmica de Efeito Solo
                </span>
                <span className="text-xs font-mono text-muted-foreground">
                  Piloto Titular: <strong>{driverName}</strong>
                </span>
              </div>
              <h2 className="text-xl font-extrabold tracking-tight mt-1 text-foreground">
                Assoalho & Difusor — Gestão de Inventário Físico
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(isParcFerme || isSessionInProgress) && (
              <span className="text-xs font-mono px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-300 border border-amber-500/30 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                {isSessionInProgress ? 'Sessão em Andamento' : 'Parque Fechado (FIA)'}
              </span>
            )}
            <span className="text-xs font-mono px-3 py-1 rounded-lg bg-background/60 border border-border/40 text-muted-foreground">
              Temporada: <strong className="text-foreground">{seasonYear}</strong>
            </span>
          </div>
        </div>

        <p className="text-xs font-mono text-muted-foreground">
          Substituição operacional de peças de efeito solo da garagem. A troca preserva
          integralmente condição, quilometragem e histórico de instalação de ambas as unidades, sem
          criação de peças extras ou recuperação artificial de integridade.
        </p>
      </div>

      {/* Grid com as duas seções: Assoalho e Difusor */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {renderComponentSection('floor')}
        {renderComponentSection('diffuser')}
      </div>

      {/* Dialog Canônico de Confirmação de Substituição de Peça Física */}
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
              <div className="grid grid-cols-2 gap-3">
                {/* Peça Atual Instalada */}
                <div className="rounded-xl border border-border/40 bg-background/50 p-3 space-y-2">
                  <span className="text-[10px] uppercase font-bold text-muted-foreground block">
                    Peça Atual no Chassi
                  </span>
                  {pendingSubstitution.currentInstalled ? (
                    <div>
                      <div className="flex items-center justify-between">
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
                    <div className="flex items-center justify-between">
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
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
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
