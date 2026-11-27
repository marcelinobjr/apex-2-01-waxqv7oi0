/**
 * APEX GP Manager 2.0 — ROOKIE-FP-QUOTA-01A
 * Componente do Contador Regulamentar de Pilotos Novatos em Treinos Livres
 * Exibe: Carro 1: X/2 | Carro 2: Y/2 | Total: Z/4 | Pendências: N | Multa projetada: N × US$ 100.000
 */

import { useState, useEffect } from 'react'
import { GraduationCap, AlertTriangle, CheckCircle2, DollarSign, Car, Info } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import {
  calculateTeamRookieQuotaSummary,
  TeamRookieQuotaSummary,
} from '@/services/rookieQuotaService'
import { rookieQuotaConfigService } from '@/services/rookieQuotaConfigService'

export interface RookieQuotaTrackerCardProps {
  career: CareerRecord
  careerState?: CareerStateRecord | null
  events: SeasonEventRecord[]
  receipts?: Array<import('@/services/career').CareerReceiptRecord | Record<string, unknown>>
  className?: string
}

export function RookieQuotaTrackerCard({
  career,
  careerState,
  events,
  receipts,
  className = '',
}: RookieQuotaTrackerCardProps) {
  const [summary, setSummary] = useState<TeamRookieQuotaSummary | null>(null)
  const [effectiveMaxAge, setEffectiveMaxAge] = useState<number>(22)

  useEffect(() => {
    let isMounted = true
    const evaluate = async () => {
      const config = await rookieQuotaConfigService.getEffectiveConfigForCareer(
        career.id,
        career as never,
      )
      if (!isMounted) return

      setEffectiveMaxAge(config.rookieMaxAge)
      const res = calculateTeamRookieQuotaSummary({
        teamId: career.managed_team_id,
        events,
        career,
        careerState,
        rookieMaxAge: config.rookieMaxAge,
        rookieFpFineUsd: config.rookieFpFineUsd,
        receipts,
      })
      setSummary(res)
    }

    evaluate()
    return () => {
      isMounted = false
    }
  }, [career, careerState, events, receipts])

  if (!summary) {
    return null
  }

  const isCar1Complete = summary.car1Credits >= 2
  const isCar2Complete = summary.car2Credits >= 2
  const isAllComplete = summary.totalPending === 0
  const progressPct = Math.min(
    100,
    Math.round((summary.totalCredits / summary.totalRequired) * 100),
  )

  return (
    <div
      className={`rounded-xl border border-border/50 bg-black/40 p-4 space-y-4 backdrop-blur ${className}`}
    >
      {/* Topo do Card */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-border/30 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <GraduationCap className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h4 className="text-sm font-bold text-white tracking-wide">
                Cota de Pilotos Novatos em TL
              </h4>
              <Badge
                variant="outline"
                className="text-[10px] font-mono border-emerald-500/40 text-emerald-400"
              >
                ≤ {effectiveMaxAge} anos
              </Badge>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Exigência regulamentar: 2 participações por carro (total 4 por temporada).
            </p>
          </div>
        </div>

        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-1.5 cursor-help text-[11px] font-mono text-muted-foreground">
                <Info className="w-3.5 h-3.5 text-muted-foreground" />
                <span>Critérios APEX</span>
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs text-xs bg-neutral-900 border-border text-white">
              <p className="font-bold text-emerald-400 mb-1">Critérios de Elegibilidade:</p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-muted-foreground">
                <li>Idade ≤ {effectiveMaxAge} anos na data da sessão;</li>
                <li>Não ocupar vaga de piloto titular;</li>
                <li>Participar efetivamente do treino livre na pista.</li>
              </ul>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Contadores dos Carros */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Carro 1 */}
        <div className="p-3 rounded-lg border border-border/40 bg-black/30 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
              <Car className="w-3.5 h-3.5 text-blue-400" /> Carro 1
            </span>
            <Badge
              className={
                isCar1Complete
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-mono'
                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs font-mono'
              }
            >
              {summary.car1Credits} / 2
            </Badge>
          </div>
          <div className="flex justify-between items-center text-[10px] text-muted-foreground pt-1">
            <span>Pendência:</span>
            <span
              className={summary.car1Pending > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400'}
            >
              {summary.car1Pending === 0 ? 'Cumprido' : `${summary.car1Pending} sessão`}
            </span>
          </div>
        </div>

        {/* Carro 2 */}
        <div className="p-3 rounded-lg border border-border/40 bg-black/30 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground flex items-center gap-1.5">
              <Car className="w-3.5 h-3.5 text-cyan-400" /> Carro 2
            </span>
            <Badge
              className={
                isCar2Complete
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-xs font-mono'
                  : 'bg-amber-500/10 text-amber-400 border border-amber-500/30 text-xs font-mono'
              }
            >
              {summary.car2Credits} / 2
            </Badge>
          </div>
          <div className="flex justify-between items-center text-[10px] text-muted-foreground pt-1">
            <span>Pendência:</span>
            <span
              className={summary.car2Pending > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400'}
            >
              {summary.car2Pending === 0 ? 'Cumprido' : `${summary.car2Pending} sessão`}
            </span>
          </div>
        </div>

        {/* Total Temporada */}
        <div className="p-3 rounded-lg border border-border/40 bg-black/30 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground">Total Realizado</span>
            <Badge
              variant="outline"
              className={
                isAllComplete
                  ? 'border-emerald-500/50 text-emerald-400 text-xs font-mono'
                  : 'border-border/50 text-white text-xs font-mono'
              }
            >
              {summary.totalCredits} / {summary.totalRequired}
            </Badge>
          </div>
          <div className="flex justify-between items-center text-[10px] text-muted-foreground pt-1">
            <span>Pendências Totais:</span>
            <span
              className={
                summary.totalPending > 0 ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold'
              }
            >
              {summary.totalPending}
            </span>
          </div>
        </div>

        {/* Multa Projetada */}
        <div
          className={`p-3 rounded-lg border space-y-1 ${
            summary.totalPending > 0
              ? 'border-amber-500/40 bg-amber-500/5'
              : 'border-emerald-500/30 bg-emerald-500/5'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-muted-foreground flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5 text-amber-400" /> Multa Projetada
            </span>
            <Badge
              variant="outline"
              className={
                summary.totalPending > 0
                  ? 'border-amber-500/50 text-amber-400 text-xs font-mono'
                  : 'border-emerald-500/50 text-emerald-400 text-xs font-mono'
              }
            >
              US$ {summary.projectedFineUsd.toLocaleString('pt-BR')}
            </Badge>
          </div>
          <p className="text-[10px] text-muted-foreground pt-1">
            {summary.totalPending > 0
              ? `${summary.totalPending} × US$ ${summary.finePerPendingUsd.toLocaleString('pt-BR')} (ao fim da temp.)`
              : 'Nenhuma pendência regulamentar'}
          </p>
        </div>
      </div>

      {/* Barra de Progresso Global */}
      <div className="space-y-1.5 pt-1">
        <div className="flex justify-between text-xs font-mono">
          <span className="text-muted-foreground">Progresso Regulamentar</span>
          <span className="text-white font-bold">{progressPct}%</span>
        </div>
        <Progress value={progressPct} className="h-2 bg-neutral-800" />
      </div>

      {/* Participações Registradas na Temporada */}
      {summary.participations.length > 0 && (
        <div className="pt-2 border-t border-border/20 space-y-2">
          <h5 className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Sessões Cumpridas na Temporada:
          </h5>
          <div className="flex flex-wrap gap-2">
            {summary.participations.map((p) => (
              <Badge
                key={p.id}
                variant="outline"
                className="text-[10px] font-mono border-emerald-500/30 text-white bg-black/30 gap-1.5"
              >
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                <span>R{p.round}</span>
                <span className="text-emerald-400 font-bold">{p.sessionCode}</span>
                <span className="text-muted-foreground">Carro {p.carIndex}:</span>
                <span>{p.driverName}</span>
                <span className="text-muted-foreground">({p.ageOnSession}a)</span>
              </Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
