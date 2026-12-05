import { Activity, AlertTriangle, Gauge, RotateCw, Wrench } from 'lucide-react'
import type {
  CarComponentRecord,
  ComponentInstallationEvent,
  ComponentUsageEvent,
} from '@/services/teamManagement'
import { teamManagementService } from '@/services/teamManagement'
import {
  ComponentIntegrityTrendChart,
  buildIntegrityTrendSeries,
} from '@/components/team/ComponentIntegrityTrendChart'

// ============================================================
// APEX201-UX-04-B2.3 — HISTÓRICO DE UTILIZAÇÃO DA PU
// (Prancha 04.02.M03 — Carro & Engenharia)
// Corpo do modal de histórico de utilização. Serve TANTO a
// unidades de potência (engine) quanto aos demais componentes
// mecânicos (o mesmo Dialog em TeamCarPage.tsx), usando apenas
// os registros EFETIVAMENTE persistidos em car_components
// (usage_history / installation_history / mileage_km /
// condition_pct) — nenhuma medição fictícia ou interpolada.
// Vocabulário visual: classes apx2car-pu-* do módulo Carro &
// Engenharia (fundo opaco, títulos amarelos, advertências
// âmbar, dados em ciano, integridade verde/âmbar/vermelho).
// 04-C3 (Prancha 04.03.M01): rótulos neutros/masculinos quando
// o componente NÃO é PU (chassi & transmissão) + nova seção
// "Evolução da integridade" (gráfico de linha real-only).
// ============================================================

/** Rótulo pt-BR por tipo de componente (para vocabulário correto). */
const COMPONENT_KIND_LABEL: Record<string, { single: string; article: 'o' | 'a' }> = {
  engine: { single: 'unidade de potência', article: 'a' },
  front_wing: { single: 'asa dianteira', article: 'a' },
  rear_wing: { single: 'asa traseira', article: 'a' },
  floor: { single: 'assoalho', article: 'o' },
  diffuser: { single: 'difusor', article: 'o' },
  suspension: { single: 'suspensão', article: 'a' },
  brakes: { single: 'sistema de freios', article: 'o' },
  gearbox: { single: 'câmbio/transmissão', article: 'o' },
}

/** Rótulo pt-BR do tipo de sessão registrada (sem inglês cru). */
const USAGE_SESSION_LABEL: Record<string, string> = {
  FP: 'Treino Livre',
  QUALIFYING: 'Classificação',
  SPRINT: 'Corrida Sprint',
  RACE: 'Corrida',
  TEST: 'Teste',
}

const sessionLabel = (sessionType: string) => USAGE_SESSION_LABEL[sessionType] ?? sessionType

/** Rótulo pt-BR da movimentação persistida em installation_history. */
const INSTALL_ACTION_LABEL: Record<string, string> = {
  INITIAL_INSTALL: 'Alocação inicial',
  BENCH_ALLOCATION: 'Alocada ao banco de reservas',
  INSTALLED_TO_CAR: 'Instalada no carro',
  REMOVED_TO_BENCH: 'Removida para o banco',
  REPAIRED: 'Revisada na oficina',
}

/** Tom de integridade: verde > 70%, âmbar > 40%, vermelho ≤ 40%. */
const conditionTone = (pct: number): 'green' | 'amber' | 'red' =>
  pct > 70 ? 'green' : pct > 40 ? 'amber' : 'red'

export interface PuUsageSummary {
  totalSessions: number
  distinctWeekends: number
  totalKm: number
}

/** Agregação do histórico real de utilização (sem interpolação). */
export function summarizePUUsage(history: ComponentUsageEvent[]): PuUsageSummary {
  const weekendKeys = new Set<string>()
  let totalKm = 0
  for (const evt of history) {
    totalKm += evt.distanceKm || 0
    if (evt.round) weekendKeys.add(`R${evt.round}`)
  }
  return {
    totalSessions: history.length,
    distinctWeekends: weekendKeys.size,
    totalKm,
  }
}

const fmtTimestamp = (ts: string) => {
  const parsed = new Date(ts)
  return Number.isNaN(parsed.getTime()) ? ts : parsed.toLocaleString('pt-BR')
}

export interface ComponentHistoryContentProps {
  comp: CarComponentRecord | null
  loading: boolean
  cockpitDriverName: string | null
  managedTeamName: string
}

export function ComponentHistoryContent({
  comp,
  loading,
  cockpitDriverName,
  managedTeamName,
}: ComponentHistoryContentProps) {
  if (!comp) return null

  const isEngine = comp.component_type === 'engine'
  const condition = comp.condition_pct
  const tone = conditionTone(condition)

  // Vocabulário correto por tipo de componente (04-C3).
  const kindLabel = COMPONENT_KIND_LABEL[comp.component_type] ?? {
    single: 'componente mecânico',
    article: 'o',
  }

  // Histórico canônico de utilização em pista (só registros reais).
  const usageHistory = teamManagementService.getEngineUsageHistory(comp)
  const installHistory: ComponentInstallationEvent[] = Array.isArray(comp.installation_history)
    ? comp.installation_history
    : []
  const usageSummary = summarizePUUsage(usageHistory)

  // Revisões/manutenções registradas (evento REPAIRED persistido).
  const repairEvents = installHistory.filter((evt) => evt.action === 'REPAIRED')

  // 04-C3: evolução da integridade — somente registros reais.
  const trendSeries = buildIntegrityTrendSeries(usageHistory)

  return (
    <div className="apx2car-pu-history-body" role="region" aria-live="polite">
      {loading && (
        <p className="apx2car-pu-history-note" aria-live="polite">
          Carregando telemetria e histórico completo de {kindLabel.article} {kindLabel.single}…
        </p>
      )}

      {/* ---------- 1. Identificação da peça física ---------- */}
      <div className="apx2car-pu-card">
        <div className="apx2car-pu-card-head">
          <span className="apx2car-pu-id">
            {isEngine
              ? `PU #${comp.engine_unit_number ?? 1}${(comp.engine_unit_number ?? 1) >= 5 ? ' (Extra)' : ''}`
              : comp.component_name}
          </span>
          <span className={`apx2car-pu-cond ${tone}`}>{condition}%</span>
        </div>
        <p className="apx2car-pu-serial">Serial: {comp.physical_serial || '—'}</p>
        <div className="apx2car-pu-meter">
          <span
            className="apx2car-pu-meter-track"
            role="img"
            aria-label={`Integridade atual de ${comp.component_name}: ${condition}%`}
          >
            <span
              className={`apx2car-pu-meter-fill ${tone}`}
              style={{ width: `${Math.max(0, Math.min(100, condition))}%` }}
            />
          </span>
          <span className="apx2car-pu-meter-text">Integridade {condition}%</span>
        </div>
        <dl className="apx2car-pu-stats apx2car-pu-ident-stats">
          <div className="apx2car-pu-stat">
            <dt>Fornecedor</dt>
            <dd>{comp.component_name || '—'}</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Cockpit</dt>
            <dd>#{comp.car_index}</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Temporada</dt>
            <dd>{comp.season_year ?? '—'}</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Piloto</dt>
            <dd>{cockpitDriverName ?? '—'}</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Equipe</dt>
            <dd>{managedTeamName}</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Situação</dt>
            <dd>
              {comp.is_installed
                ? isEngine
                  ? 'Instalada'
                  : 'Instalado'
                : comp.status === 'RETIRED'
                  ? isEngine
                    ? 'Aposentada'
                    : 'Aposentado'
                  : 'Banco de reservas'}
            </dd>
          </div>
        </dl>
      </div>

      {/* ---------- 2. Contadores acumulados (reais) ---------- */}
      <div className="apx2car-pu-card">
        <span className="apx2car-pu-card-label">
          Totais {isEngine ? 'da unidade' : 'do componente'}
        </span>
        <dl className="apx2car-pu-stats">
          <div className="apx2car-pu-stat">
            <dt>Integridade atual</dt>
            <dd className={`apx2car-pu-cond ${tone}`}>{condition}%</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Quilometragem acumulada</dt>
            <dd>{comp.mileage_km ?? 0} km</dd>
          </div>
          <div className="apx2car-pu-stat">
            <dt>Sessões registradas</dt>
            <dd>{usageSummary.totalSessions}</dd>
          </div>
        </dl>
      </div>

      {/* ---------- 2-b. Evolução da integridade (04-C3, Prancha 04.03.M01) ----------
          Somente com registros reais: cada ponto é um evento persistido.
          Com um único evento, apresenta o ponto isolado (sem curva fabricada). */}
      {trendSeries && (
        <div className="apx2car-pu-history apx2car-hist-trend-card">
          <span className="apx2car-pu-history-title" id="apx2car-pu-hist-trend">
            <Activity className="apx2car-pu-title-icon" aria-hidden="true" /> Evolução da
            integridade ao longo da temporada
          </span>
          <ComponentIntegrityTrendChart series={trendSeries} />
        </div>
      )}

      {/* ---------- 3. Histórico de utilização por GP e sessão ---------- */}
      <div className="apx2car-pu-history">
        <span className="apx2car-pu-history-title" id="apx2car-pu-hist-usage">
          <Gauge className="apx2car-pu-title-icon" aria-hidden="true" /> Utilização em pista — por
          GP e sessão
        </span>
        {loading ? (
          <p className="apx2car-pu-history-note">Consultando registros de telemetria…</p>
        ) : usageHistory.length > 0 ? (
          <div className="apx2car-pu-history-scroll" aria-labelledby="apx2car-pu-hist-usage">
            <ul className="apx2car-pu-usage-list">
              {[...usageHistory]
                .slice()
                .reverse()
                .map((evt, idx) => {
                  const evtTone = conditionTone(evt.conditionAfterPct)
                  return (
                    <li
                      key={evt.eventId ?? `${evt.timestamp}-${idx}`}
                      className="apx2car-pu-usage-item"
                    >
                      <div className="apx2car-pu-usage-head">
                        <span className="apx2car-pu-usage-session">
                          {sessionLabel(evt.sessionType)}
                          {evt.round ? ` · Etapa ${evt.round}` : ''}
                        </span>
                        <span className="apx2car-pu-usage-ts">{fmtTimestamp(evt.timestamp)}</span>
                      </div>
                      {evt.trackName && (
                        <div className="apx2car-pu-usage-track">{evt.trackName}</div>
                      )}
                      <dl className="apx2car-pu-usage-metrics">
                        <div>
                          <dt>Distância</dt>
                          <dd>{evt.distanceKm} km</dd>
                        </div>
                        <div>
                          <dt>Desgaste</dt>
                          <dd className="apx2car-pu-cond amber">-{evt.wearDeltaPct}%</dd>
                        </div>
                        <div>
                          <dt>Integridade</dt>
                          <dd>
                            {evt.conditionBeforePct}% →{' '}
                            <span className={`apx2car-pu-cond ${evtTone}`}>
                              {evt.conditionAfterPct}%
                            </span>
                          </dd>
                        </div>
                      </dl>
                      {evt.mechanicalFault && (
                        <p className="apx2car-pu-usage-fault">
                          <AlertTriangle className="apx2car-pu-icon-inline" aria-hidden="true" />
                          {evt.mechanicalFault}
                        </p>
                      )}
                    </li>
                  )
                })}
            </ul>
          </div>
        ) : (
          <p className="apx2car-pu-history-empty">
            {isEngine
              ? 'Nenhuma utilização em pista registrada para esta unidade até o momento.'
              : `Nenhuma utilização em pista registrada para ${
                  kindLabel.article
                } ${kindLabel.single} até o momento.`}
          </p>
        )}
      </div>

      {/* ---------- 4. Movimentações e instalações no chassi ---------- */}
      <div className="apx2car-pu-history">
        <span className="apx2car-pu-history-title" id="apx2car-pu-hist-install">
          <RotateCw className="apx2car-pu-title-icon" aria-hidden="true" /> Movimentações e
          instalações no chassi
        </span>
        {installHistory.length > 0 ? (
          <ul className="apx2car-pu-usage-list" aria-labelledby="apx2car-pu-hist-install">
            {[...installHistory]
              .slice()
              .reverse()
              .map((evt, idx) => (
                <li key={`${evt.timestamp}-${idx}`} className="apx2car-pu-usage-item">
                  <div className="apx2car-pu-usage-head">
                    <span className="apx2car-pu-usage-session">
                      {INSTALL_ACTION_LABEL[evt.action] ?? evt.action} — Carro #{evt.car_index}
                    </span>
                    <span className="apx2car-pu-usage-ts">{fmtTimestamp(evt.timestamp)}</span>
                  </div>
                  {evt.reason && <div className="apx2car-pu-usage-track">{evt.reason}</div>}
                </li>
              ))}
          </ul>
        ) : (
          <p className="apx2car-pu-history-empty">Nenhuma movimentação registrada.</p>
        )}
      </div>

      {/* ---------- 5. Revisões e manutenções (quando existirem) ---------- */}
      {repairEvents.length > 0 && (
        <div className="apx2car-pu-history apx2car-pu-history-repair">
          <span className="apx2car-pu-history-title" id="apx2car-pu-hist-repair">
            <Wrench className="apx2car-pu-title-icon" aria-hidden="true" /> Revisões e manutenções
          </span>
          <ul className="apx2car-pu-usage-list" aria-labelledby="apx2car-pu-hist-repair">
            {[...repairEvents]
              .slice()
              .reverse()
              .map((evt, idx) => (
                <li key={`${evt.timestamp}-${idx}`} className="apx2car-pu-usage-item">
                  <div className="apx2car-pu-usage-head">
                    <span className="apx2car-pu-usage-session">
                      Revisão — Carro #{evt.car_index}
                    </span>
                    <span className="apx2car-pu-usage-ts">{fmtTimestamp(evt.timestamp)}</span>
                  </div>
                  {evt.reason && <div className="apx2car-pu-usage-track">{evt.reason}</div>}
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* ---------- Rodapé informativo ---------- */}
      <p className="apx2car-pu-history-note">
        <Activity className="apx2car-pu-icon-inline" aria-hidden="true" />
        Registro físico real de {kindLabel.article} {kindLabel.single} do inventário da{' '}
        {managedTeamName} — sem dados estimados.
      </p>
    </div>
  )
}
