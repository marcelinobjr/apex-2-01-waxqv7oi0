/**
 * RACE-START-VISUAL-01 (27/12/2026) — O SEMÁFORO DE LARGADA, NA TELA.
 *
 * PEDIDO DO DONO, palavra por palavra:
 *   "no início da corrida, tem a volta de apresentação. depois dela os carros têm
 *    que parar nas posições iniciais, vir os 5 semáforos vermelhos acendendo um
 *    após o outro e quando todos estiverem acesos todos se apagam e ocorre a
 *    largada."
 *
 * O QUE JÁ EXISTIA
 * ----------------
 * `raceStartProcedureService` (25/12/2026) tem a matemática pronta e provada:
 * 5 pares acendendo a cada 1 s, pausa imprevisível de 0,2 a 3 s sorteada da seed,
 * e o apagar de todos juntos. Este componente é a tela.
 *
 * A INTERFACE (contrato com a página)
 * -----------------------------------
 * O componente é o DONO DO RELÓGIO do espetáculo: ele recebe a `seed` e conduz
 * sozinho GRID -> FORMATION -> LIGHTS, avisando a página por `onLightsOut`. Assim
 * a página não precisa de estado nem de laço de animação para isso, e o show não
 * se repete ao pausar ou recarregar (a seed é a mesma e o componente só monta uma
 * vez por corrida, enquanto `currentSimulatedLap === 0`).
 *
 * `onPitForSetup` e `onStartFormationLap` são as duas decisões do jogador ANTES da
 * largada: ir aos boxes (e largar por último, do pit lane) ou sair para a volta de
 * apresentação.
 *
 * NADA AQUI SIMULA A CORRIDA. O ganho de posição e o toque na curva 1 acontecem no
 * motor (`simulateRaceStart`), na volta 1.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Flag, Timer, Wrench, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  START_LIGHT_PAIRS,
  buildStartSequence,
  lightsAtElapsed,
  hasLightsOut,
  formatFormationLapStatus,
  type FormationLapState,
  type PitAction,
} from '@/services/raceStartProcedureService'

export interface StartLightsPanelProps {
  /** Seed da corrida: o cronograma do semáforo é determinístico a partir dela. */
  seed: string
  /** Posição conquistada na classificação (1 = pole), para o texto do grid. */
  qualifyingPosition: number
  /** Sigla do piloto do carro 1. */
  driverShort: string
  /** Estado da volta de apresentação, controlado pela página. */
  formation: FormationLapState
  /** Quantos largam dos boxes. */
  pitLaneCount: number
  /** Quantos carros há no grid. */
  gridSize: number
  /** Chamado quando as 5 luzes apagam — a largada. */
  onLightsOut: () => void
  /** Chamado quando o jogador decide ir aos boxes antes da volta de apresentação. */
  onPitForSetup: (action: PitAction) => void
  /** Chamado quando o jogador inicia a volta de apresentação. */
  onStartFormationLap: () => void
  className?: string
}

type Fase = 'GRID' | 'FORMATION' | 'LIGHTS'

/** Grid parado antes de sair: tempo de leitura da tela. */
const GRID_MS = 2200
/** Duração da animação da volta de apresentação. */
const FORMATION_MS = 3200

/** Um par de luzes do semáforo. Vermelho vivo quando aceso. */
function ParDeLuzes({ on, indice }: { on: boolean; indice: number }) {
  const bolinha = (chave: string) => (
    <div
      key={chave}
      className={`w-7 h-7 sm:w-9 sm:h-9 rounded-full border-2 transition-all duration-150 ${
        on
          ? 'bg-red-500 border-red-300 shadow-[0_0_14px_4px_rgba(239,68,68,0.75)]'
          : 'bg-zinc-900 border-zinc-700'
      }`}
    />
  )
  return (
    <div
      className="flex flex-col items-center gap-1"
      title={`Luz ${indice} de ${START_LIGHT_PAIRS}`}
    >
      {bolinha('a')}
      {bolinha('b')}
    </div>
  )
}

export function StartLightsPanel({
  seed,
  qualifyingPosition,
  driverShort,
  formation,
  pitLaneCount,
  gridSize,
  onLightsOut,
  onPitForSetup,
  onStartFormationLap,
  className = '',
}: StartLightsPanelProps) {
  const sequence = useMemo(() => buildStartSequence(`${seed}_START`), [seed])

  const [fase, setFase] = useState<Fase>('GRID')
  const [relogioMs, setRelogioMs] = useState(0)
  // Guarda para o `onLightsOut` disparar UMA vez, mesmo com re-render.
  const avisouRef = useRef(false)

  // Relógio do espetáculo: começa quando o componente monta e para no apagar.
  useEffect(() => {
    let vivo = true
    let anterior = performance.now()
    let acumulado = 0
    const passo = () => {
      if (!vivo) return
      const agora = performance.now()
      acumulado += agora - anterior
      anterior = agora
      setRelogioMs(acumulado)
      const totalMs = GRID_MS + FORMATION_MS + sequence.totalMs + 800
      if (acumulado < totalMs) requestAnimationFrame(passo)
    }
    const id = requestAnimationFrame(passo)
    return () => {
      vivo = false
      cancelAnimationFrame(id)
    }
  }, [sequence.totalMs])

  // A fase vem do relógio. A volta de apresentação só começa quando passa do grid
  // E o jogador não optou por ir aos boxes (o box cancela a apresentação).
  useEffect(() => {
    if (relogioMs < GRID_MS) {
      setFase('GRID')
      return
    }
    if (relogioMs < GRID_MS + FORMATION_MS) {
      setFase(formation.pitted ? 'LIGHTS' : 'FORMATION')
      return
    }
    setFase('LIGHTS')
  }, [relogioMs, formation.pitted])

  const relogioDoSemaforo = Math.max(0, relogioMs - (GRID_MS + FORMATION_MS))
  const luzes = useMemo(
    () => lightsAtElapsed(sequence, relogioDoSemaforo),
    [sequence, relogioDoSemaforo],
  )
  const apagou = hasLightsOut(sequence, relogioDoSemaforo)
  const acesas = luzes.filter((l) => l.on).length

  // Avisa a página UMA vez, quando as luzes apagam.
  useEffect(() => {
    if (apagou && !avisouRef.current) {
      avisouRef.current = true
      onLightsOut()
    }
  }, [apagou, onLightsOut])

  const rotulo =
    fase === 'GRID'
      ? 'GRID FORMADO'
      : fase === 'FORMATION'
        ? 'VOLTA DE APRESENTAÇÃO'
        : apagou
          ? 'LARGADA!'
          : 'SEMÁFORO'

  const corDaFase = apagou
    ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
    : fase === 'LIGHTS'
      ? 'border-red-500/70 bg-red-500/15 text-red-300'
      : fase === 'FORMATION'
        ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
        : 'border-primary/60 bg-primary/10 text-primary'

  return (
    <div
      className={`rounded-2xl border border-border/50 bg-black/70 backdrop-blur p-3 sm:p-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] font-black uppercase tracking-wider ${corDaFase}`}
        >
          <Flag className="w-3 h-3" /> {rotulo}
        </span>
        <span className="text-[10px] font-mono text-muted-foreground">
          {fase === 'LIGHTS' && !apagou
            ? `${acesas}/${START_LIGHT_PAIRS} acesas`
            : apagou
              ? 'LUZES APAGADAS'
              : `P${qualifyingPosition} · ${gridSize} carros`}
        </span>
      </div>

      {/* Os cinco pares, acendendo em sequência e apagando juntos */}
      <div className="flex items-end justify-center gap-2 sm:gap-3 py-2">
        {luzes.map((l) => (
          <ParDeLuzes key={l.index} on={l.on} indice={l.index} />
        ))}
      </div>

      <p className="text-[10px] font-mono text-center leading-snug">
        {fase === 'GRID' && (
          <span className="text-muted-foreground">
            <strong className="text-foreground">{driverShort}</strong> larga em{' '}
            <strong className="text-foreground">P{qualifyingPosition}</strong>. Os carros estão nas
            posições iniciais.
          </span>
        )}
        {fase === 'FORMATION' && (
          <span className="text-amber-300/90 inline-flex items-center gap-1.5">
            <Timer className="w-3 h-3" /> {formatFormationLapStatus(formation)}
          </span>
        )}
        {fase === 'LIGHTS' && !apagou && (
          <span className="text-red-300/90">
            Quando as cinco acenderem, apagam juntas — é a largada.
          </span>
        )}
        {apagou && (
          <span className="text-emerald-300 font-bold">
            Largada liberada! Quem largar melhor ganha posições.
          </span>
        )}
      </p>

      {/* Decisões do jogador ANTES da largada: boxes ou volta de apresentação */}
      {!apagou && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 pt-2">
          {!formation.formationLapStarted && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-[10px] font-mono gap-1"
              onClick={onStartFormationLap}
            >
              <Play className="w-3 h-3" /> Volta de apresentação
            </Button>
          )}
          {!formation.pitted && !formation.formationLapStarted && (
            <>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[10px] font-mono gap-1 border-amber-500/50 text-amber-300"
                onClick={() => onPitForSetup('FRONT_WING')}
                title="Ajustar a asa antes da volta de apresentação — larga por último, do pit lane"
              >
                <Wrench className="w-3 h-3" /> Asa
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-[10px] font-mono gap-1 border-amber-500/50 text-amber-300"
                onClick={() => onPitForSetup('TYRES')}
                title="Trocar pneus antes da volta de apresentação — larga por último, do pit lane"
              >
                <Wrench className="w-3 h-3" /> Pneus
              </Button>
            </>
          )}
          {pitLaneCount > 0 && (
            <span className="text-[9px] font-mono text-amber-400/80 w-full text-center">
              Você larga do pit lane, atrás de todo o grid.
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export default StartLightsPanel
