/* APEX-REDESIGN-00C (Etapa C, bloco C4) — RecoverableState
 *
 * *** ATENÇÃO — RESTRIÇÃO DE ESCOPO (prompt APEX-REDESIGN-00C) ***
 * Este componente é EXCLUSIVAMENTE VISUAL. Ele NÃO executa, NÃO dispara e
 * NÃO automatiza nenhuma operação de recuperação, homologação, reparo ou
 * alteração de dados. Qualquer botão/ação exibido é um `action` passado
 * pronto pela página — acioná-lo é decisão explícita do usuário, e quem
 * executa é a página, nunca este componente.
 *
 * Uso previsto: comunicar ao usuário que um estado pode ser recuperado
 * (ex.: "corrida interrompida — retomar?"), com tom de aviso (ouro).
 */
import * as React from 'react'
import { LifeBuoy } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DsCard } from './DsCard'

export interface RecoverableStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  title: React.ReactNode
  /** Explicação do estado recuperável (já traduzida pela página). */
  message?: React.ReactNode
  /** Ação(ões) OPCIONAIS da página (ex.: botão "Retomar"). Este componente
   * apenas renderiza — nunca executa. */
  action?: React.ReactNode
  /** Ícone decorativo (Lucide); default: LifeBuoy. */
  icon?: React.ComponentType<{ className?: string }>
  /** false = role="status" (anúncio educado). */
  assertive?: boolean
  /** 'card' (padrão) ou 'bare'. */
  surface?: 'card' | 'bare'
}

export const RecoverableState = React.forwardRef<HTMLDivElement, RecoverableStateProps>(
  (
    {
      title,
      message,
      action,
      icon: Icon = LifeBuoy,
      assertive = false,
      surface = 'card',
      className,
      ...props
    },
    ref,
  ) => {
    const content = (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center sm:py-12">
        {Icon && (
          <span className="mb-1 flex h-12 w-12 items-center justify-center rounded-full bg-gold/15">
            <Icon aria-hidden="true" className="h-5 w-5 text-gold" />
          </span>
        )}
        <p className="font-display text-base font-bold uppercase tracking-wide text-text-body">
          {title}
        </p>
        {message != null && <p className="max-w-sm text-sm text-text-secondary">{message}</p>}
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
        className={cn('w-full border-gold/40', className)}
        {...props}
      >
        {content}
      </DsCard>
    )
  },
)
RecoverableState.displayName = 'RecoverableState'
