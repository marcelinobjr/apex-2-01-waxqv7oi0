import { CountryFlag } from '@/components/career/CountryFlag'
import { Button } from '@/components/ui/button'
import { resolveDriverPortrait } from '@/services/assetsResolver'
import { teams } from '@/data/game'
import type { UniverseTeamRow } from './useUniverseData'

interface UniverseTeamCardProps {
  row: UniverseTeamRow
  managedTeamId: string | null
  onViewTeam: () => void
}

export function UniverseTeamCard({ row, managedTeamId, onViewTeam }: UniverseTeamCardProps) {
  const isManaged = managedTeamId === row.id
  const team = teams.find((t) => t.id === row.id)

  return (
    <li
      className={`unv-card${isManaged ? ' unv-card--managed' : ''}${row.isParticipating ? '' : ' unv-card--offgrid'}`}
      data-team-code={row.codigo}
    >
      <div
        className="unv-card__band"
        style={{ backgroundColor: row.corPrimaria }}
        aria-hidden="true"
      />
      <div className="unv-card__head">
        {team && (
          <img
            src={team.emblema}
            alt={`Emblema da equipe ${row.nome}`}
            className="unv-card__emblem"
            width={48}
            height={48}
            loading="lazy"
          />
        )}
        <div className="unv-card__idbox">
          <p className="unv-card__code" style={{ color: row.corPrimaria }}>
            {row.codigo}
          </p>
          <h3 className="unv-card__name">{row.nome}</h3>
          <p className="unv-card__country">
            <CountryFlag countryCode={row.codigoPais} />
            <span>{row.pais}</span>
          </p>
        </div>
        {isManaged && <span className="unv-card__tag">Sua equipe</span>}
      </div>

      <div className="unv-card__body">
        <div className="unv-card__pilots">
          {row.drivers.length === 0 ? (
            <p className="unv-card__nopilot">Sem pilotos contratados</p>
          ) : (
            row.drivers.map((d) => (
              <div className="unv-pilot" key={d.id}>
                <img
                  src={resolveDriverPortrait(d.id, d.imagem)}
                  alt={`Retrato de ${d.nome}`}
                  className="unv-pilot__img"
                  width={44}
                  height={44}
                  loading="lazy"
                />
                <div className="unv-pilot__meta">
                  <p className="unv-pilot__name">{d.nome}</p>
                  <p className="unv-pilot__ovr">OVR {d.overall}</p>
                </div>
              </div>
            ))
          )}
        </div>
        <dl className="unv-card__facts">
          <div className="unv-fact">
            <dt>Motor</dt>
            <dd>{row.engineSupplier}</dd>
          </div>
          <div className="unv-fact">
            <dt>Status</dt>
            <dd>{row.lineupDescription}</dd>
          </div>
        </dl>
      </div>

      <div className="unv-card__foot">
        <Button size="sm" onClick={onViewTeam} aria-label={`Ver equipe ${row.nome}`}>
          Ver equipe
        </Button>
      </div>
    </li>
  )
}
