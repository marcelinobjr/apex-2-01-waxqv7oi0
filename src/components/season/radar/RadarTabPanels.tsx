/**
 * UX-08C.1 — Painéis Resumo / Equipes / Pilotos do Radar da Temporada.
 *
 * APRESENTAÇÃO APENAS: nenhum cálculo esportivo aqui. Pontos, posições,
 * projeções e semáforo vêm do RadarSeasonView já calculado pelo serviço
 * (seasonRadarProjection + seasonRadarRealDataService, somente leitura).
 *
 * Estados de ausência NEVER viram zero: sem etapa oficial pontuável, posição,
 * pontos, diferença e situação exibem "—" / "Aguardando resultados". Os
 * rótulos de situação traduzem os estados JÁ calculados pelo Radar
 * (VERDE/AMARELO/VERMELHO/CINZA) para a linguagem do jogador — nenhuma regra
 * nova de comparação é criada nesta camada.
 *
 * Identidade (pranchas UX-08C.1): painéis azul-petróleo, ciano para destaque
 * "Sua equipe" e navegação ativa, tabela contínua e ampla (sem rolagem
 * vertical interna), logos reais da pasta logo_reduzida e bandeira + sigla
 * canônica de três letras do piloto (nunca derivada do nome).
 */
import { useState } from 'react'
import { CountryFlag } from '@/components/career/CountryFlag'
import { findCanonicalDriver } from '@/data/game'
import { cn } from '@/lib/utils'
import { resolveTeamSmallLogo, TEAM_PLACEHOLDER } from '@/services/assetsResolver'
import type { RadarLightAssessment, RadarSeasonView } from '@/services/seasonRadarProjection'

type NomeResolver = (valor: string | undefined | null) => string

/* ------------------------------------------------------------------ */
/* Situação — tradução dos estados já calculados pelo Radar            */
/* ------------------------------------------------------------------ */

function situacaoDe(a: RadarLightAssessment): { word: string; cls: string } {
  switch (a.light) {
    case 'VERDE':
      return { word: 'Acima', cls: 'rdx-sit--acima' }
    case 'AMARELO':
      return { word: 'Em linha', cls: 'rdx-sit--linha' }
    case 'VERMELHO':
      return { word: 'Abaixo', cls: 'rdx-sit--abaixo' }
    default:
      return { word: 'Aguardando resultados', cls: 'rdx-sit--aguardando' }
  }
}

function SituacaoPill({ a }: { a: RadarLightAssessment }) {
  const s = situacaoDe(a)
  return (
    <span role="status" aria-label={a.label} className={cn('rdx-sit', s.cls)}>
      {s.word}
    </span>
  )
}

type RadarTrend = RadarSeasonView['teams'][number]['trend']

const TREND_META = {
  SUBINDO: { icon: '↑', word: 'Em alta', cls: 'rdx-trend--alta' },
  CAINDO: { icon: '↓', word: 'Em queda', cls: 'rdx-trend--queda' },
  ESTAVEL: { icon: '→', word: 'Estável', cls: 'rdx-trend--neutra' },
  SEM_DADOS: { icon: '—', word: 'Sem dados', cls: 'rdx-trend--neutra' },
} as const

function Tendencia({ trend }: { trend: RadarTrend }) {
  const m = TREND_META[trend]
  return (
    <span className={cn('rdx-trend', m.cls)} aria-label={`Tendência: ${m.word}`}>
      <span aria-hidden="true">{m.icon}</span>
      {m.word}
    </span>
  )
}

function SituacaoComTendencia({
  a,
  trend,
  temResultados,
}: {
  a: RadarLightAssessment
  trend: RadarTrend
  temResultados: boolean
}) {
  if (!temResultados) {
    return <span className="rdx-sit rdx-sit--aguardando">Aguardando resultados</span>
  }
  return (
    <div className="rdx-assessment">
      <SituacaoPill a={a} />
      <Tendencia trend={trend} />
      {a.preliminary === 'PRELIMINAR' && (
        <span className="rdx-assessment-note">Avaliação preliminar</span>
      )}
    </div>
  )
}

function difFmt(d: number): string {
  return d > 0 ? `+${d}` : `${d}`
}

/* ------------------------------------------------------------------ */
/* Logo reduzido real (mesma fonte do Mundial de Construtores)          */
/* ------------------------------------------------------------------ */

function TeamLogo({ teamId, teamName }: { teamId: string; teamName: string }) {
  const [falhou, setFalhou] = useState(false)
  const src = resolveTeamSmallLogo(teamId)
  const temAsset = Boolean(src) && src !== TEAM_PLACEHOLDER

  if (!temAsset || falhou) {
    return (
      <span className="rdx-logo rdx-logo--fallback" aria-hidden="true">
        {teamName.slice(0, 3).toUpperCase()}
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
      className="rdx-logo"
    />
  )
}

/* ------------------------------------------------------------------ */
/* Resumo — painel principal da equipe do jogador                      */
/* ------------------------------------------------------------------ */

export function RadarResumoTab({
  view,
  nome,
  etapasOficiais,
}: {
  view: RadarSeasonView
  nome: NomeResolver
  etapasOficiais: number
}) {
  const row = view.teams.find((t) => t.team.isPlayerTeam)
  if (!row) {
    return (
      <div className="rdx-panel rdx-empty-panel">
        <p className="rdx-empty-text">
          A equipe do jogador não foi identificada nesta temporada — sem dados a exibir.
        </p>
      </div>
    )
  }

  const temResultados = etapasOficiais > 0
  const sit = situacaoDe(row.assessment)
  const p = view.preview

  return (
    <div className="rdx-stack">
      <section className="rdx-panel rdx-hero" aria-label="Resumo da sua equipe">
        <div className="rdx-hero-head">
          <TeamLogo teamId={row.team.id} teamName={row.team.name} />
          <span className="rdx-hero-name">{row.team.name}</span>
          <span className="rdx-badge">Sua equipe</span>
          <span
            className={cn('rdx-sit rdx-hero-sit', temResultados ? sit.cls : 'rdx-sit--aguardando')}
          >
            {temResultados ? sit.word : 'Aguardando resultados'}
          </span>
        </div>
        <div className="rdx-hero-grid">
          <div className="rdx-metric">
            <p className="rdx-metric-label">Previsão inicial</p>
            <p className="rdx-metric-value rdx-metric-value--cyan">
              {row.team.projectedPosition > 0 ? `${row.team.projectedPosition}º lugar` : '—'}
            </p>
            <p className="rdx-metric-sub">
              {row.team.projectedPosition > 0
                ? 'Projeção definida na pré-temporada'
                : 'Projeção indisponível para esta temporada'}
            </p>
          </div>
          <div className="rdx-metric">
            <p className="rdx-metric-label">Classificação atual</p>
            <p className="rdx-metric-value">
              {temResultados ? `${row.actualPosition}º lugar` : '—'}
            </p>
            <p className="rdx-metric-sub">
              {temResultados
                ? 'Classificação oficial atual'
                : 'Aguardando o primeiro resultado oficial'}
            </p>
          </div>
          <div className="rdx-metric">
            <p className="rdx-metric-label">Pontos obtidos</p>
            <p className="rdx-metric-value">{temResultados ? `${row.actualPoints} pts` : '—'}</p>
            <p className="rdx-metric-sub">
              {temResultados
                ? `Em ${etapasOficiais} ${etapasOficiais === 1 ? 'etapa oficial' : 'etapas oficiais'}`
                : 'Nenhum resultado oficial'}
            </p>
          </div>
          <div className="rdx-metric">
            <p className="rdx-metric-label">Desempenho</p>
            <p className="rdx-metric-value">{temResultados ? sit.word : 'Ainda não avaliado'}</p>
            <p className="rdx-metric-sub">
              {temResultados ? 'Baseado em resultados oficiais' : 'Após a primeira etapa oficial'}
            </p>
            {temResultados && (
              <div className="rdx-assessment-meta">
                <Tendencia trend={row.trend} />
                {row.assessment.realizationPct !== null && (
                  <span>Realização: {Math.round(row.assessment.realizationPct)}%</span>
                )}
                {row.assessment.preliminary === 'PRELIMINAR' && <span>Avaliação preliminar</span>}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="rdx-duo">
        <section className="rdx-panel rdx-compact" aria-label="Acompanhamento da temporada">
          <header className="rdx-compact-head">
            <h3>Acompanhamento da temporada</h3>
          </header>
          {!temResultados ? (
            <div className="rdx-empty">
              <p className="rdx-empty-title">A temporada ainda vai começar.</p>
              <p className="rdx-empty-text">
                A comparação entre previsão e resultado será exibida após a primeira etapa
                oficializada.
              </p>
              <p className="rdx-empty-note">A previsão inicial permanece como referência.</p>
            </div>
          ) : (
            <dl className="rdx-facts">
              <div>
                <dt>Favoritos ao título</dt>
                <dd>
                  {p.titleFavorites.length
                    ? p.titleFavorites.map((f) => nome(f.name)).join(', ')
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>Outsiders</dt>
                <dd>
                  {p.outsiders.length ? p.outsiders.map((o) => nome(o.name)).join(', ') : '—'}
                </dd>
              </div>
              <div>
                <dt>Transferências</dt>
                <dd>
                  {p.transfers.length
                    ? p.transfers
                        .map((t) => `${nome(t.driver)}: ${t.fromTeam} → ${t.toTeam}`)
                        .join(' · ')
                    : '—'}
                </dd>
              </div>
              <div>
                <dt>Estreantes</dt>
                <dd>{p.rookies.length ? p.rookies.map((r) => nome(r)).join(', ') : '—'}</dd>
              </div>
              <div>
                <dt>Retornos</dt>
                <dd>
                  {p.returningDrivers.length
                    ? p.returningDrivers.map((r) => nome(r)).join(', ')
                    : '—'}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="rdx-panel rdx-compact" aria-label="Histórico da carreira">
          <header className="rdx-compact-head">
            <h3>Histórico da carreira</h3>
          </header>
          {p.previousChampions.length === 0 ? (
            <div className="rdx-empty">
              <p className="rdx-empty-title">Sem histórico disponível</p>
              <p className="rdx-empty-text">
                Campeões, rivalidades e outros destaques aparecerão aqui quando houver registros na
                carreira.
              </p>
            </div>
          ) : (
            <ul className="rdx-champs">
              {p.previousChampions.map((c, i) => (
                <li key={`${c.year}-${c.title}-${i}`}>
                  <span className="rdx-champs-year">{c.year}</span>
                  <span className="rdx-champs-title">
                    {c.title === 'PILOTOS' ? 'Pilotos' : 'Construtores'}
                  </span>
                  <span className="rdx-champs-name">{nome(c.subject)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <p className="rdx-note">
        Expectativas definidas no início da temporada. Avaliações baseadas em resultados oficiais.
      </p>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Radar de Equipes — tabela contínua e ampla                          */
/* ------------------------------------------------------------------ */

export function RadarEquipesTab({
  view,
  etapasOficiais,
}: {
  view: RadarSeasonView
  etapasOficiais: number
}) {
  const temResultados = etapasOficiais > 0
  const refRound = temResultados ? view.meta.currentRound : null
  const playerRow = view.teams.find((t) => t.team.isPlayerTeam)
  const colPeriodo =
    temResultados && refRound ? `Esperados até a etapa ${refRound}` : 'Esperados no período'

  return (
    <div className="rdx-stack">
      {playerRow && temResultados && refRound !== null && (
        <section className="rdx-panel rdx-strip" aria-label="Resumo da sua equipe">
          <div className="rdx-strip-id">
            <TeamLogo teamId={playerRow.team.id} teamName={playerRow.team.name} />
            <span className="rdx-strip-name">{playerRow.team.name}</span>
            <span className="rdx-badge">Sua equipe</span>
          </div>
          <div className="rdx-strip-fact">
            <strong>{playerRow.actualPosition}º lugar</strong>
            <span>atual</span>
          </div>
          <div className="rdx-strip-fact">
            <strong>{playerRow.actualPoints} pts</strong>
            <span>obtidos</span>
          </div>
          <div className="rdx-strip-fact">
            <strong
              className={
                playerRow.actualPoints - playerRow.expectedPointsToScoredRounds >= 0
                  ? 'rdx-dif--pos'
                  : 'rdx-dif--neg'
              }
            >
              {difFmt(playerRow.actualPoints - playerRow.expectedPointsToScoredRounds)} pts
            </strong>
            <span>sobre a expectativa até a etapa {refRound}</span>
          </div>
        </section>
      )}

      <section className="rdx-panel rdx-tablepanel" aria-label="Radar de equipes">
        <header className="rdx-tablepanel-head">
          <h3>Radar de equipes</h3>
          <span className="rdx-tablepanel-count">
            {view.teams.length}{' '}
            {view.teams.length === 1 ? 'equipe participante' : 'equipes participantes'}
          </span>
        </header>
        <div className="rdx-tablewrap">
          <table className="rdx-table">
            <thead>
              <tr>
                <th className="rdx-th--wide">Equipe</th>
                <th>Previsão final</th>
                <th>Posição atual</th>
                <th>{colPeriodo}</th>
                <th>Pontos obtidos</th>
                <th>Diferença</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {view.teams.map((row) => {
                const dif = row.actualPoints - row.expectedPointsToScoredRounds
                return (
                  <tr
                    key={row.team.id}
                    className={cn('rdx-row', row.team.isPlayerTeam && 'rdx-row--managed')}
                  >
                    <td>
                      <span className="rdx-teamcell">
                        <TeamLogo teamId={row.team.id} teamName={row.team.name} />
                        <span className="rdx-name">{row.team.name}</span>
                        {row.team.isPlayerTeam && <span className="rdx-badge">Sua equipe</span>}
                      </span>
                    </td>
                    <td>
                      {row.team.projectedPosition > 0 ? `${row.team.projectedPosition}º` : '—'}
                    </td>
                    <td>{temResultados ? `${row.actualPosition}º` : '—'}</td>
                    <td>{temResultados ? row.expectedPointsToScoredRounds : '—'}</td>
                    <td className="rdx-td--strong">{temResultados ? row.actualPoints : '—'}</td>
                    <td
                      className={cn(temResultados && (dif >= 0 ? 'rdx-dif--pos' : 'rdx-dif--neg'))}
                    >
                      {temResultados ? difFmt(dif) : '—'}
                    </td>
                    <td>
                      <SituacaoComTendencia
                        a={row.assessment}
                        trend={row.trend}
                        temResultados={temResultados}
                      />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="rdx-foot">
          {temResultados
            ? `A posição prevista refere-se ao fim da temporada. Os pontos esperados e obtidos cobrem as mesmas ${etapasOficiais} ${etapasOficiais === 1 ? 'etapa oficial' : 'etapas oficiais'}.`
            : 'Sem etapas oficiais pontuáveis — a comparação entre expectativa e resultado começa após o primeiro resultado oficial.'}
        </p>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Radar de Pilotos — bandeira + sigla canônica + nome                 */
/* ------------------------------------------------------------------ */

export function RadarPilotosTab({
  view,
  nome,
  etapasOficiais,
}: {
  view: RadarSeasonView
  nome: NomeResolver
  etapasOficiais: number
}) {
  const temResultados = etapasOficiais > 0
  const refRound = temResultados ? view.meta.currentRound : null
  const playerTeam = view.teams.find((t) => t.team.isPlayerTeam)
  const playerTeamId = playerTeam?.team.id ?? view.playerTeamId
  const playerTeamName = playerTeam?.team.name ?? ''

  const isManagedDriver = (d: RadarSeasonView['drivers'][number]['driver']): boolean =>
    (Boolean(d.initialTeamId) && d.initialTeamId === playerTeamId) ||
    (Boolean(playerTeamName) && d.initialTeamName === playerTeamName)

  const playerDrivers = view.drivers.filter((r) => isManagedDriver(r.driver))
  const colPeriodo =
    temResultados && refRound ? `Esperados até a etapa ${refRound}` : 'Esperados no período'

  return (
    <div className="rdx-stack">
      {playerTeam && playerDrivers.length > 0 && (
        <section className="rdx-panel rdx-strip" aria-label="Pilotos da sua equipe">
          <div className="rdx-strip-id">
            <TeamLogo teamId={playerTeam.team.id} teamName={playerTeam.team.name} />
            <span className="rdx-strip-name">Pilotos da sua equipe</span>
          </div>
          {playerDrivers.map((d) => {
            const canon = findCanonicalDriver(d.driver.id)
            return (
              <div className="rdx-strip-fact" key={d.driver.id}>
                <strong>
                  {canon?.sigla || '—'} · {nome(d.driver.name)}
                </strong>
                <span>{temResultados ? `${d.actualPoints} pts` : 'sem resultados oficiais'}</span>
              </div>
            )
          })}
        </section>
      )}

      <section className="rdx-panel rdx-tablepanel" aria-label="Radar de pilotos">
        <header className="rdx-tablepanel-head">
          <h3>Radar de pilotos</h3>
          <span className="rdx-tablepanel-count">
            {view.drivers.length}{' '}
            {view.drivers.length === 1 ? 'piloto participante' : 'pilotos participantes'}
          </span>
        </header>
        {view.drivers.length === 0 ? (
          <div className="rdx-empty">
            <p className="rdx-empty-title">Sem projeções individuais disponíveis</p>
            <p className="rdx-empty-text">
              Nenhum piloto com dados carregados para esta temporada — a tabela será preenchida
              quando houver registros oficiais ou projeções individuais.
            </p>
          </div>
        ) : (
          <>
            <div className="rdx-tablewrap">
              <table className="rdx-table">
                <thead>
                  <tr>
                    <th>Atual</th>
                    <th className="rdx-th--wide">Piloto</th>
                    <th className="rdx-th--wide">Equipe</th>
                    <th>Previsão final</th>
                    <th>{colPeriodo}</th>
                    <th>Obtidos</th>
                    <th>Diferença</th>
                    <th>Situação</th>
                  </tr>
                </thead>
                <tbody>
                  {view.drivers.map((row) => {
                    const canon = findCanonicalDriver(row.driver.id)
                    const dif = row.actualPoints - row.expectedPointsToScoredRounds
                    const managed = isManagedDriver(row.driver)
                    return (
                      <tr
                        key={row.driver.id}
                        className={cn('rdx-row', managed && 'rdx-row--managed')}
                      >
                        <td>{temResultados ? `${row.actualPosition}º` : '—'}</td>
                        <td>
                          <span className="rdx-teamcell">
                            <span className="rdx-driver-id">
                              <CountryFlag
                                codigo={canon?.codigoPais}
                                width={22}
                                className="rdx-flag"
                              />
                              <span className="rdx-sigla">{canon?.sigla || '—'}</span>
                            </span>
                            <span className="rdx-name">{nome(row.driver.name)}</span>
                          </span>
                        </td>
                        <td>
                          <span className="rdx-teamcell">
                            <TeamLogo
                              teamId={row.driver.initialTeamId}
                              teamName={row.driver.initialTeamName}
                            />
                            <span>{row.driver.initialTeamName}</span>
                          </span>
                        </td>
                        <td>
                          {row.driver.projectedPosition > 0
                            ? `${row.driver.projectedPosition}º`
                            : '—'}
                        </td>
                        <td>{temResultados ? row.expectedPointsToScoredRounds : '—'}</td>
                        <td className="rdx-td--strong">{temResultados ? row.actualPoints : '—'}</td>
                        <td
                          className={cn(
                            temResultados && (dif >= 0 ? 'rdx-dif--pos' : 'rdx-dif--neg'),
                          )}
                        >
                          {temResultados ? difFmt(dif) : '—'}
                        </td>
                        <td>
                          <SituacaoComTendencia
                            a={row.assessment}
                            trend={row.trend}
                            temResultados={temResultados}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <p className="rdx-foot">
              {temResultados && refRound !== null
                ? `Previsão final: posição estimada para o fim da temporada. Pontos esperados e obtidos comparados até a etapa ${refRound}.`
                : 'Previsão final: posição estimada para o fim da temporada. A comparação de pontos começa após o primeiro resultado oficial.'}
            </p>
          </>
        )}
      </section>
    </div>
  )
}
