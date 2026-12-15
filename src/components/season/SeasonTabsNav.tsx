import { Link } from 'react-router-dom'

export type SeasonTab = 'calendar' | 'drivers' | 'constructors'

const TABS: Array<{ id: SeasonTab; label: string }> = [
  { id: 'calendar', label: 'Calendário' },
  { id: 'drivers', label: 'Mundial de Pilotos' },
  { id: 'constructors', label: 'Mundial de Construtores' },
]

const TAB_BASE =
  'px-4 py-2 rounded-xl font-bold text-sm uppercase tracking-wide transition-all border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
const TAB_ACTIVE = 'bg-primary text-primary-foreground border-primary shadow-lg shadow-primary/20'
const TAB_IDLE =
  'bg-card/50 text-muted-foreground border-border/40 hover:bg-card hover:text-foreground'

interface SeasonTabsNavProps {
  active: SeasonTab
  onChange: (tab: SeasonTab) => void
}

/**
 * Navegação entre as quatro áreas da Temporada. Calendário e Mundiais trocam de
 * aba dentro de /temporada (?aba=); o Radar abre a página existente /radar-temporada.
 */
export function SeasonTabsNav({ active, onChange }: SeasonTabsNavProps) {
  return (
    <nav
      aria-label="Seções da temporada"
      className="flex flex-wrap items-center gap-2 border-b border-border/40 pb-4"
    >
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-current={active === tab.id ? 'page' : undefined}
          onClick={() => onChange(tab.id)}
          className={`${TAB_BASE} ${active === tab.id ? TAB_ACTIVE : TAB_IDLE}`}
        >
          {tab.label}
        </button>
      ))}
      <Link to="/radar-temporada" className={`${TAB_BASE} ${TAB_IDLE}`}>
        Radar da Temporada
      </Link>
    </nav>
  )
}
