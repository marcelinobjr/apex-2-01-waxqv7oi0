// UX-ACA-01B — Elenco (cards) e painel "Piloto selecionado" da aba Minha Academia.
// Apresentação apenas: nenhuma regra econômica, avaliador ou gate é alterada aqui —
// os cálculos reutilizam os serviços canônicos já usados pela página.
import { useState } from 'react'
import { Check, ChevronDown, ClipboardList, FolderOpen, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CountryFlag, nomeDoPais } from '@/components/career/CountryFlag'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/services/assetsResolver'
import { findCanonicalDriver } from '@/data/game'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import { ACADEMY_MAX_AGE_INCLUSIVE } from '@/services/academyContractService'
import { calculateAcademyContractCost } from '@/config/academyContractEconomyConfig'
import { ACADEMY_TRAINING_PROGRAMS } from '@/services/academyTrainingService'
import type { AcademyDriverItem } from '@/services/academyService'
import type { AcademyTrainingSession } from '@/services/academyTrainingService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import './academy-roster.css'

// Os rótulos acompanham o contrato do avaliador canônico, sem repetir limites
// regulamentares ou confundir elegibilidade com uma licença já emitida.
type SuperlicenceEvalSnapshot = Pick<
  ReturnType<typeof evaluateDriverSuperlicenceEligibility>,
  | 'currentStatus'
  | 'age'
  | 'meetsAgeForFp'
  | 'canObtainFpAuthorization'
  | 'canRequestSuperlicenceIssuance'
  | 'allowedSessions'
>

export interface AcademyLicensingState {
  key: string
  text: string
  className: string
  isSuperlicenceIssued: boolean
}

// UX-ACA-01B (item 5): interpretação única do estado de licenciamento, usada
// consistentemente no card e no painel. Elegibilidade NÃO é autorização emitida;
// falha/ausência de avaliação aparece como informação indisponível.
export function getAcademyLicensingState(
  evalFia: SuperlicenceEvalSnapshot | null,
): AcademyLicensingState {
  if (
    !evalFia ||
    !['NONE', 'PROVISIONAL_FP_AUTHORIZED', 'SUPERLICENCE_ISSUED'].includes(evalFia.currentStatus)
  ) {
    return {
      key: 'unavailable',
      text: 'Situação de licenciamento indisponível',
      className: 'aca-roster-license--unavailable',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
    return {
      key: 'superlicence',
      text: 'Superlicença emitida',
      className: 'aca-roster-license--issued',
      isSuperlicenceIssued: true,
    }
  }
  if (evalFia.canRequestSuperlicenceIssuance) {
    return {
      key: 'superlicence-eligible',
      text: 'Elegível a solicitar superlicença',
      className: 'aca-roster-license--eligible',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
    return {
      key: 'tl1-authorized',
      text: 'Autorização TL1 emitida',
      className: 'aca-roster-license--issued',
      isSuperlicenceIssued: false,
    }
  }
  if (
    evalFia.age === null ||
    !Number.isFinite(evalFia.age) ||
    typeof evalFia.meetsAgeForFp !== 'boolean' ||
    typeof evalFia.canObtainFpAuthorization !== 'boolean' ||
    typeof evalFia.canRequestSuperlicenceIssuance !== 'boolean' ||
    typeof evalFia.allowedSessions?.freePractice1 !== 'boolean'
  ) {
    return {
      key: 'unavailable',
      text: 'Situação de licenciamento indisponível',
      className: 'aca-roster-license--unavailable',
      isSuperlicenceIssued: false,
    }
  }
  if (!evalFia.meetsAgeForFp) {
    return {
      key: 'age-blocked',
      text: 'Idade insuficiente para TL1',
      className: 'aca-roster-license--blocked',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.canObtainFpAuthorization) {
    return {
      key: 'eligible',
      text: 'Elegível a solicitar TL1',
      className: 'aca-roster-license--eligible',
      isSuperlicenceIssued: false,
    }
  }
  // O avaliador também distingue participação em TL1 de autorização formal.
  if (evalFia.allowedSessions.freePractice1) {
    return {
      key: 'fp-eligible',
      text: 'Em formação · elegível para TL1',
      className: 'aca-roster-license--eligible',
      isSuperlicenceIssued: false,
    }
  }
  return {
    key: 'not-authorized',
    text: 'Sem autorização para TL1',
    className: 'aca-roster-license--blocked',
    isSuperlicenceIssued: false,
  }
}

interface AcademyLedgerDriverRecord {
  driverId?: string
  id?: string
  teamId?: string
  status?: string
  endSeason?: number
  durationSeasons?: number
  periodicCost?: number
}

export interface AcademyRosterEntry {
  driver: AcademyDriverItem
  record: AcademyLedgerDriverRecord | null
  endSeason: number
  annualCostUsd: number
  licensing: AcademyLicensingState
  hasSuperlicence: boolean
  canRenewAge: boolean
  renewBlockReason: string | null
  hasReserveSlot: boolean
  reserveBlockReason: string | null
  hasRaceSlot: boolean
  raceBlockReason: string | null
  activeSessions: AcademyTrainingSession[]
}

export interface AcademyRosterEntryArgs {
  driver: AcademyDriverItem
  teamId: string
  career: CareerRecord | null
  careerState: CareerStateRecord | null
  currentYear: number
  trainingSessions: AcademyTrainingSession[]
}

// Monta os dados derivados de um piloto do elenco, reutilizando as mesmas fontes
// e validações que os cards antigos usavam (ledger, avaliador FIA, custos, vagas).
export function buildAcademyRosterEntry({
  driver,
  teamId,
  career,
  careerState,
  currentYear,
  trainingSessions,
}: AcademyRosterEntryArgs): AcademyRosterEntry {
  const rawAcademy = (
    careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
  )?.academyDrivers
  const academyList = (Array.isArray(rawAcademy) ? rawAcademy : []) as AcademyLedgerDriverRecord[]
  const record =
    academyList.find(
      (d) => (d.driverId || d.id) === driver.id && (d.teamId || teamId) === teamId,
    ) ?? null
  const endSeason = record?.endSeason ?? currentYear + (record?.durationSeasons ?? 1) - 1

  const evalFia =
    career && careerState
      ? evaluateDriverSuperlicenceEligibility({
          driverId: driver.id,
          career,
          careerState,
          referenceDate: `${currentYear}-06-01`,
        })
      : null
  const licensing = getAcademyLicensingState(evalFia)
  const hasSuperlicence = evalFia?.currentStatus === 'SUPERLICENCE_ISSUED'

  const reserveOccupant = careerState?.contracts_ledger?.reserveDriver?.driverId
  const hasReserveSlot = !reserveOccupant || reserveOccupant === driver.id

  const d1Occupant = careerState?.contracts_ledger?.driver1?.driverId
  const d2Occupant = careerState?.contracts_ledger?.driver2?.driverId
  const hasRaceSlot =
    !d1Occupant || d1Occupant === driver.id || !d2Occupant || d2Occupant === driver.id

  const renewBlockReason = null
  let computedRenewBlockReason: string | null = null
  const nextEndYear = endSeason + 1
  const ageAtNextEnd = calculateDriverAgeAtDate(
    findCanonicalDriver(driver.id)?.dataNascimento,
    `${nextEndYear}-06-01`,
  )
  const canRenewAge = ageAtNextEnd === null || ageAtNextEnd <= ACADEMY_MAX_AGE_INCLUSIVE
  if (!canRenewAge) {
    computedRenewBlockReason = `Idade em ${nextEndYear} (${ageAtNextEnd} anos) ultrapassará o limite de ${ACADEMY_MAX_AGE_INCLUSIVE} anos`
  }

  const reserveBlockReason = !hasReserveSlot ? 'Sem vaga de piloto reserva' : null
  const raceBlockReason = !hasSuperlicence
    ? 'Superlicença necessária para promoção'
    : !hasRaceSlot
      ? 'Sem vaga de titular'
      : null

  const costCalc = calculateAcademyContractCost({
    overall: driver.overall,
    age: driver.age,
    durationSeasons: record?.durationSeasons ?? 1,
  })
  const annualCostUsd = record?.periodicCost ?? costCalc.annualCostUsd

  // Treino atual: somente sessões ATIVAS do piloto (concluídas/canceladas não entram).
  const activeSessions = trainingSessions.filter(
    (s) => s.driverId === driver.id && s.status === 'ACTIVE',
  )

  // Enriquecimento de apresentação: a lista da Academia não preenche a categoria.
  // A precedência é a mesma do Radar, consultando somente o estado já existente.
  const feederState = careerState?.contracts_ledger?.feederState
  let feederTier: AcademyDriverItem['feederTier'] = 'NONE'
  if (feederState) {
    if (feederState.tiers?.F2?.standings?.some((standing) => standing.driverId === driver.id)) {
      feederTier = 'F2'
    } else if (
      feederState.tiers?.F3?.standings?.some((standing) => standing.driverId === driver.id)
    ) {
      feederTier = 'F3'
    } else if (feederState.graduatedDriverIds?.includes(driver.id)) {
      feederTier = 'GRADUATED'
    } else if (feederState.tiers?.F2?.gridDriverIds?.includes(driver.id)) {
      feederTier = 'F2'
    } else if (feederState.tiers?.F3?.gridDriverIds?.includes(driver.id)) {
      feederTier = 'F3'
    }
  }

  return {
    driver: { ...driver, feederTier },
    record,
    endSeason,
    annualCostUsd,
    licensing,
    hasSuperlicence,
    canRenewAge,
    renewBlockReason: computedRenewBlockReason ?? renewBlockReason,
    hasReserveSlot,
    reserveBlockReason,
    hasRaceSlot,
    raceBlockReason,
    activeSessions,
  }
}

// A identidade pendente usa valores provisórios no serviço. Eles não são tratados
// como atributos, nacionalidade ou custos confirmados na apresentação do elenco.
function getRosterDriverName(driver: AcademyDriverItem): string {
  return driver.isPendingResolution
    ? 'Piloto em regularização'
    : driver.name.trim() || 'Nome não informado'
}

function getRosterContractLabel(driver: AcademyDriverItem): string {
  if (driver.isPendingResolution) return 'Em regularização'
  const label = driver.contractStatus.replace(/\s*\(Snapshot\)\s*$/i, '').trim()
  return label === 'Contrato de Formação Ativo' ? 'Ativo' : label || 'Não informado'
}

function getRosterContractDisplay(entry: AcademyRosterEntry) {
  const pending = entry.driver.isPendingResolution
  const hasRecordedEnd =
    Number.isFinite(entry.record?.endSeason) || Number.isFinite(entry.record?.durationSeasons)
  const hasRecordedCost = Number.isFinite(entry.record?.periodicCost)

  return {
    endSeason:
      Number.isFinite(entry.endSeason) && (!pending || hasRecordedEnd)
        ? String(entry.endSeason)
        : 'Não informado',
    annualCost:
      Number.isFinite(entry.annualCostUsd) && (!pending || hasRecordedCost)
        ? 'US$ ' + entry.annualCostUsd.toLocaleString('pt-BR')
        : 'Não informado',
  }
}

function AcademyDriverMeta({ driver }: { driver: AcademyDriverItem }) {
  const rawCode = (driver.countryCode || '').trim().toUpperCase()
  const countryCode =
    !driver.isPendingResolution && /^[A-Z]{2}$/.test(rawCode) ? rawCode : undefined
  const rawNationality = (driver.nationality || '').trim()
  const nationality =
    driver.isPendingResolution || !rawNationality || rawNationality === 'Internacional'
      ? countryCode
        ? nomeDoPais(countryCode)
        : 'País não informado'
      : rawNationality
  const age =
    !driver.isPendingResolution && typeof driver.age === 'number' && Number.isFinite(driver.age)
      ? driver.age + ' anos'
      : 'Idade não informada'
  const category = driver.isPendingResolution
    ? null
    : driver.feederTier === 'GRADUATED'
      ? 'Graduado'
      : driver.feederTier === 'F2' || driver.feederTier === 'F3'
        ? driver.feederTier
        : null

  return (
    <p className="aca-roster-meta">
      <span className="aca-roster-country">
        {countryCode && (
          <span aria-hidden="true">
            <CountryFlag key={countryCode} codigo={countryCode} width={22} />
          </span>
        )}
        <span>{nationality}</span>
      </span>
      <span aria-hidden="true">·</span>
      <span>{age}</span>
      {category && (
        <>
          <span aria-hidden="true">·</span>
          <span>{category}</span>
        </>
      )}
    </p>
  )
}

// Uma imagem quebrada tenta o placeholder uma única vez; se ele também falhar,
// um ícone local encerra o fallback sem novas requisições ou loops de onError.
function AcademyDriverPortrait({ driver }: { driver: AcademyDriverItem }) {
  const [portraitFailed, setPortraitFailed] = useState(false)
  const [placeholderFailed, setPlaceholderFailed] = useState(false)
  const portrait = driver.isPendingResolution ? '' : (driver.portraitUrl || '').trim()
  const source = portrait && !portraitFailed ? portrait : DRIVER_PORTRAIT_PLACEHOLDER
  const isPlaceholder = source === DRIVER_PORTRAIT_PLACEHOLDER

  return (
    <div className="aca-roster-portrait-wrap">
      {placeholderFailed ? (
        <div className="aca-roster-portrait-empty">
          <UserRound aria-hidden="true" />
          <span>Retrato indisponível</span>
        </div>
      ) : (
        <img
          src={source}
          alt={isPlaceholder ? 'Retrato indisponível' : 'Retrato de ' + getRosterDriverName(driver)}
          width={480}
          height={320}
          loading="lazy"
          decoding="async"
          className="aca-roster-portrait"
          onError={() => {
            if (isPlaceholder) setPlaceholderFailed(true)
            else setPortraitFailed(true)
          }}
        />
      )}
    </div>
  )
}

export interface AcademyDriverCardProps {
  entry: AcademyRosterEntry
  selected: boolean
  onSelect: () => void
  onOpenProfile: () => void
}

// A seleção e o perfil são botões irmãos: teclado e toque alcançam os dois,
// sem controles aninhados e sem transformar uma div em botão.
export function AcademyDriverCard({
  entry,
  selected,
  onSelect,
  onOpenProfile,
}: AcademyDriverCardProps) {
  const { driver, licensing } = entry
  const name = getRosterDriverName(driver)
  const contractLabel = getRosterContractLabel(driver)
  const contract = getRosterContractDisplay(entry)
  const hasOverall =
    !driver.isPendingResolution && Number.isFinite(driver.overall) && driver.overall > 0
  const hasDevelopment =
    !driver.isPendingResolution && Number.isFinite(driver.accumulatedDevelopment)
  const development = hasDevelopment
    ? (driver.accumulatedDevelopment >= 0 ? '+' : '') + driver.accumulatedDevelopment + ' pts'
    : 'Não informado'

  return (
    <div
      className={cn('aca-roster-card', selected && 'aca-roster-card--selected')}
      data-selected={selected ? 'true' : 'false'}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={'Selecionar ' + name + ' no painel de detalhes'}
        className="aca-roster-select-hit"
      />
      <div className="aca-roster-card-content">
        <div className="aca-roster-portrait-container">
          <AcademyDriverPortrait
            key={driver.id + ':' + driver.portraitUrl + ':' + Boolean(driver.isPendingResolution)}
            driver={driver}
          />
          {selected && (
            <span className="aca-roster-selection-label">
              <Check aria-hidden="true" />
              Selecionado
            </span>
          )}
        </div>

        <div className="aca-roster-card-body">
          <div className="aca-roster-identity">
            <h4 className="aca-roster-name">{name}</h4>
            <AcademyDriverMeta driver={driver} />
            <Badge
              variant="outline"
              className={cn(
                'aca-roster-contract-status',
                driver.isPendingResolution
                  ? 'aca-roster-contract-status--pending'
                  : contractLabel === 'Ativo' && 'aca-roster-contract-status--active',
              )}
            >
              {contractLabel}
            </Badge>
          </div>

          <dl className="aca-roster-metrics">
            <div>
              <dt>OVR</dt>
              <dd className={cn(!hasOverall && 'aca-roster-metric-unavailable')}>
                {hasOverall ? driver.overall : 'Não informado'}
              </dd>
            </div>
            <div>
              <dt>Desenvolvimento</dt>
              <dd
                className={cn(
                  'aca-roster-development',
                  !hasDevelopment && 'aca-roster-metric-unavailable',
                )}
              >
                {development}
              </dd>
            </div>
          </dl>

          <dl className="aca-roster-facts">
            <div>
              <dt>Vínculo até</dt>
              <dd>{contract.endSeason}</dd>
            </div>
            <div>
              <dt>Custo anual</dt>
              <dd>{contract.annualCost}</dd>
            </div>
            <div>
              <dt>Licenciamento</dt>
              <dd className={licensing.className}>{licensing.text}</dd>
            </div>
          </dl>

          <Button
            size="sm"
            variant="outline"
            className="aca-roster-button aca-roster-card-profile"
            onClick={onOpenProfile}
          >
            Ver perfil
          </Button>
        </div>
      </div>
    </div>
  )
}

export interface SelectedAcademyDriverPanelProps {
  entry: AcademyRosterEntry | null
  onOpenProfile: () => void
  onOpenHistory: (entry: AcademyRosterEntry) => void
  onOpenRenew: (entry: AcademyRosterEntry) => void
  onOpenRelease: (entry: AcademyRosterEntry) => void
  onOpenPromoteReserve: (entry: AcademyRosterEntry) => void
  onOpenPromoteSeat: (entry: AcademyRosterEntry) => void
  onAccompanyTraining: (driverId: string) => void
  onOpenTpcSession: (sessionId: string, driverId: string) => void
  onGoToFormacao: () => void
  onGoToRadar: () => void
  onOpenDossier: (driverId: string) => void
}

// Abrir o menu não executa operação; cada ação preserva o callback e o gate
// existente. O motivo de cada bloqueio aparece junto ao item correspondente.
export function SelectedAcademyDriverPanel({
  entry,
  onOpenProfile,
  onOpenHistory,
  onOpenRenew,
  onOpenRelease,
  onOpenPromoteReserve,
  onOpenPromoteSeat,
  onAccompanyTraining,
  onOpenTpcSession,
  onGoToFormacao,
  onGoToRadar,
  onOpenDossier,
}: SelectedAcademyDriverPanelProps) {
  const driver = entry?.driver
  const activeSessions = entry?.activeSessions ?? []
  const tpcSessions = activeSessions.filter((session) => session.programId === 'TPC')
  const regularSessions = activeSessions.filter((session) => session.programId !== 'TPC')
  const activePrograms = new Map<string, number>()
  for (const session of activeSessions) {
    const name = ACADEMY_TRAINING_PROGRAMS[session.programId]?.name || 'Programa não informado'
    activePrograms.set(name, (activePrograms.get(name) ?? 0) + 1)
  }
  const contract = entry ? getRosterContractDisplay(entry) : null

  return (
    <aside className="aca-roster-panel" aria-label="Piloto selecionado">
      <h3 className="aca-roster-panel-heading">Piloto selecionado</h3>

      {!entry || !driver || !contract ? (
        <div className="aca-roster-panel-body aca-roster-panel-empty">
          <UserRound aria-hidden="true" />
          <p>Escolha um piloto do elenco para acompanhar sua formação e gerenciar o vínculo.</p>
          <Button size="sm" variant="outline" className="aca-roster-button" onClick={onGoToRadar}>
            Abrir Radar de Talentos
          </Button>
        </div>
      ) : (
        <div className="aca-roster-panel-body">
          <div className="aca-roster-panel-identity" aria-live="polite" aria-atomic="true">
            <h4 className="aca-roster-panel-name">{getRosterDriverName(driver)}</h4>
            <AcademyDriverMeta driver={driver} />
            {driver.isPendingResolution && (
              <p className="aca-roster-pending-note">Identificação pendente</p>
            )}
          </div>

          <dl className="aca-roster-facts aca-roster-panel-facts">
            <div>
              <dt>Vínculo</dt>
              <dd>{getRosterContractLabel(driver)}</dd>
            </div>
            <div>
              <dt>Término</dt>
              <dd>{contract.endSeason}</dd>
            </div>
            <div>
              <dt>Custo anual</dt>
              <dd>{contract.annualCost}</dd>
            </div>
            <div>
              <dt>Treino atual</dt>
              <dd>
                {activeSessions.length > 0 ? (
                  <>
                    <ul className="aca-roster-program-list">
                      {Array.from(activePrograms, ([name, count]) => (
                        <li key={name}>
                          {name}
                          {count > 1 && <span> · {count} sessões</span>}
                        </li>
                      ))}
                    </ul>
                    <Badge variant="outline" className="aca-roster-training-status">
                      Em andamento
                    </Badge>
                  </>
                ) : (
                  'Nenhum treino em andamento'
                )}
              </dd>
            </div>
            <div>
              <dt>Licenciamento</dt>
              <dd className={entry.licensing.className}>{entry.licensing.text}</dd>
            </div>
          </dl>

          <div className="aca-roster-panel-actions">
            {regularSessions.length > 0 && (
              <Button
                size="sm"
                className="aca-roster-button aca-roster-button--primary"
                onClick={
                  regularSessions.length === 1
                    ? () => onAccompanyTraining(driver.id)
                    : onGoToFormacao
                }
              >
                {regularSessions.length === 1
                  ? 'Acompanhar treino'
                  : 'Ver ' + regularSessions.length + ' treinos em andamento'}
              </Button>
            )}
            {tpcSessions.map((session, index) => (
              <Button
                key={session.id}
                size="sm"
                variant="outline"
                className="aca-roster-button"
                onClick={() => onOpenTpcSession(session.id, session.driverId)}
              >
                {tpcSessions.length > 1 ? 'Operar TPC · Sessão ' + (index + 1) : 'Operar TPC'}
              </Button>
            ))}
            {activeSessions.length === 0 && (
              <Button
                size="sm"
                variant="outline"
                className="aca-roster-button"
                onClick={onGoToFormacao}
              >
                Ver programas de formação
              </Button>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="aca-roster-button aca-roster-manage">
                  Gerenciar vínculo
                  <ChevronDown aria-hidden="true" className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="aca-roster-menu">
                <DropdownMenuItem
                  disabled={!entry.canRenewAge}
                  onSelect={() => onOpenRenew(entry)}
                  className="aca-roster-menu-item"
                >
                  <span>Renovar vínculo</span>
                  {entry.renewBlockReason && (
                    <span className="aca-roster-block-reason">{entry.renewBlockReason}</span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => onOpenRelease(entry)}
                  className="aca-roster-menu-item"
                >
                  <span>Liberar piloto</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!entry.hasReserveSlot}
                  onSelect={() => onOpenPromoteReserve(entry)}
                  className="aca-roster-menu-item"
                >
                  <span>Promover para reserva</span>
                  {entry.reserveBlockReason && (
                    <span className="aca-roster-block-reason">{entry.reserveBlockReason}</span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={!entry.hasSuperlicence || !entry.hasRaceSlot}
                  onSelect={() => onOpenPromoteSeat(entry)}
                  className="aca-roster-menu-item"
                >
                  <span>Promover para titular</span>
                  {entry.raceBlockReason && (
                    <span className="aca-roster-block-reason">{entry.raceBlockReason}</span>
                  )}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="aca-roster-panel-links">
            <Button
              size="sm"
              variant="outline"
              className="aca-roster-button"
              onClick={onOpenProfile}
            >
              Ver perfil
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="aca-roster-button aca-roster-button--link"
              onClick={() => onOpenHistory(entry)}
            >
              <ClipboardList aria-hidden="true" className="h-4 w-4" />
              Ver histórico
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="aca-roster-button aca-roster-button--link"
              onClick={() => onOpenDossier(driver.id)}
            >
              <FolderOpen aria-hidden="true" className="h-4 w-4" />
              Abrir dossiê FIA
            </Button>
          </div>
        </div>
      )}
    </aside>
  )
}
