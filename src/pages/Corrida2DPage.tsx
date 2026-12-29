import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Gauge, Pause, Play, RotateCcw, Trophy, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CircuitLiveMap } from '@/components/CircuitLiveMap'
import { circuits, type Circuit } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { buildRaceReplay } from '@/services/raceReplay'
import { careerService, type CareerRecord } from '@/services/career'
import type { ReplayCarFrame, ReplayCompound } from '@/services/raceReplay'
import type { RaceDriverResult } from '@/services/raceEngine'

/**
 * CORRIDA-2D-02 (29/12/2026) — A PÁGINA DE CORRIDA VISTA DE CIMA.
 *
 * PEDIDO DO DONO: "crie a página de corrida 2d com modelos do novo carro de f1
 * vistos de cima".
 *
 * O QUE ELA É: a corrida inteira, renderizada pelo mapa 2D do jogo
 * (`CircuitLiveMap`), com os monopostos do ACERVO dele (`vista_superior/`, 33
 * artes em vista superior servidas num sprite único de 672 KB). Carro visto de
 * cima, virado no sentido da pista, com o número e o composto de pneu.
 *
 * O QUE ELA NÃO É: um motor novo. O resultado vem de `simulateQualifying` +
 * `simulateRace` do motor REAL — as mesmas funções do fim de semana — e o mapa
 * apenas desenha o replay que o motor produziu. Não há física paralela: é
 * por isso que a 2D nunca diverge do resultado oficial, ao contrário da 3D, que
 * tem motor próprio em `src/lib/race3d/`.
 *
 * É SÓ LEITURA: `simulateRace` é função pura em memória. Nada é gravado, nada
 * é homologado. Serve para ver a corrida; oficializar continua sendo no fim de
 * semana.
 */

interface Volta2D {
  lap: number
  duracaoS: number
  frame: ReplayCarFrame[]
  carros: Array<{
    car: ReplayCarFrame
    drv: { id: string; nome: string; sigla: string; codigoPais?: string }
    res: RaceDriverResult
  }>
}

export default function Corrida2DPage() {
  const navigate = useNavigate()
  const [circuito, setCircuito] = useState<Circuit | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [voltas, setVoltas] = useState<Volta2D[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [indice, setIndice] = useState(0)
  const [tocando, setTocando] = useState(false)
  const [velocidade, setVelocidade] = useState(1)
  const [idCircuito, setIdCircuito] = useState<string>('')

  // ---------------------------------------------------------------- carregar
  useEffect(() => {
    let ativo = true
    const montar = async () => {
      try {
        setCarregando(true)
        setErro(null)
        const car = await careerService.getActiveCareer()
        if (!car) {
          throw new Error(
            'Não há carreira ativa nesta conta. A corrida 2D usa os pilotos e equipes da carreira.',
          )
        }
        const circ = circuits.find((c) => String(c.id) === String(idCircuito)) || circuits[20]
        if (!ativo) return
        setCareer(car)
        setCircuito(circ)
        setIdCircuito(String(circ.id))

        // Motor REAL: as mesmas funções que o fim de semana executa.
        const competidores = buildCompetitorsList(car, [], null)
        if (competidores.length < 2) throw new Error('A carreira não devolveu competidores.')
        const seed = `${car.master_seed || 'APEX'}_2D_${circ.id}_${car.current_year || 2026}`
        const quali = simulateQualifying(competidores, circ, seed)
        const corrida = simulateRace(competidores, quali.startingGrid, circ, seed)

        const replay = buildRaceReplay(
          {
            circuit: circ,
            round: Number(circ.id) || 1,
            totalLaps: circ.voltas || 50,
            qualifying: quali,
            race: corrida,
          },
          car,
        )

        const montadas: Volta2D[] = replay.frames.map((frame) => {
          const lider = frame.cars[frame.order[0]]
          const duracao = lider?.lapTimeS || replay.referenceLapTimeS
          const carros = frame.order
            .map((driverId) => {
              const c = frame.cars[driverId]
              if (!c) return null
              const r = corrida.results.find((x) => x.driverId === driverId)
              if (!r) return null
              return {
                car: c,
                drv: {
                  id: driverId,
                  nome: r.driverName,
                  sigla: r.driverShort || driverId.slice(0, 3).toUpperCase(),
                  codigoPais: undefined,
                },
                res: r,
              }
            })
            .filter(Boolean) as Volta2D['carros']
          return {
            lap: frame.lap,
            duracaoS: duracao > 5 ? duracao : replay.referenceLapTimeS,
            frame: frame.order.map((d) => frame.cars[d]).filter(Boolean),
            carros,
          }
        })
        if (!ativo) return
        setVoltas(montadas)
        setIndice(0)
      } catch (e) {
        if (ativo) setErro(e instanceof Error ? e.message : 'Falha ao montar a corrida.')
      } finally {
        if (ativo) setCarregando(false)
      }
    }
    montar()
    return () => {
      ativo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idCircuito])

  // ---------------------------------------------------------------- relógio
  // 1x = 20 s reais por volta (mesma cadência da corrida ao vivo do jogo).
  const timerRef = useRef<number | null>(null)
  useEffect(() => {
    if (!tocando || voltas.length === 0) return
    const atual = voltas[indice]
    const ms = Math.max(120, ((atual?.duracaoS || 90) / 20 / velocidade) * 1000)
    timerRef.current = window.setTimeout(() => {
      setIndice((i) => {
        if (i + 1 >= voltas.length) {
          setTocando(false)
          return i
        }
        return i + 1
      })
    }, ms)
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
    }
  }, [tocando, indice, voltas, velocidade])

  const atual = voltas[indice]
  const totalVoltas = voltas.length
  const ultimo = indice >= totalVoltas - 1

  // Pilotos da equipe do jogador, para destacar no mapa.
  const pilotosDoJogador = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
  }, [career])

  const topping = useMemo(() => {
    if (!atual) return []
    return [...atual.carros].sort((a, b) => a.car.position - b.car.position).slice(0, 10)
  }, [atual])

  const corDaEquipe = (driverId: string): string => {
    const cfg = career?.teams_config_frozen?.find(
      (tc) => tc.driver1Id === driverId || tc.driver2Id === driverId,
    )
    return cfg?.primaryColor || '#8b93a7'
  }

  return (
    <div className="space-y-4 animate-in fade-in pb-10">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4" /> Voltar
            </Button>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Corrida 2D · vista de cima
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-2 mt-1">
            <Trophy className="w-6 h-6 text-primary" />
            {circuito?.nome || 'Circuito'}
          </h1>
          <p className="text-xs font-mono text-muted-foreground">
            {circuito?.pais} · {circuito?.voltas} voltas · carros do acervo APEX vistos de cima
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={idCircuito}
            onChange={(e) => setIdCircuito(e.target.value)}
            className="h-9 rounded-lg border border-border/50 bg-black/40 px-3 text-xs font-mono"
          >
            {circuits.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.nome}
              </option>
            ))}
          </select>
          {[1, 2, 4].map((v) => (
            <Button
              key={v}
              size="sm"
              variant={velocidade === v ? 'default' : 'outline'}
              className="h-9 px-2.5 font-mono text-xs"
              onClick={() => setVelocidade(v)}
            >
              {v}x
            </Button>
          ))}
          <Button
            size="sm"
            className="h-9 gap-1.5 font-bold"
            disabled={carregando || voltas.length === 0}
            onClick={() => setTocando((t) => !t)}
          >
            {tocando ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {tocando ? 'Pausar' : ultimo ? 'Reiniciar' : 'Correr'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            disabled={carregando}
            onClick={() => {
              setTocando(false)
              setIndice(0)
            }}
          >
            <RotateCcw className="w-4 h-4" /> Do início
          </Button>
        </div>
      </div>

      {erro && (
        <div className="rounded-xl border border-red-500/50 bg-red-950/60 p-4 text-xs font-mono text-red-200">
          {erro}
        </div>
      )}

      {carregando && (
        <div className="rounded-xl border border-border/40 bg-card/40 p-10 text-center text-xs font-mono text-muted-foreground">
          Montando a corrida com o motor oficial…
        </div>
      )}

      {!carregando && !erro && atual && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-4 items-start">
          <div className="space-y-3">
            <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden p-2">
              <CircuitLiveMap
                circuitObj={circuito as Circuit}
                liveOrder={atual.carros}
                currentLap={atual.lap}
                totalLaps={circuito?.voltas || atual.lap}
                referenceLapTimeS={circuito?.tempoVoltaRefS || 85}
                isFinished={ultimo && !tocando}
              />
            </div>

            {/* Barra de progresso da corrida */}
            <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur p-3">
              <div className="flex items-center justify-between text-[11px] font-mono mb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" /> Volta
                </span>
                <span className="font-bold">
                  {atual.lap} / {circuito?.voltas || totalVoltas}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, totalVoltas - 1)}
                value={indice}
                onChange={(e) => {
                  setTocando(false)
                  setIndice(Number(e.target.value))
                }}
                className="w-full accent-primary"
                aria-label="Volta da corrida"
              />
            </div>
          </div>

          {/* Classificação ao vivo */}
          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/40 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" /> Classificação
              </span>
              <span className="text-[10px] font-mono text-muted-foreground">volta {atual.lap}</span>
            </div>
            <div className="divide-y divide-border/20">
              {topping.map(({ car, drv }) => {
                const ehJogador = pilotosDoJogador.includes(car.driverId)
                return (
                  <div
                    key={car.driverId}
                    className={`px-3 py-1.5 flex items-center gap-2 text-[11px] font-mono ${
                      ehJogador ? 'bg-primary/10 border-l-2 border-primary' : ''
                    }`}
                  >
                    <span className="w-5 text-center font-black text-muted-foreground">
                      {car.status === 'DNF' ? '—' : car.position}
                    </span>
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ background: corDaEquipe(car.driverId) }}
                    />
                    <span
                      className={`font-bold flex-1 truncate ${ehJogador ? 'text-primary' : ''}`}
                    >
                      {drv.sigla}
                    </span>
                    <span className="text-muted-foreground text-[10px] shrink-0">
                      {car.compound ? String(car.compound).charAt(0) : ''}
                    </span>
                    <span className="text-muted-foreground text-[10px] w-14 text-right shrink-0">
                      {car.status === 'DNF'
                        ? 'DNF'
                        : car.position === 1
                          ? 'líder'
                          : `+${(car.gapToLeaderS || 0).toFixed(1)}s`}
                    </span>
                  </div>
                )
              })}
            </div>
            <div className="px-3 py-2 text-[9.5px] font-mono text-muted-foreground border-t border-border/30 leading-relaxed">
              Motor oficial (<code>simulateRace</code>) · só leitura, nada é gravado. A 3D continua
              em{' '}
              <button className="underline" onClick={() => navigate('/corrida-3d')}>
                Corrida 3D
              </button>
              .
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
