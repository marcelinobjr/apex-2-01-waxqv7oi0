import { AlertTriangle, ChevronDown, GraduationCap, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  getPendingRecoveryActions,
  validateWeekendRecoveryState,
} from '@/services/weekendRecoveryService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface WeekendStateRecoveryPanelProps {
  career: CareerRecord
  onStateRepaired: () => void | Promise<void>
  /** UX-08: modo faixa compacta (Visão Geral) — alerta só quando há pendência real. */
  compact?: boolean
  /** UX-08: verificação silenciosa na montagem — alerta APENAS com pendência real. */
  autoCheck?: boolean
  className?: string
}

type RecoveryAction = ReturnType<typeof getPendingRecoveryActions>[number]

/**
 * Painel de recuperação de estado do fim de semana (UX-08) — SEM apagar serviços
 * nem validações: validateWeekendRecoveryState + getPendingRecoveryActions
 * continuam sendo a única fonte da verdade.
 *
 * - Modo completo (default): verificação imediata + painel permanente com
 *   diagnóstico detalhado (comportamento anterior).
 * - Modo `compact` + `autoCheck` (Visão Geral): verificação silenciosa na
 *   montagem; SÓ RENDERIZA quando existe pendência real, como faixa única com
 *   diagnóstico + reparo + re-verificação sob demanda.
 */
export function WeekendStateRecoveryPanel({
  career,
  onStateRepaired,
  compact = false,
  autoCheck = false,
  className,
}: WeekendStateRecoveryPanelProps) {
  const [checking, setChecking] = useState(false)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [pending, setPending] = useState<RecoveryAction[]>([])
  const [expanded, setExpanded] = useState(false)
  const lastCheckRef = useRef<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const runCheck = async () => {
    setChecking(true)
    setCheckError(null)
    try {
      const state = await validateWeekendRecoveryState(career.id)
      const actions = getPendingRecoveryActions(state)
      if (mountedRef.current) {
        setPending(actions)
        lastCheckRef.current = new Date().toLocaleTimeString('pt-BR')
      }
    } catch (err) {
      // APEX-I18N-ERRORS: mensagem legível em pt-BR com terminologia APEX.
      console.error('[WeekendStateRecovery] falha na verificação', err)
      if (mountedRef.current) {
        setCheckError('Não foi possível concluir a verificação de recuperação agora.')
      }
    } finally {
      if (mountedRef.current) setChecking(false)
    }
  }

  useEffect(() => {
    // Verificação silenciosa na montagem (modo compacto da Visão Geral) ou
    // verificação imediata do modo completo. Roda por carreira.
    void runCheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [career.id])

  const temPendencia = pending.length > 0 || Boolean(checkError)

  // ── Modo compacto (Visão Geral) ────────────────────────────────────────────
  if (compact) {
    // Verificação silenciosa: sem pendência real → NADA é renderizado.
    if (!temPendencia) return null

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
              onClick={() => void onStateRepaired()}
              disabled={checking}
              className="h-7 text-xs border-amber-500/50 text-amber-100 hover:bg-amber-500/15 shrink-0"
            >
              Reparar estado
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
                onClick={() => void runCheck()}
                disabled={checking}
                className="h-7 text-xs gap-1 text-amber-200 hover:text-amber-100"
              >
                <RefreshCw className="w-3 h-3" aria-hidden="true" />
                {checking ? 'Verificando…' : 'Verificar agora'}
              </Button>
            </div>
          )}
        </div>
      </section>
    )
  }

  // ── Modo completo (comportamento anterior, fora da Visão Geral) ────────────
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
          onClick={() => void runCheck()}
          disabled={checking}
          className="h-7 text-xs shrink-0"
        >
          {checking ? 'Verificando…' : 'Verificar agora'}
        </Button>
      </div>
      <div className="px-4 pb-4 space-y-1">
        {pending.map((action) => (
          <p key={action.id} className="text-xs text-amber-300">
            {action.label}
          </p>
        ))}
        {checkError && <p className="text-xs text-amber-300">{checkError}</p>}
        {!checkError && pending.length === 0 && !checking && (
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

// Marca para o bundler manter GraduationCap referenciado caso o painel completo
// venha a exibir controles regulamentares junto (uso futuro, sem efeito agora).
void GraduationCap
