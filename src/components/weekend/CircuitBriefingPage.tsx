/**
 * APEX GP Manager 2.0 — Briefing do Circuito (RACE-WEEKEND-01A)
 *
 * Primeira etapa obrigatória do fim de semana de corrida:
 * - Visão geral do circuito, extensão, voltas, recorde, curvas e zonas DRS
 * - Condições meteorológicas estimadas para o fim de semana (temperatura do ar/pista, chance de chuva)
 * - Exigências técnicas: motor, asas, suspensão, freios, desgaste de pneus e consumo
 * - Histórico de etapas do fim de semana e botão canônico para avançar ao TL1
 */

import React, { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Separator } from '@/components/ui/separator'
import {
  Compass,
  Thermometer,
  CloudRain,
  Wind,
  Gauge,
  Activity,
  Award,
  ChevronRight,
  ShieldCheck,
  Zap,
  Info,
  UserCheck,
  CheckCircle2,
  Lock,
} from 'lucide-react'
import type { Circuit } from '@/data/game'
import { findCanonicalDriver } from '@/data/game'
import type { SeasonEventRecord } from '@/services/teamManagement'
import type { CareerRecord, CareerStateRecord } from '@/services/career'
import { careerService } from '@/services/career'
import { weekendStateService } from '@/services/weekendStateService'
import type { WeekendProgressState } from '@/services/weekendModel'
import { resolveTeamLineup } from '@/services/lineupResolver'
import { driverMarketService, DriverContractRecord } from '@/services/driverMarketService'
import { assetsResolver } from '@/services/assetsResolver'
import {
  getTl1CandidatesPool,
  ensureProceduralDriversHydrated,
  type Tl1CandidateEvaluation,
} from '@/services/academyTl1ReserveService'
import { toast } from '@/hooks/use-toast'

interface CircuitBriefingPageProps {
  event: SeasonEventRecord
  career: CareerRecord
  circuit: Circuit
  weekendState: WeekendProgressState
  onAdvanceToPractice: (updatedState?: WeekendProgressState) => void
}

export const CircuitBriefingPage: React.FC<CircuitBriefingPageProps> = ({
  event,
  career,
  circuit,
  weekendState,
  onAdvanceToPractice,
}) => {
  const [advancing, setAdvancing] = useState(false)
  const [advanceError, setAdvanceError] = useState<string | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [contracts, setContracts] = useState<DriverContractRecord[]>([])
  const [isSavingAssignment, setIsSavingAssignment] = useState(false)

  // Carrega estado da carreira e contratos para resolver escalação e piloto reserva
  React.useEffect(() => {
    let mounted = true
    careerService.getCareerState(career.id).then((cs) => {
      if (mounted) setCareerState(cs)
    })
    driverMarketService
      .listContracts(career.id)
      .then((cList) => {
        if (mounted) setContracts(cList)
      })
      .catch((err) => {
        console.warn('Erro ao carregar contratos no briefing:', err)
      })
    return () => {
      mounted = false
    }
  }, [career.id])

  // Hidratação mandatória de procedural drivers (C7)
  React.useEffect(() => {
    ensureProceduralDriversHydrated(careerState)
  }, [careerState])

  // Pool de candidatos ao TL1 (Academy, Reserva, Formação)
  const candidatesPool = React.useMemo(() => {
    return getTl1CandidatesPool({ career, careerState, contracts })
  }, [career, careerState, contracts])

  // Resolução da equipe via lineupResolver
  const lineup = React.useMemo(() => {
    return resolveTeamLineup(career.managed_team_id, career, contracts, careerState)
  }, [career, contracts, careerState])

  const driver1 = lineup.driver1
  const driver2 = lineup.driver2

  const activeAssignment = weekendState.tl1ReserveAssignment
  const isReserveActive = Boolean(activeAssignment?.selected && activeAssignment?.assignedCar)
  const assignedCar = activeAssignment?.assignedCar ?? null
  const activeReserveDriverId = activeAssignment?.reserveDriverId || ''

  // Candidato atualmente selecionado para escalação
  const [selectedCandidateId, setSelectedCandidateId] = React.useState<string>(() => {
    if (activeReserveDriverId) return activeReserveDriverId
    if (candidatesPool.eligibleCandidates.length > 0) {
      return candidatesPool.eligibleCandidates[0].driverId
    }
    return lineup.reserveDriver?.id || ''
  })

  // Sincronizar selectedCandidateId caso activeReserveDriverId mude ou se torne disponível
  React.useEffect(() => {
    if (activeReserveDriverId) {
      setSelectedCandidateId(activeReserveDriverId)
    } else if (!selectedCandidateId && candidatesPool.eligibleCandidates.length > 0) {
      setSelectedCandidateId(candidatesPool.eligibleCandidates[0].driverId)
    }
  }, [activeReserveDriverId, candidatesPool.eligibleCandidates, selectedCandidateId])

  const currentSelectedCandidate = React.useMemo(() => {
    return (
      candidatesPool.eligibleCandidates.find((c) => c.driverId === selectedCandidateId) ||
      candidatesPool.ineligibleCandidates.find((c) => c.driverId === selectedCandidateId) ||
      null
    )
  }, [candidatesPool, selectedCandidateId])

  const eligibleReserve = currentSelectedCandidate?.rawDriver || lineup.reserveDriver

  // Bloqueio pós-início do TL1 (etapa avançada além de BRIEFING, ou stints registrados, ou TL1 concluído)
  const isTl1Locked =
    weekendState.currentStage !== 'BRIEFING' ||
    Boolean(weekendState.freePracticeData?.TL1?.completed) ||
    (weekendState.freePracticeData?.TL1?.stintsHistory?.car1?.length ?? 0) > 0 ||
    (weekendState.freePracticeData?.TL1?.stintsHistory?.car2?.length ?? 0) > 0

  const handleToggleReserveCar = async (targetCar: 1 | 2) => {
    if (isTl1Locked) {
      toast({
        title: 'Escalação bloqueada',
        description: 'A alocação do piloto reserva não pode ser alterada após o início do TL1.',
        variant: 'destructive',
      })
      return
    }

    if (!selectedCandidateId) {
      toast({
        title: 'Nenhum piloto selecionado',
        description: 'Selecione uma pilota ou piloto elegível da lista antes de alocar.',
        variant: 'destructive',
      })
      return
    }

    // Verificar se candidato é elegível
    const cand = candidatesPool.eligibleCandidates.find((c) => c.driverId === selectedCandidateId)
    if (!cand) {
      const inelig = candidatesPool.ineligibleCandidates.find(
        (c) => c.driverId === selectedCandidateId,
      )
      toast({
        title: 'Piloto inelegível para TL1',
        description:
          inelig?.restrictionReason || 'Candidato não cumpre os requisitos regulamentares.',
        variant: 'destructive',
      })
      return
    }

    setIsSavingAssignment(true)
    try {
      let updated: WeekendProgressState
      if (
        isReserveActive &&
        assignedCar === targetCar &&
        activeReserveDriverId === selectedCandidateId
      ) {
        // Desmarcar se clicou no mesmo carro e mesmo piloto
        // TL1-LINK-FIX-01 (12/11/2026): o `careerState` era OMITIDO aqui. Sem ele, a
        // validação de vínculo em `setTl1ReserveDriverAssignment` lia
        // `stateLedger = careerState || career.careerState || career.state` = **null**, e as
        // três checagens de vínculo (reserva do ledger, academia, contrato) todas davam
        // falso — resultando em "Piloto pil_0026 não possui vínculo contratual...", mesmo
        // sendo `pil_0026` o reserva ACTIVE da própria equipe. A lista mostrava os 3
        // elegíveis corretamente e a gravação recusava todos.
        updated = weekendStateService.setTl1ReserveDriverAssignment(
          weekendState,
          career,
          { selected: false },
          careerState,
        )
      } else {
        const replacedDriver = targetCar === 1 ? driver1 : driver2
        updated = weekendStateService.setTl1ReserveDriverAssignment(
          weekendState,
          career,
          {
            selected: true,
            assignedCar: targetCar,
            reserveDriverId: cand.driverId,
            replacedDriverId: replacedDriver?.id || '',
          },
          careerState,
        )
      }

      await weekendStateService.saveWeekendState(event.id, updated)
      onAdvanceToPractice(updated)
      toast({
        title: updated.tl1ReserveAssignment?.selected
          ? `Piloto Reserva escalado no Carro ${targetCar} para o TL1`
          : 'Piloto Reserva desmarcado do TL1',
        description: updated.tl1ReserveAssignment?.selected
          ? `${cand.driverName} assume o cockpit ${targetCar} apenas na sessão TL1.`
          : 'Os pilotos titulares participarão normalmente do TL1.',
      })
    } catch (err: unknown) {
      console.error('Falha ao atualizar alocação do reserva:', err)
      const msg =
        err instanceof Error ? err.message : 'Falha ao salvar a escolha do piloto reserva.'
      toast({
        title: 'Erro na alocação do reserva',
        description: msg,
        variant: 'destructive',
      })
    } finally {
      setIsSavingAssignment(false)
    }
  }

  const weather = {
    condition: event.weather?.condition || 'SECO',
    airTempC: event.weather?.airTempC || 24,
    trackTempC: event.weather?.trackTempC || 34,
    rainProbability:
      event.weather?.condition === 'CHUVA_FORTE'
        ? 90
        : event.weather?.condition === 'CHUVA_LEVE'
          ? 60
          : 10,
    windSpeedKmh: 14,
  }

  const handleStartWeekend = async () => {
    setAdvancing(true)
    setAdvanceError(null)
    try {
      const updatedState = await weekendStateService.completeBriefing(event, career)
      onAdvanceToPractice(updatedState)
    } catch (err: unknown) {
      console.error('Falha ao avançar para o TL1:', err)
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'Não foi possível inicializar a sessão TL1. Verifique sua conexão e tente novamente.'
      setAdvanceError(errorMsg)
    } finally {
      setAdvancing(false)
    }
  }

  const circuitSvg = circuit.svgPath || circuit.imagem

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12 animate-in fade-in duration-300">
      {/* Header do Briefing */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border border-slate-700/60 p-6 rounded-xl shadow-lg">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Badge
              variant="outline"
              className="bg-emerald-950/80 text-emerald-400 border-emerald-600/50 uppercase tracking-widest text-xs px-2.5 py-0.5"
            >
              Etapa 1 / Fim de Semana
            </Badge>
            <Badge variant="secondary" className="bg-slate-800 text-slate-300 border-slate-700">
              Round {event.round} • {event.country_code}
            </Badge>
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white flex items-center gap-3">
            <Compass className="h-8 w-8 text-emerald-400" />
            Briefing Técnico: {event.track_name}
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl">
            Análise oficial de engenharia de pista, meteorologia e demandas mecânicas para o fim de
            semana.
          </p>
        </div>

        <Button
          size="lg"
          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 shadow-md transition-all flex items-center gap-2"
          onClick={handleStartWeekend}
          disabled={advancing}
        >
          {advancing ? 'Iniciando TL1...' : 'Ir para Treino Livre 1 (TL1)'}
          <ChevronRight className="h-5 w-5" />
        </Button>
      </div>

      {advanceError && (
        <div className="bg-red-950/60 border border-red-500/50 rounded-xl p-4 flex items-start gap-3 text-red-300">
          <Info className="h-5 w-5 text-red-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-sm">
            <p className="font-bold text-red-200">Não foi possível avançar para o Treino Livre 1</p>
            <p className="text-xs text-red-300/90">{advanceError}</p>
          </div>
        </div>
      )}

      {/* CARD REGULAMENTAR: UTILIZAR PILOTO RESERVA NO TL1 (ACADEMY-TL1-RESERVE-01) */}
      {(eligibleReserve ||
        candidatesPool.eligibleCandidates.length > 0 ||
        candidatesPool.ineligibleCandidates.length > 0) && (
        <Card className="bg-gradient-to-br from-slate-900 via-indigo-950/30 to-slate-900 border-indigo-500/40 shadow-xl overflow-hidden">
          <CardHeader className="pb-3 border-b border-indigo-500/20 bg-indigo-950/20">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className="bg-indigo-950/80 text-indigo-300 border-indigo-500/50 uppercase tracking-wider text-[11px] font-bold px-2.5 py-0.5"
                  >
                    Regulamento Esportivo FIA
                  </Badge>
                  <Badge
                    variant="secondary"
                    className="bg-slate-800 text-slate-300 border-slate-700 text-[11px]"
                  >
                    Apenas TL1
                  </Badge>
                  <Badge
                    variant="outline"
                    className="bg-purple-950/50 text-purple-300 border-purple-500/40 text-[11px]"
                  >
                    F1 Academy & Reservas
                  </Badge>
                  {isTl1Locked && (
                    <Badge className="bg-amber-950 text-amber-400 border-amber-600/60 flex items-center gap-1 text-[11px]">
                      <Lock className="h-3 w-3" /> Escalação Fixa
                    </Badge>
                  )}
                </div>
                <CardTitle className="text-xl font-extrabold text-white flex items-center gap-2.5">
                  <UserCheck className="h-6 w-6 text-indigo-400" />
                  UTILIZAR PILOTO RESERVA NO TL1
                </CardTitle>
              </div>

              {isReserveActive ? (
                <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/60 px-3 py-1 font-bold text-xs flex items-center gap-1.5 self-start sm:self-auto">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Ativo: Cockpit {assignedCar} ({eligibleReserve?.nome || 'Reserva'})
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  className="text-slate-400 border-slate-700 text-xs px-3 py-1 self-start sm:self-auto"
                >
                  Titulares no TL1 (Padrão)
                </Badge>
              )}
            </div>
            <CardDescription className="text-xs text-slate-300 pt-1">
              Decisão exclusiva do manager. Selecione um candidato elegível (Reserva contratado ou
              pilota da Academia de formação da equipe) e defina qual cockpit será cedido
              exclusivamente no TL1.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-5 space-y-5">
            {/* TL1-LOCK-UX-01 (12/11/2026): o bloqueio era mudo. Fora do BRIEFING o
                card continuava parecendo clicável, mas o onClick era curto-circuitado
                antes do toast e o botão saía disabled — nada acontecia e nada explicava.
                Agora o motivo aparece antes de o usuário tentar clicar. */}
            {isTl1Locked && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-600/50 bg-amber-950/40 px-4 py-3">
                <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-amber-200">
                    Escalação do TL1 encerrada neste fim de semana
                  </p>
                  <p className="text-xs text-amber-200/80 leading-snug">
                    O Treino Livre 1 já foi iniciado ou concluído
                    {weekendState.currentStage !== 'BRIEFING'
                      ? ` (etapa atual: ${weekendState.currentStage})`
                      : ''}
                    . O piloto reserva só pode ser escalado antes do início do TL1 — a escolha vale
                    para o próximo fim de semana.
                  </p>
                </div>
              </div>
            )}

            {/* Seletor de Candidatos ao TL1 (Pilotas da Academy e Reservas) */}
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                <span>
                  Candidatos ao Cockpit de TL1 ({candidatesPool.eligibleCandidates.length}{' '}
                  elegíveis)
                </span>
                {currentSelectedCandidate && (
                  <span className="text-[11px] font-mono text-indigo-400 lowercase">
                    selecionado: {currentSelectedCandidate.driverName}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {candidatesPool.eligibleCandidates.map((cand) => {
                  const isSelected = selectedCandidateId === cand.driverId
                  return (
                    <div
                      key={cand.driverId}
                      onClick={() => {
                        if (isTl1Locked) {
                          toast({
                            title: 'Escalação do TL1 encerrada',
                            description:
                              'O TL1 já foi iniciado ou concluído neste fim de semana. A troca de piloto reserva só pode ser feita antes do início da sessão.',
                            variant: 'destructive',
                          })
                          return
                        }
                        setSelectedCandidateId(cand.driverId)
                      }}
                      className={`p-2.5 rounded-xl border transition-all flex items-center gap-3 ${
                        isTl1Locked ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                      } ${
                        isSelected
                          ? 'bg-indigo-950/60 border-indigo-500 ring-2 ring-indigo-500/40 text-white'
                          : 'bg-slate-950/40 border-slate-800 hover:border-slate-700 text-slate-300'
                      }`}
                    >
                      <img
                        src={assetsResolver.driver(cand.driverId, cand.rawDriver?.imagem)}
                        alt={cand.driverName}
                        className="w-10 h-10 rounded-full object-cover ring-1 ring-indigo-500/50 bg-slate-900 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold truncate text-white">
                            {cand.driverName}
                          </span>
                          <Badge
                            variant="outline"
                            className="text-[9px] px-1 py-0 h-4 border-emerald-500/50 text-emerald-400 font-mono"
                          >
                            Elegível
                          </Badge>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">
                          {cand.sourceType === 'ACADEMY_FORMATION'
                            ? 'F1 Academy (Formação)'
                            : cand.sourceType === 'RESERVE_CONTRACT'
                              ? 'Reserva Contratado'
                              : 'Afiliado'}
                          {cand.age !== null ? ` • ${cand.age} anos` : ''}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>

              {/* Pilotas e Pilotos Inelegíveis com Motivo Regulamentar */}
              {candidatesPool.ineligibleCandidates.length > 0 && (
                <div className="pt-2">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5 text-slate-500" />
                    Pilotos/Pilotas Inelegíveis para TL1 (
                    {candidatesPool.ineligibleCandidates.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {candidatesPool.ineligibleCandidates.map((cand) => (
                      <div
                        key={cand.driverId}
                        className="p-2.5 rounded-xl border border-slate-800/80 bg-slate-950/30 opacity-75 flex items-start gap-3"
                      >
                        <img
                          src={assetsResolver.driver(cand.driverId, cand.rawDriver?.imagem)}
                          alt={cand.driverName}
                          className="w-8 h-8 rounded-full object-cover ring-1 ring-slate-800 bg-slate-900 shrink-0 grayscale mt-0.5"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-slate-400 truncate">
                              {cand.driverName}
                            </span>
                            <Badge
                              variant="outline"
                              className="text-[9px] px-1 py-0 h-4 border-red-500/40 text-red-400"
                            >
                              Inelegível
                            </Badge>
                          </div>
                          <div className="text-[10px] text-red-300/80 leading-snug mt-0.5">
                            {cand.restrictionReason || 'Sem autorização FIA.'}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Piloto Reserva Selecionado em Destaque */}
            {eligibleReserve && (
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-950/70 border border-indigo-500/30 p-3.5 rounded-xl">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={assetsResolver.driver(eligibleReserve.id, eligibleReserve.imagem)}
                    alt={eligibleReserve.nome}
                    className="w-14 h-14 rounded-full object-cover ring-2 ring-indigo-500/60 bg-slate-900 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-indigo-400 uppercase tracking-wider">
                        {currentSelectedCandidate?.sourceType === 'ACADEMY_FORMATION'
                          ? 'Pilota da F1 Academy (Formação)'
                          : 'Piloto Reserva'}
                      </span>
                      <Badge
                        variant="outline"
                        className="text-[10px] border-indigo-500/40 text-indigo-300 font-mono"
                      >
                        {eligibleReserve.pais || 'FIA'}
                      </Badge>
                      {currentSelectedCandidate?.age !== null && (
                        <Badge
                          variant="secondary"
                          className="text-[10px] bg-slate-800 text-slate-300 border-slate-700"
                        >
                          {currentSelectedCandidate?.age} anos
                        </Badge>
                      )}
                    </div>
                    <div className="text-base font-bold text-white truncate">
                      {eligibleReserve.nome}
                    </div>
                    <div className="text-xs text-slate-400 flex items-center gap-3 mt-0.5 font-mono">
                      <span>
                        Overall: <strong className="text-white">{eligibleReserve.overall}</strong>
                      </span>
                      <span>
                        Ritmo: <strong className="text-white">{eligibleReserve.ritmo}</strong>
                      </span>
                      <span>
                        Consistência:{' '}
                        <strong className="text-white">{eligibleReserve.consistencia}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Nota da Cota de Novatos */}
                {currentSelectedCandidate && (
                  <div className="sm:max-w-xs text-right">
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-semibold ${
                        currentSelectedCandidate.creditsRookieQuota
                          ? 'border-emerald-500/50 text-emerald-300 bg-emerald-950/40'
                          : 'border-amber-500/50 text-amber-300 bg-amber-950/40'
                      }`}
                    >
                      {currentSelectedCandidate.creditsRookieQuota
                        ? 'Credita Cota de Rookies'
                        : 'Apenas Km de Licença'}
                    </Badge>
                    <p className="text-[10px] text-slate-400 mt-1 leading-tight">
                      {currentSelectedCandidate.rookieQuotaNote}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Seleção de Cockpit: Carro 1 ou Carro 2 */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Opção Carro 1 */}
              <div
                className={`p-4 rounded-xl border transition-all cursor-pointer ${
                  assignedCar === 1
                    ? 'bg-indigo-950/40 border-indigo-500 ring-2 ring-indigo-500/40'
                    : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'
                } ${isTl1Locked ? 'cursor-not-allowed opacity-50' : ''}`}
                onClick={() => !isSavingAssignment && handleToggleReserveCar(1)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {driver1 && (
                      <img
                        src={assetsResolver.driver(driver1.id, driver1.imagem)}
                        alt={driver1.nome}
                        className="w-12 h-12 rounded-full object-cover ring-2 ring-slate-700 bg-slate-900 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-400 font-mono uppercase">
                        Cockpit #1
                      </div>
                      <div className="text-sm font-bold text-white truncate">
                        {driver1 ? driver1.nome : 'Piloto Titular 1'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {assignedCar === 1 ? (
                          <span className="text-indigo-300 font-semibold">
                            Cede o carro ao reserva no TL1
                          </span>
                        ) : (
                          'Pilota normalmente no TL1'
                        )}
                      </div>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={assignedCar === 1 ? 'default' : 'outline'}
                    disabled={isTl1Locked || isSavingAssignment}
                    className={
                      assignedCar === 1
                        ? 'bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shrink-0'
                        : 'border-slate-700 text-slate-300 hover:text-white text-xs shrink-0'
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      handleToggleReserveCar(1)
                    }}
                  >
                    {assignedCar === 1 ? 'Escalado no Carro 1' : 'Alocar no Carro 1'}
                  </Button>
                </div>
              </div>

              {/* Opção Carro 2 */}
              <div
                className={`p-4 rounded-xl border transition-all cursor-pointer ${
                  assignedCar === 2
                    ? 'bg-indigo-950/40 border-indigo-500 ring-2 ring-indigo-500/40'
                    : 'bg-slate-950/40 border-slate-800 hover:border-slate-700'
                } ${isTl1Locked ? 'cursor-not-allowed opacity-50' : ''}`}
                onClick={() => !isSavingAssignment && handleToggleReserveCar(2)}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {driver2 && (
                      <img
                        src={assetsResolver.driver(driver2.id, driver2.imagem)}
                        alt={driver2.nome}
                        className="w-12 h-12 rounded-full object-cover ring-2 ring-slate-700 bg-slate-900 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-amber-400 font-mono uppercase">
                        Cockpit #2
                      </div>
                      <div className="text-sm font-bold text-white truncate">
                        {driver2 ? driver2.nome : 'Piloto Titular 2'}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {assignedCar === 2 ? (
                          <span className="text-indigo-300 font-semibold">
                            Cede o carro ao reserva no TL1
                          </span>
                        ) : (
                          'Pilota normalmente no TL1'
                        )}
                      </div>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={assignedCar === 2 ? 'default' : 'outline'}
                    disabled={isTl1Locked || isSavingAssignment}
                    className={
                      assignedCar === 2
                        ? 'bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs shrink-0'
                        : 'border-slate-700 text-slate-300 hover:text-white text-xs shrink-0'
                    }
                    onClick={(e) => {
                      e.stopPropagation()
                      handleToggleReserveCar(2)
                    }}
                  >
                    {assignedCar === 2 ? 'Escalado no Carro 2' : 'Alocar no Carro 2'}
                  </Button>
                </div>
              </div>
            </div>

            {/* Aviso Regulamentar Mandatório */}
            <div className="p-3 bg-slate-950/70 border border-indigo-500/20 rounded-lg text-xs text-slate-300 space-y-1">
              <div className="flex items-center gap-2 text-indigo-300 font-bold">
                <Info className="h-4 w-4 shrink-0 text-indigo-400" />
                Nota Regulamentar & Contratual:
              </div>
              <p className="text-slate-400 leading-relaxed text-[11px]">
                A participação no TL1 NÃO significa promoção a titular. O piloto reserva assume
                exclusivamente o cockpit selecionado e <strong>apenas durante a sessão TL1</strong>.
                Os contratos e o status dos titulares permanecem integralmente preservados no livro
                de contratos. A participação no TL1 não substitui exigências regulamentares de
                novatos.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Grid Principal: Mapa e Especificações Técnicas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Painel Esquerdo: Mapa e Ficha do Circuito */}
        <Card className="lg:col-span-2 bg-slate-900/80 border-slate-800">
          <CardHeader className="pb-3 border-b border-slate-800/80">
            <CardTitle className="text-lg font-bold text-white flex items-center justify-between">
              <span>Layout & Traçado Oficial</span>
              <span className="text-xs font-mono text-emerald-400 font-normal">
                {circuit.cidade}, {circuit.pais}
              </span>
            </CardTitle>
            <CardDescription className="text-xs text-slate-400">
              {circuit.tipo === 'RUA' ? 'Circuito de Rua Urbano' : 'Autódromo Permanente'} • Sentido
              Horário
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-6 space-y-6">
            <div className="relative w-full h-72 bg-slate-950/80 rounded-xl border border-slate-800 flex items-center justify-center p-6 overflow-hidden">
              {circuitSvg ? (
                <img
                  src={circuitSvg}
                  alt={circuit.nome}
                  className="max-h-full max-w-full object-contain filter invert brightness-200 contrast-125 drop-shadow-[0_0_14px_rgba(16,185,129,0.7)]"
                />
              ) : (
                <div className="text-center text-slate-500 space-y-2">
                  <Activity className="h-12 w-12 mx-auto text-slate-600 animate-pulse" />
                  <p className="text-xs">Traçado vetorial do circuito ({circuit.id})</p>
                </div>
              )}
              <div className="absolute top-3 left-3 bg-slate-900/90 backdrop-blur-sm border border-slate-700/60 rounded px-2.5 py-1 text-xs font-mono text-slate-300">
                {circuit.voltas} voltas • {circuit.extensaoKm} km por volta
              </div>
            </div>

            {/* Ficha métrica rápida */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-center">
              <div className="bg-slate-950/40 p-3 rounded-lg border border-slate-800">
                <span className="text-xs text-slate-400 block mb-1">Distância Total</span>
                <span className="text-lg font-bold text-white font-mono">
                  {Math.round((circuit.voltas || 55) * (circuit.extensaoKm || 5.0))} km
                </span>
              </div>
              <div className="bg-slate-950/40 p-3 rounded-lg border border-slate-800">
                <span className="text-xs text-slate-400 block mb-1">Perda Pit Stop</span>
                <span className="text-lg font-bold text-white font-mono">
                  {circuit.perdaPitStopS}s
                </span>
              </div>
              <div className="bg-slate-950/40 p-3 rounded-lg border border-slate-800">
                <span className="text-xs text-slate-400 block mb-1">Sentido</span>
                <span className="text-lg font-bold text-emerald-400 font-mono uppercase">
                  {circuit.sentidoCorrida}
                </span>
              </div>
              <div className="bg-slate-950/40 p-3 rounded-lg border border-slate-800">
                <span className="text-xs text-slate-400 block mb-1">Tempo de Volta Ref</span>
                <span className="text-sm font-bold text-amber-400 font-mono">
                  {circuit.tempoVoltaRefS}s
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Painel Direito: Meteorologia & Condições de Pista */}
        <Card className="bg-slate-900/80 border-slate-800">
          <CardHeader className="pb-3 border-b border-slate-800/80">
            <CardTitle className="text-lg font-bold text-white flex items-center gap-2">
              <Thermometer className="h-5 w-5 text-amber-400" />
              Meteorologia da Sessão
            </CardTitle>
            <CardDescription className="text-xs text-slate-400">
              Previsão de radar para o início dos Treinos Livres
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-6 space-y-5">
            <div className="bg-gradient-to-br from-slate-950 to-slate-900 p-4 rounded-xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-300">Condição Geral</span>
                <Badge
                  className={
                    weather.condition === 'SECO'
                      ? 'bg-emerald-950 text-emerald-400 border-emerald-600'
                      : 'bg-blue-950 text-blue-400 border-blue-600'
                  }
                >
                  {weather.condition}
                </Badge>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-1">
                    <Thermometer className="h-3.5 w-3.5 text-orange-400" />
                    Temperatura Ar
                  </div>
                  <span className="text-xl font-bold text-white font-mono">
                    {weather.airTempC}°C
                  </span>
                </div>

                <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-1">
                    <Gauge className="h-3.5 w-3.5 text-amber-400" />
                    Temperatura Pista
                  </div>
                  <span className="text-xl font-bold text-white font-mono">
                    {weather.trackTempC}°C
                  </span>
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400 flex items-center gap-1.5">
                    <CloudRain className="h-3.5 w-3.5 text-cyan-400" />
                    Probabilidade de Chuva
                  </span>
                  <span className="font-mono text-cyan-400 font-bold">
                    {weather.rainProbability}%
                  </span>
                </div>
                <Progress value={weather.rainProbability} className="h-1.5 bg-slate-800" />

                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Wind className="h-3.5 w-3.5 text-slate-400" />
                    Velocidade do Vento
                  </span>
                  <span className="font-mono text-white">{weather.windSpeedKmh} km/h</span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-amber-950/20 border border-amber-800/40 rounded-lg text-xs text-amber-300 flex items-start gap-2.5">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
              <span>
                <strong>Atenção Estratégica:</strong> Os jogos de pneus alocados para o fim de
                semana são finitos e persistem entre TL1, TL2, TL3, Quali e Corrida. Gerencie o
                desgaste nos treinos.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Demandas Técnicas de Engenharia */}
      <Card className="bg-slate-900/80 border-slate-800">
        <CardHeader className="pb-3 border-b border-slate-800/80">
          <CardTitle className="text-lg font-bold text-white flex items-center gap-2">
            <Zap className="h-5 w-5 text-emerald-400" />
            Demandas Técnicas do Carro
          </CardTitle>
          <CardDescription className="text-xs text-slate-400">
            Requisitos de acerto mecânico calculados pelo departamento de engenharia
          </CardDescription>
        </CardHeader>

        <CardContent className="pt-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Carga Aerodinâmica</span>
                <Badge variant="outline" className="text-xs uppercase border-slate-700">
                  {circuit.tipo === 'Urbano' ? 'ALTA' : 'MÉDIA'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                {circuit.tipo === 'Urbano'
                  ? 'Exige asas altas para estabilidade em curvas lentas e frenagens.'
                  : 'Foco em eficiência aerodinâmica e velocidade de reta.'}
              </p>
            </div>

            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Exigência de Motor</span>
                <Badge variant="outline" className="text-xs uppercase border-slate-700">
                  {circuit.tempoVoltaRefS < 80 ? 'ALTA' : 'MÉDIA'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Porcentagem de volta em aceleração plena alta. Cuidado com temperaturas da unidade
                de potência.
              </p>
            </div>

            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Abrasividade da Pista</span>
                <Badge variant="outline" className="text-xs uppercase border-slate-700">
                  {circuit.perdaPitStopS > 22 ? 'ALTA' : 'MÉDIA'}
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                Asfalto com degradação relevante; gerenciar o desgaste dos jogos nos treinos livres.
              </p>
            </div>

            <div className="bg-slate-950/50 p-4 rounded-xl border border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-300">Altitude</span>
                <Badge variant="outline" className="text-xs uppercase border-slate-700">
                  {circuit.altitudeM}m
                </Badge>
              </div>
              <p className="text-xs text-slate-400">
                {circuit.altitudeM > 500
                  ? 'Ar rarefeito: menor arrasto e maior exigência no resfriamento do motor.'
                  : 'Nível do mar / altitude padrão, oxigenação ideal para o turbo híbrido.'}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
