import React from 'react'
import { SeasonEventRecord } from '@/services/teamManagement'
import { CareerRecord } from '@/services/career'
import { WeekendProgressState, OfficialGridEntry } from '@/services/weekendModel'
import { findCanonicalDriver } from '@/data/game'
import { resolveTeamEmblem } from '@/services/assetsResolver'
import { buildCompetitorsList } from '@/services/raceEngine'
import { getQualifyingCutoffs, getSprintQualifyingCutoffs } from '@/services/weekendStateService'
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Flag,
  Award,
  ChevronRight,
  ShieldCheck,
  Zap,
  AlertTriangle,
  ArrowDown,
  Eye,
  Table,
} from 'lucide-react'
import { GridPresentationView } from '@/components/weekend/GridPresentationView'

export interface OfficialGridPageProps {
  event: SeasonEventRecord
  career: CareerRecord
  weekendState: WeekendProgressState
  onAdvanceToStrategy: () => void
  isSprintGrid?: boolean
  onAdvanceSprintTransition?: () => void
}

export const OfficialGridPage: React.FC<OfficialGridPageProps> = ({
  event,
  career,
  weekendState,
  onAdvanceToStrategy,
  isSprintGrid = false,
  onAdvanceSprintTransition,
}) => {
  const [activeViewMode, setActiveViewMode] = React.useState<'table' | 'visual'>('visual')

  const expectedCompetitors = React.useMemo(() => {
    try {
      return buildCompetitorsList(career)
    } catch {
      return []
    }
  }, [career])

  const expectedGridSize = expectedCompetitors.length > 0 ? expectedCompetitors.length : 22

  const gridEntriesRaw: OfficialGridEntry[] = isSprintGrid
    ? weekendState.sprintGrid || []
    : weekendState.officialGrid || []

  // No GP oficial, se as posições finais foram atribuídas (finalPosition),
  // ordenamos a exibição estritamente por finalPosition crescente para refletir o grid de largada após penalidades,
  // ou gridPosition se finalPosition não estiver definido.
  const gridEntries = React.useMemo(() => {
    return [...gridEntriesRaw].sort((a, b) => {
      const posA = a.finalPosition || a.gridPosition
      const posB = b.finalPosition || b.gridPosition
      return posA - posB
    })
  }, [gridEntriesRaw])

  const poleDriver = gridEntries[0]

  // Contagem de pilotos penalizados no grid atual
  const penalizedCount = React.useMemo(() => {
    return gridEntries.filter(
      (e) =>
        !isSprintGrid &&
        ((e.penaltyPositions && e.penaltyPositions > 0) || e.status === 'PENALIZADO'),
    ).length
  }, [gridEntries, isSprintGrid])

  // Guarda de grid incompleto dinâmico: exige todos os competidores do universo regulamentar da carreira
  const isGridIncomplete = gridEntries.length < expectedGridSize

  // Cortes regulamentares reais baseados no tamanho esperado da carreira
  const cutoffs = React.useMemo(() => {
    return isSprintGrid
      ? getSprintQualifyingCutoffs(expectedGridSize)
      : getQualifyingCutoffs(expectedGridSize)
  }, [isSprintGrid, expectedGridSize])

  const formatLapTime = (timeS: number | null | undefined) => {
    if (!timeS || timeS <= 0 || isNaN(timeS)) return '—'
    const m = Math.floor(timeS / 60)
    const s = Math.floor(timeS % 60)
    const ms = Math.round((timeS % 1) * 1000)
    return `${m}:${s.toString().padStart(2, '0')}.${ms.toString().padStart(3, '0')}`
  }

  const formatGap = (gapS: number | null | undefined, pos: number) => {
    if (pos === 1) return 'POLE'
    if (gapS === null || gapS === undefined) return '—'
    return `+${gapS.toFixed(3)}s`
  }

  // Se a visão visual estiver selecionada, renderiza o GridPresentationView
  if (activeViewMode === 'visual') {
    return (
      <GridPresentationView
        event={event}
        career={career}
        weekendState={weekendState}
        isSprintGrid={isSprintGrid}
        onProceedToStart={
          isSprintGrid ? onAdvanceSprintTransition || onAdvanceToStrategy : onAdvanceToStrategy
        }
        onSkipPresentation={
          isSprintGrid ? onAdvanceSprintTransition || onAdvanceToStrategy : onAdvanceToStrategy
        }
        onBackToTable={() => setActiveViewMode('table')}
      />
    )
  }

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16 animate-in fade-in duration-300">
      {/* Banner Oficial do Grid */}
      <div
        className={`flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r ${
          isSprintGrid
            ? 'from-cyan-950/80 via-slate-900 to-slate-900 border-cyan-600/40'
            : 'from-amber-950/80 via-slate-900 to-slate-900 border-amber-600/40'
        } border p-5 rounded-xl shadow-xl`}
      >
        <div className="space-y-1 min-w-0">
          {/* MOBILE-RACELIVE-01: badges quebram linha no celular em vez de empurrar o card */}
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              className={
                isSprintGrid
                  ? 'bg-cyan-500 text-slate-950 font-mono font-black'
                  : 'bg-amber-600 text-slate-950 font-mono font-black'
              }
            >
              {isSprintGrid ? 'SPRINT HOMOLOGADO' : 'FIA & APEX HOMOLOGADO'}
            </Badge>
            <Badge variant="outline" className="text-slate-300 border-slate-700">
              {event.track_name} • {isSprintGrid ? 'GRID DA SPRINT (100 KM)' : 'GP OFICIAL'}
            </Badge>
            <Badge
              className={
                isSprintGrid
                  ? 'bg-slate-800 text-cyan-300 border-cyan-500/30 font-mono'
                  : 'bg-slate-800 text-amber-300 border-amber-500/30 font-mono'
              }
            >
              {gridEntries.length} CARROS NO GRID
            </Badge>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-2.5">
            <Flag className={`h-6 w-6 ${isSprintGrid ? 'text-cyan-400' : 'text-amber-400'}`} />
            {isSprintGrid
              ? 'Grid Oficial de Largada — Corrida Sprint'
              : 'Grid Oficial de Largada Definitivo'}
          </h1>
          <p className="text-xs text-slate-400">
            {isSprintGrid
              ? 'Formação regulamentar derivada exclusivamente da Qualificação Sprint (SQ1, SQ2 e SQ3). Não altera o Grid da Corrida Principal.'
              : 'Formação regulamentar consolidada a partir dos resultados de Q1, Q2 e Q3. As posições serão rigorosamente respeitadas na largada.'}
          </p>
        </div>

        {/* Botão de Ação / Avanço */}
        {/* MOBILE-RACELIVE-01: botões quebram em linha própria no celular e ocupam
            toda a largura, sem cortar na borda direita; desktop idêntico. */}
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveViewMode('visual')}
            className="border-slate-700 text-slate-300 hover:bg-slate-800 font-mono text-xs w-full sm:w-auto"
          >
            <Eye className="h-4 w-4 mr-1.5" />
            Apresentação Visual
          </Button>

          {isSprintGrid ? (
            <Button
              size="lg"
              className="bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold px-6 shadow-lg hover:shadow-cyan-500/20 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto justify-center"
              onClick={onAdvanceSprintTransition}
              disabled={isGridIncomplete}
              title={
                isGridIncomplete
                  ? 'Grid incompleto: aguardando consolidação regulamentar.'
                  : undefined
              }
            >
              <span>Ir para a Corrida Sprint</span>
              <ChevronRight className="h-5 w-5" />
            </Button>
          ) : (
            <Button
              size="lg"
              className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold px-6 shadow-lg hover:shadow-amber-500/20 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed w-full sm:w-auto justify-center"
              onClick={onAdvanceToStrategy}
              disabled={isGridIncomplete}
              title={
                isGridIncomplete
                  ? 'Grid incompleto: aguardando consolidação regulamentar.'
                  : undefined
              }
            >
              <span>Definir Estratégia de Corrida</span>
              <ChevronRight className="h-5 w-5" />
            </Button>
          )}
        </div>
      </div>

      {/* Destaque da Pole Position */}
      {poleDriver && (
        <Card
          className={`bg-gradient-to-r ${
            isSprintGrid
              ? 'from-cyan-950/40 via-slate-900 to-slate-900 border-cyan-500/40'
              : 'from-amber-950/40 via-slate-900 to-slate-900 border-amber-500/40'
          } shadow-lg`}
        >
          <CardContent className="p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div
                className={`${
                  isSprintGrid
                    ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40'
                    : 'bg-amber-500/20 text-amber-400 border-amber-500/40'
                } border p-3 rounded-full flex items-center justify-center shrink-0`}
              >
                <Award className="h-8 w-8" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <Badge
                    className={
                      isSprintGrid
                        ? 'bg-cyan-500 text-slate-950 font-bold text-xs'
                        : 'bg-amber-500 text-slate-950 font-bold text-xs'
                    }
                  >
                    P1
                  </Badge>
                  <span
                    className={`text-xs uppercase tracking-wider font-bold ${
                      isSprintGrid ? 'text-cyan-400' : 'text-amber-400'
                    } font-mono`}
                  >
                    {isSprintGrid ? 'Pole Position Sprint' : 'Pole Position'}
                  </span>
                </div>
                <h3 className="text-lg font-bold text-white mt-0.5">
                  {findCanonicalDriver(poleDriver.driverId)?.nome || poleDriver.driverName}
                </h3>
                <p className="text-xs text-slate-400 flex items-center gap-2">
                  <span>{poleDriver.teamName}</span>
                  <span>•</span>
                  <span>
                    Volta da Pole:{' '}
                    <strong
                      className={`${isSprintGrid ? 'text-cyan-300' : 'text-amber-300'} font-mono`}
                    >
                      {formatLapTime(poleDriver.bestTimeS)}
                    </strong>
                  </span>
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono text-slate-400 bg-slate-950/80 px-4 py-2 rounded-lg border border-slate-800 max-w-full">
              {penalizedCount > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                  <span className="text-amber-300">
                    {penalizedCount}{' '}
                    {penalizedCount === 1 ? 'piloto penalizado' : 'pilotos penalizados'} por troca
                    de PU (FIA Art. 28.3)
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>
                    {isSprintGrid
                      ? 'Grid da Sprint Homologado (Sem Impacto no Grid do GP)'
                      : 'Grid Consolidado Sem Penalidades Pendentes'}
                  </span>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Tabela do Grid Completo com todos os 66 Pilotos */}
      <Card className="bg-slate-900/80 border-slate-800">
        <CardHeader className="pb-3 border-b border-slate-800">
          <CardTitle className="text-base font-bold text-white flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Zap className={`h-4 w-4 ${isSprintGrid ? 'text-cyan-400' : 'text-amber-400'}`} />
              Formação de Largada Oficial ({gridEntries.length} Pilotos)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isSprintGrid ? (
                <>
                  <Badge
                    variant="outline"
                    className="text-xs border-cyan-700 text-cyan-300 font-mono"
                  >
                    SQ3: Top{' '}
                    {'sq3DriversCount' in cutoffs
                      ? cutoffs.sq3DriversCount
                      : gridEntries.filter((g) => g.phaseReached === 'SQ3').length}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-xs border-slate-700 text-slate-400 font-mono"
                  >
                    SQ2:{' '}
                    {'sq2EliminatedCount' in cutoffs
                      ? cutoffs.sq2EliminatedCount
                      : gridEntries.filter((g) => g.phaseReached === 'SQ2').length}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-xs border-slate-700 text-slate-400 font-mono"
                  >
                    SQ1:{' '}
                    {'sq1EliminatedCount' in cutoffs
                      ? cutoffs.sq1EliminatedCount
                      : gridEntries.filter((g) => g.phaseReached === 'SQ1').length}
                  </Badge>
                </>
              ) : (
                <>
                  <Badge
                    variant="outline"
                    className="text-xs border-amber-700 text-amber-300 font-mono"
                  >
                    Q3: Top{' '}
                    {'q3DriversCount' in cutoffs
                      ? cutoffs.q3DriversCount
                      : gridEntries.filter((g) => g.phaseReached === 'Q3').length}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-xs border-slate-700 text-slate-400 font-mono"
                  >
                    Q2:{' '}
                    {'q2EliminatedCount' in cutoffs
                      ? cutoffs.q2EliminatedCount
                      : gridEntries.filter((g) => g.phaseReached === 'Q2').length}
                  </Badge>
                  <Badge
                    variant="outline"
                    className="text-xs border-slate-700 text-slate-400 font-mono"
                  >
                    Q1:{' '}
                    {'q1EliminatedCount' in cutoffs
                      ? cutoffs.q1EliminatedCount
                      : gridEntries.filter((g) => g.phaseReached === 'Q1').length}
                  </Badge>
                </>
              )}
            </div>
          </CardTitle>
        </CardHeader>

        <CardContent className="pt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3">GRID</th>
                <th className="py-2.5 px-3">PILOTO</th>
                <th className="py-2.5 px-3">EQUIPE</th>
                <th className="py-2.5 px-3 text-center">FASE</th>
                <th className="py-2.5 px-3 text-right">TEMPO Q1</th>
                <th className="py-2.5 px-3 text-right">TEMPO Q2</th>
                <th className="py-2.5 px-3 text-right">TEMPO Q3</th>
                <th className="py-2.5 px-3 text-right">DIFERENÇA</th>
                <th className="py-2.5 px-3 text-center">STATUS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {gridEntries.map((entry) => {
                const isManaged = entry.isPlayerTeam
                const driverObj = findCanonicalDriver(entry.driverId)
                const emblemUrl = resolveTeamEmblem(entry.teamId)

                const effectivePos = entry.finalPosition || entry.gridPosition
                const isPole = effectivePos === 1
                const isQ3 = entry.phaseReached === 'Q3' || entry.phaseReached === 'SQ3'
                const isQ2 = entry.phaseReached === 'Q2' || entry.phaseReached === 'SQ2'
                const hasPenalty =
                  !isSprintGrid &&
                  ((entry.penaltyPositions !== undefined && entry.penaltyPositions > 0) ||
                    entry.status === 'PENALIZADO')

                return (
                  <tr
                    key={entry.driverId}
                    className={
                      hasPenalty
                        ? isManaged
                          ? 'bg-amber-950/40 border-l-2 border-l-amber-500 text-white font-semibold'
                          : 'bg-amber-950/20 border-l-2 border-l-amber-500/60 hover:bg-amber-900/30 text-slate-200'
                        : isManaged
                          ? isSprintGrid
                            ? 'bg-cyan-950/40 text-white font-semibold'
                            : 'bg-purple-950/40 text-white font-semibold'
                          : isPole
                            ? isSprintGrid
                              ? 'bg-cyan-950/20 text-white'
                              : 'bg-amber-950/20 text-white'
                            : 'hover:bg-slate-800/40 text-slate-200'
                    }
                  >
                    {/* Grid Position */}
                    <td className="py-2.5 px-3 font-bold">
                      <div className="flex items-center gap-2">
                        {isPole ? (
                          <span
                            className={`flex items-center justify-center h-6 w-6 rounded ${
                              isSprintGrid ? 'bg-cyan-500' : 'bg-amber-500'
                            } text-slate-950 font-black text-xs`}
                          >
                            1
                          </span>
                        ) : (
                          <span
                            className={`flex items-center justify-center h-6 w-6 rounded text-xs font-bold ${
                              effectivePos <= 10 ? 'bg-slate-800 text-white' : 'text-slate-400'
                            }`}
                          >
                            {effectivePos}
                          </span>
                        )}
                        {hasPenalty &&
                          entry.gridPosition &&
                          entry.gridPosition !== effectivePos && (
                            <span
                              className="text-[10px] text-slate-500 line-through font-normal hidden sm:inline"
                              title={`Posição cronometrada original no Q3/Q2/Q1: P${entry.gridPosition}`}
                            >
                              P{entry.gridPosition}
                            </span>
                          )}
                      </div>
                    </td>

                    {/* Driver Name & Country */}
                    <td className="py-2.5 px-3 font-sans">
                      <div className="flex flex-col gap-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          {(driverObj?.codigoPais || driverObj?.pais) && (
                            <span className="text-xs uppercase text-slate-400 font-mono">
                              [{(driverObj.codigoPais || driverObj.pais).substring(0, 3)}]
                            </span>
                          )}
                          <span className="font-bold text-white">
                            {driverObj?.nome || entry.driverName}
                          </span>
                          {isManaged && (
                            <Badge
                              className={`text-[10px] ${
                                isSprintGrid
                                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                                  : 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                              }`}
                            >
                              SUA EQUIPE
                            </Badge>
                          )}
                          {hasPenalty && (
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-amber-500/60 text-amber-300 bg-amber-950/40 flex items-center gap-1 py-0 px-1.5"
                            >
                              <ArrowDown className="h-3 w-3 text-amber-400" />
                              <span>+{entry.penaltyPositions ?? 0} POS</span>
                            </Badge>
                          )}
                        </div>
                        {hasPenalty && entry.penaltyReason && (
                          <div className="text-[10px] text-amber-400/90 font-mono flex items-center gap-1 mt-0.5">
                            <span className="inline-block w-1 h-1 rounded-full bg-amber-400" />
                            <span>{entry.penaltyReason}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* Team with Emblem */}
                    <td className="py-2.5 px-3 font-sans text-slate-300">
                      <div className="flex items-center gap-2">
                        {emblemUrl && (
                          <img
                            src={emblemUrl}
                            alt={entry.teamName}
                            className="h-4 w-4 object-contain shrink-0"
                            onError={(e) => {
                              ;(e.target as HTMLElement).style.display = 'none'
                            }}
                          />
                        )}
                        <span>{entry.teamName}</span>
                      </div>
                    </td>

                    {/* Phase Reached */}
                    <td className="py-2.5 px-3 text-center">
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-mono ${
                          isQ3
                            ? isSprintGrid
                              ? 'border-cyan-500/40 text-cyan-400 bg-cyan-950/20'
                              : 'border-amber-500/40 text-amber-400 bg-amber-950/20'
                            : isQ2
                              ? 'border-indigo-500/40 text-indigo-400 bg-indigo-950/20'
                              : 'border-slate-700 text-slate-400'
                        }`}
                      >
                        {entry.phaseReached}
                      </Badge>
                    </td>

                    {/* Tempos Q1/SQ1, Q2/SQ2, Q3/SQ3 */}
                    <td className="py-2.5 px-3 text-right text-slate-400">
                      {formatLapTime(entry.q1TimeS)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-400">
                      {formatLapTime(entry.q2TimeS)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-bold ${
                        isSprintGrid ? 'text-cyan-300' : 'text-amber-300'
                      }`}
                    >
                      {formatLapTime(entry.q3TimeS)}
                    </td>

                    {/* Gap to Pole */}
                    <td className="py-2.5 px-3 text-right text-slate-400">
                      {formatGap(entry.gapToPoleS, entry.gridPosition)}
                    </td>

                    {/* Status */}
                    <td className="py-2.5 px-3 text-center">
                      {hasPenalty ? (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-amber-500/60 text-amber-300 bg-amber-950/40 font-bold"
                          title={
                            entry.penaltyReason ||
                            `Penalizado com +${entry.penaltyPositions ?? 0} posições`
                          }
                        >
                          PENALIZADO
                        </Badge>
                      ) : entry.status === 'CLASSIFICADO' ? (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-emerald-500/40 text-emerald-400 bg-emerald-950/20"
                        >
                          LARGADA
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="text-[9px] border-slate-700 text-slate-400"
                        >
                          SEM TEMPO
                        </Badge>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  )
}
