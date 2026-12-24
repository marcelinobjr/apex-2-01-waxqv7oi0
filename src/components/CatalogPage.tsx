import { useMemo, useState } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { drivers, teams, circuits, Driver, Team } from '@/data/game'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'
import { CircuitDossier } from '@/components/career/CircuitDossier'

export interface CatalogEntry {
  id: string
  title: string
  subtitle: string
  image: string
  badge?: string
  accent?: string
  stats: { label: string; value: string | number }[]
  entityType?: 'driver' | 'team' | 'circuit' | 'generic'
  actionUrl?: string
  actionLabel?: string
}

interface Props {
  eyebrow: string
  title: string
  description: string
  entries: CatalogEntry[]
  filters?: string[]
}
export default function CatalogPage({ eyebrow, title, description, entries, filters = [] }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('Todos')
  const [selected, setSelected] = useState<CatalogEntry | null>(null)
  const [selectedDriverForCard, setSelectedDriverForCard] = useState<Driver | null>(null)

  // Determina se a entrada selecionada é piloto ou equipe para abrir a Ficha Técnica Completa
  const selectedDriver = useMemo(() => {
    if (!selected) return null
    if (selected.entityType === 'driver' || selected.id.startsWith('pil_')) {
      return drivers.find((d) => d.id === selected.id) || null
    }
    return null
  }, [selected])

  const selectedTeam = useMemo(() => {
    if (!selected) return null
    if (selected.entityType === 'team' || selected.id.startsWith('team_')) {
      return teams.find((t) => t.id === selected.id) || null
    }
    return null
  }, [selected])

  /* CIRCUIT-DOSSIER-01: o circuito ganha a ficha própria (foto oficial do
   * repo do 2.01 + traçado + história + ficha técnica) em vez da sheet
   * genérica que só repetia a mesma imagem do cartão. Mesmo componente que o
   * Calendário da Carreira Personalizada usa — uma fonte só. */
  const selectedCircuit = useMemo(() => {
    if (!selected) return null
    if (selected.entityType === 'circuit' || selected.id.startsWith('CIR-')) {
      return circuits.find((c) => c.id === selected.id) || null
    }
    return null
  }, [selected])
  const shown = useMemo(
    () =>
      entries.filter(
        (entry) =>
          entry.title.toLowerCase().includes(query.toLowerCase()) &&
          (filter === 'Todos' || entry.subtitle === filter),
      ),
    [entries, filter, query],
  )
  return (
    <section className="catalog-page">
      <header className="page-header">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{description}</p>
      </header>
      <div className="catalog-toolbar">
        <label>
          <Search size={18} />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Buscar em ${title.toLowerCase()}...`}
          />
          {query && (
            <button onClick={() => setQuery('')}>
              <X size={16} />
            </button>
          )}
        </label>
        {filters.length > 0 && (
          <div className="filter-chips">
            <SlidersHorizontal size={16} />
            {['Todos', ...filters].map((item) => (
              <button
                onClick={() => setFilter(item)}
                className={filter === item ? 'active' : ''}
                key={item}
              >
                {item}
              </button>
            ))}
          </div>
        )}
        <Badge variant="outline">{shown.length} registros</Badge>
      </div>
      <div className="catalog-grid">
        {shown.map((entry, index) => (
          <button
            className="catalog-card"
            style={
              {
                animationDelay: `${Math.min(index, 12) * 60}ms`,
                '--accent': entry.accent ?? '#E10600',
              } as React.CSSProperties
            }
            onClick={() => {
              if (entry.actionUrl && (entry.id === 'STR-009' || entry.id === 'driver_academy')) {
                window.location.href = entry.actionUrl
                return
              }
              setSelected(entry)
            }}
            key={entry.id}
          >
            <div
              className={`card-media ${entry.entityType === 'circuit' || entry.id.startsWith('CIR-') ? 'circuit-media' : ''}`}
            >
              <img
                src={entry.image}
                alt={entry.title}
                onError={(e) => {
                  e.currentTarget.src =
                    'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                }}
              />
              {entry.badge && <span>{entry.badge}</span>}
            </div>
            <div className="card-body">
              <p>{entry.subtitle}</p>
              <h2>{entry.title}</h2>
              <div className="mini-stats">
                {entry.stats.slice(0, 3).map((stat) => (
                  <span key={stat.label}>
                    <small>{stat.label}</small>
                    <strong>{stat.value}</strong>
                  </span>
                ))}
              </div>
            </div>
          </button>
        ))}
      </div>
      {shown.length === 0 && (
        <div className="empty-result">Nenhum registro encontrado para esta busca.</div>
      )}
      {/* Modal da Ficha Técnica Completa da Equipe */}
      <Dialog
        open={!!selectedTeam}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        <DialogContent className="max-w-4xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
          {selectedTeam && (
            <TeamTechnicalCard
              team={selectedTeam}
              onClose={() => setSelected(null)}
              onSelectDriver={(d) => {
                setSelected(null)
                setSelectedDriverForCard(d)
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Modal da Ficha Técnica Completa do Piloto */}
      <Dialog
        open={!!selectedDriver || !!selectedDriverForCard}
        onOpenChange={(open) => {
          if (!open) {
            setSelected(null)
            setSelectedDriverForCard(null)
          }
        }}
      >
        <DialogContent className="max-w-3xl w-[95vw] sm:w-full bg-neutral-950 border border-neutral-800 p-4 sm:p-6 max-h-[92vh] overflow-y-auto shadow-2xl">
          {(selectedDriver || selectedDriverForCard) && (
            <DriverTechnicalCard
              driver={(selectedDriver || selectedDriverForCard)!}
              onClose={() => {
                setSelected(null)
                setSelectedDriverForCard(null)
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Ficha do circuito (CIRCUIT-DOSSIER-01): substitui a sheet genérica
          para entradas de circuito. Fecha e devolve o foco ao cartão. */}
      {selectedCircuit && (
        <CircuitDossier
          circuit={selectedCircuit}
          posicaoNoCalendario={null}
          onClose={() => setSelected(null)}
        />
      )}

      {/* Sheet Genérica para Motores e Estruturas */}
      <Sheet
        open={!!selected && !selectedDriver && !selectedTeam && !selectedCircuit}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <SheetContent className="detail-sheet">
          <SheetHeader>
            <SheetTitle>{selected?.title}</SheetTitle>
            <SheetDescription>{selected?.subtitle}</SheetDescription>
          </SheetHeader>
          {selected && !selectedDriver && !selectedTeam && (
            <>
              <img
                className={`detail-image ${selected.entityType === 'circuit' || selected.id.startsWith('CIR-') ? 'detail-image-circuit' : ''}`}
                src={selected.image}
                alt={selected.title}
                onError={(e) => {
                  e.currentTarget.src =
                    'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                }}
              />
              <div className="detail-stats">
                {selected.stats.map((stat) => (
                  <div key={stat.label}>
                    <span>{stat.label}</span>
                    <strong>{stat.value}</strong>
                  </div>
                ))}
              </div>
              {selected.actionUrl && (
                <Button
                  className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold"
                  onClick={() => {
                    window.location.href = selected.actionUrl!
                  }}
                >
                  {selected.actionLabel || 'Acessar Módulo'}
                </Button>
              )}
              <Button onClick={() => setSelected(null)} variant="outline">
                Fechar ficha
              </Button>
            </>
          )}
        </SheetContent>
      </Sheet>
    </section>
  )
}
