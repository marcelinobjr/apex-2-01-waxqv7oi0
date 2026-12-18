// UX-ACA-01B — Elenco (cards) e painel "Piloto selecionado" da aba Minha Academia.
// Apresentação apenas: nenhuma regra econômica, avaliador ou gate é alterada aqui —
// os cálculos reutilizam os serviços canônicos já usados pela página.
import { ChevronDown, ClipboardList, FolderOpen } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import type { AcademyTrainingSession, TrainingProgramId } from '@/services/academyTrainingService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

// Snapshot estrutural do resultado do avaliador de superlicença (somente os campos
// usados na apresentação; o avaliador canônico não é modificado).
interface SuperlicenceEvalSnapshot {
  currentStatus: string
  age: number | null
  canObtainFpAuthorization: boolean
}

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
  if (!evalFia) {
    return {
      key: 'unavailable',
      text: 'Situação de licenciamento indisponível',
      className: 'text-neutral-400',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
    return {
      key: 'superlicence',
      text: 'Superlicença emitida',
      className: 'text-emerald-400 font-semibold',
      isSuperlicenceIssued: true,
    }
  }
  if (evalFia.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
    return {
      key: 'tl1-authorized',
      text: 'Autorização TL1 emitida',
      className: 'text-emerald-400',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.age !== null && evalFia.age < 17) {
    return {
      key: 'age-blocked',
      text: 'Idade insuficiente p/ TL1',
      className: 'text-neutral-400',
      isSuperlicenceIssued: false,
    }
  }
  if (evalFia.canObtainFpAuthorization) {
    return {
      key: 'eligible',
      text: 'Elegível a solicitar TL1',
      className: 'text-cyan-400',
      isSuperlicenceIssued: false,
    }
  }
  // 17+ anos, sem autorização emitida e ainda sem km mínimos: em formação.
  return {
    key: 'in-training',
    text: 'Em formação (TL1 não emitida)',
    className: 'text-amber-400',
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

  return {
    driver,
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

export interface AcademyDriverCardProps {
  entry: AcademyRosterEntry
  selected: boolean
  onSelect: () => void
  onOpenProfile: () => void
}

// Card do elenco. A seleção usa um botão esticado cobrindo o card (sem onClick em div,
// sem botão dentro de botão): o conteúdo não interativo fica pointer-events-none e o
// botão "Ver perfil" permanece clicável acima dele.
export function AcademyDriverCard({
  entry,
  selected,
  onSelect,
  onOpenProfile,
}: AcademyDriverCardProps) {
  const { driver, endSeason, annualCostUsd, licensing } = entry
  const category =
    driver.feederTier === 'F2' || driver.feederTier === 'F3' ? driver.feederTier : null

  return (
    <div
      className={cn(
        'aca-roster-card relative rounded-xl border flex flex-col bg-neutral-950',
        selected ? 'aca-roster-card--selected' : 'border-neutral-800',
      )}
      data-selected={selected ? 'true' : 'false'}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Selecionar ${driver.name} no painel de detalhes`}
        className="aca-roster-select-hit absolute inset-0 z-0 rounded-xl"
      />
      <div className="relative z-10 pointer-events-none p-4 flex flex-col gap-3 h-full">
        <div className="aca-roster-portrait-wrap overflow-hidden rounded-lg border border-neutral-800 bg-neutral-900">
          <img
            src={driver.portraitUrl}
            alt={driver.name}
            width={320}
            height={240}
            loading="lazy"
            className="aca-roster-portrait"
            onError={(e) => {
              e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
            }}
          />
        </div>

        <div className="space-y-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <span className="text-sm font-bold text-neutral-100 leading-tight break-words">
              {driver.name}
            </span>
            <Badge
              variant="outline"
              className={cn(
                'text-[10px] font-mono shrink-0',
                driver.isPendingResolution
                  ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                  : 'border-emerald-500/40 text-emerald-400',
              )}
            >
              {driver.contractStatus}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {driver.nationality} · {driver.age !== null ? `${driver.age} anos` : 'Idade N/D'}
            {category ? ` · ${category}` : ''}
          </p>
          {driver.isPendingResolution && (
            <p className="text-[11px] text-amber-400/90 font-mono">
              Identificação parcial: {driver.resolutionDiagnostic || 'aguardando resolução'}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg bg-neutral-900/70 border border-neutral-800/70 p-2">
            <span className="block text-[10px] uppercase tracking-wide text-muted-foreground font-mono">
              OVR
            </span>
            <span className="text-base font-bold text-neutral-100">{driver.overall}</span>
          </div>
          <div className="rounded-lg bg-neutral-900/70 border border-neutral-800/70 p-2">
            <span className="block text-[10px] uppercase tracking-wide text-muted-foreground font-mono">
              Desenvolvimento
            </span>
            <span className="text-base font-bold text-cyan-300">
              {typeof driver.accumulatedDevelopment === 'number'
                ? `+${driver.accumulatedDevelopment} pts`
                : 'N/D'}
            </span>
          </div>
        </div>

        <div className="text-[11px] font-mono text-muted-foreground space-y-1">
          <div className="flex justify-between gap-2">
            <span>Vínculo até</span>
            <span className="text-neutral-200">{endSeason}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Custo anual</span>
            <span className="text-emerald-400">US$ {annualCostUsd.toLocaleString('pt-BR')}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Licenciamento</span>
            <span className={licensing.className}>{licensing.text}</span>
          </div>
        </div>

        <Button
          size="sm"
          variant="outline"
          className="pointer-events-auto w-full text-xs font-mono border-neutral-800 hover:border-cyan-500/50 hover:text-cyan-300 mt-auto"
          onClick={onOpenProfile}
        >
          Ver perfil
        </Button>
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

// Painel "Piloto selecionado" (~30% da largura em desktop). Abrir o menu
// "Gerenciar vínculo" não executa operação — cada item apenas abre o modal existente.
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
  return (
    <aside
      className="aca-roster-panel rounded-xl border p-5 space-y-4"
      aria-label="Piloto selecionado"
    >
      <h3 className="text-sm font-bold text-neutral-100">Piloto selecionado</h3>

      {!entry ? (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Nenhum piloto do elenco selecionado. Escolha um card para ver os detalhes aqui.
          </p>
          <Button
            size="sm"
            variant="outline"
            className="w-full text-xs font-mono border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/30"
            onClick={onGoToRadar}
          >
            Abrir Radar de Talentos
          </Button>
        </div>
      ) : (
        (() => {
          const { driver, endSeason, annualCostUsd, licensing, activeSessions } = entry
          const category =
            driver.feederTier === 'F2' || driver.feederTier === 'F3' ? driver.feederTier : null
          const tpcSessions = activeSessions.filter((s) => s.programId === 'TPC')
          const regularSessions = activeSessions.filter((s) => s.programId !== 'TPC')

          return (
            <div className="space-y-4">
              <div className="space-y-1 min-w-0">
                <p className="text-base font-bold text-neutral-100 break-words leading-tight">
                  {driver.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  {driver.nationality} · {driver.age !== null ? `${driver.age} anos` : 'Idade N/D'}
                  {category ? ` · ${category}` : ''}
                </p>
                {driver.isPendingResolution && (
                  <p className="text-[11px] text-amber-400/90 font-mono">
                    Identificação parcial: {driver.resolutionDiagnostic || 'aguardando resolução'}
                  </p>
                )}
              </div>

              <div className="text-xs space-y-1.5 font-mono text-muted-foreground border-t border-neutral-800 pt-3">
                <div className="flex justify-between gap-2">
                  <span>Vínculo</span>
                  <span className="text-neutral-200">{driver.contractStatus}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Término</span>
                  <span className="text-neutral-200">{endSeason}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Custo anual</span>
                  <span className="text-emerald-400">
                    US$ {annualCostUsd.toLocaleString('pt-BR')}
                  </span>
                </div>
                <div className="flex justify-between gap-2 items-center">
                  <span>Treino atual</span>
                  {activeSessions.length > 0 ? (
                    <span className="flex items-center gap-1.5 text-neutral-200">
                      {activeSessions.length} ativa(s)
                      <Badge
                        variant="outline"
                        className="text-[9px] border-cyan-500/40 text-cyan-300 py-0"
                      >
                        Em andamento
                      </Badge>
                    </span>
                  ) : (
                    <span className="text-neutral-500">Nenhum treino em andamento</span>
                  )}
                </div>
                <div className="flex justify-between gap-2">
                  <span>Licenciamento</span>
                  <span className={licensing.className}>{licensing.text}</span>
                </div>
              </div>

              {activeSessions.length > 1 && (
                <p className="text-[11px] text-muted-foreground font-mono">
                  {activeSessions.length} sessões em andamento — consulte todas em Formação &
                  Treinos.
                </p>
              )}

              <div className="space-y-2">
                {regularSessions.length > 0 && (
                  <Button
                    size="sm"
                    className="w-full bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs font-bold"
                    onClick={() => onAccompanyTraining(driver.id)}
                  >
                    Acompanhar treino
                  </Button>
                )}
                {tpcSessions.map((session, idx) => (
                  <Button
                    key={session.id}
                    size="sm"
                    variant="outline"
                    className="w-full text-xs font-mono border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/30"
                    onClick={() => onOpenTpcSession(session.id, session.driverId)}
                  >
                    {tpcSessions.length > 1 ? `Operar TPC · Sessão ${idx + 1} →` : 'Operar TPC →'}
                  </Button>
                ))}
                {activeSessions.length === 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full text-xs font-mono border-neutral-800 hover:border-neutral-700"
                    onClick={onGoToFormacao}
                  >
                    Ver programas de formação
                  </Button>
                )}
              </div>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full justify-between text-xs font-mono border-neutral-800 hover:border-cyan-500/50"
                  >
                    Gerenciar vínculo
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem
                    disabled={!entry.canRenewAge}
                    onSelect={() => onOpenRenew(entry)}
                  >
                    Renovar vínculo
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onOpenRelease(entry)}>
                    Liberar piloto
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!entry.hasReserveSlot}
                    onSelect={() => onOpenPromoteReserve(entry)}
                  >
                    Promover para reserva
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!entry.hasSuperlicence || !entry.hasRaceSlot}
                    onSelect={() => onOpenPromoteSeat(entry)}
                  >
                    Promover para titular
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              {(entry.renewBlockReason || entry.reserveBlockReason || entry.raceBlockReason) && (
                <div className="text-[10px] text-amber-400/90 font-mono bg-amber-950/20 border border-amber-900/30 rounded p-2 leading-tight space-y-0.5">
                  {entry.raceBlockReason === 'Superlicença necessária para promoção' && (
                    <div>⚠ Titular: superlicença pendente</div>
                  )}
                  {entry.renewBlockReason && <div>• Renovação: {entry.renewBlockReason}</div>}
                  {entry.reserveBlockReason && <div>• Reserva: {entry.reserveBlockReason}</div>}
                  {entry.raceBlockReason && <div>• Titular: {entry.raceBlockReason}</div>}
                </div>
              )}

              <div className="border-t border-neutral-800 pt-3 space-y-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="w-full text-xs font-mono border-neutral-800 hover:border-cyan-500/50 hover:text-cyan-300"
                  onClick={onOpenProfile}
                >
                  Ver perfil
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full text-[11px] font-mono text-muted-foreground hover:text-neutral-200"
                  onClick={() => onOpenHistory(entry)}
                >
                  <ClipboardList className="w-3.5 h-3.5 mr-1" />
                  Ver histórico →
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full text-[11px] font-mono text-cyan-400 hover:text-cyan-300"
                  onClick={() => onOpenDossier(driver.id)}
                >
                  <FolderOpen className="w-3.5 h-3.5 mr-1" />
                  Abrir dossiê FIA →
                </Button>
              </div>

              {activeSessions.length > 0 && (
                <p className="text-[10px] text-muted-foreground font-mono border-t border-neutral-800 pt-2">
                  {regularSessions.length > 0 && regularSessions[0].programId
                    ? `Programa: ${
                        ACADEMY_TRAINING_PROGRAMS[regularSessions[0].programId as TrainingProgramId]
                          ?.name || regularSessions[0].programId
                      }`
                    : 'Programa: TPC (teste privado em pista)'}
                </p>
              )}
            </div>
          )
        })()
      )}
    </aside>
  )
}
