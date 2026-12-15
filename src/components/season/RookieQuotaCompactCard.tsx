import { useState } from 'react'
import { ChevronDown, GraduationCap } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RookieQuotaTrackerCard } from '@/components/career/RookieQuotaTrackerCard'
import { cn } from '@/lib/utils'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface RookieQuotaCompactCardProps {
  career: CareerRecord
  careerState?: CareerStateRecord | null
  events: SeasonEventRecord[]
  receipts?: Array<import('@/services/career').CareerReceiptRecord | Record<string, unknown>>
  className?: string
}

/**
 * UX-08A item 7 — controle regulamentar compacto da cota de novatos: uma faixa
 * única que se expande para o painel completo existente (RookieQuotaTrackerCard
 * com Carro 1, Carro 2, participações, pendências e multa projetada). Nenhum
 * cálculo, dado ou controle é alterado aqui — o componente abaixo é exatamente
 * o que já existia.
 */
export function RookieQuotaCompactCard({
  career,
  careerState,
  events,
  receipts,
  className,
}: RookieQuotaCompactCardProps) {
  const [open, setOpen] = useState(false)

  return (
    <section
      aria-labelledby="stc-rookie-title"
      className={cn(
        'stc-reg-panel rounded-2xl border border-border/50 bg-card/50 overflow-hidden',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
          <h3 id="stc-rookie-title" className="text-sm font-extrabold truncate">
            Cota de Novatos
          </h3>
          <span className="hidden sm:inline text-xs text-muted-foreground truncate">
            Controle regulamentar de pilotos novatos em treinos livres
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="stc-rookie-detail"
          className="h-7 text-xs shrink-0"
        >
          {open ? 'Recolher' : 'Consultar'}
          <ChevronDown
            className={cn('w-3.5 h-3.5 ml-1 transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        </Button>
      </div>
      {open && (
        <div id="stc-rookie-detail" className="px-4 pb-4">
          <RookieQuotaTrackerCard
            career={career}
            careerState={careerState}
            events={events}
            receipts={receipts}
            className="border-border/40 bg-black/30"
          />
        </div>
      )}
    </section>
  )
}
