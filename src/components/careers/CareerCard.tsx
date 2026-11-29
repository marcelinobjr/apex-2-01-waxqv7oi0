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

/**
 * Mapa id de equipe → cor primária, construído pela página a partir do
 * catálogo oficial de equipes (src/data/game.ts). A cor da linha vertical é a
 * cor da equipe VIGENTE na carreira — nunca um valor fixo.
 */
export type TeamsColorCatalog = Record<string, { corPrimaria?: string }>

/** Vermelho APEX canônico (token --ds-danger em tokens.css) — fallback da linha. */
const APEX_RED_FALLBACK = '#FF183B'

function resolveTeamColor(career: CareerSummary['career'], catalog: TeamsColorCatalog): string {
  const raw = catalog[career.managed_team_id]?.corPrimaria
  if (raw && typeof raw === 'string' && raw.trim()) return raw
  return APEX_RED_FALLBACK
}

type OfflineMeta = NonNullable<OfflineCareerStatus['metadata']>

export interface CareerCardProps {
  item: CareerSummary
  offlineStatus?: OfflineCareerStatus
  appPackageStatus: LocalAppPackageStatus | null
  isSaving: boolean
  isSavingLocal: boolean
  isPreparingPackage: boolean
  teamsCatalog: TeamsColorCatalog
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

  const {
    career,
    state,
    isActive,
    teamName,
    teamCode,
    engineName,
    seasonYear,
    currentRound,
    totalRounds,
  } = item
  const teamColor = resolveTeamColor(career, teamsCatalog)

  // ===== Painel CÓPIA LOCAL / MODO VIAGEM — estado real do mecanismo =====
  // Estados: GRAVADA (verde) · SEM CÓPIA (amarelo) · EM PREPARAÇÃO (ciano) ·
  // ERRO (vermelho) · Status indisponível (neutro, consulta falhou).
  let copyBadgeClass = 'crs-badge--neutral'
  let copyBadgeText = 'Status indisponível'
  const copyLines: Array<{ label: string; value: string }> = []

  const meta = offlineStatus?.metadata as OfflineMeta | undefined
  if (offlineStatus) {
    if (meta) {
      if (meta.isComplete) {
        copyBadgeClass = 'crs-badge--success'
        copyBadgeText = `GRAVADA · REV #${meta.localRevision}`
      } else {
        copyBadgeClass = 'crs-badge--danger'
        copyBadgeText = 'ERRO'
      }
      copyLines.push({
        label: 'Última captura local',
        value: formatCaptureDate(meta.capturedAt),
      })
      copyLines.push({
        label: 'Revisão',
        value: `#${meta.localRevision} · Temporada ${meta.seasonYear} · Etapa ${meta.currentRound}/${meta.totalRounds}`,
      })
      copyLines.push({
        label: 'Armazenado',
        value: `${meta.recordCounts?.seasons ?? 0} temporadas · ${meta.recordCounts?.season_events ?? 0} eventos · ${meta.recordCounts?.car_components ?? 0} peças · ${meta.recordCounts?.proceduralDrivers ?? 0} novatos`,
      })
      copyLines.push({
        label: 'Integridade',
        value: meta.isComplete ? 'Cópia completa' : 'Cópia incompleta',
      })
    } else {
      copyBadgeClass = 'crs-badge--warning'
      copyBadgeText = 'SEM CÓPIA'
    }
  }
  if (isSavingLocal) {
    copyBadgeClass = 'crs-badge--info'
    copyBadgeText = 'EM PREPARAÇÃO'
  }

  let packageText = 'Pacote do aplicativo: status indisponível'
  if (appPackageStatus?.isPrepared) {
    packageText = `Pacote do aplicativo: armazenado (${appPackageStatus.cachedFilesCount ?? 0} arquivos)`
  } else if (appPackageStatus) {
    packageText = 'Pacote do aplicativo: não preparado neste dispositivo'
  }

  const hasLocalCopy = Boolean(meta)

  return (
    <article
      className={`crs-card ${isActive ? 'crs-card--active' : ''}`}
      aria-label={`Carreira ${career.name}`}
    >
      {/* Identificação */}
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
            <span className="crs-card__code" translate="no">
              {teamCode}
            </span>
            <span className="crs-chip">
              {career.universe_type === 'classic' ? 'GRID CLÁSSICO' : 'GRID EXPANDIDO'}
              {career.teams_config_frozen?.length
                ? ` · ${career.teams_config_frozen.length} equipes`
                : ''}
            </span>
            {isActive && (
              <span className="crs-badge crs-badge--success crs-card__active-badge">
                <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> CARREIRA ATIVA
              </span>
            )}
          </div>
          <h3 className="crs-card__name">{career.name}</h3>
          <p className="crs-card__team">
            {teamName} <span aria-hidden="true">•</span> Motor {engineName}
          </p>
        </div>
      </header>

      {/* Temporada · Pilotos · Finanças */}
      <div className="crs-card__metrics">
        <div className="crs-metric">
          <span className="crs-metric__label">
            <Calendar className="w-3 h-3" aria-hidden="true" /> Temporada
          </span>
          <strong className="crs-metric__value crs-num">{seasonYear}</strong>
          <span className="crs-metric__hint crs-num">
            Etapa {currentRound} de {totalRounds}
          </span>
        </div>
        <div className="crs-metric">
          <span className="crs-metric__label">Pilotos titulares</span>
          <strong className="crs-metric__driver">{item.driver1Name || '—'}</strong>
          <strong className="crs-metric__driver">{item.driver2Name || '—'}</strong>
        </div>
        <div className="crs-metric">
          <span className="crs-metric__label">Finanças &amp; caixa</span>
          <strong className="crs-metric__value crs-metric__value--money crs-num">
            {state
              ? `$${(state.cash_balance / 1_000_000).toLocaleString('pt-BR', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}M`
              : '—'}
          </strong>
          <span className="crs-metric__hint crs-num">
            Moral da equipe:{' '}
            {typeof state?.team_morale === 'number' ? `${state.team_morale}%` : '—'}
          </span>
        </div>
      </div>

      {/* Painel CÓPIA LOCAL / MODO VIAGEM */}
      <section className="crs-copy" aria-label="Cópia local / Modo viagem">
        <div className="crs-copy__head">
          <span className="crs-copy__label">CÓPIA LOCAL / MODO VIAGEM</span>
          <span className={`crs-badge ${copyBadgeClass}`}>{copyBadgeText}</span>
        </div>
        {copyLines.length > 0 ? (
          copyLines.map((line, idx) => (
            <p key={idx} className="crs-copy__line">
              <span className="crs-copy__key">{line.label}</span>
              <span className="crs-copy__val">{line.value}</span>
            </p>
          ))
        ) : (
          <p className="crs-copy__line">
            <span className="crs-copy__key">Nenhuma cópia local persistida neste dispositivo</span>
            <span className="crs-copy__val">Revisão: —</span>
          </p>
        )}
        {meta && !meta.isComplete && meta.incompletionReasons?.length ? (
          <p className="crs-copy__warning">
            <Info className="w-3 h-3" aria-hidden="true" />
            Dados incompletos: {meta.incompletionReasons.join('; ')}
          </p>
        ) : null}
        <p className="crs-copy__line crs-copy__line--pkg">{packageText}</p>
      </section>

      {/* Ações da cópia local — só handlers existentes */}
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
          {isPreparingPackage ? 'Preparando arquivos…' : 'Preparar arquivos do aplicativo'}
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
    </article>
  )
}
