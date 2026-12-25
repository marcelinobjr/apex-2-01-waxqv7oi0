/**
 * APEX GP Manager 2.0 — StartLightsPanel (RACE-PROCEDURE-01, 25/12/2026)
 *
 * O SEMÁFORO DE LARGADA, VISÍVEL E HONESTO.
 *
 * PEDIDO DO DONO:
 *   "o semáforo vermelho acendendo as luzes e apagando para a largada (lembrando
 *    que tem volta de apresentação e se vc quiser parar nos boxes para novos
 *    ajustes ou troca de pneus vc larga dos boxes, por ultimo)"
 *
 * O QUE ESTE PAINEL FAZ
 * ---------------------
 *   1. Mostra os 5 pares de luzes acendendo em sequência e apagando DE UMA VEZ.
 *      Essa é a largada real da F1: não há contagem regressiva, o apagar é o sinal.
 *   2. Antes do semáforo, mostra a VOLTA DE APRESENTAÇÃO e a escolha: entrar nos
 *      boxes agora (ajuste de asa / troca de pneu / reparo) — e largar por último
 *      do pit lane — ou ficar no grid.
 *   3. Diz o PREÇO da escolha em posições, não só "você vai para o fim".
 *
 * O componente não decide nada sozinho: recebe o cronograma do
 * `raceStartProcedureService` e avisa o pai quando o semáforo apaga.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  AlertTriangle,
  CheckCircle2,
  Flag,
  Settings2,
  ShieldAlert,
  Timer,
  Wrench,
} from 'lucide-react'
import {
  buildStartSequence,
  hasLightsOut,
  lightsAtElapsed,
  preStartOptions,
  START_LIGHT_PAIRS,
  type FormationLapState,
  type PitAction,
} from '@/services/raceStartProcedureService'

interface StartLightsPanelProps {
  /** Semente da corrida — garante que o mesmo GP tem sempre a mesma largada. */
  seed: string
  /** Posição no grid conquistada na classificação (1 = pole). */
  qualifyingPosition: number
  /** Nome curto do piloto, para o texto. */
  driverShort: string
  /** O jogador já decidiu entrar nos boxes antes da apresentação? */
  formation: FormationLapState
  /** Quantos carros largam dos boxes (inclui este, se for o caso). */
  pitLaneCount: number
  /** Total de carros no grid. */
  gridSize: number
  /** Chamado quando o semáforo apaga — a corrida pode começar. */
  onLightsOut: () => void
  /** Chamado quando o jogador escolhe ir aos boxes antes da apresentação. */
  onPitForSetup: (action: PitAction) => void
  /** Chamado quando o jogador confirma que vai para a volta de apresentação. */
  onStartFormationLap: () => void
  /** A corrida já estava em andamento ao abrir a tela (retomada). */
  alreadyStarted?: boolean
}

/** Um par de luzes do semáforo: dois círculos vermelhos por par. */
const LightPair: React.FC<{ on: boolean; index: number }> = ({ on, index }) => (
  <div className="flex flex-col items-center gap-1">
    <div className="flex gap-1">
      <span
        className={`w-6 h-6 md:w-8 md:h-8 rounded-full border-2 transition-all duration-150 ${
          on
            ? 'bg-red-500 border-red-300 shadow-[0_0_18px_6px_rgba(239,68,68,0.65)]'
            : 'bg-red-950/60 border-red-900/60'
        }`}
      />
      <span
        className={`w-6 h-6 md:w-8 md:h-8 rounded-full border-2 transition-all duration-150 ${
          on
            ? 'bg-red-500 border-red-300 shadow-[0_0_18px_6px_rgba(239,68,68,0.65)]'
            : 'bg-red-950/60 border-red-900/60'
        }`}
      />
    </div>
    <span className="text-[9px] font-mono text-slate-500">{index}</span>
  </div>
)

export const StartLightsPanel: React.FC<StartLightsPanelProps> = ({
  seed,
  qualifyingPosition,
  driverShort,
  formation,
  pitLaneCount,
  gridSize,
  onLightsOut,
  onPitForSetup,
  onStartFormationLap,
  alreadyStarted = false,
}) => {
  // O cronograma é determinístico: mesma seed, mesma largada. Memorizado para
  // não ser recalculado a cada render (o que mudaria a pausa do semáforo).
  const sequence = useMemo(() => buildStartSequence(seed), [seed])

  const [elapsedMs, setElapsedMs] = useState(0)
  const [running, setRunning] = useState(false)
  const [fired, setFired] = useState(false)
  const startedAtRef = useRef<number | null>(null)
  const firedRef = useRef(false)

  // A volta de apresentação é o que libera o semáforo.
  const pitted = formation.pitted
  const options = useMemo(() => preStartOptions(formation), [formation])

  // Relógio do semáforo. `requestAnimationFrame` porque o apagar tem de ser
  // percebido no instante exato — um `setInterval` de 100ms erraria por até
  // um décimo, e o apagar é justamente o sinal.
  useEffect(() => {
    if (!running) return
    let raf = 0
    const tick = () => {
      if (startedAtRef.current === null) startedAtRef.current = performance.now()
      const dt = performance.now() - startedAtRef.current
      setElapsedMs(dt)
      if (hasLightsOut(sequence, dt) && !firedRef.current) {
        firedRef.current = true
        setFired(true)
        setRunning(false)
        onLightsOut()
        return
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [running, sequence, onLightsOut])

  const lights = lightsAtElapsed(sequence, elapsedMs)
  const allOn = lights.every((l) => l.on)
  const anyOn = lights.some((l) => l.on)

  // Posição de largada efetiva depois do pit lane.
  const finalPosition = pitted ? gridSize : Math.max(1, qualifyingPosition)

  if (alreadyStarted) return null

  return (
    <div className="rounded-2xl border border-slate-700/60 bg-slate-950/80 overflow-hidden">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Flag className="w-4 h-4 text-red-400" />
          <span className="text-xs font-black tracking-widest text-slate-200 uppercase">
            Procedimento de largada
          </span>
        </div>
        <Badge
          variant="outline"
          className={`font-mono text-[10px] ${
            fired
              ? 'border-emerald-400/60 text-emerald-300'
              : anyOn
                ? 'border-red-400/60 text-red-300'
                : 'border-slate-600 text-slate-400'
          }`}
        >
          {fired
            ? 'LARGADA LIBERADA'
            : allOn
              ? 'LUZES ACESAS'
              : anyOn
                ? 'ACENDENDO'
                : 'LUZES APAGADAS'}
        </Badge>
      </div>

      <div className="px-4 py-4 space-y-4">
        {/* O semáforo */}
        <div className="flex items-center justify-center gap-3 md:gap-4 rounded-xl bg-black/70 border border-slate-800 py-4">
          {Array.from({ length: START_LIGHT_PAIRS }).map((_, i) => (
            <LightPair key={i} on={Boolean(lights[i]?.on)} index={i + 1} />
          ))}
        </div>

        {/* Estado e ação — muda conforme a fase */}
        {fired ? (
          <div className="flex items-start gap-2 rounded-lg border border-emerald-500/50 bg-emerald-500/10 p-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-xs text-emerald-100 font-mono">
              Luzes apagadas — corrida liberada. {driverShort} larga em{' '}
              <strong>P{finalPosition}</strong>
              {pitted && ' (do pit lane, atrás de todo o grid)'}.
            </p>
          </div>
        ) : !formation.formationLapStarted ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-2">
            <p className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
              <Settings2 className="w-3.5 h-3.5" /> Volta de apresentação ainda não começou
            </p>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Este é o último momento para ir aos boxes. Quem entra agora{' '}
              <strong className="text-amber-200">larga por último, do pit lane</strong> — sai atrás
              de todo o grid, independente da classificação.
            </p>
            <div className="text-[11px] font-mono text-slate-400">
              Sua posição no grid: <strong className="text-white">P{qualifyingPosition}</strong>
              {' · '}
              Se entrar nos boxes: <strong className="text-amber-300">P{gridSize}</strong>
              <span className="text-slate-500">
                {' '}
                (perde {Math.max(0, gridSize - qualifyingPosition)} posições)
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-[11px] gap-1.5 border-slate-600"
                onClick={() => onPitForSetup('FRONT_WING')}
              >
                <Wrench className="w-3.5 h-3.5" /> Ajustar asa
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-[11px] gap-1.5 border-slate-600"
                onClick={() => onPitForSetup('TYRES')}
              >
                <Timer className="w-3.5 h-3.5" /> Trocar pneus
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-[11px] gap-1.5 border-slate-600"
                onClick={() => onPitForSetup('REPAIR')}
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Reparar dano
              </Button>
            </div>
            <Button
              size="sm"
              className="h-8 text-[11px] w-full font-bold gap-1.5 mt-1"
              onClick={onStartFormationLap}
            >
              <Flag className="w-3.5 h-3.5" /> Sair para a volta de apresentação
            </Button>
          </div>
        ) : pitted ? (
          <div className="flex items-start gap-2 rounded-lg border border-sky-500/50 bg-sky-500/10 p-3">
            <Wrench className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <p className="text-xs text-sky-100 font-mono">
              Ajuste feito nos boxes. Você larga em <strong>P{finalPosition}</strong>, atrás de todo
              o grid, quando as luzes apagarem.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-lg border border-red-500/40 bg-red-500/5 p-3">
              <p className="text-xs font-bold text-red-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5" /> Volta de apresentação em andamento
              </p>
              <p className="text-[11px] text-slate-300 mt-1 leading-relaxed">
                {options.pitLaneClosedReason}
              </p>
            </div>
            {!running && (
              <Button
                size="sm"
                className="h-9 w-full font-black gap-1.5 bg-red-600 hover:bg-red-500 text-white"
                onClick={() => {
                  startedAtRef.current = null
                  setElapsedMs(0)
                  setRunning(true)
                }}
              >
                <Timer className="w-4 h-4" /> Acender o semáforo
              </Button>
            )}
            {running && (
              <p className="text-[11px] font-mono text-slate-400 text-center">
                Aguarde — quando as cinco luzes apagarem, a corrida larga.
              </p>
            )}
          </>
        )}

        {/* Quem larga dos boxes: informação honesta, sempre visível */}
        {pitLaneCount > 0 && !fired && (
          <p className="text-[10px] font-mono text-slate-500 text-center">
            {pitLaneCount} carro{pitLaneCount > 1 ? 's' : ''} largando do pit lane neste GP
          </p>
        )}
      </div>
    </div>
  )
}

export default StartLightsPanel
