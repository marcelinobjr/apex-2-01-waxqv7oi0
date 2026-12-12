// src/pages/TeamFacilitiesPage.tsx
// APEX GP Manager 2.0 — Instalações da Equipe (rota /equipe/instalacoes)
// APRESENTAÇÃO APENAS: regras, validações e chamadas de investimento continuam
// no servidor (facilitiesService.upgrade). Nenhum identificador interno ou
// jargão de pipeline é exibido ao jogador.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  Construction,
  Lock,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'
import { translateAuthMessage } from '@/lib/authMessages'
import { facilitiesService, type FacilityInfo } from '@/services/rdService'
import type { CareerRecord } from '@/services/career'
import { careerService } from '@/services/career'
import {
  buildCurrentView,
  buildDetailText,
  buildMaxLevelNote,
  buildNextLevelView,
  FACILITY_ROLE_SUBTITLES,
  formatUsdM,
  type FacilityMetric,
} from '@/data/facilityPresentation'
import { resolveFacilityPhoto } from '@/services/assetsResolver'
import '@/design-system/team-facilities.css'

const TEAM_HUB_ROUTE = '/equipe'
const ACADEMY_ROUTE = '/equipe/academia'

interface ProgressProject {
  facilityCode: string
  targetLevel: number
  roundsRemaining: number | null
}

function useFacilitiesLoad() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [careerCash, setCareerCash] = useState<number | null>(null)
  const [facilities, setFacilities] = useState<FacilityInfo[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async (signal: { cancelled: boolean }) => {
    setLoading(true)
    setError(null)
    try {
      const activeCareer = await careerService.getActiveCareer()
      if (!activeCareer) throw new Error('Nenhuma carreira ativa encontrada.')
      if (signal.cancelled) return
      setCareer(activeCareer)

      // Caixa da carreira ativa — fonte canônica: careerService.getCareerState.
      try {
        const st = await careerService.getCareerState(activeCareer.id)
        if (!signal.cancelled && st && typeof st.cash_balance === 'number') {
          setCareerCash(st.cash_balance)
        }
      } catch {
        /* carreira ainda sem career_state — caixa fica indisponível */
      }

      const state = await facilitiesService.getState(activeCareer.id)
      if (!signal.cancelled) setFacilities(state.facilities)
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      if (!signal.cancelled) setError(translateAuthMessage(message))
    } finally {
      if (!signal.cancelled) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const signal = { cancelled: false }
    reload(signal)
    return () => {
      signal.cancelled = true
    }
  }, [reload])

  return { career, careerCash, facilities, loading, error, reload }
}

function LevelSegments({ level, max }: { level: number; max: number }) {
  return (
    <div className="apx2fac-level-segments" role="img" aria-label={`Nível ${level} de ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={'apx2fac-segment' + (i < level ? ' apx2fac-segment--on' : '')} />
      ))}
    </div>
  )
}

function MetricChips({ metrics }: { metrics: FacilityMetric[] }) {
  if (metrics.length === 0) return null
  return (
    <div className="apx2fac-metrics">
      {metrics.map((m) => (
        <div key={m.label} className="apx2fac-metric">
          <span className="apx2fac-metric-value">{m.value}</span>
          <span className="apx2fac-metric-label">{m.label}</span>
        </div>
      ))}
    </div>
  )
}

function formatRounds(rounds: number | null | undefined): string {
  if (rounds === null || rounds === undefined) return 'prazo conforme obra'
  return rounds === 1 ? '1 rodada' : `${rounds} rodadas`
}

interface FacilityCardProps {
  facility: FacilityInfo
  progress?: ProgressProject
  onInvest: (f: FacilityInfo) => void
  investing: boolean
}

function FacilityCard({ facility, progress, onInvest, investing }: FacilityCardProps) {
  const [detailsOpen, setDetailsOpen] = useState(false)
  const current = useMemo(() => buildCurrentView(facility), [facility])
  const next = useMemo(() => buildNextLevelView(facility), [facility])
  const role = FACILITY_ROLE_SUBTITLES[facility.code] ?? ''
  const details = useMemo(() => buildDetailText(facility), [facility])
  const maxNote = useMemo(() => buildMaxLevelNote(facility), [facility])
  const isMax = facility.atMax || facility.level >= facility.maxLevel
  const underConstruction = progress !== undefined && progress !== null

  return (
    <article className="apx2fac-card">
      <div className="apx2fac-card-media">
        <img
          src={resolveFacilityPhoto(facility.code)}
          alt={`Imagem da instalação ${facility.name}`}
          width={640}
          height={360}
          loading="lazy"
          className="apx2fac-card-img"
        />
        {isMax && <span className="apx2fac-max-chip">Nível máximo</span>}
        {underConstruction && (
          <span className="apx2fac-construction-chip">
            <Construction size={13} aria-hidden /> Obra em andamento
          </span>
        )}
      </div>

      <div className="apx2fac-card-body">
        <header className="apx2fac-card-head">
          <h3 className="apx2fac-card-title">{facility.name}</h3>
          <LevelSegments level={facility.level} max={facility.maxLevel} />
        </header>
        {role && <p className="apx2fac-card-role">{role}</p>}

        <MetricChips metrics={current.metrics} />

        {current.benefits.length > 0 && (
          <ul className="apx2fac-benefits">
            {current.benefits.map((b) => (
              <li key={b}>
                <Check size={14} aria-hidden /> <span>{b}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="apx2fac-maintenance">
          <span className="apx2fac-maintenance-label">Manutenção anual</span>
          <span className="apx2fac-maintenance-value">
            {facility.maintenanceAnnual > 0 ? formatUsdM(facility.maintenanceAnnual) : 'Isenta'}
          </span>
        </div>

        {next && !underConstruction && (
          <div className="apx2fac-next">
            <div className="apx2fac-next-head">
              <TrendingUp size={14} aria-hidden />
              <span>
                Nível {facility.level} → {facility.level + 1}
              </span>
            </div>
            <p className="apx2fac-next-headline">{next.headline}</p>
            {next.items.length > 0 && (
              <ul className="apx2fac-next-items">
                {next.items.map((it) => (
                  <li key={it}>{it}</li>
                ))}
              </ul>
            )}
            <div className="apx2fac-next-costs">
              <span>
                <Banknote size={13} aria-hidden />
                Investimento {formatUsdM(facility.nextUpgradeCost)}
              </span>
              <span>
                <CalendarDays size={13} aria-hidden />
                {formatRounds(facility.nextUpgradeRounds)}
              </span>
              <span>
                Manutenção após a obra:{' '}
                {next.maintenanceAnnualAfter !== null
                  ? formatUsdM(next.maintenanceAnnualAfter)
                  : 'a confirmar na autorização'}
              </span>
            </div>
          </div>
        )}

        {underConstruction && (
          <div className="apx2fac-under-construction">
            <Construction size={14} aria-hidden />
            <span>
              Obra em andamento para o nível {progress?.targetLevel} —{' '}
              {progress?.roundsRemaining === 1
                ? 'conclui na próxima rodada'
                : progress?.roundsRemaining
                  ? `${progress.roundsRemaining} rodadas restantes`
                  : 'em execução'}
            </span>
          </div>
        )}

        {details.length > 0 && (
          <div className="apx2fac-details">
            <button
              type="button"
              className="apx2fac-details-toggle"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              Ver detalhes
              <ChevronDown
                size={14}
                aria-hidden
                className={detailsOpen ? 'apx2fac-chevron--open' : ''}
              />
            </button>
            {detailsOpen && (
              <div className="apx2fac-details-body">
                {isMax &&
                  maxNote.map((d) => (
                    <p key={d} className="apx2fac-details-max">
                      {d}
                    </p>
                  ))}
                {details.map((d) => (
                  <p key={d}>{d}</p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="apx2fac-card-actions">
          {facility.code === 'driver_academy' && (
            <Link to={ACADEMY_ROUTE} className="apx2fac-secondary-btn">
              Acessar Academia de Pilotos
              <ArrowRight size={14} aria-hidden />
            </Link>
          )}
          {next && !underConstruction ? (
            <button
              type="button"
              className="apx2fac-primary-btn"
              onClick={() => onInvest(facility)}
              disabled={investing}
            >
              {investing ? 'Processando…' : `Investir no nível ${facility.level + 1}`}
            </button>
          ) : isMax && !underConstruction ? (
            <span className="apx2fac-max-note">
              <Lock size={12} aria-hidden /> Estrutura completa
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}

export function TeamFacilitiesPage() {
  const { career, careerCash, facilities, loading, error, reload } = useFacilitiesLoad()
  const [investingCode, setInvestingCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const summary = useMemo(() => {
    if (!facilities) return null
    const activeProjects: ProgressProject[] = []
    let totalMaintenance = 0
    for (const f of facilities) {
      totalMaintenance += f.maintenanceAnnual ?? 0
      if (f.inProgress) {
        activeProjects.push({
          facilityCode: f.code,
          targetLevel: f.inProgress.toLevel,
          roundsRemaining: f.inProgress.roundsRemaining,
        })
      }
    }
    return { totalMaintenance, activeProjects }
  }, [facilities])

  const handleInvest = useCallback(
    async (facility: FacilityInfo) => {
      if (!career || busy) return
      setBusy(true)
      setInvestingCode(facility.code)
      try {
        const result = await facilitiesService.upgrade(career.id, facility.code)
        if (result?.success) {
          toast.success(
            `Obra autorizada: ${facility.name} → nível ${result.target_level ?? facility.level + 1}.`,
          )
        } else {
          toast.error('Não foi possível autorizar a obra.')
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : 'Falha ao autorizar a obra.'
        toast.error(translateAuthMessage(message))
      } finally {
        setBusy(false)
        setInvestingCode(null)
        // Revalida caixa, níveis e obras em andamento após a autorização.
        void reload({ cancelled: false })
      }
    },
    [career, busy, reload],
  )

  return (
    <div className="apx2fac-page">
      <div className="apx2fac-container">
        <Link to={TEAM_HUB_ROUTE} className="apx2fac-back">
          ← Minha Equipe
        </Link>

        <header className="apx2fac-header">
          <h1 className="apx2fac-title">Instalações da Equipe</h1>
          <p className="apx2fac-subtitle">
            Desenvolva a estrutura da equipe para melhorar pesquisa, fabricação, preparação dos
            pilotos e operações de corrida.
          </p>
        </header>

        {summary && (
          <section className="apx2fac-summary" aria-label="Resumo das instalações">
            <div className="apx2fac-summary-item">
              <span className="apx2fac-summary-label">Caixa disponível</span>
              <span className="apx2fac-summary-value">
                {careerCash !== null ? formatUsdM(careerCash) : '—'}
              </span>
            </div>
            <div className="apx2fac-summary-item">
              <span className="apx2fac-summary-label">Manutenção anual total</span>
              <span className="apx2fac-summary-value">
                {summary.totalMaintenance > 0 ? formatUsdM(summary.totalMaintenance) : '—'}
              </span>
            </div>
            <div className="apx2fac-summary-item">
              <span className="apx2fac-summary-label">Obras em andamento</span>
              <span className="apx2fac-summary-value">{summary.activeProjects.length}</span>
            </div>
          </section>
        )}

        {loading && <p className="apx2fac-state">Carregando instalações da equipe…</p>}

        {!loading && error && (
          <div className="apx2fac-error" role="alert">
            <AlertCircle size={18} aria-hidden />
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && facilities && (
          <div className="apx2fac-grid">
            {facilities.map((f) => (
              <FacilityCard
                key={f.code}
                facility={f}
                progress={summary?.activeProjects.find((p) => p.facilityCode === f.code)}
                onInvest={handleInvest}
                investing={investingCode === f.code && busy}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export default TeamFacilitiesPage
