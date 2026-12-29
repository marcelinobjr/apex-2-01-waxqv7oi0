import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Gauge, Pause, Play, RotateCcw, Trophy, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PistaVivaCanvas, type CarroNaPista } from '@/components/PistaVivaCanvas'
import { circuits, type Circuit } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { buildRaceReplay } from '@/services/raceReplay'
import { careerService, type CareerRecord } from '@/services/career'
import type { ReplayCarFrame } from '@/services/raceReplay'
import type { RaceDriverResult } from '@/services/raceEngine'

/**
 * CORRIDA-2D-03 (29/12/2026) — A CORRIDA DE VERDADE, VISTA DE CIMA.
 *
 * O QUE O DONO DISSE, olhando a versão anterior: "a corrida 2d nao ficou nada do
 * que queríamos... acho que temos que construir as pistas de perto, com largura,
 * zebras, arquibancadas, áreas de escape. a visualização deve ser de perto
 * mostrando os meus carros, podendo alternar entre eles."
 *
 * Depois, sobre o zoom: "1, sim, 2 zoom variável, se tornando bolinhas quando
 * muito distante".
 *
 * O QUE ESTAVA ERRADO (e por que a versão anterior não era uma corrida):
 *
 * 1. NÃO HAVIA PISTA. O `CircuitLiveMap` desenhava o traçado como um risco de 4
 *    px num SVG de 1600×900. Sem largura, sem zebra, sem escape, sem escala.
 *    Aqui a pista é construída em METROS (`pistaViva.ts`) e desenhada uma vez
 *    num canvas de detalhe; a câmera é um recorte dele.
 *
 * 2. OS CARROS NÃO ANDAVAM. O cálculo de posição era
 *    `leaderFrac = currentLap - Math.floor(currentLap)` e o componente recebia
 *    uma VOLTA INTEIRA (`currentLap={atual.lap}`), então a subtração dava sempre
 *    0 e todos os carros ficavam no mesmo ponto — a linha de chegada. Aqui existe
 *    um RELÓGIO: `fracaoVolta` vai de 0 a 1 em tempo real dentro da volta, e o
 *    índice da volta só avança quando ela fecha.
 *
 * 3. A POSIÇÃO ERA A DO LÍDER PARA TODOS. Cada carro agora sai do seu próprio
 *    gap ao líder sobre a duração da volta — quem está 8,4 s atrás num circuito
 *    de 72 s aparece 11,7% de volta atrás. É a mesma matemática que a
 *    classificação mostra ao lado.
 *
 * O MOTOR NÃO MUDOU: o resultado vem de `simulateQualifying` + `simulateRace`,
 * as funções do fim de semana. Nada aqui grava, oficializa ou cria recibo — é
 * uma janela para ver a corrida que o motor produziu.
 */

interface Volta2D {
  lap: number
  duracaoS: number
  carros: Array<{
    car: ReplayCarFrame
    drv: { id: string; nome: string; sigla: string; codigoPais?: string }
    res: RaceDriverResult
  }>
}

/** Segundos reais por volta a 1x (a cadência que o dono já conhece do jogo). */
const SEGUNDOS_REAIS_POR_VOLTA = 20

export default function Corrida2DPage() {
  const navigate = useNavigate()
  const [circuito, setCircuito] = useState<Circuit | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [voltas, setVoltas] = useState<Volta2D[]>([])
  const [erro, setErro] = useState<string | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [indice, setIndice] = useState(0)
  const [fracao, setFracao] = useState(0)
  const [tocando, setTocando] = useState(false)
  const [velocidade, setVelocidade] = useState(1)
  const [idCircuito, setIdCircuito] = useState<string>('')
  const [foco, setFoco] = useState<string | null>(null)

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
            carros,
          }
        })
        if (!ativo) return
        setVoltas(montadas)
        setIndice(0)
        setFracao(0)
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

  const atual = voltas[indice]
  const totalVoltas = voltas.length
  const ultimo = indice >= totalVoltas - 1

  // ---------------------------------------------------------------- relógio
  // O RELÓGIO DA VOLTA. Antes disso não existia: o mapa recebia a volta inteira e
  // todos os carros caíam no mesmo ponto. Aqui a fração da volta avança em tempo
  // real e o índice só muda quando ela fecha.
  const rafRef = useRef<number | null>(null)
  const ultimoTsRef = useRef<number>(0)
  useEffect(() => {
    if (!tocando || voltas.length === 0) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
      return
    }
    const durVoltaS = Math.max(30, atual?.duracaoS || 90)

    const passo = (ts: number) => {
      if (!ultimoTsRef.current) ultimoTsRef.current = ts
      const dtS = Math.min(0.25, (ts - ultimoTsRef.current) / 1000)
      ultimoTsRef.current = ts
      // fração da volta por segundo real: a volta inteira dura
      // SEGUNDOS_REAIS_POR_VOLTA em tempo real a 1x, independente do tempo
      // simulado dela (senão Mônaco levaria mais tempo na tela que Spa).
      const avanco = (dtS / SEGUNDOS_REAIS_POR_VOLTA) * velocidade
      setFracao((f) => {
        const nf = f + avanco
        if (nf >= 1) {
          setIndice((i) => {
            if (i + 1 >= voltas.length) {
              setTocando(false)
              return i
            }
            return i + 1
          })
          return nf % 1
        }
        return nf
      })
      rafRef.current = requestAnimationFrame(passo)
    }
    ultimoTsRef.current = 0
    rafRef.current = requestAnimationFrame(passo)
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [tocando, atual?.duracaoS, velocidade, voltas.length])

  // ---------------------------------------------------------- carros na pista
  const pilotosDoJogador = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
  }, [career])

  const corDaEquipe = useCallback(
    (driverId: string): string => {
      const cfg = career?.teams_config_frozen?.find(
        (tc) => tc.driver1Id === driverId || tc.driver2Id === driverId,
      )
      return cfg?.primaryColor || '#8b93a7'
    },
    [career],
  )

  const carrosNaPista = useMemo<CarroNaPista[]>(() => {
    if (!atual) return []
    const lider = [...atual.carros].sort((a, b) => a.car.position - b.car.position)[0]
    // O líder é a referência do relógio; os outros entram pelo gap real.
    const gapLider = lider?.car.gapToLeaderS || 0
    return atual.carros.map(({ car, drv, res }) => ({
      driverId: car.driverId,
      sigla: res.driverShort || drv.sigla,
      cor: corDaEquipe(car.driverId),
      gapS: Math.max(0, (car.gapToLeaderS || 0) - gapLider),
      posicao: car.position,
      isPlayer: Boolean(res.isPlayerTeam) || pilotosDoJogador.includes(car.driverId),
      dnf: car.status === 'DNF',
      noBox: car.status === 'PIT',
      composto: car.compound ? String(car.compound) : undefined,
    }))
  }, [atual, corDaEquipe, pilotosDoJogador])

  const topping = useMemo(() => {
    if (!atual) return []
    return [...atual.carros].sort((a, b) => a.car.position - b.car.position).slice(0, 10)
  }, [atual])

  const duracaoVoltaS = atual?.duracaoS || 90

  return (
    <div className="space-y-4 animate-in fade-in pb-10">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4" /> Voltar
            </Button>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Corrida 2D · pista em metros
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-2 mt-1">
            <Trophy className="w-6 h-6 text-primary" />
            {circuito?.nome || 'Circuito'}
          </h1>
          <p className="text-xs font-mono text-muted-foreground">
            {circuito?.pais} · {circuito?.voltas} voltas · {circuito?.extensaoKm} km · pista de{' '}
            {circuito?.sentidoCorrida === 'anti-horario'
              ? 'sentido anti-horário'
              : 'sentido horário'}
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
            onClick={() => {
              if (ultimo && fracao > 0.98) {
                setIndice(0)
                setFracao(0)
              }
              setTocando((t) => !t)
            }}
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
              setFracao(0)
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

      {!carregando && !erro && atual && circuito && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-4 items-start">
          <div className="space-y-3">
            <PistaVivaCanvas
              circuit={circuito}
              carros={carrosNaPista}
              volta={atual.lap}
              fracaoVolta={fracao}
              duracaoVoltaS={duracaoVoltaS}
              totalVoltas={circuito?.voltas || totalVoltas}
              focoDriverId={foco}
              onFocar={setFoco}
              alturaPx={420}
            />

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
                  setFracao(0)
                }}
                className="w-full accent-primary"
                aria-label="Volta da corrida"
              />
              <div className="mt-2 h-1.5 rounded-full bg-black/50 overflow-hidden">
                <div
                  className="h-full bg-primary transition-[width] duration-100"
                  style={{ width: `${Math.min(100, fracao * 100)}%` }}
                />
              </div>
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
                  <button
                    key={car.driverId}
                    type="button"
                    onClick={() => setFoco(car.driverId)}
                    className={`w-full text-left px-3 py-1.5 flex items-center gap-2 text-[11px] font-mono hover:bg-white/5 ${
                      ehJogador ? 'bg-primary/10 border-l-2 border-primary' : ''
                    }`}
                    title={`Acompanhar ${drv.sigla} na pista`}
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
                          : `+${(car.gapToLeaderSec ?? car.gapToLeaderS ?? 0).toFixed(1)}s`}
                    </span>
                  </button>
                )
              })}
            </div>
            <div className="px-3 py-2 text-[9.5px] font-mono text-muted-foreground border-t border-border/30 leading-relaxed">
              Motor oficial (<code>simulateRace</code>) · só leitura, nada é gravado. Toque num
              piloto para a câmera segui-lo. A 3D continua em{' '}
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
