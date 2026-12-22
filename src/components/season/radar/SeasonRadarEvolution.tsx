/**
 * UX-08C-FECHAMENTO — Seção EVOLUÇÃO da aba Evolução do Radar da Temporada.
 *
 * EXTRAÇÃO DELIMITADA de SeasonRadarPage.tsx (a página importa daqui):
 * mesma lógica, mesmo contrato — a suíte isolada (R04–R09) exercita ESTE
 * módulo, que é o efetivamente usado pela página.
 *
 * SEMÂNTICA (defeito corrigido): resultado AUSENTE não é resultado ZERO.
 *   - Rodada sem contribuição real → actualCum permanece null (agregação em
 *     src/services/seasonRadarEvolution.ts, que usa buildAccumulatedCurves).
 *   - Zero real é resultado válido (marcador em zero, legenda "Real 0 pts").
 *   - Lacuna null entre resultados interrompe o traçado real (segmentos
 *     separados — nada interpolado ou fabricado).
 *   - Rodada futura nunca recebe ponto real nem prolonga horizontalmente o
 *     último resultado; a projeção mantém o horizonte da temporada.
 *
 * Linguagem visual dos painéis rdx-* (radar-tab-panels.css): classes locais
 * rdx-evolution-*; ciano = curva real; projeção clara e tracejada; legenda
 * com texto E diferenciação de traço; estado vazio padrão dos painéis.
 */
import { useMemo, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  aggregateAccumulatedCurves,
  lastActualOf,
  splitRealSegments,
  type EvolutionPt,
} from '@/services/seasonRadarEvolution'
import type { RadarSeasonView } from '@/services/seasonRadarProjection'

type NomeResolver = (valor: string | undefined | null) => string
type Scope = 'TEMPORADA' | 'EQUIPE' | 'PILOTO'

const SCOPE_LABELS: Record<Scope, string> = {
  TEMPORADA: 'Temporada inteira',
  EQUIPE: 'Por equipe',
  PILOTO: 'Por piloto',
}

function fmtPts(v: number): string {
  return `${v} ${v === 1 ? 'pt' : 'pts'}`
}

/** Rótulo do último valor real (null nunca vira 0). */
export function lastActualLabel(lastActual: number | null): string {
  if (lastActual === null) return 'Real —'
  return `Real ${fmtPts(lastActual)}`
}

export function EvolutionSection({ view, nome }: { view: RadarSeasonView; nome: NomeResolver }) {
  const [scope, setScope] = useState<Scope>('TEMPORADA')
  const teamOptions = view.teams.map((t) => t.team)
  const driverOptions = view.drivers.map((d) => d.driver)

  const [teamId, setTeamId] = useState(view.playerTeamId)
  const [driverId, setDriverId] = useState(
    driverOptions.find((d) => d.initialTeamId === view.playerTeamId)?.id ??
      driverOptions[0]?.id ??
      '',
  )

  const chart = useMemo<EvolutionPt[]>(() => {
    if (scope === 'TEMPORADA') {
      return aggregateAccumulatedCurves(view.teams.map((t) => t.series))
    }
    const series =
      scope === 'EQUIPE'
        ? (view.teams.find((t) => t.team.id === teamId)?.series ?? [])
        : (view.drivers.find((d) => d.driver.id === driverId)?.series ?? [])
    return aggregateAccumulatedCurves(series.length > 0 ? [series] : [])
  }, [scope, teamId, driverId, view])

  // Geometria — margem interna para marcador na 1ª rodada, no máximo e na
  // base zero não serem cortados; série com uma única rodada não divide por
  // zero (baseX = chart.length === 1 ? 0 : ...).
  const W = 100
  const H = 40
  const PAD_X = 2.5
  const PAD_Y = 2.5
  const maxVal = Math.max(...chart.map((c) => Math.max(c.expectedCum, c.actualCum ?? 0)), 1)
  const xFor = (i: number): number =>
    chart.length <= 1 ? PAD_X : PAD_X + (i / (chart.length - 1)) * (W - 2 * PAD_X)
  const yFor = (v: number): number => H - PAD_Y - (v / maxVal) * (H - 2 * PAD_Y)

  const realSegments = useMemo(() => splitRealSegments(chart), [chart])
  const projPoints = chart
  const lastActual = lastActualOf(chart)
  const lastProj = chart[chart.length - 1]?.expectedCum ?? null
  const totalRounds = chart.length

  const projPath = useMemo(() => {
    if (projPoints.length === 0) return null
    const pts = projPoints.map((c, i) => `${xFor(i).toFixed(2)},${yFor(c.expectedCum).toFixed(2)}`)
    return `M${pts.join(' L')}`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart, maxVal])

  const selectedName =
    scope === 'EQUIPE'
      ? (teamOptions.find((t) => t.id === teamId)?.name ?? '—')
      : scope === 'PILOTO'
        ? nome(driverOptions.find((d) => d.id === driverId)?.name)
        : 'Temporada inteira'

  return (
    <div className="rdx-stack">
      {/* Título + identificação do escopo */}
      <section className="rdx-panel rdx-evolution-head" aria-label="Evolução da temporada">
        <div>
          <h3 className="rdx-evolution-title">Evolução da temporada</h3>
          <p className="rdx-evolution-scope">
            Escopo: {SCOPE_LABELS[scope]}
            {scope !== 'TEMPORADA' ? ` — ${selectedName}` : ''}
          </p>
          <p className="rdx-evolution-axes">
            Eixo horizontal: rodadas ({totalRounds} rodadas com projeção) · Eixo vertical: pontos
            acumulados
          </p>
          <p className="rdx-evolution-axes rdx-evolution-axes--sub">
            {lastActual === null
              ? 'Aguardando primeiro resultado oficial'
              : `Pontos oficiais acumulados: ${fmtPts(lastActual)}`}
            {' · '}
            {lastProj === null
              ? 'Projeção indisponível'
              : `Projeção para o fim da temporada: ${fmtPts(lastProj)}`}
          </p>
        </div>
      </section>

      {/* Controles SEMPRE renderizados (R11): seleção sem dados não prende o usuário */}
      <div className="rdx-evolution-controls">
        <Select value={scope} onValueChange={(v) => setScope(v as typeof scope)}>
          <SelectTrigger className="rdx-evolution-select" aria-label="Escopo da evolução">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="TEMPORADA">Temporada inteira</SelectItem>
            <SelectItem value="EQUIPE">Por equipe</SelectItem>
            <SelectItem value="PILOTO">Por piloto</SelectItem>
          </SelectContent>
        </Select>
        {scope === 'EQUIPE' && (
          <Select value={teamId} onValueChange={setTeamId}>
            <SelectTrigger
              className="rdx-evolution-select rdx-evolution-select--entity"
              aria-label="Equipe"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {teamOptions.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {scope === 'PILOTO' && (
          <Select value={driverId} onValueChange={setDriverId}>
            <SelectTrigger
              className="rdx-evolution-select rdx-evolution-select--entity"
              aria-label="Piloto"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {driverOptions.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {nome(d.name)} · {d.initialTeamName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* Equipe/piloto sem opções: ausência explícita + retorno ao escopo Temporada */}
      {scope === 'EQUIPE' && teamOptions.length === 0 && (
        <section className="rdx-panel rdx-empty-panel">
          <p className="rdx-empty-text">
            Nenhuma equipe disponível para esta temporada.{' '}
            <button
              type="button"
              className="rdx-evolution-back"
              onClick={() => setScope('TEMPORADA')}
            >
              Voltar para a temporada inteira
            </button>
          </p>
        </section>
      )}
      {scope === 'PILOTO' && driverOptions.length === 0 && (
        <section className="rdx-panel rdx-empty-panel">
          <p className="rdx-empty-text">
            Nenhum piloto disponível para esta temporada.{' '}
            <button
              type="button"
              className="rdx-evolution-back"
              onClick={() => setScope('TEMPORADA')}
            >
              Voltar para a temporada inteira
            </button>
          </p>
        </section>
      )}

      <section className="rdx-panel rdx-evolution-chartpanel">
        {chart.length === 0 ? (
          <div className="rdx-empty">
            <p className="rdx-empty-title">Sem dados de evolução para esta seleção.</p>
            <p className="rdx-empty-text">
              A curva aparece assim que houver projeção ou resultado oficial para o escopo
              selecionado.
            </p>
          </div>
        ) : (
          <>
            <div className="rdx-evolution-plot">
              <div className="rdx-evolution-axis-y" aria-label="Escala de pontos acumulados">
                <span>{fmtPts(maxVal)}</span>
                <span>{fmtPts(maxVal / 2)}</span>
                <span>0 pts</span>
              </div>
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="rdx-evolution-svg"
                preserveAspectRatio="xMidYMid meet"
                role="img"
                aria-label={`Curva de projeção acumulada vs pontos oficiais acumulados — ${SCOPE_LABELS[scope]}${scope !== 'TEMPORADA' ? `: ${selectedName}` : ''}`}
              >
                {[0.25, 0.5, 0.75].map((f) => (
                  <line
                    key={f}
                    x1={PAD_X}
                    x2={W - PAD_X}
                    y1={yFor(maxVal * f)}
                    y2={yFor(maxVal * f)}
                    className="rdx-evolution-grid"
                  />
                ))}
                {/* Projeção: clara e tracejada (diferenciação de traço + cor) */}
                {projPath && (
                  <path
                    d={projPath}
                    fill="none"
                    className="rdx-evolution-line-proj"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {projPoints.length === 1 && (
                  <circle
                    cx={xFor(0)}
                    cy={yFor(projPoints[0].expectedCum)}
                    r={0.8}
                    className="rdx-evolution-dot-proj"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {/* Real: segmentos contíguos — lacuna null NÃO é atravessada */}
                {realSegments
                  .filter((seg) => seg.length > 1)
                  .map((seg, si) => (
                    <path
                      key={`seg-${si}`}
                      d={`M${seg
                        .map((p) => `${xFor(p.index).toFixed(2)},${yFor(p.value).toFixed(2)}`)
                        .join(' L')}`}
                      fill="none"
                      className="rdx-evolution-line-real"
                      vectorEffect="non-scaling-stroke"
                      strokeWidth={2.5}
                    />
                  ))}
                {/* Marcadores em TODOS os pontos reais (inclusive zero; associação à rodada original) */}
                {realSegments.flat().map((p) => (
                  <circle
                    key={`dot-${p.round}`}
                    data-round={p.round}
                    cx={xFor(p.index)}
                    cy={yFor(p.value)}
                    className="rdx-evolution-dot"
                    r={0.6}
                  />
                ))}
              </svg>
            </div>
            <div className="rdx-evolution-axis-x" aria-label="Referências de rodada">
              <span>Etapa {chart[0].round}</span>
              <span className="rdx-evolution-axis-label" aria-hidden="true">
                Rodadas
              </span>
              {chart.length > 1 && <span>Etapa {chart[chart.length - 1].round}</span>}
            </div>

            {/* Legenda: texto E diferenciação de traço (não só cor) */}
            <div className="rdx-evolution-legend">
              <span className="rdx-evolution-legend-item">
                <svg viewBox="0 0 24 6" aria-hidden="true" className="rdx-evolution-swatch">
                  <line
                    x1="0"
                    y1="3"
                    x2="24"
                    y2="3"
                    className="rdx-evolution-line-real rdx-evolution-swatch-line"
                  />
                </svg>
                Pontos oficiais acumulados (real)
              </span>
              <span className="rdx-evolution-legend-item">
                <svg viewBox="0 0 24 6" aria-hidden="true" className="rdx-evolution-swatch">
                  <line
                    x1="0"
                    y1="3"
                    x2="24"
                    y2="3"
                    className="rdx-evolution-line-proj rdx-evolution-swatch-line"
                  />
                </svg>
                Projeção acumulada
              </span>
              <span className="rdx-evolution-legend-last">
                {lastActualLabel(lastActual)} · Projeção{' '}
                {lastProj === null ? '—' : fmtPts(lastProj)}
                {lastActual !== null &&
                totalRounds > 0 &&
                realSegments.length > 0 &&
                realSegments[realSegments.length - 1].at(-1)!.index < totalRounds - 1
                  ? ' (até a última etapa com resultado oficial)'
                  : ''}
              </span>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
