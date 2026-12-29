import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Gauge, Pause, Play, RotateCcw, Trophy, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PistaFisica } from '@/components/PistaFisica'
import type { CarroDesenhado } from '@/services/cenaCorrida'
import { circuits, type Circuit } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { buildRaceReplay } from '@/services/raceReplay'
import { careerService, type CareerRecord } from '@/services/career'
import type { ReplayCarFrame } from '@/services/raceReplay'
import type { RaceDriverResult } from '@/services/raceEngine'

/**
 * CORRIDA-2D-04 (29/12/2026) — A CORRIDA COM FÍSICA, DOIS CARROS.
 *
 * DECISÃO DO DONO: "vamos começar com apenas dois carros da mesma equipe pra
 * facilitar, depois colocamos os outros. vamos pensar primeiro na fisica da
 * corrida. nao quero os carros nos trilhos, quero os carros acelerando,
 * fretando, pegando traçados diferentes, pegando as tangentes, zebras, chegando
 * no limite, por vezes rodando, saindo de frente, desgastando pneus, tração
 * traseira".
 *
 * O QUE MUDOU DE FUNDO: até a versão anterior, a posição do carro na pista vinha
 * da fração da volta do RESULTADO — um trilho. Agora cada carro é simulado:
 *
 *   `fisicaCarro.ts` — potência, arrasto, freio limitado pela aderência, tração
 *                      traseira, pneu com mu variável (composto, desgaste,
 *                      temperatura, chuva), derrapagem e rodada.
 *   `pilotoVirtual.ts` — a linha (tangente/interna/externa), o perfil de
 *                      velocidade da volta e o erro de cada piloto.
 *   `cenaCorrida.ts` — junta os dois e devolve, a cada quadro, onde o carro está.
 *
 * O resultado oficial (classificação, pontos, recibo) continua vindo de
 * `simulateRace`. Esta tela mostra a CORRIDA ACONTECENDO, com dois carros, para
 * ajustar a física antes de colocar os outros 20.
 *
 * O traçado continua vindo do SVG oficial do circuito e é convertido para metros
 * pela régua de `public/pistas-meta.json`.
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
  const [tracejado, setTracejado] = useState<Array<[number, number]>>([])
  const [larguraPista, setLarguraPista] = useState(15)
  const [hud, setHud] = useState<CarroDesenhado[]>([])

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

        // ---- o traçado oficial, em metros (mesma régua do Zenith do mapa) ----
        const meta = await fetch('/pistas-meta.json').then((r) => r.json())
        const info = (
          meta as Array<{ id: string; svg: string; mpp: number; largura_m: number }>
        ).find((m) => m.id === String(circ.id))
        if (!info) throw new Error(`O circuito ${circ.id} não está na lista de pistas.`)
        setLarguraPista(info.largura_m || 15)

        const svgUrl = `https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/APEX2_circuitos_43/circuitos/svg/${info.svg}`
        const texto = await fetch(svgUrl).then((r) => r.text())
        const doc = new DOMParser().parseFromString(texto, 'image/svg+xml')
        const track = doc.querySelector('path#track') || doc.querySelector('path')
        const d = track?.getAttribute('d') || ''
        if (!d) throw new Error('O traçado do circuito não foi encontrado no SVG.')

        // amostra o caminho do SVG em metros
        const ns = 'http://www.w3.org/2000/svg'
        const host = document.createElement('div')
        host.setAttribute('aria-hidden', 'true')
        host.style.cssText =
          'position:absolute;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none'
        const svg = document.createElementNS(ns, 'svg')
        const path = document.createElementNS(ns, 'path')
        path.setAttribute('d', d)
        svg.appendChild(path)
        host.appendChild(svg)
        document.body.appendChild(host)
        let pontos: Array<[number, number]> = []
        try {
          const totalPx = path.getTotalLength()
          const mpp = info.mpp
          const passoPx = Math.max(0.4, 3 / mpp)
          const n = Math.max(64, Math.round(totalPx / passoPx))
          for (let i = 0; i < n; i++) {
            const p = path.getPointAtLength((i / n) * totalPx)
            pontos.push([p.x * mpp, p.y * mpp])
          }
        } finally {
          host.remove()
        }
        if (pontos.length < 8) throw new Error('O traçado do circuito ficou vazio.')
        // centra
        const cx = pontos.reduce((s, p) => s + p[0], 0) / pontos.length
        const cy = pontos.reduce((s, p) => s + p[1], 0) / pontos.length
        pontos = pontos.map(([x, y]) => [x - cx, y - cy] as [number, number])
        setTracejado(pontos)

        // ---- resultado oficial (de onde vêm os dois pilotos e os gaps) ----
        const competidores = buildCompetitorsList(car, [], null)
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

  // ---------------------------------------------------------- pilotos da equipe
  const pilotosDoJogador = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
  }, [career])

  const corDaEquipe = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return cfg?.primaryColor || '#8b93a7'
  }, [career])

  /**
   * OS DOIS CARROS. É o escopo que o dono definiu: "começar com apenas dois
   * carros da mesma equipe pra facilitar, depois colocamos os outros".
   */
  const doisCarros = useMemo(() => {
    if (!atual) return []
    const daEquipe = atual.carros.filter((c) => pilotosDoJogador.includes(c.car.driverId))
    const escolhidos = daEquipe.length >= 2 ? daEquipe.slice(0, 2) : atual.carros.slice(0, 2)
    const lider = [...atual.carros].sort((a, b) => a.car.position - b.car.position)[0]
    return escolhidos.map((c, idx) => ({
      driverId: c.car.driverId,
      sigla: c.res.driverShort || c.drv.sigla,
      cor: corDaEquipe,
      composto: idx === 0 ? ('SOFT' as const) : ('MEDIUM' as const),
      gapS: Math.max(0, (c.car.gapToLeaderS || 0) - (lider?.car.gapToLeaderS || 0)),
    }))
  }, [atual, pilotosDoJogador, corDaEquipe])

  const topping = useMemo(() => {
    if (!atual) return []
    return [...atual.carros].sort((a, b) => a.car.position - b.car.position).slice(0, 10)
  }, [atual])

  const rafRef = useRef<number | null>(null)

  return (
    <div className="space-y-4 animate-in fade-in pb-10">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" className="gap-1 px-2" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4" /> Voltar
            </Button>
            <span className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">
              Corrida 2D · física · 2 carros
            </span>
          </div>
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-2 mt-1">
            <Trophy className="w-6 h-6 text-primary" />
            {circuito?.nome || 'Circuito'}
          </h1>
          <p className="text-xs font-mono text-muted-foreground">
            {circuito?.pais} · pista de {larguraPista} m · aceleração, frenagem, aderência e pneu
            simulados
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
            disabled={carregando || tracejado.length === 0}
            onClick={() => setTocando((t) => !t)}
          >
            {tocando ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {tocando ? 'Pausar' : 'Correr'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            disabled={carregando}
            onClick={() => {
              setTocando(false)
              setIndice(0)
              // remonta forçando a cena a reiniciar
              setIdCircuito((v) => v)
              window.location.reload()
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
          Preparando o traçado em metros e a física dos dois carros…
        </div>
      )}

      {!carregando && !erro && circuito && tracejado.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-4 items-start">
          <div className="space-y-3">
            <PistaFisica
              circuit={circuito}
              pontos={tracejado}
              larguraM={larguraPista}
              pilotos={doisCarros}
              alturaPx={420}
              tocando={tocando}
              velocidadeTela={velocidade}
              aoAtualizar={setHud}
            />

            <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur p-3">
              <div className="flex items-center justify-between text-[11px] font-mono mb-2">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Gauge className="w-3.5 h-3.5" /> O que está sendo simulado
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px] font-mono text-muted-foreground">
                <span>· potência e arrasto</span>
                <span>· freio pela aderência</span>
                <span>· tração traseira</span>
                <span>· pneu: composto, calor, desgaste</span>
                <span>· linha: tangente e interna</span>
                <span>· zebra e escape</span>
                <span>· saída de frente</span>
                <span>· rodada</span>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
            <div className="px-4 py-2.5 border-b border-border/40 flex items-center justify-between">
              <span className="text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-primary" /> Física ao vivo
              </span>
              <span className="text-[10px] font-mono text-muted-foreground">
                {tocando ? 'rodando' : 'pausado'}
              </span>
            </div>
            <div className="divide-y divide-border/20">
              {hud.map((c) => (
                <div key={c.driverId} className="px-3 py-2 text-[11px] font-mono">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-sm" style={{ background: c.cor }} />
                    <span className="font-bold flex-1">{c.sigla}</span>
                    <span className="text-muted-foreground">{Math.round(c.velKmh)} km/h</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 mt-1 text-[9.5px] text-muted-foreground">
                    <span>pneu {Math.round(c.usoPneu * 100)}%</span>
                    <span>dsg {Math.round(c.desgaste * 100)}%</span>
                    <span>{c.temperaturaPneu.toFixed(0)}°C</span>
                  </div>
                  <div className="flex gap-2 mt-1 text-[9px]">
                    {c.rodando && <span className="text-red-400 font-bold">RODOU</span>}
                    {c.saindoDeFrente && (
                      <span className="text-amber-400 font-bold">DE FRENTE</span>
                    )}
                    {c.naZebra && <span className="text-slate-400">ZEBRA</span>}
                    {c.foraDaPista && <span className="text-red-300">FORA</span>}
                    {c.melhorVolta > 0 && (
                      <span className="text-cyan-300 ml-auto">{c.melhorVolta.toFixed(2)}s</span>
                    )}
                  </div>
                </div>
              ))}
              {hud.length === 0 && (
                <div className="px-3 py-4 text-[10px] font-mono text-muted-foreground">
                  Aperte Correr para os dois carros saírem.
                </div>
              )}
            </div>
            <div className="px-3 py-2 text-[9.5px] font-mono text-muted-foreground border-t border-border/30 leading-relaxed">
              Dois carros da sua equipe, cada um com a sua linha de pilotagem. A classificação
              oficial continua vindo de <code>simulateRace</code>. A 3D em{' '}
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
