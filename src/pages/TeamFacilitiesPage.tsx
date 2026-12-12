// src/pages/TeamFacilitiesPage.tsx
// APEX GP Manager 2.0 — Instalações da Equipe (rota /equipe)
// APRESENTAÇÃO APENAS: todas as regras, validações e chamadas de investimento
// continuam EXATAMENTE como antes (investFacility + autorização financeira no
// servidor). Nenhum identificador interno ou jargão de pipeline é exibido.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarDays,
  Check,
  ChevronDown,
  Construction,
  Info,
  Lock,
  TrendingUp,
} from 'lucide-react'
import { toast } from 'sonner'
import { pb } from '@/lib/pocketbase/client'
import { translateAuthMessage } from '@/lib/authMessages'
import { getFacilitiesState, investFacility, type FacilityInfo } from '@/services/rdService'
import { getEffectiveFacilityLevel } from '@/services/facilityLevelService'
import {
  buildCurrentView,
  buildDetailText,
  buildNextLevelView,
  FACILITY_ROLE_SUBTITLES,
  formatUsdM,
  type FacilityMetric,
} from '@/data/facilityPresentation'
import { ACADEMY_LEVEL_BALANCE } from '@/services/academyService'
import { teamEmblem } from '@/services/assetsResolver'
import '@/design-system/team-facilities.css'

const FACILITIES_ROUTE = '/equipe'

interface CareerLike {
  id: string
  managed_team_id: string
  user: string
}

interface ProgressProject {
  facilityCode: string
  targetLevel: number
  roundsRemaining: number
}

function useCareerAndState() {
  const [career, setCareer] = useState<CareerLike | null>(null)
  const [careerState, setCareerState] = useState<any | null>(null)
  const [careerCash, setCareerCash] = useState<number | null>(null)
  const [facilities, setFacilities] = useState<FacilityInfo[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const authId = pb.authStore.model?.id
        if (!authId) throw new Error('Sessão não encontrada. Entre novamente.')
        const careers = await pb.collection('careers').getList(1, 1, {
          filter: `user = "${authId}" && active = true`,
          sort: '-updated',
        })
        if (careers.items.length === 0) throw new Error('Nenhuma carreira ativa encontrada.')
        const careerRec: any = careers.items[0]
        if (!cancelled) setCareer(careerRec)
        try {
          const st: any = await pb
            .collection('career_state')
            .getFirstListItem(`career = "${careerRec.id}"`)
          if (!cancelled) {
            setCareerState(st)
            setCareerCash(typeof st?.cash_balance === 'number' ? st.cash_balance : null)
          }
        } catch {
          /* carreira sem career_state ainda — caixa fica indisponível */
        }
        const state = await getFacilitiesState(careerRec.id)
        if (!cancelled) setFacilities(state.facilities)
      } catch (e: any) {
        if (!cancelled) setError(translateAuthMessage(e?.message ?? String(e)))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [])

  return { career, careerState, careerCash, facilities, loading, error }
}

const FALLBACK_TEAM_NAME = 'Equipe'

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
  const isMax = facility.atMax || facility.level >= 5

  const underConstruction =
    progress !== undefined && progress !== null && progress.facilityCode === facility.code

  return (
    <article className="apx2fac-card">
      <div className="apx2fac-card-media">
        <img
          src={facility.imageUrl}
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
          <span className="apx2fac-level-pill">Nível {facility.level}</span>
        </header>
        {role && <p className="apx2fac-card-role">{role}</p>}

        <LevelSegments level={facility.level} max={5} />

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
            {facility.maintenanceAnnualUsd > 0
              ? formatUsdM(facility.maintenanceAnnualUsd)
              : 'Isenta'}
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
                Investimento {formatUsdM(facility.upgradeCostUsd)}
              </span>
              <span>
                <CalendarDays size={13} aria-hidden />
                {facility.upgradeRounds} {facility.upgradeRounds === 1 ? 'rodada' : 'rodadas'}
              </span>
              <span>
                Manutenção após:{' '}
                {next.maintenanceAnnualAfter !== null
                  ? formatUsdM(next.maintenanceAnnualAfter)
                  : 'consultar na obra'}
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
                : `${progress?.roundsRemaining ?? 0} rodadas restantes`}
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
                {details.map((d) => (
                  <p key={d}>{d}</p>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="apx2fac-card-actions">
          {facility.code === 'driver_academy' && (
            <Link to="/drivers-academy" className="apx2fac-secondary-btn">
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
          ) : !next && !underConstruction && isMax ? (
            <span className="apx2fac-max-note">
              <Lock size={12} aria-hidden /> Estrutura completa
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}

export default function TeamFacilitiesPage() {
  const { career, careerState, careerCash, facilities, loading, error } = useCareerAndState()
  const [investingCode, setInvestingCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const resolveEffectiveLevel = useCallback(
    (facilityCode: string): number => {
      if (!career || !careerState) return 0
      try {
        return getEffectiveFacilityLevel(
          facilityCode,
          career.managed_team_id,
          career as any,
          careerState,
        )
      } catch {
        return 0
      }
    },
    [career, careerState],
  )

  const summary = useMemo(() => {
    if (!facilities) return null
    const activeProjects: ProgressProject[] = []
    let totalMaintenance = 0
    for (const f of facilities) {
      totalMaintenance += f.maintenanceAnnualUsd ?? 0
      const lvl = resolveEffectiveLevel(f.code)
      if (lvl > f.level) {
        activeProjects.push({
          facilityCode: f.code,
          targetLevel: lvl,
          roundsRemaining: 0, // detalhe fino; server não expõe rodadas restantes por facility
        })
      }
    }
    return { totalMaintenance, activeProjects }
  }, [facilities, resolveEffectiveLevel])

  const handleInvest = useCallback(
    async (facility: FacilityInfo) => {
      if (!career || busy) return
      setBusy(true)
      setInvestingCode(facility.code)
      try {
        const result = await investFacility(career.id, facility.code)
        if (result?.success) {
          toast.success(`Obra autorizada: ${facility.name} → nível ${facility.level + 1}.`)
        } else {
          toast.error(result?.message ?? 'Não foi possível autorizar a obra.')
        }
      } catch (e: any) {
        toast.error(translateAuthMessage(e?.message ?? 'Falha ao autorizar a obra.'))
      } finally {
        setBusy(false)
        setInvestingCode(null)
      }
    },
    [career, busy],
  )

  const teamName = career ? FALLBACK_TEAM_NAME : FALLBACK_TEAM_NAME

  return (
    <div className="apx2fac-page">
      <div className="apx2fac-container">
        <Link to="/equipe-hub" className="apx2fac-back">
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
              <span className="apx2fac-summary-label">Instalações</span>
              <span className="apx2fac-summary-value">{facilities?.length ?? 0}</span>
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
            <div className="apx2fac-summary-item">
              <span className="apx2fac-summary-label">Caixa disponível</span>
              <span className="apx2fac-summary-value">
                {careerCash !== null ? formatUsdM(careerCash) : '—'}
              </span>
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
