import { Link } from 'react-router-dom'

interface BaseNavTabsProps {
  activeTab: 'overview' | 'f2' | 'f3' | 'academy'
}

export function BaseNavTabs({ activeTab }: BaseNavTabsProps) {
  const tabs = [
    { id: 'overview', label: 'Visão Geral', href: '/categorias-base' },
    { id: 'f2', label: 'Fórmula 2', href: '/categorias-base/f2' },
    { id: 'f3', label: 'Fórmula 3', href: '/categorias-base/f3' },
    { id: 'academy', label: 'F1 Academy', href: '/categorias-base/academy' },
  ] as const

  return (
    <div className="flex items-center gap-1.5 p-1 bg-card/60 border border-border/60 rounded-xl overflow-x-auto max-w-full no-scrollbar">
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id
        return (
          <Link
            key={tab.id}
            to={tab.href}
            className={`px-3.5 py-1.5 text-xs md:text-sm font-semibold rounded-lg transition-all whitespace-nowrap flex items-center gap-1.5 ${
              isActive
                ? 'bg-rose-500 text-white shadow-sm'
                : 'text-muted-foreground hover:text-foreground hover:bg-card/80'
            }`}
          >
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </div>
  )
}
