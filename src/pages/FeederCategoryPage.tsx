import { useState, useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
  Calendar,
  History,
  AlertCircle,
  Flag,
  Award,
} from 'lucide-react'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import {
  getFeederPageData,
  type FeederCategoryPageData,
  type FeederTier,
} from '@/services/feederPageService'
import { BaseNavTabs } from '@/components/career/BaseNavTabs'

interface FeederCategoryPageProps {
  tier: FeederTier
}

export default function FeederCategoryPage({ tier }: FeederCategoryPageProps) {
  const [currentCareer, setCurrentCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()

  useEffect(() => {
    let active = true
    async function load() {
      try {
        setLoading(true)
        setErrorMsg(null)
        const car = await careerService.getActiveCareer()
        if (!active) return
        setCurrentCareer(car)
        if (car) {
          const st = await careerService.getCareerState(car.id)
          if (!active) return
          setCareerState(st)
        }
      } catch (err: any) {
        console.error(`Erro ao carregar dados da categoria ${tier}:`, err)
        if (active) setErrorMsg(err?.message || 'Falha ao consultar estado da carreira.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [tier])

  const selectedSeasonFromQuery = searchParams.get('temporada')
    ? Number(searchParams.get('temporada'))
    : null

  const feederState = (careerState?.contracts_ledger as any)?.feederState

  const pageData: FeederCategoryPageData = getFeederPageData(
    feederState,
    tier,
    selectedSeasonFromQuery ? { seasonYear: selectedSeasonFromQuery } : undefined,
  )

  const handleSelectSeason = (seasonStr: string) => {
    const year = Number(seasonStr)
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('temporada', String(year))
      return next
    })
  }

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8 text-center text-muted-foreground">
        Carregando categoria {tier.toUpperCase()}...
      </div>
    )
  }

  if (errorMsg) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-3" />
        <h2 className="text-xl font-bold mb-2">Falha na consulta</h2>
        <p className="text-sm text-muted-foreground mb-4">{errorMsg}</p>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Tentar novamente
        </Button>
      </div>
    )
  }

  if (!currentCareer) {
    return (
      <div className="container mx-auto px-4 py-12 text-center">
        <ShieldAlert className="w-12 h-12 text-amber-500 mx-auto mb-3" />
        <h2 className="text-xl font-bold mb-2">Nenhuma carreira ativa selecionada</h2>
        <p className="text-sm text-muted-foreground">
          Selecione ou crie uma carreira para acompanhar a {pageData.label}.
        </p>
      </div>
    )
  }

  const effectiveYear = pageData.selectedSeason ?? currentCareer.current_year ?? 2026
  const isF2 = tier === 'F2'
  const tierTitle = isF2 ? 'Campeonato de Fórmula 2' : 'Campeonato de Fórmula 3'

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl space-y-6">
      {/* Cabeçalho */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border/60 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="text-xs uppercase tracking-wider text-rose-400 border-rose-500/30"
            >
              Categoria de Acesso FIA
            </Badge>
            <span className="text-xs text-muted-foreground">
              {isF2 ? 'Degrau direto pré-F1' : 'Fundação dos monopostos internacionais'}
            </span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-1">{tierTitle}</h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            {isF2
              ? `Calendário de ${pageData.scheduledRounds} etapas com grid monomarca e promoção de talentos para a F1.`
              : `Calendário de ${pageData.scheduledRounds} etapas formativas com promoção direta dos melhores para a F2.`}
          </p>
        </div>

        {/* Seletor de Temporada */}
        {pageData.availableSeasons.length > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase">
              Temporada:
            </span>
            <Select value={String(effectiveYear)} onValueChange={handleSelectSeason}>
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

      {/* Navegação por Abas */}
      <BaseNavTabs activeTab={tier.toLowerCase() as 'f2' | 'f3' | 'academy'} />

      {/* Card de Destaque / Campeão */}
      {pageData.driverChampion && (
        <Card className="bg-gradient-to-r from-amber-500/10 via-card to-card border-amber-500/30">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-400">
                <Trophy className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-semibold text-amber-400 uppercase tracking-wider">
                  Campeão Oficial ({pageData.seasonYear})
                </div>
                <div className="text-lg font-extrabold text-foreground">
                  {pageData.driverChampion.driverName}
                </div>
              </div>
            </div>
            <Badge variant="outline" className="border-amber-500/40 text-amber-300 font-bold">
              {pageData.driverChampion.points} PONTOS
            </Badge>
          </CardContent>
        </Card>
      )}

      {/* Estado sem dados ainda */}
      {!pageData.hasData ? (
        <Card className="border-dashed bg-card/40">
          <CardContent className="py-12 text-center space-y-3">
            <History className="w-12 h-12 text-muted-foreground mx-auto opacity-60" />
            <h3 className="text-lg font-bold">Nenhum resultado registrado ainda nesta categoria</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              As etapas da {pageData.label} são simuladas em conjunto com os finais de semana da F1
              conforme o cronograma oficial. Conclua os fins de semana com rodadas marcadas para
              visualizar resultados e pontuação.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Coluna da esquerda (2 cols no desktop): Campeonato de Pilotos */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="bg-card/70 border-border/80">
              <CardHeader className="p-4 pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <CardTitle className="text-base font-bold">
                      Classificação do Campeonato de Pilotos ({pageData.seasonYear})
                    </CardTitle>
                  </div>
                  <Badge variant="secondary" className="text-xs font-normal">
                    {pageData.standings.length} pilotos
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                {pageData.standings.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-6 text-center">
                    Grid ainda não pontuou nesta temporada.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-[11px] text-muted-foreground border-b border-border/60">
                        <tr>
                          <th className="py-2 px-2 w-10 text-center">Pos</th>
                          <th className="py-2 px-3">Piloto</th>
                          <th className="py-2 px-2 text-center w-12">Vit</th>
                          <th className="py-2 px-2 text-center w-12">Pod</th>
                          <th className="py-2 px-3 text-right w-16">Pts</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/40 font-mono">
                        {pageData.standings.map((st, idx) => (
                          <tr
                            key={st.driverId}
                            className={`hover:bg-muted/20 ${
                              idx < 3 ? 'font-semibold text-foreground' : 'text-muted-foreground'
                            }`}
                          >
                            <td className="py-2 px-2 text-center font-bold">
                              {idx === 0 ? (
                                <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 text-[11px]">
                                  1
                                </span>
                              ) : (
                                st.position
                              )}
                            </td>
                            <td className="py-2 px-3 font-sans text-foreground">
                              <div className="flex items-center gap-1.5">
                                <span>{st.driverName}</span>
                                {st.promotedTo && (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] px-1 py-0 h-3.5 border-emerald-500/40 text-emerald-300"
                                  >
                                    ↑ {st.promotedTo.toUpperCase()}
                                  </Badge>
                                )}
                              </div>
                            </td>
                            <td className="py-2 px-2 text-center">{st.wins}</td>
                            <td className="py-2 px-2 text-center">{st.podiums}</td>
                            <td className="py-2 px-3 text-right font-bold text-foreground">
                              {st.points}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Classificações Detalhadas por Etapa Concluída */}
            {pageData.roundClassifications.length > 0 && (
              <Card className="bg-card/70 border-border/80">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2">
                    <Flag className="w-4 h-4 text-emerald-400" />
                    <CardTitle className="text-base font-bold">
                      Resultados Detalhados por Etapa
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0 space-y-4">
                  {pageData.roundClassifications.map((rc) => (
                    <div
                      key={rc.roundNumber}
                      className="p-3 rounded-lg bg-muted/20 border border-border/50 text-xs space-y-2"
                    >
                      <div className="flex items-center justify-between border-b border-border/40 pb-1.5">
                        <span className="font-bold text-foreground">
                          Etapa #{rc.roundNumber} (GP F1 #{rc.f1RoundNumber})
                        </span>
                        <Badge variant="outline" className="text-[10px]">
                          {rc.entries.length} concorrentes
                        </Badge>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5 text-[11px]">
                        {rc.entries.slice(0, 6).map((entry) => (
                          <div
                            key={entry.driverId}
                            className="flex items-center justify-between px-2 py-1 rounded bg-card/60"
                          >
                            <span className="truncate">
                              <span className="font-bold text-muted-foreground mr-1.5">
                                #{entry.position}
                              </span>
                              {entry.driverName}
                            </span>
                            {entry.points > 0 && (
                              <span className="font-bold text-amber-400 ml-1">+{entry.points}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>

          {/* Coluna da direita: Calendário da Temporada e Histórico */}
          <div className="space-y-6">
            {/* Calendário da Categoria */}
            <Card className="bg-card/70 border-border/80">
              <CardHeader className="p-4 pb-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-cyan-400" />
                    <CardTitle className="text-base font-bold">
                      Calendário ({pageData.scheduledRounds} etapas)
                    </CardTitle>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {pageData.completedRounds}/{pageData.scheduledRounds}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="space-y-2">
                  {pageData.calendar.map((cal) => (
                    <div
                      key={cal.roundNumber}
                      className={`p-2.5 rounded-lg border text-xs flex items-center justify-between ${
                        cal.completed
                          ? 'bg-muted/20 border-border/50'
                          : 'bg-card/40 border-dashed border-border/40 opacity-70'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="font-bold text-foreground">
                          Etapa {cal.roundNumber}{' '}
                          <span className="text-[10px] text-muted-foreground font-normal">
                            (GP F1 #{cal.f1RoundNumber})
                          </span>
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {cal.completed
                            ? cal.winnerDriverName
                              ? `Vencedor: ${cal.winnerDriverName}`
                              : 'Etapa concluída'
                            : 'Aguardando rodada'}
                        </div>
                      </div>
                      <Badge
                        variant={cal.completed ? 'default' : 'outline'}
                        className={`text-[10px] ${
                          cal.completed
                            ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                            : ''
                        }`}
                      >
                        {cal.completed ? 'Oficializada' : 'Prevista'}
                      </Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            {/* Histórico de Temporadas Concluídas */}
            {pageData.historySeasons.length > 0 && (
              <Card className="bg-card/70 border-border/80">
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-rose-400" />
                    <CardTitle className="text-base font-bold">
                      Histórico de Campeões Anteriores
                    </CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="p-4 pt-0 space-y-2">
                  {pageData.historySeasons.map((hs) => (
                    <div
                      key={hs.seasonYear}
                      className="p-2.5 rounded-lg bg-muted/20 border border-border/50 text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-bold text-foreground">{hs.seasonYear}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {hs.driverChampion
                            ? `Campeão: ${hs.driverChampion.driverName}`
                            : 'Sem campeão registrado'}
                        </div>
                      </div>
                      {hs.driverChampion && (
                        <Badge
                          variant="outline"
                          className="text-[10px] text-amber-300 border-amber-500/30"
                        >
                          {hs.driverChampion.points} pts
                        </Badge>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
