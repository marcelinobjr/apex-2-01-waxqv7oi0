import { cn } from '@/lib/utils'

export type UniverseApexSection = 'grid' | 'teams' | 'drivers' | 'engines' | 'circuits'

const SECTIONS: { id: UniverseApexSection; label: string }[] = [
  { id: 'grid', label: 'Grid da Temporada' },
  { id: 'teams', label: 'Equipes' },
  { id: 'drivers', label: 'Pilotos' },
  { id: 'engines', label: 'Motores' },
  { id: 'circuits', label: 'Circuitos' },
]

interface UniverseApexSubnavProps {
  section: UniverseApexSection
  onSectionChange: (section: UniverseApexSection) => void
}

export function UniverseApexSubnav({ section, onSectionChange }: UniverseApexSubnavProps) {
  return (
    <nav className="unv-subnav" aria-label="Seções do Universo APEX">
      <ul className="unv-subnav__list">
        {SECTIONS.map((s) => (
          <li key={s.id} className="unv-subnav__item">
            <button
              type="button"
              onClick={() => onSectionChange(s.id)}
              aria-current={section === s.id ? 'page' : undefined}
              className={cn('unv-subnav__btn', section === s.id && 'unv-subnav__btn--active')}
            >
              {s.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
