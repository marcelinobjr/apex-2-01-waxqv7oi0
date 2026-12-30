import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Camera, Gauge, Pause, Play, RotateCcw, Trophy, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PistaFisica } from '@/components/PistaFisica'
import type { CarroDesenhado, Livery } from '@/services/cenaCorrida'
import { circuits, type Circuit } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { careerService, type CareerRecord } from '@/services/career'
import type { RaceDriverResult } from '@/services/raceEngine'
import type { AtributosDoPiloto } from '@/services/parametrosDoJogo'

/**
 * CORRIDA 2D — o que esta página faz e por quê (29/12/2026)
 *
 * O dono mandou um vídeo do GPRO e pediu: "olha o layout, olha como o carro se
 * comporta, a ultrapassagem, o box, o grid".
 *
 * O que eu peguei do vídeo e está aqui:
 *   - LINHA DE NARRAÇÃO embaixo, no formato "Volta 14 Fulano detona Beltrano na
 *     reta." A frase nasce de um fato da simulação (`narracao.ts`).
 *   - O BOX acontece na via do pit lane, em três fases (`paradaBox.ts`).
 *   - O GRID com a asa dianteira alinhada à marcação (`largada.ts`).
 *   - CÂMERA que segue o piloto 1 ou 2, alternável por botão e pela tecla C
 *     (pedido do dono: "a câmera tem que seguir o piloto 1 ou 2 podendo
 *     alternar entre eles").
 */

interface CarroDaVolta {
  driverId: string
  position: number
  gapToLeaderS: number
  lapTimeS: number
  compound: string
  status: string
}

interface Volta2D {
  lap: number
  duracaoS: number
  carros: Array<{
    car: CarroDaVolta
    drv: { id: string; nome: string; sigla: string }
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
  const [tocando, setTocando] = useState(false)
  const [velocidade, setVelocidade] = useState(1)
  const [idCircuito, setIdCircuito] = useState<string>('')
  const [tracejado, setTracejado] = useState<Array<[number, number]>>([])
  const [larguraPista, setLarguraPista] = useState(15)
  const [hud, setHud] = useState<CarroDesenhado[]>([])
  /** 0 = piloto 1, 1 = piloto 2. A câmera segue o escolhido. */
  const [foco, setFoco] = useState(0)
  const [eventos, setEventos] = useState<Array<{ volta: number; texto: string; tipo: string }>>([])

  // ------------------------------------------------- tecla C troca a câmera
  useEffect(() => {
    const aoTeclar = (ev: KeyboardEvent) => {
      const alvo = ev.target as HTMLElement | null
      const digitando =
        alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)
      if (digitando) return
      if (ev.key === 'c' || ev.key === 'C') {
        setFoco((f) => (f === 0 ? 1 : 0))
      }
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [])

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

        // ---- traçado oficial, em metros, pela régua de pistas-meta.json ----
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
        const cx = pontos.reduce((s, p) => s + p[0], 0) / pontos.length
        const cy = pontos.reduce((s, p) => s + p[1], 0) / pontos.length
        pontos = pontos.map(([x, y]) => [x - cx, y - cy] as [number, number])
        setTracejado(pontos)

        // ---- resultado oficial: quem são os pilotos e os gaps ----
        const competidores = buildCompetitorsList(car, [], null)
        const seed = `${car.master_seed || 'APEX'}_2D_${circ.id}_${car.current_year || 2026}`
        const quali = simulateQualifying(competidores, circ, seed)
        const corrida = simulateRace(competidores, quali.startingGrid, circ, seed)

        const montada: Volta2D = {
          lap: 1,
          duracaoS: circ.tempoVoltaRefS || 85,
          carros: [...corrida.results]
            .sort((a, b) => a.position - b.position)
            .map((r) => ({
              car: {
                driverId: r.driverId,
                position: r.position,
                gapToLeaderS: r.gapToLeaderS || 0,
                lapTimeS: circ.tempoVoltaRefS || 85,
                compound: 'MEDIUM',
                status: r.status || 'RUNNING',
              },
              drv: {
                id: r.driverId,
                nome: r.driverName,
                sigla: r.driverShort || r.driverId.slice(0, 3).toUpperCase(),
              },
              res: r,
            })),
        }
        if (!ativo) return
        setVoltas([montada])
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

  const atual = voltas[0]

  const pilotosDoJogador = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
  }, [career])

  const corDaEquipe = useMemo(() => {
    const cfg = career?.teams_config_frozen?.find((tc) => tc.teamId === career?.managed_team_id)
    return cfg?.primaryColor || '#8b93a7'
  }, [career])

  /**
   * OS DOIS CARROS.
   * "vamos usar o carro da audi e o carro branco" — o primeiro é o base branco
   * dele, o segundo leva a arte nova da Audi (2172×724).
   */
  const doisCarros = useMemo(() => {
    if (!atual) return []
    const daEquipe = atual.carros.filter((c) => pilotosDoJogador.includes(c.car.driverId))
    const escolhidos = daEquipe.length >= 2 ? daEquipe.slice(0, 2) : atual.carros.slice(0, 2)
    const lider = [...atual.carros].sort((a, b) => a.car.position - b.car.position)[0]
    return escolhidos.map((c, idx) => {
      const r = c.res as RaceDriverResult & {
        racePace?: number
        consistency?: number
        tyreManagement?: number
        wetWeather?: number
        overtaking?: number
      }
      const atributos: AtributosDoPiloto = {
        racePace: r.racePace,
        consistency: r.consistency,
        tyreManagement: r.tyreManagement,
        wetWeather: r.wetWeather,
        overtaking: r.overtaking,
      }
      return {
        driverId: c.car.driverId,
        sigla: c.res.driverShort || c.drv.sigla,
        nome: c.drv.nome,
        cor: corDaEquipe,
        livery: (idx === 0 ? 'branco' : 'audi') as Livery,
        composto: idx === 0 ? ('SOFT' as const) : ('MEDIUM' as const),
        linha: (idx === 0 ? 'PADRAO' : 'EXTERNA') as 'INTERNA' | 'PADRAO' | 'EXTERNA',
        gapS: Math.max(0, (c.car.gapToLeaderS || 0) - (lider?.car.gapToLeaderS || 0)),
        atributos,
      }
    })
  }, [atual, pilotosDoJogador, corDaEquipe])

  const siglaDoFoco = doisCarros[foco]?.sigla || (foco === 0 ? 'P1' : 'P2')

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
            {circuito?.pais} · pista de {larguraPista} m · parâmetros do jogo: composto, desgaste,
            gestão de pneu e chuva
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
          {/* CÂMERA: alterna entre piloto 1 e 2 (botão e tecla C). */}
          <Button
            size="sm"
            variant="outline"
            className="h-9 gap-1.5"
            onClick={() => setFoco((f) => (f === 0 ? 1 : 0))}
            title="Alternar a câmera entre os pilotos (tecla C)"
          >
            <Camera className="w-4 h-4" />
            <span className="font-mono text-xs">
              câm. {foco + 1} · {siglaDoFoco}
            </span>
          </Button>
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
            onClick={() => window.location.reload()}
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
              circuitoId={String(circuito.id)}
              pontos={tracejado}
              larguraM={larguraPista}
              pilotos={doisCarros}
              alturaPx={440}
              tocando={tocando}
              velocidadeTela={velocidade}
              totalVoltas={circuito.voltas || 71}
              aoAtualizar={setHud}
              aoNarrar={setEventos}
              foco={foco}
            />

            {/* LINHA DE NARRAÇÃO — o formato do vídeo do GPRO. */}
            <div className="rounded-xl border border-border/50 bg-black/60 px-3 py-2">
              <div className="text-[9px] font-mono uppercase tracking-widest text-muted-foreground mb-1">
                Narração da corrida
              </div>
              {eventos.length === 0 && (
                <div className="text-[11px] font-mono text-muted-foreground">
                  Aperte Correr: a narração aparece quando houver disputa, box ou largada.
                </div>
              )}
              {eventos.map((e, i) => (
                <div
                  key={`${e.volta}-${i}`}
                  className="text-[11px] font-mono leading-relaxed"
                  style={{ opacity: i === eventos.length - 1 ? 1 : 0.55 }}
                >
                  <span className="text-cyan-400 font-bold">Volta {e.volta}</span>{' '}
                  <span className="text-slate-200">{e.texto}</span>
                </div>
              ))}
            </div>

            <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur p-3">
              <div className="flex items-center gap-1.5 text-[11px] font-mono mb-2">
                <Gauge className="w-3.5 h-3.5 text-primary" />
                <span className="text-muted-foreground">Parâmetros em uso (do jogo)</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10px] font-mono text-muted-foreground">
                <span>· desgaste por km do composto</span>
                <span>· gestão de pneu do piloto</span>
                <span>· consistência = erro de linha</span>
                <span>· ritmo de corrida</span>
                <span>· tração traseira</span>
                <span>· freio pela aderência</span>
                <span>· aquaplanagem por composto</span>
                <span>· box: entrar, parar, sair</span>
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
              {hud.map((c, i) => (
                <div
                  key={c.driverId}
                  className={`px-3 py-2 text-[11px] font-mono ${
                    i === foco ? 'bg-white/[0.04] border-l-2 border-primary' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2 h-2 rounded-sm"
                      style={{ background: c.livery === 'audi' ? '#B4B9BE' : c.cor }}
                    />
                    <span className="font-bold flex-1">{c.sigla}</span>
                    <span className="text-muted-foreground">{Math.round(c.velKmh)} km/h</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1 mt-1 text-[9.5px] text-muted-foreground">
                    <span>pneu {Math.round(c.desgastePct)}%</span>
                    <span>μ {c.mu.toFixed(2)}</span>
                    <span>{c.temperaturaPneuC.toFixed(0)}°C</span>
                  </div>
                  <div className="flex gap-2 mt-1 text-[9px]">
                    {c.noBox && (
                      <span className="text-cyan-400 font-bold">
                        BOX {c.faseBox === 'ENTRANDO' ? '●' : c.faseBox === 'PARADO' ? '■' : '▲'}
                      </span>
                    )}
                    {c.rodando && <span className="text-red-400 font-bold">RODOU</span>}
                    {c.saindoDeFrente && (
                      <span className="text-amber-400 font-bold">DE FRENTE</span>
                    )}
                    {c.aquaplanando && <span className="text-blue-400 font-bold">AQUAPLANA</span>}
                    {c.naZebra && <span className="text-slate-400">ZEBRA</span>}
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
              Câmera no piloto <strong className="text-foreground">{foco + 1}</strong> — troque no
              botão <em>câm.</em> ou pela tecla <kbd className="px-1 rounded bg-white/10">C</kbd>. A
              classificação oficial vem de <code>simulateRace</code>.
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
