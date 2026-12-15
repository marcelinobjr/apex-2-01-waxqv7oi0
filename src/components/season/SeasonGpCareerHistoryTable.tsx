import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface SeasonGpCareerHistoryRow {
  temporada: number
  vencedor: string
  equipeVencedora: string
  autorMelhorVolta: string
  tempoMelhorVolta: string
}

interface SeasonGpCareerHistoryTableProps {
  rows: SeasonGpCareerHistoryRow[]
  className?: string
}

const LIMITE_INICIAL = 3

/**
 * UX-08 — histórico esportivo do GP na carreira (resultados oficiais
 * homologados APENAS — nada é inventado). Ordenação decrescente por temporada
 * (mais recente primeiro), com até 3 edições visíveis e botão "Expandir" para
 * revelar todas quando houver mais. Estado vazio preservado para 0 edições.
 */
export function SeasonGpCareerHistoryTable({ rows, className }: SeasonGpCareerHistoryTableProps) {
  const [expanded, setExpanded] = useState(false)

  if (rows.length === 0) {
    return (
      <p className={cn('stc-ov-histgp-empty', className)}>
        Este GP ainda não tem edições oficializadas nesta carreira.
      </p>
    )
  }

  const ordenadas = [...rows].sort((a, b) => b.temporada - a.temporada)
  const visiveis = expanded ? ordenadas : ordenadas.slice(0, LIMITE_INICIAL)
  const temMais = ordenadas.length > LIMITE_INICIAL

  return (
    <div className={className}>
      <div className="stc-ov-histgp-scroll">
        <table className="stc-ov-histgp-table">
          <thead>
            <tr>
              <th scope="col">Temporada</th>
              <th scope="col">Vencedor</th>
              <th scope="col">Equipe vencedora</th>
              <th scope="col">Autor da melhor volta</th>
              <th scope="col">Tempo da melhor volta</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((row) => (
              <tr key={row.temporada}>
                <td className="font-mono font-bold">{row.temporada}</td>
                <td>{row.vencedor}</td>
                <td>{row.equipeVencedora}</td>
                <td>{row.autorMelhorVolta}</td>
                <td className="font-mono">{row.tempoMelhorVolta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {temMais && (
        <div className="px-4 pb-3 pt-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="h-7 text-xs gap-1 text-primary hover:text-primary/80"
          >
            {expanded ? 'Recolher' : `Expandir (${ordenadas.length} edições)`}
            <ChevronDown
              className={cn('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')}
              aria-hidden="true"
            />
          </Button>
        </div>
      )}
    </div>
  )
}
