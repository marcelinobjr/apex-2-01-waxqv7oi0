/**
 * ChallengerPage — Área da APEX Challenger (ENTREGA-04)
 *
 * Seis seções, na linguagem visual da F1:
 *   1. Visão geral
 *   2. Equipes e pilotos
 *   3. Calendário
 *   4. Resultados
 *   5. Mundial de Pilotos
 *   6. Mundial de Construtores
 *
 * IDENTIDADE: padrão APEX com o X DOURADO no lugar do vermelho. A cor vive em
 * `CHALLENGER_GOLD`, uma constante só, para não haver dois dourados diferentes
 * na mesma tela.
 *
 * Nada é inventado: tudo sai de `contracts_ledger.challengerState`, que a
 * criação da carreira grava. Carreira sem Challenger mostra a explicação em vez
 * de uma tabela vazia.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import {
  AlertTriangle,
  CalendarDays,
  Crown,
  Flag,
  Loader2,
  Play,
  Table2,
  Trophy,
  Users,
} from 'lucide-react'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import {
  readChallengerState,
  computeChallengerStandings,
  simulatePendingRounds,
  saveChallengerState,
  engineName,
  challengerScoringPolicy,
  type ChallengerState,
} from '@/services/challengerService'
import { drivers, teams as catalogTeams } from '@/data/game'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

/** O X dourado da Challenger — substitui o vermelho da identidade F1. */
const CHALLENGER_GOLD = '#D4AF37'

type Aba = 'visao' | 'equipes' | 'calendario' | 'resultados' | 'pilotos' | 'construtores'

const ABAS: Array<{ id: Aba; label: string; icon: typeof Trophy }> = [
  { id: 'visao', label: 'Visão geral', icon: Trophy },
  { id: 'equipes', label: 'Equipes e pilotos', icon: Users },
  { id: 'calendario', label: 'Calendário', icon: CalendarDays },
  { id: 'resultados', label: 'Resultados', icon: Table2 },
  { id: 'pilotos', label: 'Mundial de Pilotos', icon: Crown },
  { id: 'construtores', label: 'Mundial de Construtores', icon: Flag },
]

function nomePiloto(id: string): string {
  return drivers.find((d) => d.id === id)?.nome || id
}

export default function ChallengerPage() {
  const { careerId } = useParams<{ careerId: string }>()
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [challenger, setChallenger] = useState<ChallengerState | null>(null)
  const [loading, setLoading] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aba, setAba] = useState<Aba>('visao')
  const [simulando, setSimulando] = useState(false)
  /**
   * Id resolvido quando a rota /challenger (do menu) não traz a carreira.
   * Sem isso, simular/salvar não saberia em qual carreira gravar.
   */
  const [careerIdResolvido, setCareerIdResolvido] = useState<string | null>(null)
  const idEfetivo = careerId || careerIdResolvido

  const carregar = useCallback(async () => {
    try {
      // A rota com :careerId vem do briefing/central; a rota /challenger (menu)
      // não tem id e resolve pela carreira ATIVA do usuário. Sem carreira ativa,
      // a tela explica em vez de estourar.
      let id = careerId
      if (!id) {
        const ativa = await careerService.getActiveCareer()
        id = ativa?.id
        if (!id) {
          setErro('Nenhuma carreira ativa. Abra uma carreira para ver a Challenger.')
          return
        }
      }
      const c = await careerService.getCareerById(id)
      const s = await careerService.getCareerState(id)
      setCareer(c)
      setState(s)
      setChallenger(readChallengerState(s))
      if (!careerId) setCareerIdResolvido(id)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha ao carregar a Challenger.')
    } finally {
      setLoading(false)
    }
  }, [careerId])

  useEffect(() => {
    void carregar()
  }, [carregar])

  /**
   * Etapa mais avançada concluída na F1 — a Challenger nunca corre antes dela.
   *
   * MEDIDO (01/12): `current_round` NÃO existe em `career_state`. Ele mora em
   * `seasons.current_round` (a HOMOLOG-01 estava em 4). Ler do lugar errado
   * devolvia 0 sempre, e a Challenger nunca simularia nada — falha silenciosa
   * que só aparece quando o jogador clica e não acontece nada.
   */
  const [f1RoundFinished, setF1RoundFinished] = useState(0)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const id = careerId || careerIdResolvido
      if (!id) return
      try {
        const { default: pb } = await import('@/lib/pocketbase/client')
        const temporada = await pb
          .collection('seasons')
          .getFirstListItem(`career_id = "${id}" && status = "IN_PROGRESS"`)
          .catch(() => null)
        if (!vivo) return
        const atual = Number((temporada as { current_round?: number } | null)?.current_round) || 0
        // A etapa em disputa ainda não tem resultado: a última CONCLUÍDA é a
        // anterior. Se a temporada está na etapa 4, a F1 concluiu 3.
        setF1RoundFinished(Math.max(0, atual - 1))
      } catch {
        if (vivo) setF1RoundFinished(0)
      }
    })()
    return () => {
      vivo = false
    }
  }, [careerId, careerIdResolvido])

  const handleSimular = async () => {
    if (!career || !challenger || !idEfetivo) return
    setSimulando(true)
    try {
      const { challenger: novo, simuladas } = simulatePendingRounds({
        career,
        challenger,
        f1RoundFinished,
        seasonYear: career.current_year || career.initial_year,
      })
      if (simuladas === 0) {
        toast.info('Nenhuma prova pendente: todas as etapas já disputadas na F1 têm resultado.')
      } else {
        await saveChallengerState({ careerId: idEfetivo, challenger: novo })
        setChallenger(novo)
        toast.success(`${simuladas} prova(s) da Challenger simulada(s).`)
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Falha ao simular a Challenger.')
    } finally {
      setSimulando(false)
    }
  }

  const tabelas = useMemo(
    () => (challenger ? computeChallengerStandings(challenger) : { drivers: [], constructors: [] }),
    [challenger],
  )

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] gap-2 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" /> Carregando a Challenger...
      </div>
    )
  }

  if (erro) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
        <p>{erro}</p>
      </div>
    )
  }

  if (!challenger) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-3">
        <Crown className="w-8 h-8 mx-auto" style={{ color: CHALLENGER_GOLD }} />
        <h1 className="text-xl font-heading font-bold">Esta carreira não tem Challenger</h1>
        <p className="text-sm text-muted-foreground">
          A APEX Challenger é criada junto com a Carreira Rápida. Na Carreira Personalizada ela é
          opcional — basta incluir ao menos uma equipe no passo de campeonatos.
        </p>
      </div>
    )
  }

  const provasDisputadas = challenger.results.length
  const totalProvas = challenger.f1Rounds.length
  const liderPilotos = tabelas.drivers[0]
  const liderConstrutores = tabelas.constructors[0]
  const policy = challengerScoringPolicy()

  return (
    <div className="max-w-6xl mx-auto px-4 py-6 min-w-0">
      {/* Cabeçalho — o X dourado marca a categoria */}
      <div className="flex items-start justify-between flex-wrap gap-3 mb-5">
        <div>
          <div className="flex items-center gap-2">
            <span
              className="text-2xl font-heading font-black leading-none"
              style={{ color: CHALLENGER_GOLD }}
              aria-hidden
            >
              ✕
            </span>
            <h1 className="text-2xl font-heading font-bold tracking-tight">
              APEX <span style={{ color: CHALLENGER_GOLD }}>Challenger</span>
            </h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Campeonato independente · {challenger.teams.length} equipes · {totalProvas} provas ·{' '}
            {provasDisputadas} disputada(s)
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={handleSimular}
          disabled={simulando}
          className="gap-2"
        >
          {simulando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          Simular etapas pendentes
        </Button>
      </div>

      {/* Abas */}
      <div className="flex gap-1 overflow-x-auto border-b border-border/40 mb-4">
        {ABAS.map((a) => {
          const Icon = a.icon
          const ativa = aba === a.id
          return (
            <button
              key={a.id}
              onClick={() => setAba(a.id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs whitespace-nowrap border-b-2 transition-colors ${
                ativa
                  ? 'border-current font-semibold'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
              style={ativa ? { color: CHALLENGER_GOLD } : undefined}
            >
              <Icon className="w-3.5 h-3.5" />
              {a.label}
            </button>
          )
        })}
      </div>

      {/* 1. VISÃO GERAL */}
      {aba === 'visao' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-border/40 p-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Líder — Pilotos
              </div>
              <div className="font-semibold text-sm mt-1">
                {liderPilotos ? liderPilotos.name : 'Sem provas disputadas'}
              </div>
              {liderPilotos && (
                <div className="font-mono text-xs mt-1">{liderPilotos.points} pts</div>
              )}
            </div>
            <div className="rounded-xl border border-border/40 p-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Líder — Construtores
              </div>
              <div className="font-semibold text-sm mt-1">
                {liderConstrutores ? liderConstrutores.name : 'Sem provas disputadas'}
              </div>
              {liderConstrutores && (
                <div className="font-mono text-xs mt-1">{liderConstrutores.points} pts</div>
              )}
            </div>
            <div className="rounded-xl border border-border/40 p-4">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Próxima prova
              </div>
              <div className="font-semibold text-sm mt-1">
                {provasDisputadas < totalProvas
                  ? `Prova ${provasDisputadas + 1} — na etapa ${challenger.f1Rounds[provasDisputadas]} da F1`
                  : 'Temporada completa'}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-border/40 p-4">
            <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
              Regulamento
            </div>
            <ul className="text-sm space-y-1 text-muted-foreground">
              <li>
                Pontuação:{' '}
                <span className="font-mono text-foreground">
                  {challenger.scoring.gpPoints.join('-')}
                </span>
              </li>
              <li>Sem Corrida Sprint, sem bônus de pole e sem bônus de volta rápida.</li>
              <li>
                Provas nas etapas <strong className="text-foreground">pares</strong> do calendário
                da F1 — mesmo circuito, resultado independente.
              </li>
            </ul>
          </div>
        </div>
      )}

      {/* 2. EQUIPES E PILOTOS */}
      {aba === 'equipes' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {challenger.teams.map((t) => {
            const cat = catalogTeams.find((x) => x.id === t.teamId)
            return (
              <div key={t.teamId} className="rounded-xl border border-border/40 p-3">
                <div className="flex items-center gap-2 mb-2">
                  <span
                    className="w-1.5 h-6 rounded"
                    style={{ background: cat?.corPrimaria || CHALLENGER_GOLD }}
                  />
                  <div className="font-semibold text-sm">{t.teamName}</div>
                  <Badge variant="outline" className="text-[9px] ml-auto">
                    {engineName(t.engineId)}
                  </Badge>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <div className="text-muted-foreground text-[9px] uppercase">Carro 1</div>
                    <div className="truncate">{nomePiloto(t.driver1Id)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[9px] uppercase">Carro 2</div>
                    <div className="truncate">{nomePiloto(t.driver2Id)}</div>
                  </div>
                  <div>
                    <div className="text-muted-foreground text-[9px] uppercase">Reserva</div>
                    <div className="truncate">{nomePiloto(t.reserveDriverId)}</div>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* 3. CALENDÁRIO */}
      {aba === 'calendario' && (
        <div className="rounded-xl border border-border/40 divide-y divide-border/20">
          {challenger.results.length === 0 && (
            <div className="p-4 text-xs text-muted-foreground">
              Nenhuma prova disputada. O calendário mostra a etapa da F1 que hospeda cada prova.
            </div>
          )}
          {challenger.f1Rounds.map((f1Round, idx) => {
            const res = challenger.results.find((r) => r.round === idx + 1)
            return (
              <div key={f1Round} className="p-3 flex items-center gap-3 text-xs">
                <span className="font-mono w-8 text-muted-foreground">P{idx + 1}</span>
                <span className="flex-1 truncate">
                  {res ? res.circuitName : `Etapa ${f1Round} da F1`}
                </span>
                <Badge variant="outline" className="text-[9px] font-mono">
                  F1 R{f1Round}
                </Badge>
                {res ? (
                  <Badge
                    className="text-[9px]"
                    style={{ background: CHALLENGER_GOLD, color: '#000' }}
                  >
                    Disputada
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-[9px]">
                    Pendente
                  </Badge>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* 4. RESULTADOS */}
      {aba === 'resultados' && (
        <div className="space-y-4">
          {challenger.results.length === 0 && (
            <div className="rounded-xl border border-border/40 p-6 text-center text-xs text-muted-foreground">
              Sem resultados. Use "Simular etapas pendentes".
            </div>
          )}
          {challenger.results.map((res) => (
            <div key={res.round} className="rounded-xl border border-border/40 overflow-hidden">
              <div className="px-3 py-2 bg-muted/30 flex items-center gap-2 text-xs">
                <span className="font-semibold">
                  Prova {res.round} — {res.circuitName}
                </span>
                <Badge variant="outline" className="text-[9px] font-mono ml-auto">
                  F1 R{res.f1Round}
                </Badge>
              </div>
              <div className="divide-y divide-border/20">
                {res.results.slice(0, 10).map((r) => (
                  <div key={r.driverId} className="px-3 py-1.5 flex items-center gap-2 text-xs">
                    <span className="font-mono w-5 text-muted-foreground">{r.position}</span>
                    <span className="flex-1 truncate">{r.driverName}</span>
                    <span className="text-muted-foreground truncate max-w-[110px]">
                      {r.teamName}
                    </span>
                    <span className="font-mono w-8 text-right">
                      {r.points > 0 ? r.points : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 5 e 6. MUNDIAIS */}
      {(aba === 'pilotos' || aba === 'construtores') && (
        <div className="rounded-xl border border-border/40 overflow-hidden">
          <div className="px-3 py-2 bg-muted/30 grid grid-cols-[32px_1fr_56px_40px_40px] gap-2 text-[10px] uppercase tracking-wider text-muted-foreground">
            <span>#</span>
            <span>{aba === 'pilotos' ? 'Piloto' : 'Equipe'}</span>
            <span className="text-right">Pts</span>
            <span className="text-right">Vit</span>
            <span className="text-right">Pód</span>
          </div>
          <div className="divide-y divide-border/20">
            {(aba === 'pilotos' ? tabelas.drivers : tabelas.constructors).length === 0 && (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Sem provas disputadas.
              </div>
            )}
            {(aba === 'pilotos' ? tabelas.drivers : tabelas.constructors).map((e, i) => (
              <div
                key={e.id}
                className="px-3 py-1.5 grid grid-cols-[32px_1fr_56px_40px_40px] gap-2 text-xs items-center"
              >
                <span className="font-mono text-muted-foreground">{i + 1}</span>
                <span className="truncate">{e.name}</span>
                <span className="text-right font-mono font-semibold">{e.points}</span>
                <span className="text-right font-mono text-muted-foreground">{e.wins}</span>
                <span className="text-right font-mono text-muted-foreground">{e.podiums}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="text-[10px] text-muted-foreground mt-4">
        Motores e contratos usam os parâmetros econômicos provisórios desta carreira. Pontuação:{' '}
        {policy.gpPoints.join('-')}.
      </p>
    </div>
  )
}
