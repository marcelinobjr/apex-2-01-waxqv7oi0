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
 * e o apagar de todos juntos. Nada disso era desenhado — o module existia e a tela
 * nunca chamava. Este componente é a tela que faltava.
 *
 * A ORDEM DO ESPETÁCULO
 * ---------------------
 *   1. GRID      — carros parados nas posições de largada, semáforo apagado.
 *   2. FORMATION — volta de apresentação: texto de status e a instrução de que os
 *                  boxes estão fechados.
 *   3. LIGHTS    — os 5 pares acendem em sequência e apagam juntos: a largada.
 *
 * O componente NÃO simula nada: ele recebe o cronograma (`StartSequence`) e o
 * instante decorrido. Quem controla o relógio é a página. Assim a mesma sequência
 * vale para pausa, recarga e replay — o determinismo fica no serviço, não aqui.
 */

import { useMemo } from 'react'
import { Flag, Timer } from 'lucide-react'
import {
  START_LIGHT_PAIRS,
  lightsAtElapsed,
  hasLightsOut,
  type StartSequence,
  type FormationLapState,
  formatFormationLapStatus,
} from '@/services/raceStartProcedureService'

export type FaseDeLargada = 'GRID' | 'FORMATION' | 'LIGHTS' | 'RACING'

export interface StartLightsPanelProps {
  /** Cronograma determinístico vindo de `buildStartSequence(seed)`. */
  sequence: StartSequence
  /** Milissegundos desde o início da sequência do semáforo. */
  elapsedMs: number
  /** Fase atual do espetáculo. */
  fase: FaseDeLargada
  /** Estado da volta de apresentação (para o texto de status). */
  formation: FormationLapState
  /** Posição de largada de cada carro do jogador, para desenhar o grid. */
  gridDoJogador: Array<{ driverShort: string; posicao: number; cor?: string }>
  className?: string
}

/** Um par de luzes. Vermelho vivo quando aceso; apagado quando não. */
function ParDeLuzes({ on, indice }: { on: boolean; indice: number }) {
  return (
    <div
      className="flex flex-col items-center gap-1"
      title={`Luz ${indice} de ${START_LIGHT_PAIRS}`}
    >
      <div
        className={`w-7 h-7 sm:w-9 sm:h-9 rounded-full border-2 transition-all duration-150 ${
          on
            ? 'bg-red-500 border-red-300 shadow-[0_0_14px_4px_rgba(239,68,68,0.75)]'
            : 'bg-zinc-900 border-zinc-700 shadow-inner'
        }`}
      />
      <div
        className={`w-7 h-7 sm:w-9 sm:h-9 rounded-full border-2 transition-all duration-150 ${
          on
            ? 'bg-red-500 border-red-300 shadow-[0_0_14px_4px_rgba(239,68,68,0.75)]'
            : 'bg-zinc-900 border-zinc-700 shadow-inner'
        }`}
      />
    </div>
  )
}

export function StartLightsPanel({
  sequence,
  elapsedMs,
  fase,
  formation,
  gridDoJogador,
  className = '',
}: StartLightsPanelProps) {
  const luzes = useMemo(() => lightsAtElapsed(sequence, elapsedMs), [sequence, elapsedMs])
  const apagou = hasLightsOut(sequence, elapsedMs)
  const acesas = luzes.filter((l) => l.on).length

  // Etiqueta da fase, em português, para o painel não depender de tradução.
  const rotulo =
    fase === 'GRID'
      ? 'GRID FORMADO'
      : fase === 'FORMATION'
        ? 'VOLTA DE APRESENTAÇÃO'
        : fase === 'LIGHTS'
          ? apagou
            ? 'LARGADA!'
            : 'SEMÁFORO'
          : 'CORRIDA'

  const corDaFase =
    fase === 'LIGHTS' && apagou
      ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
      : fase === 'LIGHTS'
        ? 'border-red-500/70 bg-red-500/15 text-red-300'
        : fase === 'FORMATION'
          ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
          : 'border-border/60 bg-card/60 text-foreground'

  return (
    <div
      className={`rounded-2xl border border-border/50 bg-black/70 backdrop-blur p-3 sm:p-4 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-1 rounded border text-[10px] font-black uppercase tracking-wider ${corDaFase}`}
        >
          <Flag className="w-3 h-3" /> {rotulo}
        </span>
        {fase === 'LIGHTS' && !apagou && (
          <span className="text-[10px] font-mono text-muted-foreground">
            {acesas}/{START_LIGHT_PAIRS} acesas
          </span>
        )}
        {fase === 'LIGHTS' && apagou && (
          <span className="text-[10px] font-mono text-emerald-300 font-bold">LUZES APAGADAS</span>
        )}
      </div>

      {/* O semáforo: 5 pares, apaga tudo junto */}
      <div className="flex items-end justify-center gap-2 sm:gap-3 py-2">
        {luzes.map((l) => (
          <ParDeLuzes key={l.index} on={l.on} indice={l.index} />
        ))}
      </div>

      {/* Grid do jogador — "os carros param nas posições iniciais" */}
      {gridDoJogador.length > 0 && fase !== 'FORMATION' && (
        <div className="flex items-center justify-center gap-3 pt-1 pb-0.5">
          {gridDoJogador.map((g) => (
            <div
              key={g.driverShort}
              className="flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded border border-border/40 bg-black/50"
            >
              <span className="text-muted-foreground">P{g.posicao}</span>
              <span className="font-bold" style={g.cor ? { color: g.cor } : undefined}>
                {g.driverShort}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Texto de status da volta de apresentação */}
      {fase === 'FORMATION' && (
        <p className="text-[10px] font-mono text-amber-300/90 text-center flex items-center justify-center gap-1.5">
          <Timer className="w-3 h-3" /> {formatFormationLapStatus(formation)}
        </p>
      )}
      {fase === 'GRID' && (
        <p className="text-[10px] font-mono text-muted-foreground text-center">
          Carros nas posições de largada. O semáforo vai acender em seguida.
        </p>
      )}
      {fase === 'LIGHTS' && !apagou && (
        <p className="text-[10px] font-mono text-muted-foreground text-center">
          Quando todas acenderem, apagam juntas — é a largada.
        </p>
      )}
    </div>
  )
}

export default StartLightsPanel
