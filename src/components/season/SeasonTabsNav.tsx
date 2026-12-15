import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'

/** Abas da Temporada alternadas por estado da própria página ('radar' navega para rota própria). */
export type SeasonTab = 'overview' | 'calendar' | 'drivers' | 'constructors' | 'radar'

interface SeasonTabsNavProps {
  active: SeasonTab
  onChange: (tab: SeasonTab) => void
}

/** Rótulos das abas da Temporada, na ordem do usuário para a UX-08A. */
const TABS: Array<{ id: SeasonTab; label: string; to?: string }> = [
  { id: 'overview', label: 'Visão geral' },
  { id: 'calendar', label: 'Calendário' },
  { id: 'drivers', label: 'Mundial de Pilotos' },
  { id: 'constructors', label: 'Mundial de Construtores' },
  { id: 'radar', label: 'Radar da Temporada', to: '/radar-temporada' },
]

/**
 * UX-08A — navegação das abas da Temporada (item 1b da hierarquia).
 * Visão geral, Calendário, Pilotos e Construtores alternam a apresentação por
 * estado da página (?aba=overview|calendar|drivers|constructors — Visão geral
 * é o default quando ?aba= não vem); o Radar da Temporada continua sendo uma
 * rota própria — o link navega para /radar-temporada sem trocar a aba ativa.
 */
export function SeasonTabsNav({ active, onChange }: SeasonTabsNavProps) {
  return (
    <nav aria-label="Seções da Temporada" className="stc-tabs">
      <ul className="stc-tabs-list">
        {TABS.map((tab) => (
          <li key={tab.id} className="stc-tabs-item">
            {tab.to ? (
              <Link
                to={tab.to}
                className="stc-tab"
                data-active={active === tab.id || undefined}
                title={tab.label}
              >
                {tab.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onChange(tab.id)}
                aria-current={active === tab.id ? 'page' : undefined}
                title={tab.label}
                className={cn('stc-tab', active === tab.id && 'stc-tab--active')}
              >
                {tab.label}
              </button>
            )}
          </li>
        ))}
      </ul>
    </nav>
  )
}
