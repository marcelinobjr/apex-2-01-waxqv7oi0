import React, { useState } from 'react'
import { assetsResolver } from '@/services/assetsResolver'
import { findCanonicalDriver } from '@/data/game'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Flag,
  ShieldAlert,
  Target,
  Warehouse,
  ChevronRight,
  ExternalLink,
  Loader2,
  RefreshCw,
} from 'lucide-react'

export type RaceGridMode = 'START_GRID' | 'RESTART_GRID'

export interface RaceGridSlot {
  position: number
  driverId: string
  driverShort?: string
  driverName?: string
  driverNumber?: number
  teamId: string
  teamName?: string
  teamCode?: string
  teamColor?: string
  compound?: string
  tyreWearPct?: number
  tyreSetId?: string
  startsFromPitLane?: boolean
  lapDeficit?: number
  isPlayerTeam?: boolean
  status?: string
  penaltyPositions?: number
  penaltyReason?: string
  qualifyingTimeS?: number | null
}

export interface RaceGridViewProps {
  mode: RaceGridMode
  slots: RaceGridSlot[]
  title?: string
  subtitle?: string
  actionLabel?: string
  onAction?: () => void
  actionDisabled?: boolean
  actionLoading?: boolean
  onSelectDriver?: (driverId: string) => void
  onSecondaryAction?: () => void
  secondaryActionLabel?: string
  className?: string
}

/**
 * Mapeia composto para sigla limpa e cor oficial de badge
 */
export function getCompoundBadgeData(compound?: string): {
  code: 'S' | 'M' | 'H' | 'I' | 'W' | string
  badgeStyle: string
} {
  const norm = (compound || '').toUpperCase()
  if (norm.includes('SOFT') || norm === 'S') {
    return {
      code: 'S',
      badgeStyle: 'bg-red-500/20 text-red-300 border-red-500/50',
    }
  }
  if (norm.includes('MEDIUM') || norm === 'M') {
    return {
      code: 'M',
      badgeStyle: 'bg-yellow-500/20 text-yellow-300 border-yellow-500/50',
    }
  }
  if (norm.includes('HARD') || norm === 'H') {
    return {
      code: 'H',
      badgeStyle: 'bg-slate-200/20 text-slate-100 border-slate-300/50',
    }
  }
  if (norm.includes('INTER') || norm === 'I') {
    return {
      code: 'I',
      badgeStyle: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
    }
  }
  if (norm.includes('WET') || norm === 'W') {
    return {
      code: 'W',
      badgeStyle: 'bg-blue-500/20 text-blue-300 border-blue-500/50',
    }
  }
  return {
    code: norm.slice(0, 1) || 'M',
    badgeStyle: 'bg-slate-700 text-slate-300 border-slate-600',
  }
}

/**
 * Formata tempo de qualificação de forma limpa
 */
export function formatSlotTime(timeS: number | null | undefined): string {
  if (!timeS || timeS <= 0 || isNaN(timeS)) return 'Sem tempo'
  const m = Math.floor(timeS / 60)
  const s = Math.floor(timeS % 60)
  const ms = Math.round((timeS % 1) * 1000)
  return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
}

export const RaceGridView: React.FC<RaceGridViewProps> = ({
  mode,
  slots,
  title,
  subtitle,
  actionLabel,
  onAction,
  actionDisabled = false,
  actionLoading = false,
  onSelectDriver,
  onSecondaryAction,
  secondaryActionLabel,
  className = '',
}) => {
  const [internalActionPending, setInternalActionPending] = useState(false)

  // Separar carros da formação principal e carros que largam dos boxes (pit lane)
  // Carros DNS / DNF que não largam não devem entrar no grid principal
  const { mainGridSlots, pitLaneSlots } = React.useMemo(() => {
    const main: RaceGridSlot[] = []
    const pit: RaceGridSlot[] = []

    // Preserva rigorosamente a ordem canônica recebida
    for (const slot of slots) {
      // Se tiver status terminal DNS ou DNF no momento do grid, ignorar
      if (slot.status === 'DNS' && !slot.startsFromPitLane) {
        continue
      }
      if (mode === 'RESTART_GRID' && slot.status && slot.status !== 'FINISHED') {
        continue
      }

      if (slot.startsFromPitLane) {
        pit.push(slot)
      } else {
        main.push(slot)
      }
    }

    return { mainGridSlots: main, pitLaneSlots: pit }
  }, [slots, mode])

  // Duplo clique: proteção rígida na UI
  const handleActionClick = () => {
    if (actionDisabled || actionLoading || internalActionPending) {
      return
    }
    setInternalActionPending(true)
    try {
      if (onAction) {
        onAction()
      }
    } finally {
      // Pequeno timeout defensivo caso a ação seja assíncrona
      setTimeout(() => {
        setInternalActionPending(false)
      }, 500)
    }
  }

  const isSubmitting = actionLoading || internalActionPending
  const isStartMode = mode === 'START_GRID'
  const defaultTitle = isStartMode
    ? 'Grid Oficial de Largada'
    : 'Grid Oficial de Relargada (Red Flag)'
  const defaultSubtitle = isStartMode
    ? 'Formação regulamentar com posições homologadas e penalidades aplicadas.'
    : 'Ordem congelada no momento da interrupção com retardatários e pneus confirmados.'
  const defaultActionText = isStartMode ? 'INICIAR CORRIDA' : 'RELARGAR'

  return (
    <div className={`space-y-6 max-w-6xl mx-auto pb-8 ${className}`}>
      {/* Banner Superior com Identificação do Modo */}
      <div
        className={`flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 rounded-2xl border shadow-xl relative overflow-hidden bg-gradient-to-r ${
          isStartMode
            ? 'from-amber-950/80 via-slate-900 to-slate-900 border-amber-500/50'
            : 'from-red-950/80 via-slate-900 to-slate-900 border-red-500/50'
        }`}
      >
        <div className="space-y-1.5 z-10">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              className={`font-mono font-black ${
                isStartMode ? 'bg-amber-500 text-slate-950' : 'bg-red-500 text-white animate-pulse'
              }`}
            >
              {isStartMode ? 'START GRID OFICIAL' : 'RESTART GRID • BANDEIRA VERMELHA'}
            </Badge>
            <Badge variant="outline" className="text-slate-300 border-slate-700 font-mono text-xs">
              {mainGridSlots.length + pitLaneSlots.length} CARROS FORMADOS
            </Badge>
            {pitLaneSlots.length > 0 && (
              <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-xs font-mono">
                {pitLaneSlots.length} NO PIT LANE
              </Badge>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2.5">
            <Flag className={`h-6 w-6 ${isStartMode ? 'text-amber-400' : 'text-red-400'}`} />
            {title || defaultTitle}
          </h2>
          <p className="text-xs text-slate-300">{subtitle || defaultSubtitle}</p>
        </div>

        {/* Barra de Ações */}
        <div className="flex flex-wrap items-center gap-2.5 z-10 w-full sm:w-auto justify-end">
          {onSecondaryAction && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSecondaryAction}
              disabled={isSubmitting}
              className="text-xs font-mono border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              {secondaryActionLabel || 'Voltar'}
            </Button>
          )}

          {onAction && (
            <Button
              size="default"
              disabled={actionDisabled || isSubmitting || slots.length === 0}
              onClick={handleActionClick}
              className={`font-black text-slate-950 px-5 shadow-lg transition-all ${
                isStartMode
                  ? 'bg-amber-500 hover:bg-amber-400 shadow-amber-500/20'
                  : 'bg-emerald-500 hover:bg-emerald-400 shadow-emerald-500/20'
              }`}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  <span>PROCESSANDO...</span>
                </>
              ) : (
                <>
                  {isStartMode ? (
                    <>
                      <span>{actionLabel || defaultActionText}</span>
                      <ChevronRight className="h-5 w-5 ml-1" />
                    </>
                  ) : (
                    <>
                      <RefreshCw className="h-4 w-4 mr-1.5" />
                      <span>{actionLabel || defaultActionText}</span>
                    </>
                  )}
                </>
              )}
            </Button>
          )}
        </div>
      </div>

      {/* Pista do Grid de Largada */}
      <div className="bg-slate-950/95 border border-slate-800 rounded-2xl p-4 sm:p-8 relative shadow-inner">
        {/* Linha de Chegada / Largada com Pórtico Zebrado */}
        <div className="mb-10 text-center relative">
          <div className="h-3 w-full bg-[repeating-linear-gradient(45deg,#000,#000_12px,#fff_12px,#fff_24px)] rounded shadow-md border border-slate-700 mb-2 opacity-90" />
          <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-slate-900 border border-slate-700 text-[11px] font-mono font-bold text-slate-300">
            <Flag className="h-3.5 w-3.5 text-emerald-400" />
            LINHA DE LARGADA & CHEGADA · PISTA PRINCIPAL
          </div>
        </div>

        {/* Grid de 2 Colunas Alternadas (P1, P3, P5... na esquerda; P2, P4, P6... na direita) */}
        <div className="grid grid-cols-2 gap-3 sm:gap-6 md:gap-8 max-w-4xl mx-auto relative">
          {/* Linha central da pista */}
          <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-0.5 border-r border-dashed border-slate-800/80 pointer-events-none hidden sm:block" />

          {mainGridSlots.map((slot) => {
            const pos = slot.position
            const isPole = pos === 1
            const isPlayer = Boolean(slot.isPlayerTeam)
            const driverObj = findCanonicalDriver(slot.driverId)
            const driverName = slot.driverName || driverObj?.nome || slot.driverId
            const driverShort =
              slot.driverShort || driverObj?.sigla || driverName.slice(0, 3).toUpperCase()
            const carNumber = slot.driverNumber || driverObj?.numeroPreferido || undefined
            const carTopViewUrl = assetsResolver.teamTopView(slot.teamId)
            const hasPenalty =
              (slot.penaltyPositions !== undefined && slot.penaltyPositions > 0) ||
              slot.status === 'PENALIZADO'
            const hasLapDeficit = Boolean(slot.lapDeficit && slot.lapDeficit > 0)
            const tyreBadge = getCompoundBadgeData(slot.compound)

            // Lado ímpar = Coluna 1 (P1, P3, P5...); Lado par = Coluna 2 (P2, P4, P6...)
            const isOdd = pos % 2 === 1
            const staggerClass = isOdd
              ? 'col-start-1 sm:translate-y-0'
              : 'col-start-2 sm:translate-y-10'

            return (
              <div
                key={`${slot.driverId}_${pos}`}
                className={`${staggerClass} transition-all duration-200 group mb-4 sm:mb-6`}
              >
                <div
                  role={onSelectDriver ? 'button' : undefined}
                  tabIndex={onSelectDriver ? 0 : undefined}
                  onClick={() => onSelectDriver?.(slot.driverId)}
                  onKeyDown={(e) => {
                    if (onSelectDriver && (e.key === 'Enter' || e.key === ' ')) {
                      e.preventDefault()
                      onSelectDriver(slot.driverId)
                    }
                  }}
                  className={`w-full text-left rounded-xl border p-2.5 sm:p-4 transition-all relative ${
                    onSelectDriver ? 'cursor-pointer' : ''
                  } ${
                    isPlayer
                      ? 'bg-gradient-to-b from-emerald-950/50 via-slate-900 to-slate-950 border-emerald-500/80 shadow-lg shadow-emerald-500/15 ring-2 ring-emerald-500/40'
                      : isPole
                        ? isStartMode
                          ? 'bg-gradient-to-b from-amber-950/40 via-slate-900 to-slate-950 border-amber-500/70 shadow-lg shadow-amber-500/15'
                          : 'bg-gradient-to-b from-red-950/40 via-slate-900 to-slate-950 border-red-500/70 shadow-lg shadow-red-500/15'
                        : 'bg-slate-900/85 border-slate-800 hover:border-slate-700 hover:bg-slate-900'
                  }`}
                >
                  {/* Cabeçalho do Slot: Posição, Sigla, Piloto e Badges */}
                  <div className="flex items-center justify-between gap-1.5 mb-2 border-b border-slate-800/80 pb-2">
                    <div className="flex items-center gap-1.5 sm:gap-2">
                      <span
                        className={`flex items-center justify-center h-5 w-5 sm:h-6 sm:w-6 rounded font-mono font-black text-[11px] sm:text-xs shrink-0 ${
                          isPole
                            ? isStartMode
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-red-500 text-white'
                            : isPlayer
                              ? 'bg-emerald-500 text-slate-950'
                              : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {pos}
                      </span>
                      <span className="font-mono font-bold text-xs sm:text-sm text-white">
                        {driverShort}
                      </span>
                      {carNumber && (
                        <span className="font-mono text-[10px] sm:text-xs text-slate-400 font-semibold">
                          #{carNumber}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1 flex-wrap justify-end">
                      {isPlayer && (
                        <Badge className="bg-emerald-500/25 text-emerald-300 border-emerald-500/50 text-[8px] sm:text-[9px] font-bold px-1 py-0">
                          <Target className="h-2.5 w-2.5 mr-0.5 inline" />
                          SUA EQUIPE
                        </Badge>
                      )}
                      {hasPenalty && isStartMode && (
                        <Badge
                          variant="outline"
                          className="border-amber-500/50 text-amber-400 bg-amber-950/40 text-[8px] sm:text-[9px] font-mono px-1 py-0 flex items-center gap-0.5"
                        >
                          <ShieldAlert className="h-2.5 w-2.5" />
                          <span>+{slot.penaltyPositions ?? 0}</span>
                        </Badge>
                      )}
                      {hasLapDeficit && (
                        <Badge
                          variant="outline"
                          className="border-purple-500/60 text-purple-300 bg-purple-950/40 text-[8px] sm:text-[9px] font-mono px-1 py-0"
                        >
                          +{slot.lapDeficit} {slot.lapDeficit === 1 ? 'volta' : 'voltas'}
                        </Badge>
                      )}
                      {slot.compound && (
                        <Badge
                          variant="outline"
                          className={`font-mono font-bold text-[9px] px-1 py-0 border ${tyreBadge.badgeStyle}`}
                          title={`Composto: ${slot.compound}`}
                        >
                          {tyreBadge.code}
                        </Badge>
                      )}
                    </div>
                  </div>

                  {/* Nome do Piloto e Equipe */}
                  <div className="min-w-0 mb-2">
                    <div className="text-xs sm:text-sm font-bold text-white truncate group-hover:text-amber-400 transition-colors">
                      {driverName}
                    </div>
                    <div className="text-[10px] sm:text-[11px] font-mono text-slate-400 truncate flex items-center gap-1.5 mt-0.5">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: slot.teamColor || '#6366f1' }}
                      />
                      <span className="truncate">{slot.teamName || slot.teamCode || 'Equipe'}</span>
                    </div>
                  </div>

                  {/* Carro em Vista Superior (apontando rigorosamente para a frente/topo) */}
                  <div className="relative py-2 px-1 flex flex-col items-center justify-center bg-slate-950/80 rounded-lg border border-slate-800/60 overflow-hidden min-h-[140px] sm:min-h-[180px]">
                    {/* Linha amarela indicando colchete no asfalto */}
                    <div className="absolute inset-x-3 top-2 h-0.5 bg-yellow-400/25" />
                    <div className="absolute inset-x-6 bottom-2 h-0.5 bg-slate-800/60" />

                    <img
                      src={carTopViewUrl}
                      alt={`Carro ${slot.teamName || slot.teamCode} (Vista Superior)`}
                      className="max-h-32 sm:max-h-44 w-auto object-contain transition-transform duration-300 group-hover:scale-105 pointer-events-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
                      onError={(e) => {
                        e.currentTarget.src = assetsResolver.teamCar(slot.teamId)
                      }}
                    />

                    {onSelectDriver && (
                      <span className="absolute bottom-1 right-2 text-[8px] sm:text-[9px] font-mono text-slate-500 group-hover:text-slate-300 flex items-center gap-0.5">
                        Ficha <ExternalLink className="h-2 w-2" />
                      </span>
                    )}
                  </div>

                  {/* Rodapé do Slot: Tempo de Quali ou Desgaste */}
                  <div className="mt-2 flex items-center justify-between text-[10px] sm:text-[11px] font-mono border-t border-slate-800/60 pt-1.5 text-slate-400">
                    {mode === 'START_GRID' ? (
                      <>
                        <span className="text-[9px] sm:text-[10px] text-slate-500">Quali:</span>
                        <span className="font-bold text-slate-200">
                          {formatSlotTime(slot.qualifyingTimeS)}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="text-[9px] sm:text-[10px] text-slate-500">Pneu:</span>
                        <span className="font-bold text-slate-200">
                          {slot.compound || '—'}{' '}
                          {slot.tyreWearPct !== undefined
                            ? `(${Math.round(slot.tyreWearPct)}% dsg)`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>

        {/* Seção Exclusiva: Largada dos Boxes (Pit Lane) */}
        {pitLaneSlots.length > 0 && (
          <div className="mt-12 sm:mt-16 pt-6 sm:pt-8 border-t-2 border-dashed border-slate-800 max-w-4xl mx-auto space-y-4">
            <div className="flex items-center gap-2">
              <Warehouse className="h-5 w-5 text-amber-400" />
              <h3 className="text-sm sm:text-base font-bold text-white uppercase tracking-wider font-mono">
                Largada dos Boxes ({pitLaneSlots.length}{' '}
                {pitLaneSlots.length === 1 ? 'Carro' : 'Carros'})
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              Carros penalizados com largada do pit lane por troca de componentes sob parque fechado
              ou quebra regulamentar. Devem aguardar a saída do grid para ingressar na pista.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {pitLaneSlots.map((slot) => {
                const driverObj = findCanonicalDriver(slot.driverId)
                const driverName = slot.driverName || driverObj?.nome || slot.driverId
                const driverShort =
                  slot.driverShort || driverObj?.sigla || driverName.slice(0, 3).toUpperCase()
                const carTopViewUrl = assetsResolver.teamTopView(slot.teamId)

                return (
                  <div
                    key={`pit_${slot.driverId}`}
                    role={onSelectDriver ? 'button' : undefined}
                    tabIndex={onSelectDriver ? 0 : undefined}
                    onClick={() => onSelectDriver?.(slot.driverId)}
                    onKeyDown={(e) => {
                      if (onSelectDriver && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault()
                        onSelectDriver(slot.driverId)
                      }
                    }}
                    className={`p-3 rounded-xl border border-amber-900/40 bg-amber-950/15 flex items-center gap-3 transition-all ${
                      onSelectDriver ? 'cursor-pointer hover:bg-amber-950/25' : ''
                    }`}
                  >
                    <div className="w-14 sm:w-16 h-20 sm:h-24 shrink-0 bg-slate-950/90 rounded border border-slate-800 flex items-center justify-center p-1">
                      <img
                        src={carTopViewUrl}
                        alt={`Carro ${slot.teamName || slot.teamCode}`}
                        className="max-h-full w-auto object-contain pointer-events-none"
                        onError={(e) => {
                          e.currentTarget.src = assetsResolver.teamCar(slot.teamId)
                        }}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 font-mono text-[9px] sm:text-[10px]">
                          PIT LANE
                        </Badge>
                        <span className="font-mono font-bold text-white text-xs">
                          {driverShort}
                        </span>
                        {slot.isPlayerTeam && (
                          <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[9px]">
                            SUA EQUIPE
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs sm:text-sm font-bold text-white truncate">
                        {driverName}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono truncate">
                        {slot.teamName || slot.teamCode}
                      </div>
                      <div className="text-[10px] text-amber-400 font-mono truncate">
                        {slot.penaltyReason || 'Largada dos boxes regulamentar'}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
