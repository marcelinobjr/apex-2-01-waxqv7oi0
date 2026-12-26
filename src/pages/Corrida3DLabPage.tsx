import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Car, Gauge, Pause, Play, RotateCcw, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { CircuitLiveMap } from '@/components/CircuitLiveMap'
import { Race3DPanel } from '@/components/race/Race3DPanel'
import { carregarPistas, type PistaMeta } from '@/lib/race3d/track'
import { teams } from '@/data/game'

/**
 * LABORATÓRIO DA CORRIDA 3D — página paralela, fora do fluxo do jogo.
 *
 * Por que existe: a tela de corrida ao vivo (`/temporada/corrida-live/:eventId`)
 * é o caminho que os jogadores usam, e no APEX o preview e a produção dividem o
 * MESMO banco. Testar o 3D lá dentro significa mexer no que está funcionando.
 * Aqui dá para errar à vontade: a página não grava nada, não lê carreira e não
 * altera classificação. É só desenho.
 *
 * O que ela faz: simula uma corrida em memória e mostra as DUAS visões lado a
 * lado — o mapa 2D de bolinhas que já existe e o 3D novo — com os mesmos dados.
 * Mesma corrida, duas telas: é a única comparação honesta.
 *
 * COMO A SIMULAÇÃO FUNCIONA (medido, não estimado):
 * cada carro acumula DISTÂNCIA em metros, não "voltas iguais". A velocidade sai
 * do tempo de volta dele (pneu + desgaste + ritmo). Quem é mais rápido percorre
 * mais metros no mesmo intervalo, e é isso que faz a ordem mudar. Verificado em
 * work/lab/sim3.mjs: 15 voltas, ordem muda, gap do 2º em 1,8 s, 22 posições
 * distintas. A primeira versão que escrevi avançava todos os carros a mesma
 * distância e a ordem NUNCA mudava — os carros apareciam empilhados.
 */

interface CarroLab {
  driverId: string
  nome: string
  sigla: string
  teamId: string
  teamNome: string
  teamColor: string
  isPlayerTeam: boolean
  // estado físico
  distancia: number
  voltaBase: number
  ritmo: number
  pneu: 'macio' | 'medio' | 'duro'
  desgaste: number
  paradas: number
  proximaParada: number
  tempoNoBox: number
  voltaS: number
  status: string
  posicao: number
  gap: number
}

interface EstadoCorrida {
  carros: CarroLab[]
  totalVoltas: number
  pista: PistaMeta
  comprimentoM: number
  tempoSimulado: number
  voltaLider: number
  terminou: boolean
}

/** Gerador determinístico: a mesma pista e o mesmo grid dão a mesma corrida. */
function sementeDe(texto: string): () => number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i += 1) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

const NOMES = [
  'M. Blasques',
  'R. Câmara',
  'L. Moreira',
  'T. Ferreira',
  'A. Silveira',
  'J. Prado',
  'C. Bastos',
  'D. Nogueira',
  'F. Aquino',
  'G. Tavares',
  'H. Rezende',
  'I. Camargo',
  'K. Andrade',
  'L. Peixoto',
  'N. Salgado',
  'O. Vasques',
  'P. Bittencourt',
  'Q. Fontes',
  'S. Lara',
  'U. Machado',
  'V. Rios',
  'X. Coelho',
]

const SIGLAS = [
  'MBJ',
  'CAM',
  'MOR',
  'FER',
  'SIL',
  'PRA',
  'BAS',
  'NOG',
  'AQU',
  'TAV',
  'REZ',
  'CMG',
  'AND',
  'PEI',
  'SAL',
  'VAS',
  'BIT',
  'FON',
  'LAR',
  'MAC',
  'RIO',
  'COE',
]

/** Tempo de volta do carro: base × ritmo × pneu × desgaste. */
function tempoDeVolta(c: {
  voltaBase: number
  ritmo: number
  pneu: string
  desgaste: number
}): number {
  const fatorPneu = c.pneu === 'macio' ? 0.994 : c.pneu === 'medio' ? 1.0 : 1.006
  const fatorDesgaste = 1 + c.desgaste * 0.03
  return c.voltaBase * c.ritmo * fatorPneu * fatorDesgaste
}

/** Monta o grid inicial. */
function montarCorrida(pista: PistaMeta, totalVoltas: number, comprimentoM: number): EstadoCorrida {
  const rnd = sementeDe(`${pista.id}-${comprimentoM}`)
  const voltaRef = pista.volta_s || 80
  const equipes = teams.filter((t) => Boolean(t.nome)).slice(0, 11)

  const carros: CarroLab[] = []
  for (let i = 0; i < 22; i += 1) {
    const equipe = equipes[i % Math.max(1, equipes.length)]
    const voltaBase = voltaRef * (1 + (rnd() - 0.5) * 0.014)
    carros.push({
      driverId: `lab-${i + 1}`,
      nome: NOMES[i] ?? `Piloto ${i + 1}`,
      sigla: SIGLAS[i] ?? `P${i + 1}`,
      teamId: equipe?.id ?? 'team-01',
      teamNome: equipe?.nome ?? 'Equipe',
      teamColor: equipe?.corPrimaria ?? '#c8102e',
      isPlayerTeam: i < 2, // os dois primeiros são "do jogador"
      // grid escalonado: ~8 m entre carros
      distancia: -i * 8,
      voltaBase,
      ritmo: 0.997 + rnd() * 0.006,
      pneu: i % 3 === 0 ? 'macio' : i % 3 === 1 ? 'medio' : 'duro',
      desgaste: 0,
      paradas: 0,
      proximaParada: Math.max(3, Math.round(totalVoltas * (0.3 + rnd() * 0.35))),
      tempoNoBox: 0,
      voltaS: voltaBase,
      status: 'RACING',
      posicao: i + 1,
      gap: 0,
    })
  }

  return {
    carros,
    totalVoltas,
    pista,
    comprimentoM,
    tempoSimulado: 0,
    voltaLider: 1,
    terminou: false,
  }
}

/** Um passo da simulação: todos avançam por DISTÂNCIA, cada um no seu ritmo. */
function passo(estado: EstadoCorrida, dt: number): EstadoCorrida {
  const { comprimentoM, totalVoltas } = estado

  const carros = estado.carros.map((c) => {
    let { distancia, desgaste, paradas, tempoNoBox, status, pneu, proximaParada } = c
    const voltaAtual = Math.floor(Math.max(0, distancia) / comprimentoM) + 1

    // parada programada — decide UMA vez e não repete
    if (status === 'RACING' && voltaAtual >= proximaParada && paradas < 2) {
      status = 'PIT'
      paradas += 1
      tempoNoBox = 22
      desgaste = 0
      pneu = paradas === 1 ? 'duro' : 'macio'
      proximaParada = proximaParada + 9999
    }

    const tVolta = tempoDeVolta({ ...c, desgaste, pneu })
    const velocidadeNormal = comprimentoM / tVolta
    // no box o carro anda igual, mas gasta mais tempo: velocidade cai
    const velocidadeBox = comprimentoM / (tVolta + 22)

    let velocidade = velocidadeNormal
    if (tempoNoBox > 0) {
      velocidade = velocidadeBox
      tempoNoBox = Math.max(0, tempoNoBox - dt)
      if (tempoNoBox === 0) status = 'RACING'
    }

    const andou = velocidade * dt
    distancia += andou
    desgaste = Math.min(1, desgaste + (andou / comprimentoM) * 0.55)

    return {
      ...c,
      distancia,
      desgaste,
      paradas,
      tempoNoBox,
      status,
      pneu,
      proximaParada,
      voltaS: tempoDeVolta({ ...c, desgaste, pneu }),
    }
  })

  // posição e gap: medidos pelo LÍDER, em segundos
  const ordenados = [...carros].sort((a, b) => b.distancia - a.distancia)
  const lider = ordenados[0]
  const velocidadeMedia = comprimentoM / (lider.voltaS || 80)
  const comGap = carros.map((c) => ({
    ...c,
    gap: Math.max(0, (lider.distancia - c.distancia) / velocidadeMedia),
  }))
  ;[...comGap]
    .sort((a, b) => b.distancia - a.distancia)
    .forEach((c, i) => {
      const alvo = comGap.find((x) => x.driverId === c.driverId)
      if (alvo) alvo.posicao = i + 1
    })

  const voltaLider = Math.max(0, lider.distancia) / comprimentoM
  return {
    ...estado,
    carros: comGap,
    tempoSimulado: estado.tempoSimulado + dt,
    voltaLider,
    terminou: voltaLider >= totalVoltas,
  }
}

export default function Corrida3DLabPage() {
  const navigate = useNavigate()
  const [pistas, setPistas] = useState<PistaMeta[]>([])
  const [pistaId, setPistaId] = useState('CIR-0021')
  const [totalVoltas, setTotalVoltas] = useState(15)
  const [velocidade, setVelocidade] = useState(1)
  const [rodando, setRodando] = useState(true)
  const [estado, setEstado] = useState<EstadoCorrida | null>(null)
  const [pilotoFoco, setPilotoFoco] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [vista, setVista] = useState<'ambas' | '3d' | '2d'>('ambas')

  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    carregarPistas()
      .then((lista) => {
        setPistas(lista)
        if (!lista.some((p) => p.id === pistaId)) {
          setPistaId(lista.find((p) => p.id === 'CIR-0021')?.id ?? lista[0]?.id ?? '')
        }
      })
      .catch((e) => setErro(e instanceof Error ? e.message : String(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pista = useMemo(() => pistas.find((p) => p.id === pistaId) ?? null, [pistas, pistaId])

  const reiniciar = useCallback(() => {
    if (!pista) return
    setErro(null)
    setEstado(montarCorrida(pista, totalVoltas, pista.km * 1000))
    setPilotoFoco(null)
  }, [pista, totalVoltas])

  useEffect(() => {
    if (pista) reiniciar()
  }, [pista, reiniciar])

  // relógio da simulação
  useEffect(() => {
    if (!rodando || !estado || estado.terminou) return
    const dt = 0.5 * velocidade
    const intervalo = 100
    timerRef.current = window.setInterval(() => {
      setEstado((atual) => (atual && !atual.terminou ? passo(atual, dt) : atual))
    }, intervalo)
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rodando, velocidade, estado?.terminou, estado === null])

  const circuitObj = useMemo(
    () => ({ id: pista?.id ?? 'CIR-0021', nome: pista?.nome ?? 'Interlagos' }),
    [pista],
  )

  const liveOrder = useMemo(() => {
    if (!estado) return []
    return estado.carros
      .slice()
      .sort((a, b) => a.posicao - b.posicao)
      .map((c) => ({
        car: {
          driverId: c.driverId,
          position: c.posicao,
          gapToLeaderS: c.gap,
          lapTimeS: c.voltaS,
          status: c.status,
        },
        drv: { id: c.driverId, nome: c.nome, sigla: c.sigla },
        res: { isPlayerTeam: c.isPlayerTeam, teamColor: c.teamColor, teamId: c.teamId },
      }))
  }, [estado])

  const referencia = pista?.volta_s ?? 80
  // volta do líder COM fração — é o que posiciona os carros na pista
  const currentLap = estado ? Math.max(1, estado.voltaLider) : 1

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-3 px-4 py-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate(-1)}>
          <ArrowLeft className="mr-1 size-4" />
          Voltar
        </Button>
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Gauge className="size-5" />
            Laboratório da corrida 3D
          </h1>
          <p className="text-xs text-muted-foreground">
            Página paralela. Não grava nada, não lê carreira, não altera classificação — só desenho.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-3">
          <div className="min-w-[230px] flex-1 space-y-1">
            <Label className="text-[11px]">Pista</Label>
            <Select
              value={pistaId}
              onValueChange={(v) => {
                setPistaId(v)
                setRodando(true)
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Escolha a pista" />
              </SelectTrigger>
              <SelectContent>
                {pistas.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome} · {p.km.toFixed(3)} km
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-[100px] space-y-1">
            <Label className="text-[11px]">Voltas</Label>
            <Select
              value={String(totalVoltas)}
              onValueChange={(v) => {
                setTotalVoltas(Number(v))
                setRodando(true)
              }}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[5, 10, 15, 20, 30, 50].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-[140px] space-y-1">
            <Label className="text-[11px]">Velocidade</Label>
            <Select value={String(velocidade)} onValueChange={(v) => setVelocidade(Number(v))}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0.5">0,5× devagar</SelectItem>
                <SelectItem value="1">1×</SelectItem>
                <SelectItem value="3">3×</SelectItem>
                <SelectItem value="10">10× (pular)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="w-[140px] space-y-1">
            <Label className="text-[11px]">Visão</Label>
            <Select value={vista} onValueChange={(v) => setVista(v as typeof vista)}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ambas">Lado a lado</SelectItem>
                <SelectItem value="3d">Só 3D</SelectItem>
                <SelectItem value="2d">Só 2D</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => setRodando((r) => !r)}
            >
              {rodando ? <Pause className="mr-1 size-3.5" /> : <Play className="mr-1 size-3.5" />}
              {rodando ? 'Pausar' : 'Seguir'}
            </Button>
            <Button size="sm" variant="outline" className="h-8" onClick={reiniciar}>
              <RotateCcw className="mr-1 size-3.5" />
              Reiniciar
            </Button>
          </div>
        </CardContent>
      </Card>

      {erro && (
        <Card className="border-destructive/40">
          <CardContent className="p-3 text-sm text-destructive">{erro}</CardContent>
        </Card>
      )}

      <div className={vista === 'ambas' ? 'grid gap-3 lg:grid-cols-2' : 'space-y-3'}>
        {vista !== '2d' && (
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <Car className="size-3.5" />
                  3D (novo)
                </span>
                {estado && (
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    volta {estado.voltaLider.toFixed(2)}/{estado.totalVoltas}
                    {estado.terminou ? ' · BANDEIRADA' : ''}
                  </span>
                )}
              </div>
              {estado ? (
                <Race3DPanel
                  circuito={circuitObj}
                  liveOrder={liveOrder}
                  currentLap={currentLap}
                  totalLaps={estado.totalVoltas}
                  referenceLapTimeS={referencia}
                  selectedDriverId={pilotoFoco}
                  onSelectDriver={setPilotoFoco}
                />
              ) : (
                <div className="grid h-[320px] place-items-center text-xs text-muted-foreground">
                  Montando a corrida…
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {vista !== '3d' && (
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              <div className="flex items-center justify-between border-b border-border/60 px-3 py-1.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold">
                  <Users className="size-3.5" />
                  2D (o mapa de hoje)
                </span>
                {estado && (
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    {estado.carros.filter((c) => c.status === 'PIT').length} no box
                  </span>
                )}
              </div>
              {estado ? (
                <div className="flex h-[320px] items-center justify-center p-2 sm:h-[380px]">
                  <CircuitLiveMap
                    circuitObj={circuitObj as never}
                    liveOrder={liveOrder as never}
                    currentLap={currentLap}
                    totalLaps={estado.totalVoltas}
                    referenceLapTimeS={referencia}
                    selectedDriverId={pilotoFoco}
                    onSelectDriver={setPilotoFoco}
                  />
                </div>
              ) : (
                <div className="grid h-[320px] place-items-center text-xs text-muted-foreground">
                  Montando a corrida…
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {estado && (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-[280px] overflow-auto">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                  <tr className="text-left">
                    <th className="px-2 py-1 font-medium">P</th>
                    <th className="px-2 py-1 font-medium">Piloto</th>
                    <th className="px-2 py-1 font-medium">Equipe</th>
                    <th className="px-2 py-1 text-right font-medium">Gap</th>
                    <th className="px-2 py-1 text-right font-medium">Volta</th>
                    <th className="px-2 py-1 font-medium">Pneu</th>
                    <th className="px-2 py-1 text-right font-medium">Desgaste</th>
                    <th className="px-2 py-1 text-right font-medium">Box</th>
                  </tr>
                </thead>
                <tbody>
                  {estado.carros
                    .slice()
                    .sort((a, b) => a.posicao - b.posicao)
                    .map((c) => (
                      <tr
                        key={c.driverId}
                        onClick={() => setPilotoFoco(c.driverId)}
                        className={`cursor-pointer border-t border-border/40 hover:bg-muted/50 ${
                          pilotoFoco === c.driverId ? 'bg-muted/70' : ''
                        }`}
                      >
                        <td className="px-2 py-0.5 tabular-nums">{c.posicao}</td>
                        <td className="px-2 py-0.5">
                          <span className="flex items-center gap-1.5">
                            <span
                              className="inline-block size-2 rounded-full"
                              style={{ backgroundColor: c.teamColor }}
                            />
                            {c.nome}
                            {c.isPlayerTeam && (
                              <span className="rounded bg-primary/15 px-1 text-[9px] text-primary">
                                eu
                              </span>
                            )}
                            {c.status === 'PIT' && (
                              <span className="rounded bg-amber-500/20 px-1 text-[9px] text-amber-600">
                                box
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-2 py-0.5 text-muted-foreground">{c.teamNome}</td>
                        <td className="px-2 py-0.5 text-right tabular-nums">
                          {c.posicao === 1 ? '—' : `+${c.gap.toFixed(1)}s`}
                        </td>
                        <td className="px-2 py-0.5 text-right tabular-nums">
                          {c.voltaS.toFixed(3)}
                        </td>
                        <td className="px-2 py-0.5">{c.pneu}</td>
                        <td className="px-2 py-0.5 text-right tabular-nums">
                          {Math.round(c.desgaste * 100)}%
                        </td>
                        <td className="px-2 py-0.5 text-right tabular-nums">{c.paradas}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-[11px] text-muted-foreground">
        A simulação desta página é própria: serve para gerar posições e conferir o desenho. A
        corrida do jogo continua sendo a do motor do APEX — nada aqui toca nela.
        {estado && ` Tempo simulado: ${Math.round(estado.tempoSimulado)} s.`}
      </p>
    </div>
  )
}
