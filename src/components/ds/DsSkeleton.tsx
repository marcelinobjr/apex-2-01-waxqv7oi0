/* APEX-REDESIGN-00C (Etapa C) — Skeleton presets + DsSpinner
 *
 * Skeleton: reutiliza o primitivo shadcn (`animate-pulse`) e só oferece
 * presets das superfícies mais comuns do app (linha de texto, card de
 * métrica, linha de tabela) — nenhum sistema novo.
 * DsSpinner: indicador de carregamento circular com motion-reduce.
 */
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { Loader2 } from 'lucide-react'

export const DsSkeletonText = ({
  lines = 3,
  className,
}: {
  lines?: number
  className?: string
}) => (
  <div className={cn('space-y-2', className)} aria-hidden="true">
    {Array.from({ length: lines }).map((_, i) => (
      <Skeleton key={i} className={cn('h-4', i === lines - 1 ? 'w-2/3' : 'w-full')} />
    ))}
  </div>
)

export const DsSkeletonMetric = ({ className }: { className?: string }) => (
  <div
    className={cn('rounded-lg border border-border bg-surface p-4', className)}
    aria-hidden="true"
  >
    <Skeleton className="h-3 w-24" />
    <Skeleton className="mt-3 h-8 w-32" />
    <Skeleton className="mt-3 h-3 w-20" />
  </div>
)

export const DsSkeletonTableRows = ({
  rows = 5,
  columns = 4,
  className,
}: {
  rows?: number
  columns?: number
  className?: string
}) => (
  <div className={cn('space-y-2', className)} aria-hidden="true">
    {Array.from({ length: rows }).map((_, r) => (
      <div key={r} className="flex gap-3">
        {Array.from({ length: columns }).map((__, c) => (
          <Skeleton key={c} className="h-5 flex-1" />
        ))}
      </div>
    ))}
  </div>
)

export const DsSpinner = ({
  className,
  label,
}: {
  className?: string
  /** Rótulo acessível; quando ausente, o ícone é decorativo. */
  label?: string
}) => (
  <Loader2
    role={label ? 'status' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : 'true'}
    className={cn('h-5 w-5 animate-spin text-brand motion-reduce:animate-none', className)}
  />
)
