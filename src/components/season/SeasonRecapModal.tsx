/**
 * src/components/season/SeasonRecapModal.tsx
 * APEX GP MANAGER 2.0 — Ticket SEASON-RECAP-01 — Resumo de Encerramento da Temporada
 *
 * Apresentação premium, limpa e responsiva do encerramento da temporada em carrossel/páginas:
 * P1: Campeões & Resumo Geral
 * P2: Sua Temporada
 * P3: Pilotos & Evolução
 * P4: Equipes & Desenvolvimento
 * P5: Mercado, Aposentadorias & Novatos
 * P6: Balanço Financeiro
 * P7: Próxima Temporada (Transição & Confirmação)
 */

import React, { useState } from 'react'
import { SeasonRecapSnapshot } from '@/services/seasonRecapService'
import {
  Trophy,
  Flag,
  Users,
  TrendingUp,
  TrendingDown,
  DollarSign,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  Calendar,
  Sparkles,
  Award,
  Zap,
  Briefcase,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'

interface SeasonRecapModalProps {
  isOpen: boolean
  onClose: () => void
  snapshot: SeasonRecapSnapshot
  onConfirmNextSeason?: () => void
  isHistoricalView?: boolean
}

export const SeasonRecapModal: React.FC<SeasonRecapModalProps> = ({
  isOpen,
  onClose,
  snapshot,
  onConfirmNextSeason,
  isHistoricalView = false,
}) => {
  const [currentPage, setCurrentPage] = useState<number>(1)
  const totalPages = isHistoricalView ? 6 : 7

  if (!isOpen || !snapshot) return null

  const {
    seasonYear,
    driverChampion,
    constructorChampion,
    finalDriverStandings,
    finalConstructorStandings,
    playerTeamSummary,
    driverProgressionSummary,
    aiTeamDevelopmentSummary,
    retirements,
    driverMarketMovements,
    promotions,
    teamReplacement,
    financialSummary,
    seasonHighlights,
  } = snapshot

  const nextPage = () => setCurrentPage((p) => Math.min(totalPages, p + 1))
  const prevPage = () => setCurrentPage((p) => Math.max(1, p - 1))

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-background/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-card border border-border/60 rounded-2xl shadow-2xl overflow-hidden my-auto flex flex-col max-h-[92vh]">
        {/* Cabeçalho Fixo */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/40 bg-card/90 backdrop-blur">
          <div className="flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-lg font-black tracking-tight flex items-center gap-2">
                RESUMO DA TEMPORADA {seasonYear}
                {isHistoricalView && (
                  <Badge variant="outline" className="text-xs uppercase font-mono">
                    Histórico
                  </Badge>
                )}
              </h2>
              <p className="text-xs text-muted-foreground font-mono">
                Página {currentPage} de {totalPages}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Corpo com Scroll */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* PÁGINA 1: Campeões & Resumo Geral */}
          {currentPage === 1 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Encerramento de Campeonato
                </Badge>
                <h3 className="text-2xl font-black">Os Grandes Campeões de {seasonYear}</h3>
                <p className="text-sm text-muted-foreground">
                  A temporada chegou ao fim com batalhas históricas pelo título mundial.
                </p>
              </div>

              {/* Grid Campeões */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Campeão de Pilotos */}
                <div className="p-5 rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/10 via-card to-card relative overflow-hidden">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold">
                      <Trophy className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs font-mono font-bold uppercase text-amber-400 tracking-wider">
                        Campeão Mundial de Pilotos
                      </span>
                      <h4 className="text-xl font-black">{driverChampion.driverName}</h4>
                      <p className="text-xs text-muted-foreground">{driverChampion.teamName}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono pt-2 border-t border-border/40">
                    <div>
                      <span className="text-muted-foreground">Pontos:</span>{' '}
                      <strong className="text-foreground">{driverChampion.points}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Vitórias:</span>{' '}
                      <strong className="text-foreground">{driverChampion.wins}</strong>
                    </div>
                  </div>
                </div>

                {/* Campeão de Construtores */}
                <div className="p-5 rounded-xl border border-sky-500/30 bg-gradient-to-br from-sky-500/10 via-card to-card relative overflow-hidden">
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-full bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-xs font-mono font-bold uppercase text-sky-400 tracking-wider">
                        Campeão de Construtores
                      </span>
                      <h4 className="text-xl font-black">{constructorChampion.teamName}</h4>
                      <p className="text-xs text-muted-foreground">Título Mundial de Equipes</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-xs font-mono pt-2 border-t border-border/40">
                    <div>
                      <span className="text-muted-foreground">Pontos:</span>{' '}
                      <strong className="text-foreground">{constructorChampion.points}</strong>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Vitórias:</span>{' '}
                      <strong className="text-foreground">{constructorChampion.wins}</strong>
                    </div>
                  </div>
                </div>
              </div>

              {/* Posição da Equipe do Jogador */}
              <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-primary/20 text-primary flex items-center justify-center font-black text-xl">
                    P{playerTeamSummary.finalPosition}
                  </div>
                  <div>
                    <span className="text-xs uppercase font-mono text-primary font-bold">
                      Sua Equipe
                    </span>
                    <h5 className="font-bold text-lg">{playerTeamSummary.teamName}</h5>
                    <p className="text-xs text-muted-foreground">
                      {playerTeamSummary.points} pontos acumulados no Mundial de Construtores
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs font-mono">
                  <span className="px-3 py-1 rounded bg-card border border-border/40">
                    Vitórias: <strong>{playerTeamSummary.wins}</strong>
                  </span>
                  <span className="px-3 py-1 rounded bg-card border border-border/40">
                    Pódios: <strong>{playerTeamSummary.podiums}</strong>
                  </span>
                  <span className="px-3 py-1 rounded bg-card border border-border/40">
                    Poles: <strong>{playerTeamSummary.poles}</strong>
                  </span>
                </div>
              </div>

              {/* Classificação Resumida */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Top 5 Pilotos */}
                <div className="space-y-2">
                  <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
                    <Flag className="w-3.5 h-3.5" /> Top 5 Pilotos + Sua Equipe
                  </h5>
                  <div className="space-y-1.5">
                    {finalDriverStandings.slice(0, 5).map((d) => (
                      <div
                        key={d.driverId}
                        className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
                          d.isPlayerDriver
                            ? 'border-primary/50 bg-primary/10 font-bold'
                            : 'border-border/30 bg-card/40'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="w-5 font-mono text-muted-foreground">P{d.position}</span>
                          <span>{d.driverName}</span>
                          <span className="text-[10px] text-muted-foreground">({d.teamName})</span>
                        </span>
                        <span className="font-mono font-bold">{d.points} pts</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top 5 Construtores */}
                <div className="space-y-2">
                  <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" /> Top 5 Construtores
                  </h5>
                  <div className="space-y-1.5">
                    {finalConstructorStandings.slice(0, 5).map((c) => (
                      <div
                        key={c.teamId}
                        className={`flex items-center justify-between p-2.5 rounded-lg border text-xs ${
                          c.isPlayerTeam
                            ? 'border-primary/50 bg-primary/10 font-bold'
                            : 'border-border/30 bg-card/40'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="w-5 font-mono text-muted-foreground">P{c.position}</span>
                          <span>{c.teamName}</span>
                        </span>
                        <span className="font-mono font-bold">{c.points} pts</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* PÁGINA 2: Sua Temporada */}
          {currentPage === 2 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Desempenho da Equipe
                </Badge>
                <h3 className="text-2xl font-black">
                  Estatísticas de {playerTeamSummary.teamName}
                </h3>
                <p className="text-sm text-muted-foreground">
                  Balanço esportivo e comparativo entre companheiros ao longo de {seasonYear}.
                </p>
              </div>

              {/* Grid Métricas */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Posição Final
                  </span>
                  <div className="text-2xl font-black text-primary">
                    P{playerTeamSummary.finalPosition}
                  </div>
                </div>
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Pontos Totais
                  </span>
                  <div className="text-2xl font-black">{playerTeamSummary.points}</div>
                </div>
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Pódios
                  </span>
                  <div className="text-2xl font-black">{playerTeamSummary.podiums}</div>
                </div>
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Abandonos (DNFs)
                  </span>
                  <div className="text-2xl font-black text-rose-400">{playerTeamSummary.dnfs}</div>
                </div>
              </div>

              {/* Melhores / Piores GPs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-2">
                  <span className="text-xs font-mono font-bold text-emerald-400 uppercase flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Melhor Resultado
                  </span>
                  <p className="text-sm">
                    <strong>P{playerTeamSummary.bestFinish}</strong>
                    {playerTeamSummary.bestGpName && ` no GP de ${playerTeamSummary.bestGpName}`}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Sequência máxima na zona de pontuação:{' '}
                    {playerTeamSummary.consecutivePointsStreak} corridas consecutivas.
                  </p>
                </div>

                <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-2">
                  <span className="text-xs font-mono font-bold text-muted-foreground uppercase flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5" /> Duelo Interno
                  </span>
                  <p className="text-xs font-mono">
                    Confronto em Corrida:{' '}
                    <strong>{playerTeamSummary.teammateComparison.headToHeadRaces}</strong>
                  </p>
                  <p className="text-xs font-mono">
                    Duelo em Classificação:{' '}
                    <strong>{playerTeamSummary.teammateComparison.qualifyingBattle}</strong>
                  </p>
                  <p className="text-xs font-mono">
                    Diferença de Pontos:{' '}
                    <strong>{playerTeamSummary.teammateComparison.pointsDiff} pts</strong>
                  </p>
                </div>
              </div>

              {/* Comparativo Pilotos da Equipe */}
              <div className="space-y-3">
                <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground">
                  Seus Pilotos na Temporada
                </h5>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {playerTeamSummary.driver1Stats && (
                    <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <h6 className="font-bold">{playerTeamSummary.driver1Stats.driverName}</h6>
                        <Badge variant="outline" className="font-mono text-xs">
                          P{playerTeamSummary.driver1Stats.finalPosition}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono pt-2 border-t border-border/30">
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Pontos</span>
                          <strong>{playerTeamSummary.driver1Stats.points}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Pódios</span>
                          <strong>{playerTeamSummary.driver1Stats.podiums}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Melhor</span>
                          <strong>P{playerTeamSummary.driver1Stats.bestFinish}</strong>
                        </div>
                      </div>
                    </div>
                  )}

                  {playerTeamSummary.driver2Stats && (
                    <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-2">
                      <div className="flex items-center justify-between">
                        <h6 className="font-bold">{playerTeamSummary.driver2Stats.driverName}</h6>
                        <Badge variant="outline" className="font-mono text-xs">
                          P{playerTeamSummary.driver2Stats.finalPosition}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono pt-2 border-t border-border/30">
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Pontos</span>
                          <strong>{playerTeamSummary.driver2Stats.points}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Pódios</span>
                          <strong>{playerTeamSummary.driver2Stats.podiums}</strong>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Melhor</span>
                          <strong>P{playerTeamSummary.driver2Stats.bestFinish}</strong>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PÁGINA 3: Pilotos & Evolução */}
          {currentPage === 3 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Progressão Anual
                </Badge>
                <h3 className="text-2xl font-black">Evolução Técnica dos Pilotos</h3>
                <p className="text-sm text-muted-foreground">
                  Ganhos e declínios maturacionais apurados ao final de {seasonYear}.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Maiores Evoluções */}
                <div className="p-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs uppercase font-mono">
                    <TrendingUp className="w-4 h-4" /> Maiores Evoluções
                  </div>
                  <div className="space-y-2">
                    {driverProgressionSummary.topGainers.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nenhuma evolução expressiva registrada.
                      </p>
                    ) : (
                      driverProgressionSummary.topGainers.map((g) => (
                        <div
                          key={g.driverId}
                          className="p-2.5 rounded-lg border border-border/40 bg-card/60 flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold">{g.driverName}</span>
                            <span className="text-[10px] text-muted-foreground block">
                              {g.teamName || 'Grid'} • {g.age} anos
                            </span>
                          </div>
                          <div className="text-right font-mono">
                            <span className="text-emerald-400 font-bold">+{g.overallDelta}</span>
                            <span className="text-[10px] text-muted-foreground block">
                              {g.overallBefore} → {g.overallAfter}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Maiores Declínios */}
                <div className="p-4 rounded-xl border border-rose-500/20 bg-rose-500/5 space-y-3">
                  <div className="flex items-center gap-2 text-rose-400 font-bold text-xs uppercase font-mono">
                    <TrendingDown className="w-4 h-4" /> Maiores Declínios
                  </div>
                  <div className="space-y-2">
                    {driverProgressionSummary.topDecliners.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nenhum declínio relevante registrado.
                      </p>
                    ) : (
                      driverProgressionSummary.topDecliners.map((d) => (
                        <div
                          key={d.driverId}
                          className="p-2.5 rounded-lg border border-border/40 bg-card/60 flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold">{d.driverName}</span>
                            <span className="text-[10px] text-muted-foreground block">
                              {d.teamName || 'Grid'} • {d.age} anos
                            </span>
                          </div>
                          <div className="text-right font-mono">
                            <span className="text-rose-400 font-bold">{d.overallDelta}</span>
                            <span className="text-[10px] text-muted-foreground block">
                              {d.overallBefore} → {d.overallAfter}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-lg border border-border/30 bg-muted/20 text-xs text-muted-foreground text-center">
                Total de pilotos processados no ciclo de progressão:{' '}
                {driverProgressionSummary.totalProcessed} pilotos.
              </div>
            </div>
          )}

          {/* PÁGINA 4: Equipes & Desenvolvimento */}
          {currentPage === 4 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Desenvolvimento Técnico
                </Badge>
                <h3 className="text-2xl font-black">Desenvolvimento Anual das Equipes</h3>
                <p className="text-sm text-muted-foreground">
                  Ganhos e perdas de competitividade entre os carros para o próximo ciclo
                  regulatório.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Equipes em Alta */}
                <div className="p-4 rounded-xl border border-sky-500/20 bg-sky-500/5 space-y-3">
                  <div className="flex items-center gap-2 text-sky-400 font-bold text-xs uppercase font-mono">
                    <TrendingUp className="w-4 h-4" /> Maior Salto Técnico
                  </div>
                  <div className="space-y-2">
                    {aiTeamDevelopmentSummary.topGainers.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Desenvolvimento equilibrado no grid.
                      </p>
                    ) : (
                      aiTeamDevelopmentSummary.topGainers.map((t) => (
                        <div
                          key={t.teamId}
                          className="p-2.5 rounded-lg border border-border/40 bg-card/60 flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">{t.teamName}</span>
                          <span className="font-mono text-sky-400 font-bold">
                            +{t.averageDelta.toFixed(1)} pts (
                            {t.percentageDelta > 0
                              ? `+${t.percentageDelta}%`
                              : `${t.percentageDelta}%`}
                            )
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Equipes em Baixa */}
                <div className="p-4 rounded-xl border border-amber-500/20 bg-amber-500/5 space-y-3">
                  <div className="flex items-center gap-2 text-amber-400 font-bold text-xs uppercase font-mono">
                    <TrendingDown className="w-4 h-4" /> Maior Regressão Técnica
                  </div>
                  <div className="space-y-2">
                    {aiTeamDevelopmentSummary.topDecliners.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nenhuma regressão expressiva no grid.
                      </p>
                    ) : (
                      aiTeamDevelopmentSummary.topDecliners.map((t) => (
                        <div
                          key={t.teamId}
                          className="p-2.5 rounded-lg border border-border/40 bg-card/60 flex items-center justify-between text-xs"
                        >
                          <span className="font-bold">{t.teamName}</span>
                          <span className="font-mono text-amber-400 font-bold">
                            {t.averageDelta.toFixed(1)} pts ({t.percentageDelta}% )
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Nota sobre a equipe do jogador */}
              <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 space-y-1">
                <span className="text-xs font-mono font-bold uppercase text-primary">
                  Sua Equipe de Engenharia
                </span>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {aiTeamDevelopmentSummary.playerTeamNote}
                </p>
              </div>
            </div>
          )}

          {/* PÁGINA 5: Mercado, Aposentadorias & Novatos */}
          {currentPage === 5 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Movimentações de Grid
                </Badge>
                <h3 className="text-2xl font-black">Mercado, Despedidas e Novos Nomes</h3>
                <p className="text-sm text-muted-foreground">
                  Dança das cadeiras e transferências para a temporada {seasonYear + 1}.
                </p>
              </div>

              {/* Mercado */}
              <div className="space-y-3">
                <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5" /> Transferências Confirmadas
                </h5>
                {driverMarketMovements.length === 0 ? (
                  <div className="p-3 rounded-xl border border-border/40 bg-card/40 text-xs text-muted-foreground">
                    Linhas de pilotos mantidas para o próximo ano ou sem transferências externas
                    imediatas.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {driverMarketMovements.map((m, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg border border-border/40 bg-card/40 text-xs flex items-center justify-between"
                      >
                        <div>
                          <strong className="block">{m.teamName}</strong>
                          <span className="text-[10px] text-muted-foreground">
                            {m.driverOutName ? `Saiu: ${m.driverOutName}` : 'Nova vaga'}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-emerald-400 font-bold block">
                            Entrou: {m.driverInName}
                          </span>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {m.seatRole}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Aposentadorias & Novatos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Aposentadorias */}
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-2">
                  <span className="text-xs font-mono font-bold uppercase text-muted-foreground">
                    Aposentadorias
                  </span>
                  {retirements.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Nenhum piloto encerrou a carreira este ano.
                    </p>
                  ) : (
                    retirements.map((r) => (
                      <div
                        key={r.driverId}
                        className="p-2 rounded border border-border/30 bg-muted/20 text-xs"
                      >
                        <strong>{r.driverName}</strong> — {r.seasonsCompleted} temporadas
                        <span className="block text-[10px] text-muted-foreground">{r.reason}</span>
                      </div>
                    ))
                  )}
                </div>

                {/* Team Replacement / Promoções */}
                <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-2">
                  <span className="text-xs font-mono font-bold uppercase text-muted-foreground">
                    Estrutura de Equipes & Novatos
                  </span>
                  <div className="p-2.5 rounded border border-border/30 bg-muted/20 text-xs space-y-1">
                    <strong className="block text-primary">Alterações no Grid:</strong>
                    <p className="text-muted-foreground">{teamReplacement.message}</p>
                  </div>
                  {promotions.length > 0 && (
                    <div className="p-2.5 rounded border border-border/30 bg-muted/20 text-xs">
                      <strong className="block text-emerald-400">Novos Nomes Promovidos:</strong>
                      <p className="text-muted-foreground">
                        {promotions.map((p) => p.driverName).join(', ')}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PÁGINA 6: Balanço Financeiro */}
          {currentPage === 6 && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Auditoria de Contas
                </Badge>
                <h3 className="text-2xl font-black">Balanço Financeiro da Temporada</h3>
                <p className="text-sm text-muted-foreground">
                  Consolidação das contas de {playerTeamSummary.teamName} segundo o livro-razão
                  oficial.
                </p>
              </div>

              {/* Cards de Resumo */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Receita Total
                  </span>
                  <div className="text-xl sm:text-2xl font-black text-emerald-400">
                    {financialSummary.formatted.revenue}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-rose-500/30 bg-rose-500/5 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Despesas Totais
                  </span>
                  <div className="text-xl sm:text-2xl font-black text-rose-400">
                    {financialSummary.formatted.expenses}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-border/40 bg-card/40 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Resultado Anual
                  </span>
                  <div
                    className={`text-xl sm:text-2xl font-black ${
                      financialSummary.netResult >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {financialSummary.formatted.netResult}
                  </div>
                </div>

                <div className="p-4 rounded-xl border border-primary/30 bg-primary/5 text-center">
                  <span className="text-[10px] font-mono text-muted-foreground uppercase">
                    Saldo em Caixa
                  </span>
                  <div className="text-xl sm:text-2xl font-black text-primary">
                    {financialSummary.formatted.finalBalance}
                  </div>
                </div>
              </div>

              {/* Detalhamento das Contas */}
              <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-3">
                <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground">
                  Demonstrativo Consolidado
                </h5>
                <div className="space-y-2 text-xs font-mono">
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">
                      Patrocínios e Parcerias Comerciais:
                    </span>
                    <strong className="text-emerald-400">
                      +${(financialSummary.sponsorship / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">
                      Premiação de Construtores (FIA/FOM):
                    </span>
                    <strong className="text-emerald-400">
                      +${(financialSummary.prizeMoney / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">Folha Salarial e Contratos:</span>
                    <strong className="text-rose-400">
                      -${(financialSummary.salaries / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">Custos Operacionais e Logística:</span>
                    <strong className="text-rose-400">
                      -${(financialSummary.operatingCosts / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">Pesquisa e Desenvolvimento (P&D):</span>
                    <strong className="text-rose-400">
                      -${(financialSummary.rdExpenses / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  <div className="flex justify-between py-1 border-b border-border/20">
                    <span className="text-muted-foreground">
                      Aquisição de Motores e Componentes:
                    </span>
                    <strong className="text-rose-400">
                      -${(financialSummary.components / 1_000_000).toFixed(1)}M
                    </strong>
                  </div>
                  {financialSummary.fines > 0 && (
                    <div className="flex justify-between py-1 border-b border-border/20">
                      <span className="text-muted-foreground">Penalidades Regulatórias:</span>
                      <strong className="text-rose-400">
                        -${(financialSummary.fines / 1_000_000).toFixed(1)}M
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* PÁGINA 7: Próxima Temporada (Transição & Confirmação) */}
          {currentPage === 7 && !isHistoricalView && (
            <div className="space-y-6 animate-in fade-in duration-200">
              <div className="text-center space-y-1">
                <Badge className="bg-primary/20 text-primary border-primary/30 uppercase text-xs tracking-wider">
                  Rumo ao Próximo Ano
                </Badge>
                <h3 className="text-2xl font-black">
                  Preparado para a Temporada {seasonYear + 1}?
                </h3>
                <p className="text-sm text-muted-foreground">
                  Todas as etapas de fechamento regulatório e mercado foram homologadas.
                </p>
              </div>

              {/* Destaques Narrativos Determinísticos */}
              <div className="p-4 rounded-xl border border-border/40 bg-card/40 space-y-3">
                <h5 className="text-xs font-mono font-bold uppercase text-muted-foreground flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-primary" /> Fatos Marcantes do Ano
                </h5>
                <ul className="space-y-2">
                  {seasonHighlights.map((hl, idx) => (
                    <li key={idx} className="text-xs flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 shrink-0" />
                      <span className="leading-relaxed">{hl}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Card de Confirmação */}
              <div className="p-5 rounded-xl border border-primary/40 bg-gradient-to-br from-primary/10 via-card to-card text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-primary/20 text-primary mx-auto flex items-center justify-center">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-bold text-lg">A Nova Temporada Aguarda</h4>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Ao confirmar, você acessará o painel principal da Temporada {seasonYear + 1}. A
                    transição já foi processada e o resumo permanecerá arquivado no Histórico.
                  </p>
                </div>
                <Button
                  size="lg"
                  onClick={onConfirmNextSeason || onClose}
                  className="font-bold gap-2 px-8 shadow-lg shadow-primary/20"
                >
                  <Calendar className="w-4 h-4" /> Iniciar Temporada {seasonYear + 1}
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Rodapé Fixo com Navegação */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-border/40 bg-card/90 backdrop-blur">
          <Button
            variant="outline"
            size="sm"
            onClick={prevPage}
            disabled={currentPage === 1}
            className="gap-1.5 text-xs font-mono"
          >
            <ArrowLeft className="w-4 h-4" /> Anterior
          </Button>

          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalPages }).map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentPage(idx + 1)}
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  currentPage === idx + 1
                    ? 'bg-primary w-6'
                    : 'bg-muted-foreground/30 hover:bg-muted-foreground/60'
                }`}
              />
            ))}
          </div>

          {currentPage < totalPages ? (
            <Button size="sm" onClick={nextPage} className="gap-1.5 text-xs font-mono">
              Próximo <ArrowRight className="w-4 h-4" />
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={onConfirmNextSeason || onClose}
              className="gap-1.5 text-xs font-mono bg-emerald-600 hover:bg-emerald-500 text-white"
            >
              {isHistoricalView ? 'Fechar' : `Iniciar ${seasonYear + 1}`}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
