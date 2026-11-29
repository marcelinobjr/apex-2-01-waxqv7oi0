/**
 * CareerCard — APEX-REDESIGN-01.08
 * Card individual de carreira da tela "Minhas carreiras" (/carreiras).
 * Camada exclusivamente VISUAL sobre os mecanismos existentes (careerService,
 * offlineCareerService, appPackageService) — nenhum handler novo de negócio.
 */
import { Calendar, CheckCircle2, Database, HardDrive, Info, Package } from 'lucide-react'
import type { CareerSummary } from '@/services/career'
import type { OfflineCareerStatus } from '@/services/offlineCareerService'
import type { LocalAppPackageStatus } from '@/services/appPackageService'
import { assetsResolver } from '@/services/assetsResolver'
import { assets } from '@/lib/assets'
import { sportColors } from '@/design-system/sportColors'

/** Cor oficial da equipe VIGENTE NA CARREIRA (teams_config_frozen → catálogo), nunca do grid-base. */
function resolveTeamColor(career: CareerSummary['career']): string {
  const frozen = career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)
  const catalogTeam = frozen ? undefined : undefined
  void catalogTeam
  const liveTeam = sportColors.TEAM_COLOR_FALLBACK_HEX
  void liveTeam
  return (frozen as unknown as { primaryHex?: string } | undefined)?.primaryHex || '#FF183B'
}

type TeamMeta = Record<string, { primaryHex?: string; cor?: string; color?: string }>

function resolveTeamColorFromCatalog(
  career: CareerSummary['career'],
  teamsCatalog: TeamMeta,
): string {
  const frozen = career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)
  const cat = teamsCatalog[career.managed_team_id]
  const raw =
    (frozen as unknown as { primaryHex?: string } | undefined)?.primaryHex ||
    cat?.primaryHex ||
    cat?.cor ||
    cat?.color
  if (raw && typeof raw === 'string' && raw.trim()) return raw
  return '#FF183B'
}
void resolveTeamColor

type OfflineMeta = NonNullable<OfflineCareerStatus['metadata']>

export interface CareerCardProps {
  item: CareerSummary
  offlineStatus?: OfflineCareerStatus
  appPackageStatus: LocalAppPackageStatus | null
  isSaving: boolean
  isSavingLocal: boolean
  isPreparingPackage: boolean
  teamsCatalog: TeamMeta
  onLoad: (careerId: string) => void
  onSave: (careerId: string, careerName: string) => void
  onSaveLocalCopy: (careerId: string) => void
  onConsultLocalCopy: (careerId: string) => void
  onPreparePackage: () => void
  onDelete: (item: CareerSummary) => void
}

function formatCaptureDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

export function CareerCard(props: CareerCardProps) {
  const {
    item,
    offlineStatus,
    appPackageStatus,
    isSaving,
    isSavingLocal,
    isPreparingPackage,
    teamsCatalog,
    onLoad,
    onSave,
    onSaveLocalCopy,
    onConsultLocalCopy,
    onPreparePackage,
    onDelete,
  } = props

  const { career, state, isActive, teamName, engineName, seasonYear, currentRound, totalRounds } =
    item
  const teamColor = resolveTeamColorFromCatalog(career, teamsCatalog)
  const hasLocalCopy = Boolean(offlineStatus?.metadata)

  // ===== Painel CÓPIA LOCAL / MODO VIAGEM — estado real do mecanismo =====
  let copyBadgeClass = 'crs-badge--neutral'
  let copyBadgeText = 'Status indisponível'
  let copyLines: Array<{ label: string; value: string }> = [
    { label: 'Nenhuma cópia local persistida', value: 'Revisão: —' },
  ]
  let packageText = 'Pacote do aplicativo: não preparado'

  const meta = offlineStatus?.metadata as OfflineMeta | undefined
  if (meta) {
    copyBadgeClass = 'crs-badge--success'
    copyBadgeText = `GRAVADA · REV #${meta.localRevision}`
    copyLines = [
      {
        label: `Captura: ${formatCaptureDate(meta.capturedAt)}`,
        value: `${meta.seasonYear} · ${meta.recordCounts?.seasons ?? 0} temp · ${
          meta.recordCounts?.season_events ?? 0
        } ev`,
      },
      {
        label: `Peças e novatos incluídos (${
          (meta.recordCounts?.car_components ?? 0) + (meta.recordCounts?.proceduralDrivers ?? 0)
        } registros)`,
        value: meta.isComplete ? 'Completa' : 'Incompleta',
      },
    ]
    if (!meta.isComplete && meta.incompletionReasons?.length) {
      copyLines.push({ label: `Incompleta: ${meta.incompletionReasons.join('; ')}`, value: '' })
    }
  }
  if (isSavingLocal) {
    copyBadgeClass = 'crs-badge--info'
    copyBadgeText = 'EM PREPARAÇÃO'
  }
  if (appPackageStatus?.isPrepared) {
    packageText = `Pacote do app: armazenado (${appPackageStatus.cachedFilesCount} arquivos)`
  }

  return (
    <article
      className={`crs-card ${isActive ? 'crs-card--active' : ''}`}
      aria-label={`Carreira ${career.name}`}
    >
      {/* 7.1 Identificação */}
      <header className="crs-card__ident">
        <span
          className="crs-card__stripe"
          style={{ backgroundColor: teamColor }}
          aria-hidden="true"
        />
        <img
          src={assetsResolver.teamEmblem(career.managed_team_id)}
          alt={`Emblema da equipe ${teamName}`}
          width={56}
          height={56}
          className="crs-card__emblem"
          onError={(e) => {
            e.currentTarget.src = assets.branding.logo
          }}
        />
        <div className="crs-card__ident-main">
          <div className="crs-card__ident-top">
            <span className="crs-card__code">
              {item.teamCode} · CAREER-{career.id.slice(0, 6).toUpperCase()}
            </span>
            <span className="crs-chip">
              {career.universe_type === 'classic' ? 'GRID CLÁSSICO' : 'GRID EXPANDIDO'}
              {career.teams_config_frozen?.length ? ` / ${career.teams_config_frozen.length}` : ''}
            </span>
            {isActive && (
              <span className="crs-badge crs-badge--success crs-card__active-badge">
                <CheckCircle2 className="w-3 h-3" /> CARREIRA ATIVA
              </span>
            )}
          </div>
          <h3 className="crs-card__name">{career.name}</h3>
          <p className="crs-card__team">
            {teamName} <span aria-hidden="true">•</span> Motor {engineName}
          </p>
        </div>
      </header>

      {/* 7.2/7.3/7.4 Temporada · Pilotos · Finanças */}
      <div className="crs-card__metrics">
        <div className="crs-metric">
          <span className="crs-metric__label">
            <Calendar className="w-3 h-3" aria-hidden="true" /> TEMPORADA
          </span>
          <strong className="crs-metric__value">{seasonYear}</strong>
          <span className="crs-metric__hint">
            Etapa {currentRound} de {totalRounds}
          </span>
        </div>
        <div className="crs-metric">
          <span className="crs-metric__label">PILOTOS TITULARES</span>
          <strong className="crs-metric__driver">{item.driver1Name}</strong>
          <strong className="crs-metric__driver">{item.driver2Name}</strong>
        </div>
        <div className="crs-metric">
          <span className="crs-metric__label">FINANÇAS &amp; CAIXA</span>
          <strong className="crs-metric__value crs-metric__value--money">
            {state
              ? `$${(state.cash_balance / 1_000_000).toLocaleString('pt-BR', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}M`
              : '—'}
          </strong>
          <span className="crs-metric__hint">
            Moral: {typeof state?.team_morale === 'number' ? `${state.team_morale}%` : '—'}
          </span>
        </div>
      </div>

      {/* Painel CÓPIA LOCAL / MODO VIAGEM */}
      <section className="crs-copy" aria-label="Cópia local / Modo viagem">
        <div className="crs-copy__head">
          <span className="crs-copy__label">CÓPIA LOCAL / MODO VIAGEM</span>
          <span className={`crs-badge ${copyBadgeClass}`}>{copyBadgeText}</span>
        </div>
        {copyLines.map((line, idx) => (
          <p key={idx} className="crs-copy__line">
            {line.label}
            {line.value ? <span className="crs-copy__sep"> • {line.value}</span> : null}
          </p>
        ))}
        <p className="crs-copy__line crs-copy__line--pkg">{packageText}</p>
        {hasLocalCopy && (
          <button
            type="button"
            className="crs-copy__consult"
            onClick={() => onConsultLocalCopy(career.id)}
          >
            Consultar cópia local
          </button>
        )}
      </section>

      {/* Ações da cópia local */}
      <div className="crs-card__copy-actions">
        <button
          type="button"
          className="crs-btn crs-btn--ghost-cyan"
          onClick={() => onSaveLocalCopy(career.id)}
          disabled={isSavingLocal}
        >
          <HardDrive className="w-4 h-4" aria-hidden="true" />
          {isSavingLocal ? 'Gravando cópia…' : 'Salvar cópia local para viagem'}
        </button>
        <button
          type="button"
          className="crs-btn crs-btn--ghost-cyan"
          onClick={() => onConsultLocalCopy(career.id)}
          disabled={!hasLocalCopy}
        >
          <Database className="w-4 h-4" aria-hidden="true" />
          Consultar cópia local
        </button>
        <button
          type="button"
          className="crs-btn crs-btn--ghost-violet"
          onClick={onPreparePackage}
          disabled={isPreparingPackage}
        >
          <Package className="w-4 h-4" aria-hidden="true" />
          Preparar arquivos do aplicativo
        </button>
      </div>

      {/* Ações principais */}
      <footer className="crs-card__main-actions">
        <button
          type="button"
          className={`crs-btn crs-btn--load ${isActive ? 'crs-btn--continue' : 'crs-btn--red'}`}
          onClick={() => onLoad(career.id)}
        >
          {isActive ? 'CONTINUAR CARREIRA' : 'CARREGAR CARREIRA'} →
        </button>
        <button
          type="button"
          className="crs-btn crs-btn--ghost"
          onClick={() => onSave(career.id, career.name)}
          disabled={isSaving}
        >
          {isSaving ? 'SALVANDO…' : 'SALVAR'}
        </button>
        <button type="button" className="crs-btn crs-btn--danger" onClick={() => onDelete(item)}>
          DELETAR
        </button>
      </footer>

      {/* Aviso de dados incompletos da cópia local (renderização fora do fluxo acima) */}
      {meta && !meta.isComplete && meta.incompletionReasons?.length ? (
        <p className="crs-copy__warning">
          <Info className="w-3 h-3" aria-hidden="true" />
          Dados incompletos: {meta.incompletionReasons.join('; ')}
        </p>
      ) : null}
    </article>
  )
}
