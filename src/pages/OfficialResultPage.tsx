import React, { useEffect, useState, useMemo } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import {
  Trophy,
  Flag,
  Timer,
  ChevronLeft,
  RotateCcw,
  ArrowRight,
  RefreshCw,
  Award,
  Zap,
  Calendar,
  AlertCircle,
  FileText,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'
import pb from '@/lib/pocketbase/client'
import { SessionSaveOverlay } from '@/components/weekend/SessionSaveOverlay'
import { circuits, drivers, teams, findCanonicalDriver, type Circuit } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
// DRIVER-FACE-ZOOM-01 (27/12/2026): retrato enquadrado no rosto.
import { DriverFace } from '@/components/race/DriverFace'
import { buildRaceSummary, compoundLabel } from '@/services/raceSummaryService'
import {
  formatRaceLapTime,
  formatRaceGap,
  fromPersistedReplay,
  type RaceReplayData,
} from '@/services/raceReplay'
import type { SeasonEventRecord, SeasonRecord, EventResultPayload } from '@/services/teamManagement'
// LOAD-PAYLOAD-01: a projeção da lista de eventos mora no serviço (valor, não tipo).
import { teamManagementService } from '@/services/teamManagement'
import { computeOfficialStandingsUpToRound } from '@/services/officialStandingsHistory'
import { weekendStateService } from '@/services/weekendStateService'
// SCORING-FL (26/12/2026): a tela precisa da política REAL para não prometer
// um ponto de volta rápida que o campeonato não paga.
import { resolveScoringPolicy } from '@/services/scoringPolicyService'
import type { CareerRecord } from '@/services/career'
import { raceCommandService } from '@/services/raceCommandService'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Wrench } from 'lucide-react'
import { RaceSummaryCard } from '@/components/race/RaceSummaryCard'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

interface RaceResultRow {
  position: number
  driverId: string
  driverName: string
  driverShort?: string
  teamName: string
  totalTimeS: number
  gapToWinnerS: number
  status: string
  classificationStatus?: 'CLASSIFIED' | 'NC'
  classified?: boolean
  points: number
  pitStopsCount?: number
  tyresUsed?: string[]
  dnfReason?: string
  dnfLap?: number
}

export function OfficialResultPage() {
  const { eventId } = useParams<{ eventId: string }>()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isSprintMode = searchParams.get('mode') === 'sprint'

  const [isPersistingTransition, setIsPersistingTransition] = useState(false)
  const [transitionErrorMessage, setTransitionErrorMessage] = useState<string | null>(null)

  const [loading, setLoading] = useState(true)
  const [event, setEvent] = useState<SeasonEventRecord | null>(null)
  const [season, setSeason] = useState<SeasonRecord | null>(null)
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [allEvents, setAllEvents] = useState<SeasonEventRecord[]>([])

  // BUG-RACE-SESSION-CONTAMINATION-01: Estado do banner e modal de repair
  const [isRepairing, setIsRepairing] = useState(false)
  const [showRepairConfirm, setShowRepairConfirm] = useState(false)
  const [isContaminatedEligible, setIsContaminatedEligible] = useState(false)
  const [repairDismissed, setRepairDismissed] = useState(false)

  useEffect(() => {
    let isMounted = true
    const load = async () => {
      if (!eventId) return
      try {
        setLoading(true)
        const ev = await pb.collection('season_events').getOne<SeasonEventRecord>(eventId)
        if (!isMounted) return
        setEvent(ev)

        const [sn, cr, evList] = await Promise.all([
          pb.collection('seasons').getOne<SeasonRecord>(ev.season_id),
          pb.collection('careers').getOne<CareerRecord>(ev.career_id),
          pb.collection('season_events').getFullList<SeasonEventRecord>({
            filter: `career_id = "${ev.career_id}"`,
            sort: 'round',
            // LOAD-PAYLOAD-01 (29/12/2026): este bloco é usado só para montar o
            // quadro "Após Rodada N" (computeOfficialStandingsUpToRound), que lê o
            // resultado homologado de cada evento. Sem projeção, a tela do PÓDIO
            // baixava todos os eventos INTEIROS (3,2 MB na temporada 2026) só para
            // contar pontos. A projeção foi medida: 223 KB.
            fields: teamManagementService.SEASON_EVENTS_LIST_PROJECTION,
          }),
        ])
        if (!isMounted) return
        setSeason(sn)
        setCareer(cr)
        setAllEvents(evList)

        // BUG-RACE-SESSION-CONTAMINATION-01: Verificar se este evento é elegível para repair da R6
        if (ev.round === 6 && !isSprintMode) {
          try {
            const receiptKey = `RACE_OFFICIAL_${ev.career_id}_${ev.season_id}_R6`
            const receipts = await pb.collection('career_receipts').getFullList({
              filter: `career_id = "${ev.career_id}" && idempotency_key ~ "${receiptKey}"`,
              sort: '-created',
            })
            // É elegível se houver recibo com status EXECUTED ou se o evento ainda estiver COMPLETED com homologatedResult
            const hasContaminatedReceipt = receipts.some(
              (r) => r.idempotency_key === receiptKey && r.status !== 'VOIDED',
            )
            const hasLegacyOfficialResult =
              ev.status === 'COMPLETED' || Boolean((ev.results as any)?.homologatedResult)
            if (hasContaminatedReceipt || hasLegacyOfficialResult) {
              setIsContaminatedEligible(true)
            }
          } catch (_) {
            if (ev.status === 'COMPLETED') {
              setIsContaminatedEligible(true)
            }
          }
        }
      } catch (err) {
        console.error('Erro ao carregar resultado oficial:', err)
        toast.error('Não foi possível carregar o resultado da etapa.')
      } finally {
        if (isMounted) setLoading(false)
      }
    }
    load()
    return () => {
      isMounted = false
    }
  }, [eventId])

  const circuitObj: Circuit = useMemo(() => {
    if (!event) return circuits[0]
    return circuits.find((c) => c.id === event.circuit_id) || circuits[0]
  }, [event])

  const resultsPayload = event?.results as
    | (EventResultPayload & {
        sprintResult?: import('@/services/weekendModel').SprintRaceResultData
        homologatedSprintResult?: import('@/services/resultAuthorityService').OfficialHomologatedResult
        homologatedResult?: import('@/services/resultAuthorityService').OfficialHomologatedResult
        sprintResults?: RaceResultRow[]
        weekendProgress?: import('@/services/weekendModel').WeekendProgressState & {
          // P0-LEITURA-HOMOLOGADO-01: o fechamento do GP persiste o resultado
          // homologado como `homologatedResult` (não como `homologatedRaceResult`
          // do WeekendProgressState). Apenas tipagem — mesmo acesso tipado da
          // branch da Sprint (homologatedSprintResult), sem mudança de lógica.
          homologatedResult?: import('@/services/resultAuthorityService').OfficialHomologatedResult
        }
      })
    | undefined

  const raceResults: RaceResultRow[] = useMemo(() => {
    if (isSprintMode) {
      // 1. AUTORIDADE CANÔNICA: resultado homologado formal se disponível
      const homologated =
        resultsPayload?.homologatedSprintResult ||
        resultsPayload?.weekendProgress?.homologatedSprintResult
      if (homologated?.classification && homologated.classification.length > 0) {
        // A UI respeita a ordem homologada estrita sem reordenar
        return homologated.classification.map((r) => ({
          position: r.position,
          driverId: r.driverId,
          driverName: r.driverName,
          teamName: r.teamName,
          totalTimeS: r.totalTimeS,
          gapToWinnerS: r.gapToWinnerS,
          status: r.status,
          classificationStatus: r.classificationStatus,
          classified: r.classified,
          points: r.points,
          pitStopsCount: r.pitStopsCount,
          tyresUsed: r.tyresUsed,
          dnfReason: r.dnfReason,
          dnfLap: r.dnfLap,
        }))
      }

      // Fallback para sprintResult canônico existente
      const canonicalSprint =
        resultsPayload?.sprintResult || resultsPayload?.weekendProgress?.sprintResult
      if (canonicalSprint?.results && canonicalSprint.results.length > 0) {
        return canonicalSprint.results.map((r) => ({
          position: r.position,
          driverId: r.driverId,
          driverName: r.driverName,
          teamName: r.teamName,
          totalTimeS: r.totalTimeS,
          gapToWinnerS: r.gapToWinnerS,
          status: r.status,
          points: r.points,
          pitStopsCount: r.pitStopsCount,
          tyresUsed: r.tyresUsed,
          dnfReason: r.dnfReason,
          dnfLap: r.dnfLap,
        }))
      }

      if (resultsPayload?.sprintResults && resultsPayload.sprintResults.length > 0) {
        return resultsPayload.sprintResults
      }
      return []
    }

    // GP PRINCIPAL
    // 1. AUTORIDADE CANÔNICA: homologatedResult se disponível
    // P0-LEITURA-HOMOLOGADO-01: o fechamento do GP (advanceNextRound → homologateOfficialResult
    // via mergeSeasonEventResults) grava o resultado homologado ANINHADO em
    // results.weekendProgress.homologatedResult (padrão idêntico ao da Sprint).
    // A leitura aqui agora cobre os dois caminhos — raiz e aninhado — sem criar
    // segunda fonte de verdade: é o mesmo dado homologado, só muda o caminho.
    if (resultsPayload?.homologatedResult?.classification) {
      return resultsPayload.homologatedResult.classification.map((r) => ({
        position: r.position,
        driverId: r.driverId,
        driverName: r.driverName,
        teamName: r.teamName,
        totalTimeS: r.totalTimeS,
        gapToWinnerS: r.gapToWinnerS,
        status: r.status,
        classificationStatus: r.classificationStatus,
        classified: r.classified,
        points: r.points,
        pitStopsCount: r.pitStopsCount,
        tyresUsed: r.tyresUsed,
        dnfReason: r.dnfReason,
        dnfLap: r.dnfLap,
      }))
    }

    // 2. FALLBACK DE LEITURA ao resultado homologado aninhado (caminho real usado pelo
    // fechamento do GP — Las Vegas R22/2027, evento d1t8e09uj79pzyv)
    const nestedHomologated = resultsPayload?.weekendProgress?.homologatedResult
    if (nestedHomologated?.classification && nestedHomologated.classification.length > 0) {
      return nestedHomologated.classification.map((r) => ({
        position: r.position,
        driverId: r.driverId,
        driverName: r.driverName,
        teamName: r.teamName,
        totalTimeS: r.totalTimeS,
        gapToWinnerS: r.gapToWinnerS,
        status: r.status,
        classificationStatus: r.classificationStatus,
        classified: r.classified,
        points: r.points,
        pitStopsCount: r.pitStopsCount,
        tyresUsed: r.tyresUsed,
        dnfReason: r.dnfReason,
        dnfLap: r.dnfLap,
      }))
    }

    if (!resultsPayload?.raceResults) return []
    return resultsPayload.raceResults
  }, [resultsPayload, isSprintMode])

  // Pódio oficial (3 primeiros)
  const podium = useMemo(() => {
    return raceResults.slice(0, 3)
  }, [raceResults])

  // -------------------------------------------------------------------------
  // RACE-SUMMARY-UI-01 (27/12/2026) — O RESUMO DA CORRIDA, NA TELA.
  //
  // PEDIDO DO DONO: "não está acontecendo o resumo da corrida no seu fim".
  //
  // MEDIDO: `raceSummaryService.buildRaceSummary` existe e está completo desde
  // 25/12 — devolve a lição do GP, os stints com desgaste e perda por volta, as
  // paradas e o selo do pneu. Ele simplesmente NUNCA era chamado por tela
  // nenhuma. Esta é a tela que faltava.
  //
  // A FONTE: o estado interativo quando o evento o guardou; senão, o próprio
  // `raceResults` — o serviço já sabe montar o resumo sem o livro de pneus e
  // marca a ausência como "não registrado", sem inventar zero.
  // -------------------------------------------------------------------------
  const resumoDaCorrida = useMemo(() => {
    try {
      const estadoInterativo =
        (resultsPayload as unknown as { interactiveSessionState?: unknown })
          ?.interactiveSessionState || null
      return buildRaceSummary(estadoInterativo as never, {
        raceResults: raceResults as never,
        totalLaps: Number((resultsPayload as { totalLaps?: number })?.totalLaps) || undefined,
      })
    } catch {
      return null
    }
  }, [resultsPayload, raceResults])

  /**
   * Existe resultado homologado PARA ESTE EVENTO?
   *
   * Não basta a lista de linhas estar preenchida: a página pode renderizar com o
   * payload da corrida sem que a homologação tenha sido gravada no ledger. O selo
   * do topo usa este booleano, para não carimbar "OFICIALIZADO" num GP que nunca
   * foi homologado — foi o que aconteceu depois de uma corrida encerrada sem
   * oficialização.
   */
  const temResultadoOficial = Boolean(
    (resultsPayload as any)?.homologatedResult?.classification?.length ||
    (resultsPayload as any)?.weekendProgress?.homologatedResult?.classification?.length ||
    (isSprintMode
      ? (resultsPayload as any)?.homologatedSprintResult?.classification?.length ||
        (resultsPayload as any)?.weekendProgress?.homologatedSprintResult?.classification?.length
      : false),
  )

  // Replay persistido (se houver dados suficientes)
  const replayData: RaceReplayData | null = useMemo(() => {
    if (!event || !resultsPayload?.replay) return null
    return fromPersistedReplay(resultsPayload.replay, event.circuit_id, event.track_name)
  }, [event, resultsPayload])

  const hasReplay = !!replayData && replayData.frames.length > 0

  // OFFICIAL-RESULT-HISTORY-01 (GRUPO A, 29/11/2026): o quadro "Após Rodada N" é o
  // Mundial COMO ESTAVA ao fim da rodada N — reconstruído do histórico homologado
  // até ela, não os standings atuais da temporada (que representam a rodada mais
  // recente). Somente leitura: nada é persistido aqui.
  // Declarado ANTES do early return abaixo: hook precisa ser incondicional.
  const standingsUpToRound = useMemo(() => {
    if (!event) return null
    return computeOfficialStandingsUpToRound(allEvents, event.season_id, event.round)
  }, [event, allEvents])

  if (loading || !event || !season || !career) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-mono text-sm">
          Carregando resultado oficial persistido...
        </p>
      </div>
    )
  }

  const fastestLap = isSprintMode ? undefined : resultsPayload?.fastestLapDetails

  // SCORING-FL (26/12/2026) — o ponto de volta rápida REALMENTE creditado.
  //
  // Lido do resultado, nunca presumido: a diferença entre os pontos que o
  // piloto recebeu e a tabela base da posição dele é exatamente o bônus de
  // volta rápida (e de pole, quando houver). Zero significa "não foi pago" —
  // e a tela passa a dizer isso.
  // SEM `useMemo` de propósito: aqui o componente já passou por `return`s
  // condicionais acima, e chamar Hook depois deles quebra a regra dos Hooks
  // (o lint reprovou — "Hook is called conditionally"). É conta de dois números,
  // não precisa de memoização.
  const fastestLapPointsAwarded = (() => {
    if (!fastestLap?.driverId) return 0
    const policy = resolveScoringPolicy(career?.rules_frozen)
    const linha = raceResults.find((r) => r.driverId === fastestLap.driverId)
    if (!linha) return 0
    const base =
      linha.position >= 1 && linha.position <= policy.gpPoints.length
        ? policy.gpPoints[linha.position - 1]
        : 0
    const bonus = (Number(linha.points) || 0) - base
    return bonus > 0 ? bonus : 0
  })()

  /** O piloto da volta rápida terminou fora da zona de pontos? */
  const fastestLapOutsidePoints = (() => {
    if (!fastestLap?.driverId) return false
    const linha = raceResults.find((r) => r.driverId === fastestLap.driverId)
    if (!linha) return false
    return (Number(linha.position) || 99) > 10
  })()
  const weather = event.weather || { condition: 'SECO', airTempC: 24, trackTempC: 34 }

  // Sprint: total de voltas da Sprint (~30% do GP)
  const sprintLaps = Math.max(5, Math.ceil((circuitObj.voltas || 50) * 0.3))

  // Próxima etapa do calendário
  const nextEvent = allEvents.find((e) => e.round === event.round + 1)
  const isSeasonEnded = season.status === 'COMPLETED' || !nextEvent

  return (
    <div className="space-y-6 animate-in fade-in pb-12 relative">
      <SessionSaveOverlay isSaving={isPersistingTransition} message="Salvando progresso..." />

      {/* BUG-RACE-SESSION-CONTAMINATION-01: Banner de Reparo da R6 Contaminada */}
      {isContaminatedEligible && !repairDismissed && (
        <div className="bg-amber-950/80 border-2 border-amber-500/70 text-amber-100 p-5 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl shadow-amber-950/40">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center shrink-0 mt-0.5">
              <Wrench className="w-5 h-5 text-amber-300" />
            </div>
            <div className="space-y-1">
              <h3 className="font-extrabold text-base text-amber-200">
                Resultado inconsistente detectado nesta rodada
              </h3>
              <p className="text-xs font-mono text-amber-300/90 leading-relaxed max-w-2xl">
                Foi identificado um resultado oficial incompatível com o estado real da sessão. O
                reparo reabrirá a rodada para nova disputa e removerá os efeitos esportivos do
                resultado contaminado.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => setShowRepairConfirm(true)}
            disabled={isRepairing}
            className="font-bold bg-amber-500 hover:bg-amber-600 text-black shadow-lg shadow-amber-500/20 shrink-0 gap-1.5 self-end sm:self-center"
          >
            <Wrench className="w-4 h-4" />
            {isRepairing ? 'Reparando...' : 'Reparar rodada'}
          </Button>
        </div>
      )}

      {/* Modal de confirmação do reparo */}
      <AlertDialog open={showRepairConfirm} onOpenChange={setShowRepairConfirm}>
        <AlertDialogContent className="border-amber-500/50 bg-zinc-950 text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-amber-400">
              <Wrench className="w-5 h-5" /> Confirmar reparo da rodada
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs font-mono text-muted-foreground space-y-2 pt-2">
              <p>O reparo seguro executará as seguintes ações:</p>
              <ul className="list-disc pl-5 space-y-1 text-zinc-300">
                <li>Invalida o resultado contaminado;</li>
                <li>Remove os pontos correspondentes da classificação;</li>
                <li>Reabre a rodada no Grid;</li>
                <li>Permite disputar a corrida novamente de forma íntegra;</li>
                <li>Não apaga histórico de auditoria (recibo vira VOIDED).</li>
              </ul>
              <p className="pt-2 text-amber-400/90 font-semibold">
                Deseja prosseguir com o reparo agora?
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isRepairing}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={isRepairing}
              className="bg-amber-500 text-black hover:bg-amber-600 font-bold"
              onClick={async (e) => {
                e.preventDefault()
                if (!career || !event || isRepairing) return
                setIsRepairing(true)
                try {
                  const res = await raceCommandService.repairContaminatedRound(career.id, event.id)
                  if (res.success) {
                    toast.success(
                      res.code === 'ALREADY_REPAIRED'
                        ? 'Rodada já estava reparada. Redirecionando para o Grid.'
                        : 'Rodada reparada com sucesso! Redirecionando para o Grid.',
                    )
                    setIsContaminatedEligible(false)
                    setRepairDismissed(true)
                    setShowRepairConfirm(false)
                    // Redireciona para o Hub do Fim de Semana ou Grid da rodada reaberta
                    setTimeout(() => {
                      navigate(`/temporada/fim-de-semana/${event.id}`)
                    }, 500)
                  } else {
                    toast.error(`Falha no reparo: ${res.message}`)
                    setShowRepairConfirm(false)
                  }
                } catch (err: any) {
                  console.error('Erro ao executar reparo:', err)
                  toast.error(`Erro ao disparar reparo: ${err?.message || 'Falha de comunicação'}`)
                  setShowRepairConfirm(false)
                } finally {
                  setIsRepairing(false)
                }
              }}
            >
              {isRepairing ? 'Reparando...' : 'Confirmar e Reparar'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {transitionErrorMessage && (
        <div className="bg-red-950/70 border border-red-500/50 text-red-200 p-4 rounded-xl flex items-center justify-between gap-3 text-xs font-mono">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{transitionErrorMessage}</span>
          </div>
          <Button
            size="sm"
            variant="outline"
            className="border-red-500/60 text-red-300 hover:bg-red-500/20 text-xs shrink-0"
            onClick={() => setTransitionErrorMessage(null)}
          >
            Dispensar
          </Button>
        </div>
      )}

      {/* Header oficial */}
      <div className="border-b border-border/40 pb-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Link to="/temporada">
              <Button variant="ghost" size="sm" className="gap-1 px-2 text-xs">
                <ChevronLeft className="w-4 h-4" /> Temporada
              </Button>
            </Link>
            {/* Este selo dizia OFICIALIZADO sempre, sem condição nenhuma: um GP que
                nunca foi homologado aparecia com o carimbo de oficial. Agora ele
                só é verde quando existe classificação homologada de fato; sem ela,
                o selo declara o que aconteceu em vez de mentir. */}
            <Badge
              variant="outline"
              className={
                !temResultadoOficial
                  ? 'border-red-500/50 text-red-300 bg-red-500/10 font-mono'
                  : isSprintMode
                    ? 'border-cyan-500/50 text-cyan-400 bg-cyan-500/10 font-mono'
                    : 'border-emerald-500/50 text-emerald-400 bg-emerald-500/10 font-mono'
              }
            >
              {!temResultadoOficial
                ? isSprintMode
                  ? 'SPRINT NÃO HOMOLOGADA'
                  : 'GP SEM RESULTADO HOMOLOGADO'
                : isSprintMode
                  ? 'SPRINT OFICIALIZADA · LEDGER FIA'
                  : 'OFICIALIZADO · LEDGER FIA'}
            </Badge>
            <span className="text-xs font-mono text-muted-foreground">
              {isSprintMode
                ? `SPRINT #${String(event.round).padStart(2, '0')} · ${circuitObj.pais}`
                : `GP #${String(event.round).padStart(2, '0')} · ${circuitObj.pais}`}
            </span>
          </div>
          <h1 className="text-3xl font-black tracking-tight mt-1 flex items-center gap-3">
            <Trophy className={`w-7 h-7 ${isSprintMode ? 'text-cyan-400' : 'text-amber-400'}`} />
            {isSprintMode
              ? `RESULTADO OFICIAL — CORRIDA SPRINT: ${event.track_name}`
              : `Resultado Oficial: ${event.track_name}`}
          </h1>
          <p className="text-xs font-mono text-muted-foreground mt-0.5">
            {circuitObj.cidade}, {circuitObj.pais} · {circuitObj.extensaoKm} km ·{' '}
            {isSprintMode ? sprintLaps : circuitObj.voltas} voltas · Clima: {weather.condition} (
            {weather.airTempC}°C ar / {weather.trackTempC}°C pista)
          </p>
        </div>

        {/* Botões de Ação do Fluxo de Corrida */}
        <div className="flex flex-wrap items-center gap-2">
          {isSprintMode ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate(`/temporada/fim-de-semana/${event.id}`)}
                className="gap-1.5 font-bold border-cyan-500/50 text-cyan-400 hover:bg-cyan-500/10"
              >
                <ChevronLeft className="w-4 h-4" /> Hub do Fim de Semana
              </Button>
              <Button
                size="sm"
                disabled={isPersistingTransition}
                onClick={async () => {
                  if (isPersistingTransition) return
                  setIsPersistingTransition(true)
                  setTransitionErrorMessage(null)
                  try {
                    await weekendStateService.advanceStage(event, career, 'Q1')
                    setIsPersistingTransition(false)
                    navigate(`/temporada/fim-de-semana/${event.id}`)
                  } catch (e) {
                    console.error('Erro ao avançar de Resultado Sprint para Q1:', e)
                    setIsPersistingTransition(false)
                    const sanitized =
                      e instanceof Error ? e.message : 'Falha na gravação dos dados.'
                    const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
                    setTransitionErrorMessage(userMsg)
                    toast.error(userMsg)
                  }
                }}
                className="font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-lg shadow-purple-600/20 gap-1.5"
              >
                Avançar para a Classificação (Q1) do GP <ArrowRight className="w-4 h-4" />
              </Button>
            </>
          ) : (
            <>
              {hasReplay ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/temporada/corrida-live/${event.id}`)}
                  className="gap-1.5 font-bold border-primary/50 text-primary hover:bg-primary/10"
                >
                  <RotateCcw className="w-4 h-4" /> Ver Replay da Corrida
                </Button>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled
                  title="Replay indisponível para esta rodada (gravada antes do módulo RACE-LIVE-01)"
                  className="gap-1.5 font-mono text-xs opacity-50 cursor-not-allowed"
                >
                  <RotateCcw className="w-4 h-4" /> Replay Indisponível
                </Button>
              )}

              <Link to="/temporada">
                <Button variant="outline" size="sm" className="font-bold">
                  <Calendar className="w-4 h-4 mr-1.5" /> Calendário & Classificação
                </Button>
              </Link>

              {!isSeasonEnded && (
                <Button
                  size="sm"
                  onClick={() => navigate('/temporada')}
                  className="font-bold bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/20 gap-1.5"
                >
                  Próxima Rodada <ArrowRight className="w-4 h-4" />
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* PÓDIO OFICIAL (3 PRIMEIROS) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* 2º Lugar */}
        <div className="order-2 md:order-1 rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur flex flex-col items-center text-center justify-between">
          <div className="w-full flex justify-between items-center text-xs font-mono text-muted-foreground mb-3">
            <span className="font-bold text-zinc-400">2º LUGAR</span>
            <span className="text-emerald-400 font-bold">
              {isSprintMode ? `+${podium[1]?.points ?? 7} pts` : '+18 pts'}
            </span>
          </div>
          {podium[1] && (
            <>
              {/* DRIVER-FACE-ZOOM-01: retrato enquadrado no ROSTO, não no corpo.
                  A foto original é pôster de corpo inteiro; aqui ela é ampliada
                  em volta do rosto medido. */}
              <DriverFace
                driverId={podium[1].driverId}
                nome={podium[1].driverName}
                size={40}
                corBorda="rgba(161,161,170,0.6)"
                className="shadow-lg mb-3"
              />
              <div className="space-y-1">
                <h3 className="font-extrabold text-base">{podium[1].driverName}</h3>
                <p className="text-xs font-mono text-muted-foreground">{podium[1].teamName}</p>
                <p className="text-xs font-mono text-zinc-400 font-bold">
                  {formatRaceGap(podium[1].gapToWinnerS)}
                </p>
              </div>
            </>
          )}
        </div>

        {/* 1º Lugar — VENCEDOR */}
        <div
          className={`order-1 md:order-2 rounded-2xl border-2 backdrop-blur flex flex-col items-center text-center justify-between shadow-xl ${
            isSprintMode
              ? 'border-cyan-500/60 bg-gradient-to-b from-cyan-500/15 via-card/60 to-card/40 shadow-cyan-500/10'
              : 'border-amber-500/60 bg-gradient-to-b from-amber-500/15 via-card/60 to-card/40 shadow-amber-500/10'
          } p-6`}
        >
          <div className="w-full flex justify-between items-center text-xs font-mono mb-2">
            <Badge
              className={`${isSprintMode ? 'bg-cyan-500' : 'bg-amber-500'} text-black font-extrabold gap-1 text-xs`}
            >
              <Trophy className="w-3.5 h-3.5" />{' '}
              {isSprintMode ? 'VENCEDOR DA SPRINT' : 'VENCEDOR DO GP'}
            </Badge>
            <span
              className={`${isSprintMode ? 'text-cyan-400' : 'text-amber-400'} font-extrabold text-sm`}
            >
              {isSprintMode ? `+${podium[0]?.points ?? 8} pts` : '+25 pts'}
            </span>
          </div>
          {podium[0] && (
            <>
              <DriverFace
                driverId={podium[0].driverId}
                nome={podium[0].driverName}
                size={52}
                corBorda="rgb(251,191,36)"
                destaque
                className="shadow-2xl my-2"
              />
              <div className="space-y-1">
                <h3 className="font-black text-xl text-foreground">{podium[0].driverName}</h3>
                <p className="text-xs font-mono text-muted-foreground font-semibold">
                  {podium[0].teamName}
                </p>
                <p className="text-xs font-mono text-amber-300 font-bold">
                  Tempo total: {formatRaceLapTime(podium[0].totalTimeS)}
                </p>
              </div>
            </>
          )}
        </div>

        {/* 3º Lugar */}
        <div className="order-3 rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur flex flex-col items-center text-center justify-between">
          <div className="w-full flex justify-between items-center text-xs font-mono text-muted-foreground mb-3">
            <span className="font-bold text-amber-600">3º LUGAR</span>
            <span className="text-emerald-400 font-bold">
              {isSprintMode ? `+${podium[2]?.points ?? 6} pts` : '+15 pts'}
            </span>
          </div>
          {podium[2] && (
            <>
              <DriverFace
                driverId={podium[2].driverId}
                nome={podium[2].driverName}
                size={40}
                corBorda="rgba(180,83,9,0.6)"
                className="shadow-lg mb-3"
              />
              <div className="space-y-1">
                <h3 className="font-extrabold text-base">{podium[2].driverName}</h3>
                <p className="text-xs font-mono text-muted-foreground">{podium[2].teamName}</p>
                <p className="text-xs font-mono text-amber-600 font-bold">
                  {formatRaceGap(podium[2].gapToWinnerS)}
                </p>
              </div>
            </>
          )}
        </div>
      </div>

      {/* RACE-SUMMARY-UI-01: O RESUMO DA CORRIDA, logo abaixo do pódio.
          Só aparece quando o serviço conseguiu montar — nunca um card vazio. */}
      {resumoDaCorrida?.disponivel && resumoDaCorrida.carros.length > 0 && (
        <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border/40 flex items-center justify-between gap-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-foreground flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-primary" /> Resumo da Corrida
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              {resumoDaCorrida.totalLaps} voltas
            </span>
          </div>

          {/* A lição do GP: a leitura que o serviço monta do que aconteceu */}
          {resumoDaCorrida.licao && (
            <div className="px-4 py-3 border-b border-border/30 bg-primary/5">
              <p className="text-[11px] font-mono leading-relaxed text-foreground/90">
                {resumoDaCorrida.licao}
              </p>
            </div>
          )}

          <div className="divide-y divide-border/30">
            {resumoDaCorrida.carros.map((carro) => {
              const perdaTotalParadas = carro.pitStops.reduce((acc, p) => acc + p.totalLossS, 0)
              return (
                <div key={carro.driverId} className="p-3 sm:p-4 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <DriverFace driverId={carro.driverId} nome={carro.driverName} size={40} />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-sm leading-tight truncate">
                        {carro.driverName}
                        {carro.isWinner && (
                          <Trophy className="w-3.5 h-3.5 text-amber-400 inline ml-1" />
                        )}
                      </p>
                      <p className="text-[10px] font-mono text-muted-foreground">
                        P{carro.finishPosition ?? '—'}
                        {carro.startPosition !== null ? ` (largou P${carro.startPosition})` : ''}
                        {carro.positionsGained !== null && carro.positionsGained !== 0
                          ? ` · ${carro.positionsGained > 0 ? '+' : ''}${carro.positionsGained}`
                          : ''}
                        {carro.status !== 'FINISHED' ? ` · ${carro.status}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Stints: composto, voltas e desgaste no fim */}
                  {carro.stints.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {carro.stints.map((st, i) => (
                        <span
                          key={`${carro.driverId}-st${i}`}
                          className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-border/40 bg-black/30"
                          title={`${st.laps} voltas · desgaste ${st.wearAtEndPct ?? '—'}%`}
                        >
                          {compoundLabel(st.compound)} {st.laps}v
                          {typeof st.wearAtEndPct === 'number'
                            ? ` · ${Math.round(st.wearAtEndPct)}%`
                            : ''}
                          {typeof st.pacePenaltyAtEndS === 'number' && st.pacePenaltyAtEndS > 0
                            ? ` · +${st.pacePenaltyAtEndS.toFixed(2)}s/v`
                            : ''}
                        </span>
                      ))}
                    </div>
                  )}

                  {carro.pitStops.length > 0 && (
                    <p className="text-[10px] font-mono text-muted-foreground">
                      {carro.pitStops.length} parada{carro.pitStops.length > 1 ? 's' : ''}
                      {perdaTotalParadas > 0 ? ` · ${perdaTotalParadas.toFixed(1)}s no total` : ''}
                    </p>
                  )}

                  {carro.punctures.length > 0 && (
                    <p className="text-[10px] font-mono text-red-300">
                      {carro.punctures.length} furo{carro.punctures.length > 1 ? 's' : ''}:{' '}
                      {carro.punctures.map((p) => `volta ${p.lap}`).join(', ')}
                    </p>
                  )}
                </div>
              )
            })}
          </div>

          {resumoDaCorrida.origem === 'RESULTADO' && (
            <p className="px-4 py-2 text-[9px] font-mono text-muted-foreground border-t border-border/30">
              Este GP foi homologado sem o registro ao vivo: o detalhe de pneu e parada não foi
              gravado naquele evento.
            </p>
          )}
        </div>
      )}

      {/* DESTAQUE VOLTA MAIS RÁPIDA */}
      {fastestLap && (
        <div className="rounded-xl border border-purple-500/40 bg-purple-500/10 p-4 backdrop-blur flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-mono">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-purple-500/20 border border-purple-500/40 flex items-center justify-center shrink-0">
              <Zap className="w-5 h-5 text-purple-300" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-bold text-purple-300 tracking-wider block">
                DHL FASTEST LAP · VOLTA MAIS RÁPIDA
              </span>
              <p className="font-extrabold text-base text-foreground">
                {fastestLap.driverName}{' '}
                <span className="text-xs text-muted-foreground font-normal">
                  ({fastestLap.teamName})
                </span>
              </p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-lg font-black text-purple-300">
              {formatRaceLapTime(fastestLap.timeS)}
            </span>
            <span className="text-[10px] text-muted-foreground block">
              Registrada na volta {fastestLap.lap}
            </span>
            {/* REL/SCORING-FL (26/12/2026) — A TELA MENTIA.
                Ela escrevia "+1 ponto FIA" sempre, mas este campeonato usa a
                política RAPID_2026, com `fastestLapBonus: 0`. Medido no GP do
                Japão: 101 pontos pagos (25+18+15+12+10+8+6+4+2+1), nenhum de
                volta rápida — e o Antonelli (P14) nem entraria no critério,
                porque a FIA só dá o ponto a quem já pontua (Top 10).

                Agora o texto DIZ o que aconteceu de fato, em vez de prometer
                um ponto que não foi creditado. */}
            {fastestLapPointsAwarded > 0 ? (
              <span className="text-[10px] text-emerald-300 block font-bold">
                +{fastestLapPointsAwarded} ponto de volta rápida creditado
              </span>
            ) : fastestLapOutsidePoints ? (
              <span className="text-[10px] text-slate-400 block">
                Fora do Top 10 — o regulamento não dá o ponto
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 block">
                Este campeonato não paga ponto por volta rápida
              </span>
            )}
          </div>
        </div>
      )}

      {/* RACE-SUMMARY-01 (25/12/2026) — RESUMO DA CORRIDA DO JOGADOR.
          Pedido do dono: "seria interessante termos um resumo da corrida, como
          aquele que vc fez pra mim da corrida da Austrália". Fica logo abaixo da
          volta mais rápida e antes da classificação, porque o resumo é a leitura
          da corrida DELE — a tabela dos 22 pilotos já vem em seguida.
          `interactiveSessionState` é o estado gravado pelo motor na homologação:
          é dele que saem stintLedger, paradas e posições de largada/chegada. */}
      {temResultadoOficial && (
        <RaceSummaryCard
          estado={
            (isSprintMode
              ? (resultsPayload as { sprintInteractiveState?: InteractiveRaceSessionState })
                  ?.sprintInteractiveState
              : (resultsPayload as { interactiveSessionState?: InteractiveRaceSessionState })
                  ?.interactiveSessionState) as InteractiveRaceSessionState | undefined
          }
          winnerDriverId={
            isSprintMode
              ? ((resultsPayload as { homologatedSprintResult?: { winnerDriverId?: string } })
                  ?.homologatedSprintResult?.winnerDriverId ?? null)
              : ((resultsPayload as { homologatedResult?: { winnerDriverId?: string } })
                  ?.homologatedResult?.winnerDriverId ?? null)
          }
          trackName={event?.track_name}
          totalLaps={isSprintMode ? undefined : circuitObj?.voltas}
          raceResults={raceResults}
          playerDriverIds={(() => {
            const cfg = career?.teams_config_frozen?.find(
              (tc) => tc.teamId === career?.managed_team_id,
            )
            return [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
          })()}
        />
      )}

      {/* P0-LEITURA-HOMOLOGADO-01: evento COMPLETED sem nenhuma classificação legível
          (raiz nem aninhada) — sinaliza explicitamente; nunca exibe "0 pilotos"
          como se fosse uma classificação válida. */}
      {raceResults.length === 0 && (
        <div className="bg-red-950/70 border border-red-500/50 text-red-200 p-4 rounded-xl flex items-center gap-3 text-xs font-mono">
          <AlertCircle className="w-5 h-5 text-red-400 shrink-0" />
          <span>
            {isSprintMode
              ? 'Resultado da Sprint não disponível no ledger oficial. Nenhuma classificação homologada foi encontrada para esta etapa — procure o suporte; nada foi recalculado nesta tela.'
              : 'Resultado do GP não disponível no ledger oficial. Nenhuma classificação homologada foi encontrada para esta etapa — procure o suporte; nada foi recalculado nesta tela.'}
          </span>
        </div>
      )}

      {/* CLASSIFICAÇÃO COMPLETA DA CORRIDA */}
      <div className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden">
        <div className="px-5 py-4 border-b border-border/40 flex items-center justify-between">
          <h2 className="font-bold text-base flex items-center gap-2">
            <Flag className={`w-4 h-4 ${isSprintMode ? 'text-cyan-400' : 'text-primary'}`} />{' '}
            {isSprintMode
              ? `Classificação Final da Sprint (${raceResults.length} pilotos)`
              : `Classificação Final Oficial (${raceResults.length} pilotos)`}
          </h2>
          <span className="font-mono text-xs text-muted-foreground">
            {isSprintMode
              ? 'Escala FIA Sprint 8-7-6-5-4-3-2-1 · Idempotente'
              : 'Pontuação FIA canônica · Idempotente'}
          </span>
        </div>

        <div className="divide-y divide-border/20 overflow-x-auto">
          {raceResults.map((r) => {
            const drv = drivers.find((d) => d.id === r.driverId)
            // INJURY-LINEUP-07 (15/11/2026) — NOME NUNCA PODE SER UM ID.
            //
            // MEDIDO: a classificação da R14/2027 foi gravada com
            //   driverName: "pil_0003"  e  driverShort: "003"
            // e a tela exibia "pil_0003 (IT)" no lugar de "Kimi Antonelli".
            // A causa foi corrigida na gravação (injuryLineupService), mas o dado
            // já gravado não muda sozinho. Aqui a exibição passa a resolver o nome
            // pelo catálogo canônico SEMPRE que o valor persistido for um ID —
            // assim nenhuma tela deste tipo volta a mostrar referência técnica,
            // nem em resultados antigos.
            const nomeExibido =
              r.driverName && !/^(pil|drv|driver)_\d+$/i.test(String(r.driverName).trim())
                ? r.driverName
                : findCanonicalDriver(r.driverId)?.nome || String(r.driverName || r.driverId)
            const siglaExibida =
              r.driverShort && !/^\d{3}$/.test(String(r.driverShort))
                ? r.driverShort
                : drv?.sigla || findCanonicalDriver(r.driverId)?.sigla || ''
            const isFinished = r.status === 'FINISHED'
            const isDns = r.status === 'DNS'
            const isDnf = !isFinished && !isDns
            const isNc = r.classificationStatus === 'NC'
            const isManagedTeam =
              r.teamName.toLowerCase().includes(career.name.toLowerCase()) ||
              career.teams_config_frozen?.some(
                (tc) =>
                  tc.teamId === career.managed_team_id &&
                  (tc.driver1Id === r.driverId || tc.driver2Id === r.driverId),
              )
            const isFL = fastestLap?.driverId === r.driverId && r.position <= 10

            return (
              <div
                key={r.driverId}
                className={`px-4 py-3 flex items-center gap-3 text-xs font-mono transition-colors ${
                  isManagedTeam ? 'bg-primary/10 border-l-2 border-primary' : 'hover:bg-card/60'
                }`}
              >
                <span
                  className={`w-7 text-center font-black ${
                    isNc
                      ? 'text-zinc-500 font-bold'
                      : r.position === 1
                        ? 'text-amber-400 text-sm'
                        : r.position <= 3
                          ? 'text-foreground font-extrabold'
                          : 'text-muted-foreground'
                  }`}
                >
                  {isNc ? 'NC' : `${r.position}º`}
                </span>

                <img
                  src={assetsResolver.driver(r.driverId)}
                  alt={r.driverName}
                  className="w-8 h-8 rounded-full object-cover border border-border/60 bg-black/40 shrink-0"
                  onError={(e) => {
                    e.currentTarget.src = assetsResolver.driver('')
                  }}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`font-bold truncate ${isManagedTeam ? 'text-primary' : ''}`}>
                      {nomeExibido}
                    </span>
                    {drv?.codigoPais && (
                      <span className="text-[10px] text-muted-foreground">({drv.codigoPais})</span>
                    )}
                    {isManagedTeam && (
                      <Badge className="text-[9px] py-0 px-1 bg-primary text-primary-foreground">
                        Sua Equipe
                      </Badge>
                    )}
                    {isFL && (
                      <Badge className="text-[9px] py-0 px-1 bg-purple-500/20 text-purple-300 border border-purple-500/40">
                        FL (+1)
                      </Badge>
                    )}
                    {isDns && (
                      <Badge className="text-[9px] py-0 px-1 bg-amber-500/20 text-amber-400 border border-amber-500/40">
                        DNS
                      </Badge>
                    )}
                    {isDnf && (
                      <Badge className="text-[9px] py-0 px-1 bg-red-500/20 text-red-400 border border-red-500/40">
                        DNF
                      </Badge>
                    )}
                    {isNc && !isDns && (
                      <Badge
                        className="text-[9px] py-0 px-1 bg-zinc-500/20 text-zinc-400 border border-zinc-500/40"
                        title="Não Classificado: completou menos de 90% da distância do vencedor"
                      >
                        NC (90%)
                      </Badge>
                    )}
                  </div>
                  <span className="text-[11px] text-muted-foreground block truncate">
                    {r.teamName}
                    {isDns && r.dnfReason && (
                      <span className="text-amber-400/90 ml-1.5 font-normal">
                        · Não largou: {r.dnfReason}
                      </span>
                    )}
                    {isDnf && r.dnfReason && (
                      <span className="text-red-400/90 ml-1.5 font-normal">
                        · {r.dnfLap ? `Volta ${r.dnfLap}: ` : ''}
                        {r.dnfReason}
                      </span>
                    )}
                  </span>
                </div>

                {r.tyresUsed && r.tyresUsed.length > 0 && (
                  <div className="hidden md:flex items-center gap-1 shrink-0">
                    {r.tyresUsed.map((cmp, cIdx) => (
                      <span
                        key={cIdx}
                        className="text-[10px] font-bold px-1 py-0.5 rounded border bg-black/40 border-border/40 text-muted-foreground"
                        title={`Pneu: ${cmp}`}
                      >
                        {cmp.charAt(0)}
                      </span>
                    ))}
                  </div>
                )}

                {r.pitStopsCount !== undefined && (
                  <span className="hidden sm:inline text-muted-foreground text-[11px] w-16 text-center">
                    {r.pitStopsCount} {r.pitStopsCount === 1 ? 'pit' : 'pits'}
                  </span>
                )}

                <div className="text-right w-28 shrink-0">
                  <span className="font-extrabold block text-foreground">
                    {isFinished
                      ? r.position === 1
                        ? formatRaceLapTime(r.totalTimeS)
                        : formatRaceGap(r.gapToWinnerS)
                      : isDns
                        ? 'Não Largou'
                        : 'Abandono'}
                  </span>
                </div>

                <div className="text-right w-16 shrink-0">
                  <span
                    className={`font-black text-sm ${
                      r.points > 0 ? 'text-emerald-400' : 'text-muted-foreground/60'
                    }`}
                  >
                    {r.points > 0 ? `+${r.points}` : '0'}
                  </span>
                  <span className="text-[9px] text-muted-foreground block">pts</span>
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* CAMPEONATOS ATUALIZADOS APÓS A ETAPA */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Construtores */}
        <div className="rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-border/40">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" /> Mundial de Construtores Atualizado
            </h3>
            <span className="text-xs font-mono text-muted-foreground">
              Após Rodada {event.round}
            </span>
          </div>
          <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
            {standingsUpToRound?.constructorsStandings?.map((cs, idx) => {
              const isManaged = cs.teamId === career.managed_team_id
              return (
                <div
                  key={cs.teamId}
                  className={`p-2.5 rounded-lg border flex items-center justify-between text-xs font-mono ${
                    isManaged
                      ? 'border-primary bg-primary/15 font-bold'
                      : 'border-border/30 bg-black/40'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 text-center text-muted-foreground font-black">
                      {idx + 1}º
                    </span>
                    <img
                      src={assetsResolver.teamEmblem(cs.teamId)}
                      alt={cs.teamName}
                      className="w-6 h-6 rounded object-cover bg-black/40"
                      onError={(e) => {
                        e.currentTarget.src = assetsResolver.teamEmblem('')
                      }}
                    />
                    <div>
                      <p className="font-bold">{cs.teamName}</p>
                      <span className="text-[10px] text-muted-foreground">{cs.teamCode}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-extrabold text-foreground">{cs.points} pts</span>
                    <span className="text-[10px] text-muted-foreground block">
                      {cs.wins} vitórias · {cs.podiums || 0} pódios
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {/* Pilotos */}
        <div className="rounded-2xl border border-border/50 bg-card/40 p-5 backdrop-blur space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-border/40">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Award className="w-4 h-4 text-primary" /> Mundial de Pilotos Atualizado
            </h3>
            <span className="text-xs font-mono text-muted-foreground">
              Após Rodada {event.round}
            </span>
          </div>
          <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
            {standingsUpToRound?.driversStandings?.map((ds, idx) => {
              const isManagedDriver = career.teams_config_frozen?.some(
                (tc) =>
                  tc.teamId === career.managed_team_id &&
                  (tc.driver1Id === ds.driverId || tc.driver2Id === ds.driverId),
              )
              return (
                <div
                  key={ds.driverId}
                  className={`p-2.5 rounded-lg border flex items-center justify-between text-xs font-mono ${
                    isManagedDriver
                      ? 'border-primary bg-primary/15 font-bold'
                      : 'border-border/30 bg-black/40'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-5 text-center text-muted-foreground font-black">
                      {idx + 1}º
                    </span>
                    <img
                      src={assetsResolver.driver(ds.driverId)}
                      alt={ds.driverName}
                      className="w-6 h-6 rounded-full object-cover bg-black/40"
                      onError={(e) => {
                        e.currentTarget.src = assetsResolver.driver('')
                      }}
                    />
                    <div>
                      <p className="font-bold">{ds.driverName}</p>
                      <span className="text-[10px] text-muted-foreground">{ds.teamName}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-sm font-extrabold text-foreground">{ds.points} pts</span>
                    <span className="text-[10px] text-muted-foreground block">
                      {ds.wins} vit · {ds.podiums || 0} pód
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* AVISO DO FLUXO: A PRÓXIMA RODADA SÓ ABRE APÓS CONFIRMAÇÃO DO JOGADOR */}
      <div className="rounded-xl border border-border/40 bg-card/40 p-4 text-xs font-mono text-muted-foreground flex items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <AlertCircle
            className={`w-4 h-4 ${isSprintMode ? 'text-cyan-400' : 'text-primary'} shrink-0`}
          />
          <span>
            {isSprintMode
              ? 'Os pontos da Corrida Sprint foram creditados canonicamente aos mundiais de Pilotos e Construtores. A classificação para o GP (Q1) está liberada.'
              : `Os pontos e resultados oficiais foram registrados uma única vez de forma canônica e idempotente. A próxima etapa (${
                  nextEvent ? `GP #${nextEvent.round} ${nextEvent.track_name}` : 'Encerramento'
                }) permanece aguardando sua decisão.`}
          </span>
        </div>
        <Button
          disabled={isPersistingTransition}
          onClick={() => {
            if (isSprintMode) {
              if (isPersistingTransition) return
              setIsPersistingTransition(true)
              setTransitionErrorMessage(null)
              ;(async () => {
                try {
                  await weekendStateService.advanceStage(event, career, 'Q1')
                  setIsPersistingTransition(false)
                  navigate(`/temporada/fim-de-semana/${event.id}`)
                } catch (e) {
                  console.error('Erro ao avançar para Q1 do GP:', e)
                  setIsPersistingTransition(false)
                  const sanitized = e instanceof Error ? e.message : 'Falha na gravação dos dados.'
                  const userMsg = `Não foi possível salvar o progresso. Tente novamente. (${sanitized})`
                  setTransitionErrorMessage(userMsg)
                  toast.error(userMsg)
                }
              })()
            } else {
              navigate('/temporada')
            }
          }}
          className={`shrink-0 font-bold ${
            isSprintMode
              ? 'bg-purple-600 hover:bg-purple-700 text-white'
              : 'bg-primary text-primary-foreground'
          }`}
        >
          {isSprintMode ? 'Ir para o Q1 do GP' : 'Próxima Rodada'}
        </Button>
      </div>
    </div>
  )
}
