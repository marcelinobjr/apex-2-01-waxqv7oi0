import { useState } from 'react'
import { CountryFlag } from '@/components/career/CountryFlag'
import { Button } from '@/components/ui/button'
import { resolveTeamCar, resolveTeamSmallLogo } from '@/services/assetsResolver'
import type { UniverseTeamRow } from './useUniverseData'

interface UniverseTeamCardProps {
  row: UniverseTeamRow
  managedTeamId: string | null
  onViewTeam: () => void
}

export function UniverseTeamCard({ row, managedTeamId, onViewTeam }: UniverseTeamCardProps) {
  const [logoFailed, setLogoFailed] = useState(false)
  const [photoFailed, setPhotoFailed] = useState(false)
  const isManaged = managedTeamId === row.id

  return (
    <li className={`unv-card${isManaged ? ' unv-card--managed' : ''}`} data-team-code={row.codigo}>
      <div
        className="unv-card__band"
        style={{ backgroundColor: row.corPrimaria }}
        aria-hidden="true"
      />
      <div className="unv-card__head">
        {row.team && !logoFailed ? (
          <img
            src={resolveTeamSmallLogo(row.id)}
            alt=""
            className="unv-card__emblem"
            width={36}
            height={36}
            loading="lazy"
            onError={() => setLogoFailed(true)}
          />
        ) : (
          <span className="unv-card__emblem unv-card__emblem--fallback" aria-hidden="true">
            {row.codigo || '—'}
          </span>
        )}
        <div className="unv-card__idbox">
          <h3 className="unv-card__name">{row.nome}</h3>
          <p className="unv-card__country">
            <CountryFlag key={row.codigoPais} codigo={row.codigoPais} />
            <span>{row.pais || 'País não informado'}</span>
          </p>
        </div>
        {isManaged && <span className="unv-card__tag">Sua equipe</span>}
      </div>
      <div className="unv-card__photo">
        {row.team && !photoFailed ? (
          <img
            src={resolveTeamCar(row.id)}
            alt={`Carro de referência da equipe ${row.nome}`}
            loading="lazy"
            onError={() => setPhotoFailed(true)}
          />
        ) : (
          <span>Imagem do carro indisponível</span>
        )}
      </div>
      <div className="unv-card__body">
        <div className="unv-card__pilots">
          {row.seats.map((seat) => (
            <div className="unv-pilot" key={`${seat.slot}:${seat.driverId ?? seat.status}`}>
              {seat.status === 'confirmed' ? (
                <>
                  <CountryFlag key={seat.codigoPais} codigo={seat.codigoPais} />
                  <span className="unv-pilot__code">{seat.sigla || '—'}</span>
                  <span className="unv-pilot__name">{seat.nome}</span>
                </>
              ) : (
                <>
                  <span className="unv-pilot__seat">{seat.slot}º titular</span>
                  <span className="unv-pilot__missing">{seat.label}</span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="unv-card__foot">
        <p className="unv-card__engine">
          <span>Motor</span> {row.engineSupplier || 'Motor não informado'}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="unv-card__action"
          onClick={onViewTeam}
          disabled={!row.team}
          aria-label={`Ver equipe ${row.nome}`}
        >
          {row.team ? 'Ver equipe →' : 'Ficha indisponível'}
        </Button>
      </div>
    </li>
  )
}
