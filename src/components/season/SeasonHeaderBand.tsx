import { ArrowLeft, Flag } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { findCanonicalDriver } from '@/data/game'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord, SeasonRecord } from '@/services/teamManagement'

interface SeasonHeaderBandProps {
  career: CareerRecord
  season: SeasonRecord
  events: SeasonEventRecord[]
  nextEvent?: SeasonEventRecord
}

/**
 * Nome legível e curto do piloto (catálogo → rótulo genérico); nunca o id cru
 * na tela. No cabeçalho compacto o sobrenome basta para caber em uma linha.
 */
function sobrenomePiloto(driverId: string, driverName: string): string {
  const canon = findCanonicalDriver(driverId)
  const nome = canon?.nome || (driverName.startsWith('gen_') ? '' : driverName)
  if (!nome) return 'Novato'
  const partes = nome.trim().split(/\s+/)
  return partes.length > 1 ? partes[partes.length - 1] : nome
}

/**
 * UX-08A item 2 — cabeçalho compacto da Temporada: uma única faixa com
 * identidade da carreira/equipe, temporada, etapa atual, GPs oficializados,
 * pontos e posição da equipe e pontos dos pilotos da casa. O que o painel do
 * próximo GP já destaca (nome/país/circuito do GP) NÃO é repetido aqui.
 *
 * Antes da primeira classificação oficializada (0 pontos para todos), a
 * posição 0º é apresentada como "— · empate inicial" — apresentação apenas:
 * nenhuma regra de desempate ou ordem do motor é alterada.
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
  const temporadaEncerrada = season.status === 'COMPLETED'

  // Apresentação apenas: com todas as pontuações em 0 (antes da 1ª oficialização)
  // ninguém "conquistou" posição — exibimos empate inicial em vez de um 1º lugar.
  const pontuacaoZero = constructorRow
    ? constructorRow.points === 0 &&
      constructors.every((c) => c.points === 0) &&
      oficializados === 0
    : false

  const etapaAtual = temporadaEncerrada
    ? 'Encerrada'
    : `Etapa ${nextEvent?.round ?? season.current_round} / ${totalRounds}`

  return (
    <section
      aria-label="Contexto da temporada"
      className="stc-header-band rounded-2xl border border-border/50 bg-card/50 px-4 py-3"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-widest text-primary font-bold truncate">
              {career.name}
            </p>
            <p className="text-base font-extrabold text-foreground leading-tight truncate">
              {teamName}
              <span className="ml-2 text-sm font-bold text-muted-foreground">
                Temporada {season.year}
              </span>
            </p>
          </div>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate('/equipe')}
          className="gap-1.5 self-start lg:self-auto shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Minha Equipe
        </Button>
      </div>

      <dl className="stc-header-grid mt-3 grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-5 border-t border-border/30 pt-3">
        <div className="stc-header-cell">
          <dt>{temporadaEncerrada ? 'Temporada' : 'Etapa atual'}</dt>
          <dd>{etapaAtual}</dd>
        </div>
        <div className="stc-header-cell">
          <dt>
            <Flag className="inline w-3 h-3 mr-1 -mt-0.5" aria-hidden="true" />
            GPs oficializados
          </dt>
          <dd>
            {oficializados} / {totalRounds}
          </dd>
        </div>
        <div className="stc-header-cell">
          <dt>Mundial de Construtores</dt>
          <dd>
            {constructorRow
              ? pontuacaoZero
                ? '— · empate inicial'
                : `${constructorIdx + 1}º · ${constructorRow.points} pts`
              : '—'}
          </dd>
        </div>
        <div className="stc-header-cell stc-header-cell--wide">
          <dt>Pilotos da equipe</dt>
          <dd>
            {managedDrivers.length
              ? managedDrivers
                  .map(
                    ({ d, pos }) =>
                      `${sobrenomePiloto(d.driverId, d.driverName)} ${
                        pontuacaoZero ? '—' : `${pos}º`
                      } · ${d.points} pts`,
                  )
                  .join(' · ')
              : '—'}
          </dd>
        </div>
      </dl>
    </section>
  )
}
