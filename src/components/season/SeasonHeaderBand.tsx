import { ArrowLeft } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { findCanonicalDriver } from '@/data/game'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'

interface SeasonHeaderBandProps {
  career: CareerRecord
  season: SeasonRecord
  events: SeasonEventRecord[]
  nextEvent?: SeasonEventRecord
}

/** Nome legível do piloto (catálogo → rótulo genérico); nunca o id cru na tela. */
function nomePiloto(driverId: string, driverName: string): string {
  const canon = findCanonicalDriver(driverId)
  if (canon?.nome) return canon.nome
  if (driverName.startsWith('gen_')) return 'Novato da base'
  return driverName || driverId
}

/**
 * Cabeçalho compartilhado das abas da Temporada: carreira, equipe, temporada,
 * etapa atual, próximo GP, posição no Mundial de Construtores e de cada piloto
 * da equipe. Todos os dados vêm de career/season/events já carregados pela página.
 */
export function SeasonHeaderBand({ career, season, events, nextEvent }: SeasonHeaderBandProps) {
  const navigate = useNavigate()
  const managedId = career.managed_team_id
  const teamName = career.teams_config_frozen?.find((t) => t.teamId === managedId)?.teamName ?? '—'

  const constructors = season.constructors_standings ?? []
  const constructorIdx = constructors.findIndex((c) => c.teamId === managedId)
  const constructorRow = constructorIdx >= 0 ? constructors[constructorIdx] : undefined

  const drivers = season.drivers_standings ?? []
  const managedDrivers = drivers
    .map((d, i) => ({ d, pos: i + 1 }))
    .filter(({ d }) => d.teamId === managedId)

  const totalRounds = season.total_rounds || events.length
  const oficializados = events.filter((ev) => ev.status === 'COMPLETED').length

  const cells: Array<{ label: string; value: string; detail?: string[] }> = [
    {
      label: 'Etapa atual',
      value: `${season.current_round} / ${totalRounds}`,
      detail: [`${oficializados} GPs oficializados`],
    },
    {
      label: 'Próximo GP',
      value: nextEvent ? nextEvent.track_name : 'Temporada encerrada',
      detail: nextEvent ? [`Etapa ${nextEvent.round} de ${totalRounds}`] : undefined,
    },
    {
      label: 'Mundial de Construtores',
      value: constructorRow ? `${constructorIdx + 1}º · ${constructorRow.points} pts` : '—',
      detail: constructorRow && constructors[0] ? [constructorRow.teamName] : undefined,
    },
    {
      label: 'Pilotos da equipe',
      value: managedDrivers.length
        ? managedDrivers
            .map(
              ({ d, pos }) => `${nomePiloto(d.driverId, d.driverName)} ${pos}º · ${d.points} pts`,
            )
            .join(' · ')
        : '—',
    },
  ]

  return (
    <section
      aria-label="Contexto da temporada"
      className="rounded-2xl border border-border/50 bg-card/40 p-4 md:p-5 space-y-4"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-mono uppercase tracking-wide text-muted-foreground truncate">
            {career.name}
          </p>
          <p className="text-lg font-extrabold text-foreground truncate">{teamName}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate('/equipe')}
          className="gap-1.5 self-start md:self-auto"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Minha Equipe
        </Button>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {cells.map((cell) => (
          <div key={cell.label} className="rounded-xl border border-border/40 bg-background/40 p-3">
            <dt className="text-[11px] font-mono uppercase tracking-wide text-muted-foreground">
              {cell.label}
            </dt>
            <dd className="mt-1 text-sm font-bold text-foreground break-words">{cell.value}</dd>
            {cell.detail?.map((line) => (
              <dd key={line} className="text-xs text-muted-foreground">
                {line}
              </dd>
            ))}
          </div>
        ))}
      </dl>
    </section>
  )
}
