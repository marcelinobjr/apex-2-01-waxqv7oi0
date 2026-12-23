import type { UniverseApexSection } from './UniverseApexSubnav'

const SECTION_LABELS: Record<UniverseApexSection, string> = {
  grid: 'Grid da Temporada',
  teams: 'Equipes',
  drivers: 'Pilotos',
  engines: 'Motores',
  circuits: 'Circuitos',
}

export function UniversePlaceholder({ section }: { section: UniverseApexSection }) {
  return (
    <div className="unv-placeholder" role="status">
      <h2 className="unv-placeholder__title">{SECTION_LABELS[section]}</h2>
      <p className="unv-placeholder__desc">
        Esta seção do Universo APEX está em preparação e será liberada nas próximas rodadas.
      </p>
    </div>
  )
}
