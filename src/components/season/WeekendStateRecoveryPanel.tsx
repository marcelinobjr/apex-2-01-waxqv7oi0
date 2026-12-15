import { AlertTriangle, ChevronDown, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  diagnoseUnconsolidatedRace,
  recoverUnconsolidatedRace,
} from '@/services/raceRecoveryService'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface WeekendStateRecoveryPanelProps {
  career: CareerRecord
  /** Eventos da temporada — fonte do diagnóstico REAL (raceRecoveryService). */
  events: SeasonEventRecord[]
  onStateRepaired: () => void | Promise<void>
  /** UX-08: modo faixa compacta (Visão Geral) — alerta só quando há pendência real. */
  compact?: boolean
  /** UX-08: verificação silenciosa na montagem — alerta APENAS com pendência real. */
  autoCheck?: boolean
  className?: string
}

interface PendingRecoveryItem {
  id: string
  label: string
}

/**
 * Painel de recuperação de estado do fim de semana (UX-08).
 *
 * Fonte única da verdade: raceRecoveryService (JEDDAH-RACE-RECOVERY) —
 * diagnoseUnconsolidatedRace (leitura) e recoverUnconsolidatedRace (reparo
 * idempotente, que NÃO re-simula e usa os idempotency keys canônicos).
 * Nenhum serviço paralelo, nenhuma lógica duplicada, nenhum reparo automático:
 * o reparo só acontece quando o jogador clica em "Reparar estado".
 *
 * - Modo completo (default): verificação sob demanda + painel permanente.
 * - Modo `compact` + `autoCheck` (Visão Geral): verificação silenciosa na
 *   montagem; sem pendência real → apenas uma linha discreta; com pendência
 *   real → faixa de alerta com diagnóstico, reparo e re-verificação.
 */
export function WeekendStateRecoveryPanel({
  career,
  events,
  onStateRepaired,
  compact = false,
  autoCheck = false,
  className,
}: WeekendStateRecoveryPanelProps) {
  const [repairing, setRepairing] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingRecoveryItem[]>([])
  const [expanded, setExpanded] = useState(false)
  const lastCheckRef = useRef<string | null>(null)

  const runCheck = () => {
    try {
      const items: PendingRecoveryItem[] = []
      for (const ev of events) {
        const d = diagnoseUnconsolidatedRace(ev)
        if (d.canRecover) {
          items.push({
            id: ev.id,
            label: `Etapa ${d.round} · ${d.trackName}: corrida concluída aguardando homologação oficial.`,
          })
        }
      }
      setPending(items)
      setCheckError(null)
      lastCheckRef.current = new Date().toLocaleTimeString('pt-BR')
    } catch (err) {
      // APEX-I18N-ERRORS: mensagem legível em pt-BR com terminologia APEX.
      console.error('[WeekendStateRecovery] falha na verificação', err)
      setCheckError('Não foi possível concluir a verificação de recuperação agora.')
    }
  }

  useEffect(() => {
    // Verificação silenciosa na montagem (modo compacto) — o diagnóstico é
    // local (leitura do estado persistido), sem chamada de rede.
    if (autoCheck) runCheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [career.id, events])

  const handleRepair = async () => {
    if (pending.length === 0) return
    setRepairing(true)
    try {
      for (const item of pending) {
        await recoverUnconsolidatedRace(item.id)
      }
      runCheck()
      await onStateRepaired()
    } catch (err) {
      console.error('[WeekendStateRecovery] falha ao reparar estado', err)
      setCheckError('Não foi possível concluir o reparo agora.')
    } finally {
      setRepairing(false)
    }
  }

  // ── Modo compacto (Visão Geral) ────────────────────────────────────────────
  if (compact) {
    if (pending.length === 0 && !checkError) {
      // Sem pendência real: acesso discreto na área secundária.
      return (
        <p className={cn('stc-ov-recovery-idle', className)}>
          Recuperação de fim de semana: nenhuma pendência detectada.
        </p>
      )
    }

    return (
      <section
        aria-labelledby="stc-recovery-compact-title"
        className={cn(
          'stc-ov-recovery rounded-xl border border-amber-500/40 bg-amber-500/5',
          className,
        )}
      >
        <div className="px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <h3
              id="stc-recovery-compact-title"
              className="text-sm font-extrabold text-amber-200 truncate"
            >
              Recuperação de estado pendente
            </h3>
            <span className="flex-1" />
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRepair()}
              disabled={repairing}
              className="h-7 text-xs border-amber-500/50 text-amber-100 hover:bg-amber-500/15 shrink-0"
            >
              {repairing ? 'Reparando…' : 'Reparar estado'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-controls="stc-recovery-compact-detail"
              className="h-7 text-xs text-amber-200 hover:text-amber-100 shrink-0"
            >
              Detalhes
              <ChevronDown
                className={cn('w-3.5 h-3.5 ml-1 transition-transform', expanded && 'rotate-180')}
                aria-hidden="true"
              />
            </Button>
          </div>

          {expanded && (
            <div id="stc-recovery-compact-detail" className="mt-2 space-y-1">
              {pending.map((action) => (
                <p key={action.id} className="text-xs text-amber-100/80">
                  {action.label}
                </p>
              ))}
              {checkError && <p className="text-xs text-amber-300">{checkError}</p>}
              {lastCheckRef.current && (
                <p className="text-[10px] font-mono text-amber-100/50">
                  Última verificação: {lastCheckRef.current}
                </p>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={runCheck}
                disabled={repairing}
                className="h-7 text-xs gap-1 text-amber-200 hover:text-amber-100"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                Verificar agora
              </Button>
            </div>
          )}
        </div>
      </section>
    )
  }

  // ── Modo completo (fora da Visão Geral) ────────────────────────────────────
  return (
    <section
      aria-labelledby="stc-recovery-title"
      className={cn('stc-reg-panel rounded-2xl border border-border/50 bg-card/50', className)}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <h3 id="stc-recovery-title" className="text-sm font-extrabold truncate">
            Recuperação de Estado
          </h3>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={runCheck}
          disabled={repairing}
          className="h-7 text-xs shrink-0"
        >
          Verificar agora
        </Button>
      </div>
      <div className="px-4 pb-4 space-y-1">
        {pending.map((action) => (
          <div key={action.id} className="flex items-center justify-between gap-2">
            <p className="text-xs text-amber-300">{action.label}</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void handleRepair()}
              disabled={repairing}
              className="h-6 text-[11px] shrink-0"
            >
              {repairing ? 'Reparando…' : 'Reparar'}
            </Button>
          </div>
        ))}
        {checkError && <p className="text-xs text-amber-300">{checkError}</p>}
        {!checkError && pending.length === 0 && (
          <p className="text-xs text-muted-foreground">
            Nenhuma pendência de recuperação detectada.
          </p>
        )}
        {lastCheckRef.current && (
          <p className="text-[10px] font-mono text-muted-foreground">
            Última verificação: {lastCheckRef.current}
          </p>
        )}
      </div>
    </section>
  )
}
