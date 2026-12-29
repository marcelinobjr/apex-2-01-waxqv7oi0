import { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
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
  ChevronRight,
  History,
  TrendingUp,
  AlertCircle,
  Flag,
} from 'lucide-react'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import { getFeederOverviewData, type FeederOverviewData } from '@/services/feederPageService'
import { BaseNavTabs } from '@/components/career/BaseNavTabs'
import { sincronizarCategoriasDeBase } from '@/services/feederSyncService'
import pb from '@/lib/pocketbase/client'

export default function FeederOverviewPage() {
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
          // FEEDER-SYNC-02 (12/11/2026): ao abrir a tela, alinha F2/F3 com a F1 que já andou.
          // Sanea o grid (tira titular de F1 / aposentado), completa até o tamanho regulamentar
          // gerando rookies pelo próprio jogo e recupera as rodadas em atraso. É idempotente:
          // sem pendência, não faz nada. Puro motor do jogo — nenhuma regra reimplementada aqui.
          try {
            // A temporada corrente é a do ano da carreira.
            const anoCorrente = car.current_year || 2026
            const season = await pb
              .collection('seasons')
              .getFirstListItem(`career_id = "${car.id}" && year = ${anoCorrente}`)
            const f1Round = (season?.current_round as number) || 1
            const sinc = await sincronizarCategoriasDeBase(car, anoCorrente, f1Round)
            if (sinc && !sinc.ok) {
              console.warn('[FEEDER-SYNC-02]', sinc.mensagem)
            }
          } catch (syncErr) {
            console.warn('[FEEDER-SYNC-02] sincronização indisponível:', syncErr)
          }
          if (!active) return
          const st = await careerService.getCareerState(car.id)
          if (!active) return
          setCareerState(st)
        }
      } catch (err: any) {
        console.error('Erro ao carregar dados na FeederOverviewPage:', err)
        if (active) setErrorMsg(err?.message || 'Falha ao consultar estado da carreira.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [])

  const selectedSeasonFromQuery = searchParams.get('temporada')
    ? Number(searchParams.get('temporada'))
    : null

  const feederState = (careerState?.contracts_ledger as any)?.feederState
  // CHALLENGER-MERGE-01 (28/12/2026) — A ACADEMY SAIU DAQUI.
  //
  // O dono: "pode remover a f1 academy da categoria de base e renomeá-la para
  // challenger e deixar na página challenger". A categoria continua existindo nos
  // dados (`academyState`), mas agora é a APEX Challenger e vive em /challenger.
  // Passar `null` aqui remove o card e as etapas dela desta visão sem tocar no
  // campeonato — nada é apagado, só deixa de ser listado no lugar errado.
  const overview: FeederOverviewData = getFeederOverviewData(feederState, null)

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
        Carregando dados das Categorias de Base...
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
          Selecione ou crie uma carreira para acompanhar as Categorias de Base.
        </p>
      </div>
    )
  }

  const effectiveYear = overview.selectedSeason ?? currentCareer.current_year ?? 2026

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
              Programa Formativo FIA
            </Badge>
            <span className="text-xs text-muted-foreground">Pirâmide: F3 → F2 → F1</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight mt-1">
            Categorias de Base
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground">
            Acompanhe o desenvolvimento, progresso e resultados das séries de acesso.
          </p>
        </div>

        {/* Seletor de Temporada */}
        {(overview.availableSeasons?.length ?? 0) > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground uppercase">
              Temporada:
            </span>
            <Select value={String(effectiveYear)} onValueChange={handleSelectSeason}>
              <SelectTrigger className="w-[140px] h-9 text-sm">
                <SelectValue placeholder="Temporada" />
              </SelectTrigger>
              <SelectContent>
                {overview.availableSeasons?.map((year) => (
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
      <BaseNavTabs activeTab="overview" />

      {/* Estado sem dados ainda (carreira nova) */}
      {!overview.hasData ? (
        <Card className="border-dashed bg-card/40">
          <CardContent className="py-12 text-center space-y-3">
            <History className="w-12 h-12 text-muted-foreground mx-auto opacity-60" />
            <h3 className="text-lg font-bold">Temporada de estreia sem resultados registrados</h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto">
              As categorias de base avançam progressivamente junto aos Grandes Prêmios da F1.
              Conforme os fins de semana forem concluídos, as etapas de F2, F3 e Academy serão
              atualizadas aqui automaticamente.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Cards de Progresso das Categorias */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {overview.categories.map((cat) => {
              const pct =
                cat.scheduledRounds > 0
                  ? Math.round((cat.completedRounds / cat.scheduledRounds) * 100)
                  : 0
              return (
                <Card
                  key={cat.tier}
                  className="bg-card/70 border-border/80 flex flex-col justify-between"
                >
                  <CardHeader className="p-4 pb-2">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className="text-xs font-bold">
                        {cat.label}
                      </Badge>
                      {cat.isCompleted ? (
                        <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/40 text-[10px]">
                          Concluído
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {cat.completedRounds}/{cat.scheduledRounds} etapas
                        </span>
                      )}
                    </div>
                    <CardTitle className="text-base font-extrabold mt-1">
                      {cat.tier === 'f2'
                        ? 'Campeonato de Fórmula 2'
                        : cat.tier === 'f3'
                          ? 'Campeonato de Fórmula 3'
                          : 'Série F1 Academy'}
                    </CardTitle>
                  </CardHeader>

                  <CardContent className="p-4 pt-0 space-y-3">
                    {/* Barra de progresso */}
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] text-muted-foreground">
                        <span>Progresso da temporada</span>
                        <span className="font-semibold text-foreground">{pct}%</span>
                      </div>
                      <div className="w-full bg-muted/40 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-rose-500 h-full transition-all duration-300 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Líder de Pilotos / Campeão */}
                    <div className="p-2.5 rounded-lg bg-muted/20 border border-border/50 text-xs space-y-1">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Trophy className="w-3.5 h-3.5 text-amber-400" />
                        <span>{cat.isCompleted ? 'Campeão' : 'Líder de Pilotos'}</span>
                      </div>
                      <div className="font-bold text-sm truncate">
                        {cat.driverLeader?.driverName ?? 'Aguardando 1ª etapa'}
                      </div>
                      {cat.driverLeader && (
                        <div className="text-[11px] text-muted-foreground">
                          {cat.driverLeader.points} pts
                          {cat.driverLeader.wins ? ` • ${cat.driverLeader.wins} vitórias` : ''}
                        </div>
                      )}
                    </div>

                    {/* Equipe Líder (se aplicável) */}
                    {cat.teamLeader && (
                      <div className="p-2.5 rounded-lg bg-muted/20 border border-border/50 text-xs space-y-1">
                        <div className="flex items-center gap-1.5 text-muted-foreground">
                          <Users className="w-3.5 h-3.5 text-cyan-400" />
                          <span>{cat.isCompleted ? 'Equipe Campeã' : 'Equipe Líder'}</span>
                        </div>
                        <div className="font-bold text-sm truncate">{cat.teamLeader.teamName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {cat.teamLeader.points} pts
                        </div>
                      </div>
                    )}

                    {/* Link para Subpágina */}
                    <div className="pt-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        asChild
                        className="w-full justify-between text-xs hover:bg-card/80"
                      >
                        <Link to={cat.link}>
                          <span>Acessar {cat.label}</span>
                          <ChevronRight className="w-4 h-4 ml-1" />
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Últimos Resultados Registrados */}
          <Card className="bg-card/70 border-border/80">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 text-emerald-400" />
                <CardTitle className="text-base font-bold">
                  Últimos Resultados Oficiais Registrados
                </CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {overview.recentResults.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Nenhum resultado oficial registrado ainda nesta temporada.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {overview.recentResults.map((r, i) => (
                    <div
                      key={`${r.tier}-${r.roundNumber}-${i}`}
                      className="p-3 rounded-lg bg-muted/20 border border-border/50 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {r.tierLabel}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">
                          Etapa {r.roundNumber} (GP F1 #{r.f1RoundNumber})
                        </span>
                      </div>
                      <div className="font-bold text-sm text-foreground pt-1">
                        Vencedor: {r.winnerDriverName ?? 'Piloto Desconhecido'}
                      </div>
                      {r.winnerTeamName && (
                        <div className="text-[11px] text-muted-foreground">
                          Equipe: {r.winnerTeamName}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Próximas Etapas Programadas */}
          <Card className="bg-card/70 border-border/80">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-cyan-400" />
                <CardTitle className="text-base font-bold">Próximas Etapas Programadas</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {overview.nextEvents.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Todas as etapas da temporada atual já foram concluídas.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {overview.nextEvents.map((evt, i) => (
                    <div
                      key={`${evt.tier}-${evt.roundNumber}-${i}`}
                      className="p-3 rounded-lg bg-muted/20 border border-border/50 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <Badge variant="outline" className="text-[10px] font-bold">
                          {evt.tierLabel}
                        </Badge>
                        <span className="text-[11px] text-rose-400 font-semibold">
                          GP F1 #{evt.f1RoundNumber}
                        </span>
                      </div>
                      <div className="font-bold text-sm text-foreground pt-1">
                        Etapa #{evt.roundNumber}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Programada para a rodada {evt.f1RoundNumber} do calendário da F1.
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
