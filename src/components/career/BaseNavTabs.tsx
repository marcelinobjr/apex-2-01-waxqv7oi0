import { Link } from 'react-router-dom'

interface BaseNavTabsProps {
  // CHALLENGER-MERGE-01: 'academy' permanece aceito só para compatibilidade de
  // tipo — a aba Academy saiu do menu (vive em /challenger) e nunca fica ativa.
  activeTab: 'overview' | 'f2' | 'f3' | 'academy'
}

export function BaseNavTabs({ activeTab }: BaseNavTabsProps) {
  // CHALLENGER-MERGE-01 (28/12/2026) — A "F1 ACADEMY" SAIU DAS CATEGORIAS DE BASE.
  //
  // Palavras do dono: "esta f1 academy na verdade é a mesma coisa que a
  // challenge, logo, pode remover a f1 academy da categoria de base e renomeá-la
  // para challenger e deixar na página challenger".
  //
  // Ela não é degrau da pirâmide F3 → F2 → F1: é um campeonato PARALELO, com
  // grade própria de equipes fora da F1 e motor padronizado — exatamente o mesmo
  // desenho da Challenger. Manter a aba aqui sugeria uma progressão que não
  // existe, e ainda duplicava o que a Challenger já faz. Ela vive agora na página
  // dela, em /challenger.
  const tabs = [
    { id: 'overview', label: 'Visão Geral', href: '/categorias-base' },
    { id: 'f2', label: 'Fórmula 2', href: '/categorias-base/f2' },
    { id: 'f3', label: 'Fórmula 3', href: '/categorias-base/f3' },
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
