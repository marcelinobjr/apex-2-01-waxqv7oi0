/**
 * UX-08B — Mundiais de Pilotos e de Construtores da página /temporada.
 *
 * Apresentação apenas: pontos, vitórias, ordenação, desempates, participantes e
 * vínculos vêm da fonte canônica (season.drivers_standings /
 * season.constructors_standings) — NADA é recalculado aqui. Em temporadas
 * históricas o vínculo exibido é o da classificação (ds.teamName), nunca a
 * equipe atual do piloto.
 *
 * Construtores: logo reduzido real (logo_reduzida/lr_*.jpg, resolveTeamSmallLogo
 * — associação por identidade canônica de equipe, nunca por posição/índice) +
 * nome completo; os códigos MER/MCL/FER deixam de ser exibidos.
 *
 * Pilotos: bandeira da nacionalidade (CountryFlag, driver.codigoPais) + sigla
 * canônica de 3 letras (driver.sigla) + nome completo. Ausência de sigla ou
 * bandeira é tratada de forma discreta ("—") e não é inventada.
 *
 * Destaque "Sua equipe": ciano suave na equipe do jogador e nos pilotos
 * vinculados a ela, sem alterar posição nem ordem.
 */
import { useState, type ReactNode } from 'react'
import { Trophy } from 'lucide-react'
import { CountryFlag } from '@/components/career/CountryFlag'
import { findCanonicalDriver } from '@/data/game'
import { cn } from '@/lib/utils'
import { resolveTeamSmallLogo, TEAM_PLACEHOLDER } from '@/services/assetsResolver'
import type { CareerRecord } from '@/services/career'
import type { SeasonRecord } from '@/services/teamManagement'

interface StandingsProps {
  season: SeasonRecord
  career: CareerRecord
  /** GPs oficializados da temporada exibida (estado da fonte canônica). */
  oficializados: number
}

interface GeneratedRookie {
  id?: string
  nome?: string
}

interface DriversStandingsProps extends StandingsProps {
  /** Novatos gerados proceduralmente (career_state.contracts_ledger.generatedRookies). */
  generatedRookies?: GeneratedRookie[]
}

/**
 * NAME-RESOLVE-01: ordem de resolução do nome — catálogo canônico → novato
 * gerado (contracts_ledger) → rótulo legível derivado do id. Nunca o id cru.
 */
function resolveDriverDisplayName(
  driverId: string,
  driverName: string | undefined,
  generatedRookies: GeneratedRookie[] | undefined,
): string {
  const canon = findCanonicalDriver(driverId)
  if (canon?.nome) return canon.nome
  const gen = (generatedRookies || []).find((r) => r?.id === driverId)
  if (gen?.nome) return gen.nome
  const bruto = String(driverName || driverId || '')
  if (bruto.startsWith('gen_')) {
    const ano = bruto.match(/(\d{4})/)?.[1]
    return `Novato ${ano || 'da base'} · ${bruto.slice(-4)}`
  }
  return bruto
}

/** Logo reduzido real da equipe; falha de imagem → fallback discreto com a sigla. */
function TeamLogo({
  teamId,
  teamCode,
  teamName,
}: {
  teamId: string
  teamCode?: string
  teamName: string
}) {
  const [falhou, setFalhou] = useState(false)
  const src = resolveTeamSmallLogo(teamId)
  const temAsset = Boolean(src) && src !== TEAM_PLACEHOLDER

  if (!temAsset || falhou) {
    return (
      <span className="stc-std2-logo stc-std2-logo--fallback" aria-hidden="true">
        {(teamCode || teamName).slice(0, 3).toUpperCase()}
      </span>
    )
  }

  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      width={44}
      height={30}
      onError={() => setFalhou(true)}
      className="stc-std2-logo"
    />
  )
}

/** Cascão comum dos dois mundiais: título, subtítulo de estado e tabela contínua. */
function StandingsShell({
  titulo,
  corIcone,
  subtitulo,
  vazio,
  painelClasse,
  children,
}: {
  titulo: string
  corIcone: 'ciano' | 'ouro'
  subtitulo: string | null
  vazio: boolean
  /** Variante do painel (ex.: "stc-std2-panel--constructors" ajusta a grade). */
  painelClasse?: string
  children: ReactNode
}) {
  return (
    <div className="stc-std2-shell">
      <section aria-label={titulo} className={cn('stc-std2-panel', painelClasse)}>
        <header className="stc-std2-headline">
          <Trophy
            className={cn(
              'w-7 h-7 shrink-0',
              corIcone === 'ouro' ? 'text-amber-400' : 'text-cyan-400',
            )}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h3 className="stc-std2-title">{titulo}</h3>
            {subtitulo && <p className="stc-std2-subtitle">{subtitulo}</p>}
          </div>
        </header>
        {vazio ? (
          <p className="stc-std2-empty">Classificação inicial · nenhuma etapa oficializada</p>
        ) : (
          children
        )}
      </section>
    </div>
  )
}

/**
 * Mundial de Construtores — POS. | EQUIPE (logo real + nome) | VITÓRIAS | PONTOS.
 */
export function SeasonConstructorsStandings({ season, career, oficializados }: StandingsProps) {
  const rows = season.constructors_standings ?? []
  const subtitulo =
    oficializados === 0 ? 'Classificação inicial · nenhuma etapa oficializada' : null

  return (
    <StandingsShell
      titulo="Mundial de Construtores"
      corIcone="ouro"
      subtitulo={subtitulo}
      vazio={rows.length === 0}
      painelClasse="stc-std2-panel--constructors"
    >
      <div className="stc-std2-grid stc-std2-head" aria-hidden="true">
        <span>Pos.</span>
        <span>Equipe</span>
        <span className="stc-std2-head-wins">Vitórias</span>
        <span className="stc-std2-head-pts">Pontos</span>
      </div>
      <ul className="stc-std2-table">
        {rows.map((cs, idx) => {
          const isManaged = cs.teamId === career.managed_team_id
          return (
            <li
              key={cs.teamId}
              className={cn('stc-std2-grid stc-std2-row', isManaged && 'stc-std2-row--managed')}
            >
              <span className="stc-std2-pos">
                {idx + 1}
                <span aria-hidden="true">º</span>
                <span className="sr-only">{`${idx + 1}º lugar`}</span>
              </span>
              <span className="stc-std2-id">
                <TeamLogo teamId={cs.teamId} teamCode={cs.teamCode} teamName={cs.teamName} />
                <span className="stc-std2-name">{cs.teamName}</span>
                {isManaged && <span className="stc-std2-badge">Sua equipe</span>}
                <span className="stc-std2-mobile-sub" aria-hidden="true">
                  {cs.wins} vit.
                </span>
              </span>
              <span className="stc-std2-wins">
                <span className="sr-only">Vitórias: </span>
                {cs.wins}
              </span>
              <span className="stc-std2-pts">
                <span className="sr-only">Pontos: </span>
                {cs.points} pts
              </span>
            </li>
          )
        })}
      </ul>
      <p className="stc-std2-foot">APEX GP Manager 2.0 · {season.year}</p>
    </StandingsShell>
  )
}

/**
 * Mundial de Pilotos — POS. | PILOTO (bandeira + sigla + nome) | EQUIPE |
 * VITÓRIAS | PONTOS. Pilotos da equipe do jogador recebem o selo "Sua equipe"
 * na coluna EQUIPE (vínculo exibido pela fonte canônica, preservado em
 * temporadas históricas).
 */
export function SeasonDriversStandings({
  season,
  career,
  oficializados,
  generatedRookies,
}: DriversStandingsProps) {
  const rows = season.drivers_standings ?? []
  const subtitulo =
    oficializados === 0 ? 'Classificação inicial · nenhuma etapa oficializada' : null

  const managedTeamName = career.teams_config_frozen?.find(
    (t) => t.teamId === career.managed_team_id,
  )?.teamName

  return (
    <StandingsShell
      titulo="Mundial de Pilotos"
      corIcone="ciano"
      subtitulo={subtitulo}
      vazio={rows.length === 0}
    >
      <div className="stc-std2-grid stc-std2-head" aria-hidden="true">
        <span>Pos.</span>
        <span>Piloto</span>
        <span>Equipe</span>
        <span className="stc-std2-head-wins">Vitórias</span>
        <span className="stc-std2-head-pts">Pontos</span>
      </div>
      <ul className="stc-std2-table">
        {rows.map((ds, idx) => {
          const canon = findCanonicalDriver(ds.driverId)
          const isManaged = ds.teamId
            ? ds.teamId === career.managed_team_id
            : Boolean(managedTeamName) && ds.teamName === managedTeamName
          const nome = resolveDriverDisplayName(ds.driverId, ds.driverName, generatedRookies)
          return (
            <li
              key={ds.driverId}
              className={cn('stc-std2-grid stc-std2-row', isManaged && 'stc-std2-row--managed')}
            >
              <span className="stc-std2-pos">
                {idx + 1}
                <span aria-hidden="true">º</span>
                <span className="sr-only">{`${idx + 1}º lugar`}</span>
              </span>
              <span className="stc-std2-id">
                <span className="stc-std2-driver-id">
                  <CountryFlag codigo={canon?.codigoPais} width={22} className="stc-std2-flag" />
                  <span className="stc-std2-sigla">{canon?.sigla || '—'}</span>
                </span>
                <span className="stc-std2-name">{nome}</span>
                <span className="stc-std2-mobile-sub" aria-hidden="true">
                  {ds.teamName} · {ds.wins} vit.
                </span>
              </span>
              <span className="stc-std2-team">
                {ds.teamName}
                {isManaged && <span className="stc-std2-badge">Sua equipe</span>}
              </span>
              <span className="stc-std2-wins">
                <span className="sr-only">Vitórias: </span>
                {ds.wins}
              </span>
              <span className="stc-std2-pts">
                <span className="sr-only">Pontos: </span>
                {ds.points}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="stc-std2-foot">APEX GP Manager 2.0 · {season.year}</p>
    </StandingsShell>
  )
}
