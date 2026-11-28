/* APEX-REDESIGN-00C (Etapa C) — DsAlert
 *
 * Alerta estático (não é toast) montado sobre o Alert shadcn, com papéis
 * semânticos do DS por token. `variant='info'|'warning'|'success'|'special'`
 * são extensões do par default/destructive do shadcn — sem alterar o primitivo.
 * O conteúdo é filho do consumidor; nada é calculado aqui.
 */
import * as React from 'react'
import { AlertTriangle, CheckCircle2, Info, Sparkles, AlertOctagon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert'

export type DsAlertVariant = 'info' | 'success' | 'warning' | 'danger' | 'special'

const variantStyles: Record<
  DsAlertVariant,
  { wrapper: string; icon: React.ComponentType<{ className?: string }> }
> = {
  info: {
    wrapper: 'border-info/40 bg-info/10 text-text-body [&>svg]:text-info',
    icon: Info,
  },
  success: {
    wrapper: 'border-success/40 bg-success/10 text-text-body [&>svg]:text-success',
    icon: CheckCircle2,
  },
  warning: {
    wrapper: 'border-gold/40 bg-gold/10 text-text-body [&>svg]:text-gold',
    icon: AlertTriangle,
  },
  danger: {
    wrapper: 'border-destructive/50 bg-destructive/10 text-text-body [&>svg]:text-danger-text',
    icon: AlertOctagon,
  },
  special: {
    wrapper: 'border-special/40 bg-special/10 text-text-body [&>svg]:text-special',
    icon: Sparkles,
  },
}

export interface DsAlertProps {
  variant?: DsAlertVariant
  title?: React.ReactNode
  children?: React.ReactNode
  /** Acessível: alertas com role="alert" interrompem a leitura — use apenas
   * para estados que exigem atenção imediata; false = role="status". */
  assertive?: boolean
  className?: string
}

export const DsAlert = ({
  variant = 'info',
  title,
  children,
  assertive = false,
  className,
}: DsAlertProps) => {
  const { wrapper, icon: Icon } = variantStyles[variant]
  return (
    <Alert role={assertive ? 'alert' : 'status'} className={cn(wrapper, className)}>
      <Icon className="h-4 w-4" aria-hidden="true" />
      {title != null && (
        <AlertTitle className="font-display text-sm font-bold uppercase tracking-wide">
          {title}
        </AlertTitle>
      )}
      {children != null && (
        <AlertDescription className="text-sm text-text-secondary">{children}</AlertDescription>
      )}
    </Alert>
  )
}
