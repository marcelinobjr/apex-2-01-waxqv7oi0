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
import { circuits } from '@/data/game'
import { buildCompetitorsList, simulateQualifying, simulateRace } from '@/services/raceEngine'
import { buildRaceReplay, type RaceReplayData, type ReplayCarStatus } from '@/services/raceReplay'
/**
 * TEMPO DE VOLTA NO FORMATO DE CORRIDA: 1:28.437, nunca "88.44s".
 *
 * 3D-TEMPO-FORMATO-01 (26/12/2026) — apontado pelo dono: "nao e representado
 * 88s e sim 1min 28s". Tempo de volta em automobilismo é sempre minutos:segundos
 * .milésimos. O laboratório mostrava o total de segundos crus, que é formato de
 * planilha, não de cronômetro de pista.
 */
function formatarTempoDeVolta(segundos: number): string {
  if (!Number.isFinite(segundos) || segundos <= 0) return '—'
  const min = Math.floor(segundos / 60)
  const seg = Math.floor(segundos % 60)
  const ms = Math.round((segundos % 1) * 1000)
  // 59,9996 s arredonda para 1000 ms: carrega para o segundo seguinte
  if (ms === 1000) return formatarTempoDeVolta(segundos + 0.0005)
  if (min === 0) return `${seg}.${String(ms).padStart(3, '0')}`
  return `${min}:${String(seg).padStart(2, '0')}.${String(ms).padStart(3, '0')}`
}
import { careerService } from '@/services/career'

/**
 * LABORATÓRIO DA CORRIDA 3D — página paralela, fora do fluxo do jogo.
 *
 * REGRA DE OURO (pedido do dono, 26/12): o 3D tem o MESMO MOTOR e o MESMO
 * RESULTADO do 2D. Aqui isso é literal:
 *
 *  1. O motor é o REAL — `simulateQualifying` + `simulateRace` de
 *     `@/services/raceEngine`, com os competidores da CARREIRA ATIVA
 *     (`buildCompetitorsList`). Não existe simulação própria nesta página.
 *     A primeira versão que escrevi tinha um modelo inventado; foi removida.
 *  2. As duas visões leem o MESMO `ReplayLapFrame`, do mesmo `buildRaceReplay`.
 *     Não há dois caminhos: o 3D não calcula posição por conta própria nem
 *     inventa gap — ele recebe exatamente o que o mapa 2D recebe.
 *
 * É SÓ LEITURA: `simulateRace` é função pura em memória. Nada é gravado, nada
 * é oficializado, nenhum recibo é criado. O fim de semana do jogador continua
 * intacto — é por isso que esta tela existe em paralelo.
 *
 * LIMITE DECLARADO: a página não carrega as peças instaladas do carro
 * (`managedComponents`), então o número pode diferir do fim de semana oficial
 * da carreira. O MOTOR e a forma do resultado são os mesmos; a diferença é só
 * de insumo, e está anotada na tela.
 */

/** Uma volta do replay, já com a classificação montada para as duas visões. */
interface VoltaLab {
  lap: number
  liveOrder: Array<{
    car: {
      driverId: string
      position: number
      gapToLeaderS: number
      lapTimeS: number
      status: ReplayCarStatus
    }
    drv: { id: string; nome: string; sigla: string }
    res: { isPlayerTeam: boolean; teamColor: string; teamId: string | undefined }
  }>
  /** Duração da volta do líder, em segundos (relógio real do motor). */
  duracaoLiderS: number
}

export default function Corrida3DLabPage() {
  const navigate = useNavigate()

  const [circuitoId, setCircuitoId] = useState<string>('')
  const [rodando, setRodando] = useState(false)
  const [velocidade, setVelocidade] = useState(1)
  const [vista, setVista] = useState<'ambas' | '3d' | '2d'>('ambas')

  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [replay, setReplay] = useState<RaceReplayData | null>(null)
  const [voltas, setVoltas] = useState<VoltaLab[]>([])
  const [indice, setIndice] = useState(0)
  const [pilotoFoco, setPilotoFoco] = useState<string | null>(null)
  const [equipeJogador, setEquipeJogador] = useState<string>('')

  const timerRef = useRef<number | null>(null)
  const passosRef = useRef(0)

  // Circuito escolhido (ou o primeiro do calendário)
  useEffect(() => {
    if (!circuitoId && circuits.length > 0) setCircuitoId(String(circuits[0].id))
  }, [circuitoId])

  /**
   * Roda o MOTOR REAL com a carreira ativa e monta o replay.
   * Tudo em memória: nenhuma coleção é tocada.
   */
  const rodarMotor = useCallback(async (idCircuito: string) => {
    setCarregando(true)
    setErro(null)
    setAviso(null)
    setReplay(null)
    setVoltas([])
    setIndice(0)
    setRodando(false)

    try {
      const circuito = circuits.find((c) => String(c.id) === String(idCircuito))
      if (!circuito) throw new Error('Circuito não encontrado no calendário.')

      const career = await careerService.getActiveCareer()
      if (!career) {
        throw new Error(
          'Não há carreira ativa nesta conta. O laboratório usa os pilotos e equipes da carreira — sem ela não há o que simular.',
        )
      }

      // Competidores REAIS da carreira (mesma função que o fim de semana usa).
      // Sem componentes instalados: diferença declarada na tela.
      const competitors = buildCompetitorsList(career, [], null)
      if (competitors.length < 2)
        throw new Error('A carreira não devolveu competidores suficientes.')

      // Mesma seed que o fim de semana usa para este circuito.
      // `Circuit` não tem `ano`: o ano canônico da carreira entra na seed.
      const seed = `${career.master_seed || 'APEX'}_Y${career.current_year || 2026}_R${circuito.id}`
      const qualifying = simulateQualifying(competitors, circuito, seed)
      const corrida = simulateRace(competitors, qualifying.startingGrid, circuito, seed)

      // Replay oficial: é o MESMO que alimenta o mapa 2D do jogo.
      const dados = buildRaceReplay(
        {
          circuit: circuito,
          round: Number(circuito.id) || 1,
          totalLaps: circuito.voltas || 50,
          qualifying,
          race: corrida,
        },
        career,
      )

      // Uma entrada por frame, com a classificação na ordem do frame.
      const montadas: VoltaLab[] = dados.frames.map((frame) => {
        // O mapa 2D usa a volta do LÍDER para posicionar todos; o tempo da
        // volta do líder é o relógio real que o motor produziu.
        const lider = frame.cars[frame.order[0]]
        const duracao = lider?.lapTimeS || dados.referenceLapTimeS
        return {
          lap: frame.lap,
          duracaoLiderS: duracao > 5 ? duracao : dados.referenceLapTimeS,
          liveOrder: frame.order
            .map((driverId) => {
              const c = frame.cars[driverId]
              if (!c) return null
              const r = corrida.results.find((x) => x.driverId === driverId)
              return {
                car: {
                  driverId,
                  position: c.position,
                  gapToLeaderS: c.gapToLeaderS,
                  lapTimeS: c.lapTimeS,
                  status: c.status,
                },
                drv: {
                  id: driverId,
                  nome: r?.driverName ?? driverId,
                  sigla: r?.driverShort ?? driverId.slice(0, 3).toUpperCase(),
                },
                res: {
                  isPlayerTeam: Boolean(r?.isPlayerTeam),
                  teamColor: r?.teamColor ?? '#c8102e',
                  teamId: r?.teamId ?? undefined,
                },
              }
            })
            .filter((x): x is VoltaLab['liveOrder'][number] => x !== null),
        }
      })

      const doJogador = corrida.results.find((r) => r.isPlayerTeam)
      setEquipeJogador(doJogador?.teamName ?? '')
      setReplay(dados)
      setVoltas(montadas)
      setIndice(0)
      setAviso(
        `${montadas.length} voltas do motor real · ${corrida.results.length} carros · vencedor: ${
          corrida.results.find((r) => r.position === 1)?.driverName ?? '—'
        }`,
      )
      setRodando(true)
    } catch (e) {
      setErro(e instanceof Error ? e.message : String(e))
    } finally {
      setCarregando(false)
    }
  }, [])

  // roda ao escolher circuito
  useEffect(() => {
    if (circuitoId) void rodarMotor(circuitoId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [circuitoId])

  /**
   * Relógio: avança um frame quando o tempo real da volta do líder passa.
   * O 3D e o 2D recebem o MESMO frame — não há relógio separado.
   */
  useEffect(() => {
    if (!rodando || voltas.length === 0) return
    const atual = voltas[Math.min(indice, voltas.length - 1)]
    if (!atual) return
    if (indice >= voltas.length - 1) {
      setRodando(false)
      return
    }
    // 1 volta do motor em X segundos reais, dividido pela velocidade escolhida
    const ms = Math.max(120, (atual.duracaoLiderS * 1000) / (8 * velocidade))
    timerRef.current = window.setTimeout(() => {
      setIndice((i) => Math.min(i + 1, voltas.length - 1))
    }, ms)
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [rodando, indice, voltas, velocidade])

  const frameAtual = voltas[Math.min(indice, Math.max(0, voltas.length - 1))]
  const circuitObj = useMemo(() => {
    const c = circuits.find((x) => String(x.id) === String(circuitoId))
    return { id: c?.id ?? 1, nome: c?.nome ?? 'Circuito' }
  }, [circuitoId])

  const currentLap = frameAtual ? frameAtual.lap : 1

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
            Mesmo motor e mesmo resultado do 2D. Página paralela: não grava nada, não oficializa
            nada.
          </p>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-3">
          <div className="min-w-[240px] flex-1 space-y-1">
            <Label className="text-[11px]">Circuito</Label>
            <Select value={circuitoId} onValueChange={setCircuitoId}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Escolha o circuito" />
              </SelectTrigger>
              <SelectContent>
                {circuits.map((c) => (
                  <SelectItem key={String(c.id)} value={String(c.id)}>
                    {c.nome}
                    {c.voltas ? ` · ${c.voltas} voltas` : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="w-[130px] space-y-1">
            <Label className="text-[11px]">Velocidade</Label>
            <Select value={String(velocidade)} onValueChange={(v) => setVelocidade(Number(v))}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0.5">0,5×</SelectItem>
                <SelectItem value="1">1×</SelectItem>
                <SelectItem value="3">3×</SelectItem>
                <SelectItem value="8">8×</SelectItem>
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
              disabled={voltas.length === 0}
              onClick={() => setRodando((r) => !r)}
            >
              {rodando ? <Pause className="mr-1 size-3.5" /> : <Play className="mr-1 size-3.5" />}
              {rodando ? 'Pausar' : 'Seguir'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => void rodarMotor(circuitoId)}
            >
              <RotateCcw className="mr-1 size-3.5" />
              Reiniciar
            </Button>
          </div>

          {voltas.length > 0 && (
            <div className="flex min-w-[240px] flex-1 items-center gap-2">
              <Label className="shrink-0 text-[11px]">Volta</Label>
              <input
                type="range"
                min={0}
                max={voltas.length - 1}
                value={Math.min(indice, voltas.length - 1)}
                onChange={(e) => {
                  setRodando(false)
                  setIndice(Number(e.target.value))
                }}
                className="h-1.5 w-full accent-primary"
              />
              <span className="w-14 shrink-0 text-right text-[11px] tabular-nums">
                {frameAtual ? frameAtual.lap : '—'}/{voltas.length}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {carregando && (
        <Card>
          <CardContent className="p-4 text-sm text-muted-foreground">
            Rodando o motor real com os competidores da carreira ativa…
          </CardContent>
        </Card>
      )}

      {erro && (
        <Card className="border-destructive/40">
          <CardContent className="space-y-1 p-3 text-sm text-destructive">
            <p className="font-semibold">O laboratório não abriu</p>
            <p className="text-xs">{erro}</p>
          </CardContent>
        </Card>
      )}

      {aviso && !erro && (
        <p className="text-[11px] text-muted-foreground">
          {aviso}
          {equipeJogador ? ` · sua equipe: ${equipeJogador}` : ''}
        </p>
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
                {frameAtual && (
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    volta {frameAtual.lap} · {formatarTempoDeVolta(frameAtual.duracaoLiderS)}
                  </span>
                )}
              </div>
              {frameAtual ? (
                // 3D-MOVIMENTO-01: a MESMA duração que o laboratório usa para
                // trocar de passo — o carro percorre a volta no tempo em que a
                // tela fica parada naquela volta.
                <Race3DPanel
                  circuito={circuitObj}
                  liveOrder={frameAtual.liveOrder}
                  currentLap={currentLap}
                  totalLaps={voltas.length}
                  referenceLapTimeS={replay?.referenceLapTimeS ?? 80}
                  lapDurationMs={Math.max(
                    120,
                    ((frameAtual.duracaoLiderS || 80) * 1000) / (8 * velocidade),
                  )}
                  playing={rodando}
                  // 3D-UM-CARRO-01: UM CARRO SÓ, o do jogador. Decisão do dono
                  // ("tira todos os carro e so deixa 1. vamos trabalhar nele e
                  // depois adicionamos os demais"). Para voltar ao campo
                  // completo, troque esta linha por `apenasDriverId={null}`.
                  apenasDriverId={pilotoFoco || null}
                  selectedDriverId={pilotoFoco}
                  onSelectDriver={setPilotoFoco}
                />
              ) : (
                <div className="grid h-[320px] place-items-center text-xs text-muted-foreground">
                  Sem frame do motor.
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
                {frameAtual && (
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    mesmo frame
                  </span>
                )}
              </div>
              {frameAtual ? (
                <div className="flex h-[320px] items-center justify-center p-2 sm:h-[380px]">
                  <CircuitLiveMap
                    circuitObj={circuitObj as never}
                    liveOrder={frameAtual.liveOrder as never}
                    currentLap={currentLap}
                    totalLaps={voltas.length}
                    referenceLapTimeS={replay?.referenceLapTimeS ?? 80}
                    selectedDriverId={pilotoFoco}
                    onSelectDriver={setPilotoFoco}
                  />
                </div>
              ) : (
                <div className="grid h-[320px] place-items-center text-xs text-muted-foreground">
                  Sem frame do motor.
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {frameAtual && (
        <Card>
          <CardContent className="p-0">
            <div className="max-h-[260px] overflow-auto">
              <table className="w-full text-[11px]">
                <thead className="sticky top-0 bg-muted/80 backdrop-blur">
                  <tr className="text-left">
                    <th className="px-2 py-1 font-medium">P</th>
                    <th className="px-2 py-1 font-medium">Piloto</th>
                    <th className="px-2 py-1 text-right font-medium">Gap</th>
                    <th className="px-2 py-1 text-right font-medium">Volta</th>
                    <th className="px-2 py-1 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {frameAtual.liveOrder.map((item) => (
                    <tr
                      key={item.car.driverId}
                      onClick={() => setPilotoFoco(item.car.driverId)}
                      className={`cursor-pointer border-t border-border/40 hover:bg-muted/50 ${
                        pilotoFoco === item.car.driverId ? 'bg-muted/70' : ''
                      }`}
                    >
                      <td className="px-2 py-0.5 tabular-nums">{item.car.position}</td>
                      <td className="px-2 py-0.5">
                        <span className="flex items-center gap-1.5">
                          <span
                            className="inline-block size-2 rounded-full"
                            style={{ backgroundColor: item.res.teamColor }}
                          />
                          {item.drv.nome}
                          {item.res.isPlayerTeam && (
                            <span className="rounded bg-primary/15 px-1 text-[9px] text-primary">
                              eu
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-2 py-0.5 text-right tabular-nums">
                        {item.car.position === 1 ? '—' : `+${item.car.gapToLeaderS.toFixed(1)}s`}
                      </td>
                      <td className="px-2 py-0.5 text-right tabular-nums">
                        {item.car.lapTimeS.toFixed(3)}
                      </td>
                      <td className="px-2 py-0.5">{item.car.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <p className="text-[11px] text-muted-foreground">
        Motor: <code>simulateQualifying</code> + <code>simulateRace</code> de{' '}
        <code>raceEngine.ts</code>, com os competidores da carreira ativa. As duas telas leem o
        mesmo frame de <code>buildRaceReplay</code> — não há cálculo de posição próprio no 3D.
        Limite declarado: esta página não carrega as peças instaladas do carro, então o número pode
        diferir do fim de semana oficial. Nada aqui grava, oficializa ou cria recibo.
      </p>
    </div>
  )
}
