/* APEX-REDESIGN-00C (Etapa C) — DsDataTable
 *
 * Tabela de dados APRESENTACIONAL sobre os primitivos Table do shadcn:
 * recebe colunas e linhas prontas. NÃO modifica a lógica de ordenação/
 * filtragem existente do app — aqui ordenar é OPCIONAL, client-side, só
 * quando a página declara a coluna como sortable, e o dado já veio pronto.
 * A página pode passar células customizadas via `render`.
 * Padrões do escopo C3: cabeçalho padronizado, alinhamento por coluna,
 * densidade, números tabulares, estado vazio e sem rolagem estourada.
 */
import * as React from 'react'
import { ArrowUpDown, ArrowUp, ArrowDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableCaption,
} from '@/components/ui/table'

export type DsAlign = 'left' | 'center' | 'right'

export interface DsDataColumn<T> {
  /** chave única da coluna; também usada como key de ordenação. */
  key: string
  header: React.ReactNode
  align?: DsAlign
  /** largura sugerida (classe Tailwind, ex.: 'w-24'). */
  width?: string
  /** habilita ordenação client-side opcional (NÃO altera tabelas existentes). */
  sortable?: boolean
  /** render customizado da célula; default: valor bruto como texto. */
  render?: (row: T) => React.ReactNode
  /** valor usado para ordenar quando diferente do render (número/string). */
  sortValue?: (row: T) => string | number
}

export interface DsDataTableProps<T> {
  columns: Array<DsDataColumn<T>>
  rows: T[]
  rowKey: (row: T) => string
  /** densidade: 'compact' (py-1.5) | 'default' (py-3) — padrão default. */
  density?: 'compact' | 'default'
  /** linha atual destacada (ex.: posição do usuário). */
  highlightedRowKey?: string
  /** estado vazio obrigatório: componente da Etapa C ou conteúdo da página. */
  emptyState?: React.ReactNode
  /** caption acessível da tabela. */
  caption?: React.ReactNode
  /** controlado: a página pode ordenar fora (server-side) e ignorar o interno. */
  sort?: { key: string; direction: 'asc' | 'desc' } | null
  onSortChange?: (sort: { key: string; direction: 'asc' | 'desc' } | null) => void
  className?: string
}

const alignClass: Record<DsAlign, string> = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
}

export function DsDataTable<T>({
  columns,
  rows,
  rowKey,
  density = 'default',
  highlightedRowKey,
  emptyState,
  caption,
  sort,
  onSortChange,
  className,
}: DsDataTableProps<T>) {
  const cellPad = density === 'compact' ? 'px-3 py-1.5' : undefined

  const toggleSort = (columnKey: string) => {
    if (!onSortChange) return
    if (!sort || sort.key !== columnKey) {
      onSortChange({ key: columnKey, direction: 'asc' })
      return
    }
    if (sort.direction === 'asc') {
      onSortChange({ key: columnKey, direction: 'desc' })
      return
    }
    onSortChange(null)
  }

  const sortedRows = React.useMemo(() => {
    if (!sort) return rows
    const column = columns.find((col) => col.key === sort.key)
    if (!column) return rows
    const getValue = column.sortValue ?? ((row: T) => (row as Record<string, unknown>)[sort.key])
    const factor = sort.direction === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const av = getValue(a)
      const bv = getValue(b)
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * factor
      return String(av).localeCompare(String(bv), 'pt-BR', { numeric: true }) * factor
    })
  }, [rows, sort, columns])

  if (rows.length === 0 && emptyState != null) {
    return <>{emptyState}</>
  }

  return (
    <Table className={className}>
      {caption != null && <TableCaption className="sr-only">{caption}</TableCaption>}
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          {columns.map((column) => {
            const activeSort = sort?.key === column.key ? sort.direction : null
            const sortable = column.sortable === true && onSortChange != null
            return (
              <TableHead
                key={column.key}
                className={cn(alignClass[column.align ?? 'left'], column.width)}
                aria-sort={
                  activeSort === 'asc'
                    ? 'ascending'
                    : activeSort === 'desc'
                      ? 'descending'
                      : undefined
                }
              >
                {sortable ? (
                  <button
                    type="button"
                    onClick={() => toggleSort(column.key)}
                    className={cn(
                      'inline-flex items-center gap-1 font-semibold uppercase tracking-wider transition-colors hover:text-text-body focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      activeSort && 'text-text-body',
                    )}
                  >
                    {column.header}
                    {activeSort === 'asc' && <ArrowUp aria-hidden="true" className="h-3 w-3" />}
                    {activeSort === 'desc' && <ArrowDown aria-hidden="true" className="h-3 w-3" />}
                    {!activeSort && (
                      <ArrowUpDown aria-hidden="true" className="h-3 w-3 opacity-50" />
                    )}
                  </button>
                ) : (
                  column.header
                )}
              </TableHead>
            )
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sortedRows.map((row) => {
          const key = rowKey(row)
          const highlighted = key === highlightedRowKey
          return (
            <TableRow
              key={key}
              data-highlighted={highlighted || undefined}
              className={cn(
                highlighted && 'bg-brand/10 hover:bg-brand/10',
                density === 'compact' && '[&>td]:px-3 [&>td]:py-1.5',
              )}
            >
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  className={cn(
                    alignClass[column.align ?? 'left'],
                    column.width,
                    cellPad,
                    'tabular-nums',
                  )}
                >
                  {column.render
                    ? column.render(row)
                    : String((row as Record<string, unknown>)[column.key] ?? '')}
                </TableCell>
              ))}
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
