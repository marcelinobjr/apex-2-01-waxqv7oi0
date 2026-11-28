/* APEX-REDESIGN-00C (Etapa C, bloco C4) — ErrorState
 *
 * Estado de erro APRESENTACIONAL: título, mensagem e ações chegam prontos;
 * o componente NÃO tenta retry, NÃO relança chamadas, NÃO registra nada.
 * Usa a paleta de perigo do DS por token (danger-text p/ texto pequeno).
 * role="alert" (assertivo) por padrão — erros exigem atenção imediata.
 */
import * as React from 'react'
import { AlertOctagon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DsCard } from './DsCard'

export interface ErrorStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  /** Mensagem de erro já traduzida pela página. */
  message?: React.ReactNode
  /** Detalhe técnico opcional (ex.: código, id de correlação) em texto menor. */
  detail?: React.ReactNode
  /** Ícone decorativo (Lucide); default: AlertOctagon. */
  icon?: React.ComponentType<{ className?: string }>
  /** Ações da página (ex.: "Tentar novamente" — quem chama é a página). */
  action?: React.ReactNode
  /** false = role="status" (não interrompe leitura). */
  assertive?: boolean
  /** 'card' (padrão) ou 'bare'. */
  surface?: 'card' | 'bare'
}

export const ErrorState = React.forwardRef<HTMLDivElement, ErrorStateProps>(
  (
    {
      title,
      message,
      detail,
      icon: Icon = AlertOctagon,
      action,
      assertive = true,
      surface = 'card',
      className,
      ...props
    },
    ref,
  ) => {
    const content = (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center sm:py-12">
        {Icon && (
          <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-destructive/15">
            <Icon aria-hidden="true" className="h-5 w-5 text-danger-text" />
          </span>
        )}
        <p className="font-display text-base font-bold uppercase tracking-wide text-text-body">
          {title}
        </p>
        {message != null && <p className="max-w-sm text-sm text-text-secondary">{message}</p>}
        {detail != null && (
          <p className="max-w-sm font-mono text-xs text-text-secondary/80">{detail}</p>
        )}
        {action != null && <div className="mt-3">{action}</div>}
      </div>
    )

    if (surface === 'bare') {
      return (
        <div
          ref={ref}
          role={assertive ? 'alert' : 'status'}
          className={cn('w-full', className)}
          {...props}
        >
          {content}
        </div>
      )
    }

    return (
      <DsCard
        ref={ref}
        role={assertive ? 'alert' : 'status'}
        className={cn('w-full border-destructive/40', className)}
        {...props}
      >
        {content}
      </DsCard>
    )
  },
)
ErrorState.displayName = 'ErrorState'
