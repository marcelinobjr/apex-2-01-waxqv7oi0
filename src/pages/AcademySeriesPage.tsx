/**
 * src/pages/AcademySeriesPage.tsx
 * APEX GP Manager 2.0 — CHALLENGER-MERGE-01 (28/12/2026)
 *
 * A "F1 Academy" É A CHALLENGER.
 *
 * Palavras do dono: "esta f1 academy na verdade é a mesma coisa que a challenge,
 * logo, pode remover a f1 academy da categoria de base e renomeá-la para
 * challenger e deixar na página challenger".
 *
 * POR QUE ELE ESTAVA CERTO: a categoria não era degrau da pirâmide F3 → F2 → F1.
 * A grade dela é formada pelas equipes do catálogo que NÃO estão na F1, com motor
 * padronizado (`ACADEMY_SPEC_ENGINE`) e sem contrato de PU — o desenho da
 * Challenger, não o de uma categoria de formação. Ficava em Categorias de Base
 * sugerindo uma progressão que não existe, e duplicava o menu.
 *
 * O QUE MUDOU
 * -----------
 *   - nome para o jogador: APEX Challenger (nada de "F1 Academy", "pilota",
 *     "Série Feminina");
 *   - linguagem neutra: o grid tem pilotos de ambos os sexos, e chamar todos de
 *     "pilota" era herança do nome antigo;
 *   - emoji/badge de "Categoria de Base Formativa" removido — ela não é base;
 *   - a página continua lendo o MESMO `academyState` do ledger, então o
 *     campeonato em andamento (22 equipes, 44 pilotos, 3 rodadas) não se perde.
 *
 * A rota de entrada é /challenger (ver `ChallengerHubPage`), que mostra esta
 * categoria junto do campeonato independente quando ele existir.
 */
import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Trophy,
  Users,
  ShieldAlert,
  Award,
  ChevronRight,
  History,
  Calendar,
  Flag,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import {
  getAcademyPageData,
  getAcademyTeamProfile,
  type AcademyPageData,
  type AcademyTeamProfileData,
} from '@/services/academySeriesService'

/** O X dourado da Challenger — mesma constante visual usada na página da F1. */
const CHALLENGER_GOLD = '#D4AF37'

export default function AcademySeriesPage() {
  const [currentCareer, setCurrentCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [searchParams, setSearchParams] = useSearchParams()

  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        const car = await careerService.getActiveCareer()
        if (!active) return
        setCurrentCareer(car)
        if (car) {
          const st = await careerService.getCareerState(car.id)
          if (!active) return
          setCareerState(st)
        }
      } catch (err) {
        console.error('Erro ao carregar carreira na página da Challenger:', err)
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [])
  const [selectedSeasonYear, setSelectedSeasonYear] = useState<number | null>(null)
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null)
  const [teamModalOpen, setTeamModalOpen] = useState(false)

  const academyState = (careerState?.contracts_ledger as any)?.academyState

  useEffect(() => {
    const seasonFromQuery = searchParams.get('temporada')
    if (seasonFromQuery && Number(seasonFromQuery)) {
      setSelectedSeasonYear(Number(seasonFromQuery))
    }
  }, [searchParams])

  const pageData: AcademyPageData = getAcademyPageData(
    academyState,
    selectedSeasonYear ?? currentCareer?.current_year ?? null,
  )

  const effectiveSeason = pageData.selectedSeason ?? currentCareer?.current_year ?? 2026

  const handleSelectSeason = (seasonStr: string) => {
    const year = Number(seasonStr)
    setSelectedSeasonYear(year)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('temporada', String(year))
      return next
    })
  }

  const teamProfile: AcademyTeamProfileData | null =
    effectiveSeason && selectedTeamId
      ? getAcademyTeamProfile(academyState, effectiveSeason, selectedTeamId)
      : null

  const handleOpenTeamProfile = (teamId: string) => {
    setSelectedTeamId(teamId)
    setTeamModalOpen(true)
  }

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8 text-center text-muted-foreground">
        Carregando a APEX Challenger...
      </div>
    )
  }

  if (!currentCareer) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto mb-3" />
        <h2 className="text-xl font-bold mb-2">Nenhuma carreira ativa selecionada</h2>
        <p className="text-sm text-muted-foreground">
          Selecione ou crie uma carreira para acompanhar a APEX Challenger.
        </p>
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl space-y-6">
      {/* Cabeçalho — identidade Challenger (X dourado), sem rótulo de "categoria de base" */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border/60 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="text-xl font-heading font-black leading-none"
              style={{ color: CHALLENGER_GOLD }}
              aria-hidden
            >
              ✕
            </span>
            <span className="text-xs uppercase tracking-wider text-muted-foreground">
              Campeonato paralelo · motor padronizado
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-1">
            APEX <span style={{ color: CHALLENGER_GOLD }}>Challenger</span>
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            {pageData.scheduledRounds} provas disputadas nas etapas da F1, com equipes que não estão
            no grid principal e motorização única para todas.
          </p>
        </div>

        {pageData.availableSeasons.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase">
              Temporada:
            </span>
            <Select
              value={effectiveSeason ? String(effectiveSeason) : undefined}
              onValueChange={handleSelectSeason}
            >
              <SelectTrigger className="w-[140px] h-9 text-sm">
                <SelectValue placeholder="Temporada" />
              </SelectTrigger>
              <SelectContent>
                {pageData.availableSeasons.map((year) => (
                  <SelectItem key={year} value={String(year)}>
                    {year}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* Badge de Status da Temporada */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-card/60 border border-border/50 text-xs">
        <div className="flex items-center gap-2">
          {pageData.status === 'COMPLETED' ? (
            <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30">
              <CheckCircle2 className="w-3 h-3 mr-1" /> Temporada Concluída
            </Badge>
          ) : pageData.status === 'IN_PROGRESS' ? (
            <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30">
              <Clock className="w-3 h-3 mr-1" /> Em Andamento ({pageData.completedRounds}/
              {pageData.scheduledRounds} etapas)
            </Badge>
          ) : pageData.status === 'NOT_STARTED' ? (
            <Badge variant="outline" className="text-muted-foreground">
              <Clock className="w-3 h-3 mr-1" /> Temporada Não Iniciada
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              <AlertCircle className="w-3 h-3 mr-1" /> Dados Indisponíveis
            </Badge>
          )}
          <span className="text-muted-foreground">
            Temporada {effectiveSeason} • {pageData.teams.length} equipes •{' '}
            {pageData.drivers.length} pilotos
          </span>
        </div>

        <div className="flex items-center gap-4 text-muted-foreground">
          <span>
            Etapas concluídas:{' '}
            <strong className="text-foreground">{pageData.completedRounds}</strong> de{' '}
            {pageData.scheduledRounds}
          </span>
        </div>
      </div>

      {!pageData.hasData ? (
        <Card className="border-dashed bg-card/40">
          <CardContent className="py-12 text-center space-y-3">
            <History className="w-12 h-12 text-muted-foreground mx-auto opacity-60" />
            <h3 className="text-lg font-bold">Temporada {effectiveSeason} ainda não iniciada</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              As provas da Challenger são processadas progressivamente ao longo das etapas
              correspondentes do calendário da F1 ({pageData.scheduledRounds} provas planejadas).
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {pageData.highlights.driverChampion && (
              <Card className="bg-gradient-to-br from-amber-500/10 to-transparent border-amber-500/20">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-amber-400">
                    <Trophy className="w-4 h-4" />
                    Campeão de Pilotos
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="text-lg font-bold truncate">
                    {pageData.highlights.driverChampion.driverName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {pageData.highlights.driverChampion.points} pontos acumulados
                  </div>
                </CardContent>
              </Card>
            )}

            {pageData.highlights.teamChampion && (
              <Card className="bg-gradient-to-br from-red-500/10 to-transparent border-red-500/20">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-red-400">
                    <Award className="w-4 h-4" />
                    Campeã de Construtores
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="text-lg font-bold truncate">
                    {pageData.highlights.teamChampion.teamName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {pageData.highlights.teamChampion.points} pontos totais
                  </div>
                </CardContent>
              </Card>
            )}

            {pageData.highlights.mostWins && (
              <Card className="bg-card/60">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                    <Trophy className="w-4 h-4 text-emerald-400" />
                    Mais Vitórias
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="text-lg font-bold truncate">
                    {pageData.highlights.mostWins.driverName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {pageData.highlights.mostWins.wins} vitória(s) no ano
                  </div>
                </CardContent>
              </Card>
            )}

            {pageData.highlights.topRookie && (
              <Card className="bg-card/60">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase text-muted-foreground">
                    <Users className="w-4 h-4 text-blue-400" />
                    Destaque Estreante
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0">
                  <div className="text-lg font-bold truncate">
                    {pageData.highlights.topRookie.driverName}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    P{pageData.highlights.topRookie.position} na classificação geral
                  </div>
                </CardContent>
              </Card>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader className="pb-3 border-b border-border/40">
                <CardTitle className="text-base md:text-lg flex items-center justify-between">
                  <span>Classificação de Pilotos</span>
                  <Badge variant="secondary" className="text-xs">
                    {pageData.drivers.length} participantes
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {pageData.drivers.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    Nenhum piloto pontuou ou classificação ainda não disponível.
                  </div>
                ) : (
                  <>
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 text-center w-12">Pos</th>
                            <th className="py-2.5 px-3 text-left">Piloto</th>
                            <th className="py-2.5 px-3 text-left">Equipe</th>
                            <th className="py-2.5 px-3 text-center w-14">Vit</th>
                            <th className="py-2.5 px-3 text-center w-14">Pod</th>
                            <th className="py-2.5 px-3 text-right w-16">Pts</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/30">
                          {pageData.drivers.map((d) => (
                            <tr key={d.driverId} className="hover:bg-muted/30 transition-colors">
                              <td className="py-2.5 px-3 text-center font-bold">
                                {d.position === 1 ? (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 text-xs">
                                    1
                                  </span>
                                ) : (
                                  d.position
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-semibold">{d.driverName}</td>
                              <td className="py-2.5 px-3 text-muted-foreground text-xs truncate max-w-[140px]">
                                {d.teamName}
                              </td>
                              <td className="py-2.5 px-3 text-center text-xs">{d.wins}</td>
                              <td className="py-2.5 px-3 text-center text-xs">{d.podiums}</td>
                              <td className="py-2.5 px-3 text-right font-extrabold">{d.points}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="sm:hidden divide-y divide-border/40">
                      {pageData.drivers.map((d) => (
                        <div
                          key={d.driverId}
                          className="p-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-sm font-extrabold w-6 text-center text-muted-foreground">
                              {d.position}
                            </span>
                            <div className="min-w-0">
                              <div className="font-semibold text-sm truncate">{d.driverName}</div>
                              <div className="text-xs text-muted-foreground truncate">
                                {d.teamName}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-extrabold text-sm">{d.points} pts</div>
                            <div className="text-[11px] text-muted-foreground">
                              {d.wins}V • {d.podiums}P
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3 border-b border-border/40">
                <CardTitle className="text-base md:text-lg flex items-center justify-between">
                  <span>Classificação de Equipes</span>
                  <Badge variant="secondary" className="text-xs">
                    {pageData.teams.length} equipes
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {pageData.teams.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    Equipes participantes ainda não cadastradas nesta temporada.
                  </div>
                ) : (
                  <>
                    <div className="hidden sm:block overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                          <tr>
                            <th className="py-2.5 px-3 text-center w-12">Pos</th>
                            <th className="py-2.5 px-3 text-left">Equipe</th>
                            <th className="py-2.5 px-3 text-center w-14">Vit</th>
                            <th className="py-2.5 px-3 text-center w-14">Pod</th>
                            <th className="py-2.5 px-3 text-right w-16">Pts</th>
                            <th className="py-2.5 px-3 text-center w-10"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/30">
                          {pageData.teams.map((t) => (
                            <tr
                              key={t.teamId}
                              onClick={() => handleOpenTeamProfile(t.teamId)}
                              className="hover:bg-muted/30 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 px-3 text-center font-bold">
                                {t.position === 1 ? (
                                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-400 text-xs">
                                    1
                                  </span>
                                ) : (
                                  t.position
                                )}
                              </td>
                              <td className="py-2.5 px-3 font-semibold">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: t.primaryColor }}
                                  />
                                  <span className="truncate">{t.teamName}</span>
                                  <span className="text-[11px] text-muted-foreground font-mono">
                                    ({t.teamCode})
                                  </span>
                                </div>
                              </td>
                              <td className="py-2.5 px-3 text-center text-xs">{t.wins}</td>
                              <td className="py-2.5 px-3 text-center text-xs">{t.podiums}</td>
                              <td className="py-2.5 px-3 text-right font-extrabold">{t.points}</td>
                              <td className="py-2.5 px-3 text-center text-muted-foreground">
                                <ChevronRight className="w-4 h-4 opacity-60" />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="sm:hidden divide-y divide-border/40">
                      {pageData.teams.map((t) => (
                        <div
                          key={t.teamId}
                          onClick={() => handleOpenTeamProfile(t.teamId)}
                          className="p-3 flex items-center justify-between gap-3 active:bg-muted/40 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="text-sm font-extrabold w-6 text-center text-muted-foreground">
                              {t.position}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: t.primaryColor }}
                                />
                                <span className="font-semibold text-sm truncate">{t.teamName}</span>
                              </div>
                              <div className="text-xs text-muted-foreground font-mono">
                                {t.teamCode}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="font-extrabold text-sm">{t.points} pts</div>
                              <div className="text-[11px] text-muted-foreground">
                                {t.wins}V • {t.podiums}P
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-muted-foreground opacity-60" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-3 border-b border-border/40">
              <CardTitle className="text-base md:text-lg flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-400" />
                  Calendário e Resultados por Etapa ({pageData.scheduledRounds} Etapas)
                </span>
                <Badge variant="outline" className="text-xs font-mono">
                  {pageData.completedRounds} / {pageData.scheduledRounds} Concluídas
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {pageData.calendar.map((ev) => (
                  <div
                    key={ev.roundNumber}
                    className={`p-3 rounded-lg border text-xs flex flex-col justify-between min-h-[92px] ${
                      ev.completed
                        ? 'bg-card border-border/60'
                        : 'bg-muted/20 border-dashed border-border/40 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-bold text-foreground">Etapa {ev.roundNumber}</span>
                      <Badge
                        variant="secondary"
                        className="text-[10px] px-1.5 py-0 font-mono text-muted-foreground"
                      >
                        GP F1 #{ev.f1RoundNumber}
                      </Badge>
                    </div>

                    <div className="mt-1">
                      {ev.completed ? (
                        <div>
                          <div className="text-[11px] text-muted-foreground flex items-center gap-1">
                            <Flag className="w-3 h-3 text-emerald-400" />
                            Vencedor:
                          </div>
                          <div className="font-semibold text-foreground truncate mt-0.5">
                            {ev.winnerDriverName || 'Resultado homologado'}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted-foreground italic flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Aguardando rodada #{ev.f1RoundNumber} da F1
                        </div>
                      )}
                    </div>

                    <div className="mt-2 pt-1 border-t border-border/30 text-[10px] text-muted-foreground flex justify-between items-center">
                      <span>Status</span>
                      <span className={ev.completed ? 'text-emerald-400 font-medium' : ''}>
                        {ev.completed ? 'Concluída' : 'Agendada'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {pageData.historySeasons.length > 0 && (
            <Card>
              <CardHeader className="pb-3 border-b border-border/40">
                <CardTitle className="text-base md:text-lg flex items-center gap-2">
                  <History className="w-4 h-4 text-amber-400" />
                  Histórico de Temporadas da Challenger
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-border/30 text-xs">
                  {pageData.historySeasons.map((h) => (
                    <div
                      key={h.seasonYear}
                      className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-muted/20 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <Badge
                          variant={h.seasonYear === effectiveSeason ? 'default' : 'outline'}
                          className="font-bold"
                        >
                          {h.seasonYear}
                        </Badge>
                        <span className="font-semibold text-sm">
                          {h.driverChampion
                            ? `Campeão: ${h.driverChampion.driverName}`
                            : 'Temporada em andamento ou sem campeão declarado'}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 text-muted-foreground">
                        {h.driverChampion && (
                          <span className="text-amber-400 font-semibold flex items-center gap-1">
                            <Trophy className="w-3.5 h-3.5" />
                            {h.driverChampion.points} pts
                          </span>
                        )}
                        {h.teamChampion && (
                          <span className="text-foreground">
                            Construtores: <strong>{h.teamChampion.teamName}</strong> (
                            {h.teamChampion.points} pts)
                          </span>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={() => handleSelectSeason(String(h.seasonYear))}
                        >
                          Ver detalhes
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}

      <Dialog open={teamModalOpen} onOpenChange={setTeamModalOpen}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          {teamProfile ? (
            <>
              <DialogHeader className="border-b border-border/40 pb-3">
                <div className="flex items-center gap-2">
                  <span
                    className="w-3.5 h-3.5 rounded-full shrink-0"
                    style={{ backgroundColor: teamProfile.primaryColor }}
                  />
                  <DialogTitle className="text-xl font-bold">{teamProfile.teamName}</DialogTitle>
                </div>
                <DialogDescription className="text-xs flex items-center gap-2 pt-1">
                  <span>Código: {teamProfile.teamCode}</span>
                  {teamProfile.country && <span>• País: {teamProfile.country}</span>}
                  {teamProfile.solvencySummary && (
                    <Badge variant="outline" className="text-[10px] ml-auto">
                      {teamProfile.solvencySummary}
                    </Badge>
                  )}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 pt-2">
                <div className="grid grid-cols-2 gap-3 text-center">
                  <div className="p-3 rounded-lg bg-muted/40">
                    <div className="text-xs uppercase text-muted-foreground">Posição no Ano</div>
                    <div className="text-xl font-extrabold mt-0.5">P{teamProfile.position}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-muted/40">
                    <div className="text-xs uppercase text-muted-foreground">Pontos no Ano</div>
                    <div className="text-xl font-extrabold mt-0.5">{teamProfile.points}</div>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">
                    Lineup de Pilotos ({teamProfile.seasonYear})
                  </h4>
                  <div className="space-y-2">
                    {teamProfile.roster.map((r) => (
                      <div
                        key={r.driverId}
                        className="p-2.5 rounded-lg border border-border/40 bg-card/60 flex items-center justify-between"
                      >
                        <div>
                          <div className="font-semibold text-sm">{r.driverName}</div>
                          <Badge
                            variant={r.role === 'Titular' ? 'default' : 'secondary'}
                            className="text-[10px] mt-0.5"
                          >
                            {r.role}
                          </Badge>
                        </div>
                        {r.role === 'Titular' && (
                          <div className="text-right">
                            <div className="font-bold text-sm">{r.points} pts</div>
                            <div className="text-xs text-muted-foreground">P{r.position}</div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {teamProfile.history.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold uppercase text-muted-foreground mb-2">
                      Histórico na Challenger
                    </h4>
                    <div className="border border-border/40 rounded-lg overflow-hidden text-xs">
                      <table className="w-full">
                        <thead className="bg-muted/40 uppercase text-muted-foreground">
                          <tr>
                            <th className="py-2 px-3 text-left">Ano</th>
                            <th className="py-2 px-3 text-center">Posição</th>
                            <th className="py-2 px-3 text-right">Pontos</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/30">
                          {teamProfile.history.map((h) => (
                            <tr key={h.seasonYear} className="hover:bg-muted/20">
                              <td className="py-2 px-3 font-semibold">{h.seasonYear}</td>
                              <td className="py-2 px-3 text-center">P{h.position}</td>
                              <td className="py-2 px-3 text-right font-bold">{h.points}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="py-6 text-center text-sm text-muted-foreground">
              Ficha não disponível para a equipe selecionada.
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
