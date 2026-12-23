import { NavLink } from 'react-router-dom'
import { cn } from '@/lib/utils'

export type UniverseApexSection = 'grid' | 'teams' | 'drivers' | 'engines' | 'circuits'

// UX-UNI-01A-R1.1: cada seção do Universo APEX tem um DESTINO REAL de rota
// (o Grid fica em /universo-apex; os quatro catálogos nas rotas existentes).
// A subnav só navega — sem consulta, criação ou inicialização de dados.
const SECTIONS: { id: UniverseApexSection; label: string; to: string }[] = [
  { id: 'grid', label: 'Grid da Temporada', to: '/universo-apex' },
  { id: 'teams', label: 'Equipes', to: '/equipes' },
  { id: 'drivers', label: 'Pilotos', to: '/pilotos' },
  { id: 'engines', label: 'Motores', to: '/motores' },
  { id: 'circuits', label: 'Circuitos', to: '/circuitos' },
]

interface UniverseApexSubnavProps {
  /** Seção corrente (apenas ela recebe aria-current e o estilo de ativo). */
  section: UniverseApexSection
}

export function UniverseApexSubnav({ section }: UniverseApexSubnavProps) {
  return (
    <nav className="unv-subnav" aria-label="Seções do Universo APEX">
      <ul className="unv-subnav__list">
        {SECTIONS.map((s) => (
          <li key={s.id} className="unv-subnav__item">
            <NavLink
              to={s.to}
              end={s.id === 'grid'}
              aria-current={section === s.id ? 'page' : undefined}
              className={cn('unv-subnav__btn', section === s.id && 'unv-subnav__btn--active')}
            >
              {s.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
