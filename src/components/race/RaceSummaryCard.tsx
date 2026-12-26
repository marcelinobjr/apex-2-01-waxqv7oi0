/**
 * APEX GP Manager 2.0 — RaceSummaryCard (RACE-SUMMARY-01, 25/12/2026)
 *
 * O RESUMO DA CORRIDA, DO PONTO DE VISTA DE QUEM JOGA.
 *
 * PEDIDO DO DONO:
 *   "no final da corrida, quando correr ou simular, seria interessante termos um
 *    resumo da corrida, como aquele que vc fez pra mim da corrida da Austrália"
 *
 * POR QUE NÃO É OUTRA TABELA
 * --------------------------
 * A página de resultado já mostra a classificação dos 22 pilotos. Repetir isso
 * seria a "tela repetitiva" que ele não quer. Este cartão responde outra
 * pergunta: COMO FOI A SUA CORRIDA — de onde saiu, onde chegou, o que cada
 * parada custou em pneu, e se a estratégia funcionou.
 *
 * Cada número vem do que o motor gravou (`stintLedger`, `pitStopsHistory`,
 * `startGridPos`). O que não existe aparece como ausente com motivo, nunca como
 * zero inventado.
 */

import React, { useMemo } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  CircleDot,
  Flag,
  Gauge,
  Info,
  Timer,
  Trophy,
  Users,
} from 'lucide-react'
import {
  buildRaceSummary,
  compoundLabel,
  TYRE_CLIFF_START_PCT,
  type ResumoCarro,
  type ResumoStint,
} from '@/services/raceSummaryService'
import type { InteractiveRaceSessionState } from '@/services/raceInteractiveModel'

interface RaceSummaryCardProps {
  /** Estado interativo gravado na homologação. */
  estado: InteractiveRaceSessionState | null | undefined
  /** Piloto vencedor, para marcar quem ganhou. */
  winnerDriverId?: string | null
  /** Nome do circuito, para o cabeçalho. */
  trackName?: string
  /** Voltas totais da prova. */
  totalLaps?: number
  /**
   * RESUMO-FALLBACK (26/12/2026): resultado oficial, usado quando o evento não
   * gravou `interactiveSessionState`. Sem isto o cartão dizia "indisponível"
   * num GP que tinha classificação completa de 22 pilotos.
   */
  raceResults?: Array<{
    driverId: string
    driverName?: string
    position?: number
    gridPosition?: number
    startPosition?: number
    points?: number
    status?: string
    dnfLap?: number
    dnfReason?: string
  }> | null
  /** Ids dos pilotos da equipe do jogador, para o fallback saber quem mostrar. */
  playerDriverIds?: string[] | null
}

const CORES_COMPOSTO: Record<string, string> = {
  SOFT: 'text-red-400 border-red-500/50 bg-red-500/10',
  MEDIUM: 'text-amber-400 border-amber-500/50 bg-amber-500/10',
  HARD: 'text-zinc-300 border-zinc-400/50 bg-zinc-400/10',
  INTERMEDIATE: 'text-emerald-400 border-emerald-500/50 bg-emerald-500/10',
  WET: 'text-blue-400 border-blue-500/50 bg-blue-500/10',
}

function corDoComposto(c: string | null | undefined): string {
  return (c && CORES_COMPOSTO[c]) || 'text-slate-300 border-slate-600 bg-slate-700/20'
}

/** Barra de desgaste do stint: verde/âmbar/vermelho conforme o veredito. */
const BarraDesgaste: React.FC<{ stint: ResumoStint }> = ({ stint }) => {
  const wear = stint.wearAtEndPct
  if (wear == null) {
    return (
      <span
        className="text-[10px] font-mono text-slate-500"
        title="O motor não registrou o desgaste deste stint"
      >
        desgaste não registrado
      </span>
    )
  }
  const pct = Math.max(0, Math.min(100, wear))
  const cor =
    stint.verdict === 'PASSOU_DO_CLIFF'
      ? 'bg-red-500'
      : stint.verdict === 'DESGASTE_CONTROLADO'
        ? 'bg-amber-400'
        : 'bg-emerald-500'
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className="relative h-2 w-full max-w-[160px] rounded-full bg-slate-800 overflow-hidden">
        <div className={`h-full ${cor}`} style={{ width: `${pct}%` }} />
        {/* Marca do cliff em 70% */}
        <div
          className="absolute top-0 bottom-0 w-px bg-red-400/70"
          style={{ left: `${TYRE_CLIFF_START_PCT}%` }}
          title={`cliff em ${TYRE_CLIFF_START_PCT}%`}
        />
      </div>
      <span className="text-[10px] font-mono text-slate-400 shrink-0">{pct.toFixed(1)}%</span>
    </div>
  )
}

/** Bloco de um carro da equipe do jogador. */
const CarroResumo: React.FC<{ carro: ResumoCarro }> = ({ carro }) => {
  const abandonou = carro.status.startsWith('DNF')
  const ganhou = carro.positionsGained ?? 0
  const subiu = ganhou > 0
  const desceu = ganhou < 0

  return (
    <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
      {/* Cabeçalho do carro */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-black tracking-wider text-foreground uppercase">
              {carro.driverName}
            </span>
            <span className="text-[10px] font-mono text-muted-foreground">
              Carro #{carro.carIndex}
            </span>
            {carro.isWinner && (
              <Badge
                variant="outline"
                className="border-amber-400/60 text-amber-300 text-[9px] gap-1"
              >
                <Trophy className="w-2.5 h-2.5" /> VENCEU
              </Badge>
            )}
            {abandonou && (
              <Badge variant="outline" className="border-red-500/60 text-red-300 text-[9px]">
                ABANDONOU{carro.dnfLap ? ` · V${carro.dnfLap}` : ''}
              </Badge>
            )}
            {/* TYRE-PUNCTURE-AT-100: furo por desgaste total tem selo próprio —
                é consequência da estratégia, não azar de pista. */}
            {carro.punctures.some((p) => p.porDesgasteTotal) && (
              <Badge
                variant="outline"
                className="border-red-500/70 bg-red-500/15 text-red-200 text-[9px] gap-1"
                title="O pneu chegou a 100% de desgaste e furou"
              >
                <AlertTriangle className="w-2.5 h-2.5" /> PNEU ESTOUROU
              </Badge>
            )}
          </div>
          {abandonou && carro.dnfReason && (
            <p className="text-[10px] font-mono text-red-300/80 mt-1">{carro.dnfReason}</p>
          )}
          {carro.punctures.length > 0 && (
            <div className="mt-1 space-y-0.5">
              {carro.punctures.map((p, i) => (
                <p
                  key={`punc-${p.lap}-${i}`}
                  className="text-[10px] font-mono text-red-300/80 flex items-center gap-1"
                >
                  <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
                  Furo na V{p.lap}
                  {p.sector ? ` · Setor ${p.sector}` : ''}
                  {p.porDesgasteTotal ? ' · desgaste em 100%' : ' · detritos na pista'}
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Posições */}
        <div className="flex items-center gap-3 font-mono">
          <div className="text-right">
            <span className="text-[9px] text-muted-foreground block uppercase">Largada</span>
            <span className="text-sm font-bold text-slate-300">
              {carro.startPosition != null ? `P${carro.startPosition}` : '—'}
            </span>
          </div>
          <span className="text-muted-foreground">→</span>
          <div className="text-right">
            <span className="text-[9px] text-muted-foreground block uppercase">Chegada</span>
            <span className="text-sm font-black text-foreground">
              {abandonou ? 'DNF' : carro.finishPosition != null ? `P${carro.finishPosition}` : '—'}
            </span>
          </div>
          {carro.positionsGained != null && (
            <Badge
              variant="outline"
              className={`text-[10px] gap-0.5 ${
                subiu
                  ? 'border-emerald-500/60 text-emerald-300'
                  : desceu
                    ? 'border-red-500/60 text-red-300'
                    : 'border-slate-600 text-slate-400'
              }`}
            >
              {subiu ? (
                <ArrowUpRight className="w-3 h-3" />
              ) : desceu ? (
                <ArrowDownRight className="w-3 h-3" />
              ) : (
                <CircleDot className="w-3 h-3" />
              )}
              {subiu ? `+${ganhou}` : ganhou === 0 ? '0' : ganhou}
            </Badge>
          )}
        </div>
      </div>

      {/* Stints e desgaste */}
      {carro.stints.length > 0 ? (
        <div className="space-y-1.5">
          <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground">
            Pneus por stint
          </span>
          {carro.stints.map((s, i) => (
            <div
              key={`${s.compound}-${s.startLap}-${i}`}
              className="flex items-center gap-2 flex-wrap text-[11px] font-mono"
            >
              <Badge variant="outline" className={`${corDoComposto(s.compound)} text-[9px] px-1.5`}>
                {compoundLabel(s.compound)}
              </Badge>
              <span className="text-slate-400">
                V{s.startLap}–V{s.endLap}
              </span>
              <span className="text-slate-500">({s.laps}v)</span>
              <BarraDesgaste stint={s} />
              {s.pacePenaltyAtEndS != null && s.pacePenaltyAtEndS > 0 && (
                <span
                  className={`text-[9px] ${
                    s.verdict === 'PASSOU_DO_CLIFF' ? 'text-red-300' : 'text-amber-300/80'
                  }`}
                  title="Perda por volta só por causa do pneu, no fim deste stint"
                >
                  −{s.pacePenaltyAtEndS.toFixed(2)}s/volta
                </span>
              )}
              {s.verdict === 'PASSOU_DO_CLIFF' && (
                <span className="text-[9px] text-red-300 flex items-center gap-0.5">
                  <AlertTriangle className="w-2.5 h-2.5" /> além do cliff
                </span>
              )}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5">
          <Info className="w-3 h-3" /> O motor não registrou o livro de pneus desta corrida.
        </p>
      )}

      {/* Paradas */}
      {carro.pitStops.length > 0 && (
        <div className="space-y-1">
          <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground">
            Paradas
          </span>
          {carro.pitStops.map((p, i) => (
            <div
              key={`pit-${p.lap}-${i}`}
              className="flex items-center gap-2 flex-wrap text-[10px] font-mono text-slate-400"
            >
              <Timer className="w-3 h-3 text-slate-500" />
              <span className="text-slate-300 font-bold">V{p.lap}</span>
              <span>
                {compoundLabel(p.previousCompound)} → {compoundLabel(p.installedCompound)}
              </span>
              <span className="text-slate-500">perda {p.totalLossS.toFixed(1)}s</span>
              {p.isDoubleStack && (
                <span className="text-amber-300 flex items-center gap-0.5">
                  <Users className="w-2.5 h-2.5" /> dupla (+{p.waitingTimeS.toFixed(1)}s de espera)
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export const RaceSummaryCard: React.FC<RaceSummaryCardProps> = ({
  estado,
  winnerDriverId,
  trackName,
  totalLaps,
  raceResults,
  playerDriverIds,
}) => {
  const resumo = useMemo(
    () =>
      buildRaceSummary(estado, {
        winnerDriverId,
        raceResults,
        playerDriverIds,
        totalLaps,
      }),
    [estado, winnerDriverId, raceResults, playerDriverIds, totalLaps],
  )

  if (!resumo.disponivel) {
    return (
      <div className="rounded-2xl border border-border/50 bg-card/40 p-4 flex items-start gap-2.5">
        <Info className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
        <div>
          <p className="text-xs font-bold text-foreground">Resumo da corrida</p>
          <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
            {resumo.motivoIndisponivel}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-primary/30 bg-gradient-to-b from-primary/5 to-transparent overflow-hidden">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border/40">
        <div className="flex items-center gap-2">
          <Gauge className="w-4 h-4 text-primary" />
          <span className="text-xs font-black tracking-widest text-foreground uppercase">
            Resumo da sua corrida
          </span>
        </div>
        <span className="text-[10px] font-mono text-muted-foreground">
          {trackName ? `${trackName} · ` : ''}
          {resumo.totalLaps || totalLaps || 0} voltas
        </span>
      </div>

      <div className="p-4 space-y-3">
        {/* RESUMO-FALLBACK: quando o evento não gravou o estado ao vivo, o
            cartão usa o resultado oficial e DIZ que o detalhe de pneu não foi
            registrado — em vez de mostrar porcentagem inventada. */}
        {resumo.origem === 'RESULTADO' && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 flex items-start gap-2">
            <Info className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
            <p className="text-[10px] font-mono text-amber-100 leading-snug">
              Este evento não registrou o detalhamento ao vivo da corrida. O resumo abaixo vem do
              resultado oficial: posições, abandono e a leitura da corrida. Pneu, paradas e desgaste
              não foram gravados nesta prova.
            </p>
          </div>
        )}

        {/* A lição, em destaque */}
        {resumo.licao && (
          <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 flex items-start gap-2">
            <Flag className="w-4 h-4 text-sky-400 mt-0.5 shrink-0" />
            <p className="text-[11px] text-sky-100 leading-relaxed">{resumo.licao}</p>
          </div>
        )}

        {/* Um bloco por carro */}
        {resumo.carros.map((c) => (
          <CarroResumo key={c.driverId} carro={c} />
        ))}

        {/* Nota da curva, para o número não ficar solto */}
        <p className="text-[10px] font-mono text-muted-foreground flex items-start gap-1.5 pt-1">
          <CheckCircle2 className="w-3 h-3 mt-0.5 shrink-0 text-emerald-400/70" />
          Até 30% de desgaste o pneu não custa tempo. De 30% a {TYRE_CLIFF_START_PCT}% a perda é de
          0,015s por ponto. A partir de {TYRE_CLIFF_START_PCT}% — que já é o primeiro ponto caro —
          ela quadruplica (0,06s por ponto): é o cliff.
        </p>
      </div>
    </div>
  )
}

export default RaceSummaryCard
