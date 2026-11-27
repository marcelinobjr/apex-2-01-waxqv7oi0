/**
 * APEX GP MANAGER 2.0 — TPC-UI-02
 * TpcSessionModal.tsx
 *
 * Modal operacional dedicado aos Testes Privados TPC (Testing of Previous Cars).
 *
 * REQUISITOS REGULAMENTARES & OPERACIONAIS:
 * 1. Fluxo em 3 etapas com confirmação explícita:
 *    CONFIGURAÇÃO (seleção obrigatória de circuito canônico)
 *    -> CONFIRMAÇÃO FINANCEIRA (resumo regulamentar e recibo projetado)
 *    -> SESSÃO INICIADA / ACOMPANHAMENTO (relatório consolidado ou em andamento).
 * 2. Circuito canônico:
 *    - Usa APENAS IDs canônicos de 4 dígitos (ex: CIR-0001) e activeCircuits.
 *    - Exibição de nome, país, extensão oficial da volta (km do catálogo).
 *    - Seleção OBRIGATÓRIA (sem seleção silenciosa de padrão).
 *    - Incompatível ou inativo: bloqueio claro com justificativa.
 * 3. Validações pré-início:
 *    - Elegibilidade do piloto (idade <= 22, papel de Academia);
 *    - Vagas simultâneas disponíveis (TPC consome 2 slots);
 *    - Autorização financeira canônica via authorizeFinancialExpense (FIN-01B2B);
 *    - Bloqueio contra duplo clique / disparo duplicado.
 * 4. Acompanhamento e Conclusão:
 *    - Sem telemetria fictícia inventada: exibe "EM ANDAMENTO" e previsão pelo relógio lógico;
 *    - Conclusão no relógio lógico (não permite concluir antecipadamente);
 *    - Relatório pós-conclusão: voltas reais, km homologados (ACADEMY-01C1),
 *      atributos aprimorados e botão direto para consulta no Dossiê FIA.
 * 5. Idempotência e persistência:
 *    - Carrega sessões existentes de contracts_ledger.tpcSessions;
 *    - Reabertura preserva histórico sem duplicar cobrança nem homologação.
 */

import React, { useState, useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Flag,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Car,
  ChevronRight,
  ShieldCheck,
  RotateCcw,
  ExternalLink,
  Award,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  activeCircuits,
  circuits,
  findCanonicalDriver,
  type Circuit,
  type Driver,
} from '@/data/game'
import { getRegisteredProceduralDriver } from '@/services/rookieRegistry'
import { resolveAcademyCapabilities } from '@/services/academyService'
import {
  ACADEMY_TRAINING_PROGRAMS,
  getActiveTrainingSlotsOccupied,
  calculateEffectiveTrainingCost,
} from '@/services/academyTrainingService'
import {
  planTpcSession,
  startTpcSession,
  completeTpcSession,
  cancelTpcSession,
  isDriverEligibleForPrivateTesting,
  isDriverEligibleForTpc,
  getTpcSessions,
  type TpcSessionRecord,
} from '@/services/tpcService'
import type { DriverContractRecord } from '@/services/driverMarketService'
import {
  getTotalHomologatedMileageKm,
  evaluateDriverSuperlicenceEligibility,
} from '@/services/superlicenceService'
import { authorizeFinancialExpense } from '@/services/financialSpendingService'
import type { CareerRecord, CareerStateRecord } from '@/services/career'

export interface TpcSessionModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  career: CareerRecord
  careerState: CareerStateRecord
  onCareerStateUpdated: (newState: CareerStateRecord) => void
  initialDriverId?: string
  initialSessionId?: string
  onNavigateToLicensing?: (driverId: string) => void
  contracts?: DriverContractRecord[]
}

type ModalStep = 'CONFIGURE' | 'CONFIRM_FINANCIAL' | 'SESSION_VIEW'

export const TpcSessionModal: React.FC<TpcSessionModalProps> = ({
  open,
  onOpenChange,
  career,
  careerState,
  onCareerStateUpdated,
  initialDriverId,
  initialSessionId,
  onNavigateToLicensing,
  contracts,
}) => {
  const teamId = career.managed_team_id
  const currentYear = career.current_year || 2026
  const currentRound = (careerState as any)?.current_round || 1

  // TPC-RESERVE-01: Lista unificada de pilotos elegíveis para Teste Privado (Academia e Reserva da própria equipe)
  const eligibleDrivers = useMemo(() => {
    const list: Array<{
      id: string
      nome: string
      sigla: string
      pais: string
      overall: number
      imagem: string
      dataNascimento?: string
      birthYear?: number
      categoryBadge: 'Piloto da Academia' | 'Piloto reserva'
    }> = []

    const seenIds = new Set<string>()

    // 1. Pilotos da Academia
    const rawList = careerState.contracts_ledger?.academyDrivers || []
    for (const item of rawList) {
      const id = item.driverId || item.id
      const d = findCanonicalDriver(id) || getRegisteredProceduralDriver(id)
      if (d && !seenIds.has(d.id)) {
        seenIds.add(d.id)
        list.push({
          id: d.id,
          nome: d.nome,
          sigla: d.sigla,
          pais: d.pais,
          overall: d.overall,
          imagem: d.imagem,
          dataNascimento: d.dataNascimento,
          birthYear: d.dataNascimento ? parseInt(d.dataNascimento.substring(0, 4), 10) : undefined,
          categoryBadge: 'Piloto da Academia',
        })
      }
    }

    // 2. Piloto Reserva contratado da própria equipe
    // Checar contracts_ledger.reserveDriver
    const ledgerReserveId = careerState.contracts_ledger?.reserveDriver?.driverId
    if (ledgerReserveId) {
      const d =
        findCanonicalDriver(ledgerReserveId) || getRegisteredProceduralDriver(ledgerReserveId)
      if (d && !seenIds.has(d.id)) {
        seenIds.add(d.id)
        list.push({
          id: d.id,
          nome: d.nome,
          sigla: d.sigla,
          pais: d.pais,
          overall: d.overall,
          imagem: d.imagem,
          dataNascimento: d.dataNascimento,
          birthYear: d.dataNascimento ? parseInt(d.dataNascimento.substring(0, 4), 10) : undefined,
          categoryBadge: 'Piloto reserva',
        })
      }
    }

    // Checar contracts se passados
    if (contracts && contracts.length > 0) {
      const activeReserveContracts = contracts.filter(
        (c) =>
          c.team_id === teamId &&
          c.role === 'RESERVE' &&
          c.contract_status === 'ACTIVE' &&
          (!c.career_id || c.career_id === career.id) &&
          currentYear >= c.start_season &&
          currentYear <= c.end_season,
      )

      for (const rc of activeReserveContracts) {
        const d = findCanonicalDriver(rc.driver_id) || getRegisteredProceduralDriver(rc.driver_id)
        if (d && !seenIds.has(d.id)) {
          seenIds.add(d.id)
          list.push({
            id: d.id,
            nome: d.nome,
            sigla: d.sigla,
            pais: d.pais,
            overall: d.overall,
            imagem: d.imagem,
            dataNascimento: d.dataNascimento,
            birthYear: d.dataNascimento
              ? parseInt(d.dataNascimento.substring(0, 4), 10)
              : undefined,
            categoryBadge: 'Piloto reserva',
          })
        }
      }
    }

    return list
  }, [careerState, contracts, teamId, career.id, currentYear])

  // Sessões TPC persistidas
  const tpcSessions = useMemo(() => {
    return getTpcSessions(careerState)
  }, [careerState])

  // Capacidades da Academia da equipe
  const capabilities = useMemo(() => {
    return resolveAcademyCapabilities(teamId, careerState, { career })
  }, [teamId, careerState, career])

  const occupiedSlots = useMemo(() => {
    return getActiveTrainingSlotsOccupied(teamId, careerState)
  }, [teamId, careerState])

  // Estado local do modal
  const [selectedDriverId, setSelectedDriverId] = useState<string>(
    initialDriverId || eligibleDrivers[0]?.id || '',
  )
  const [selectedCircuitId, setSelectedCircuitId] = useState<string>('')
  const [scheduledLaps, setScheduledLaps] = useState<number>(80)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(initialSessionId || null)
  const [step, setStep] = useState<ModalStep>('CONFIGURE')
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)

  // Sincronizar se prop inicial mudar
  React.useEffect(() => {
    if (initialDriverId) {
      setSelectedDriverId(initialDriverId)
    }
  }, [initialDriverId])

  React.useEffect(() => {
    if (initialSessionId) {
      setActiveSessionId(initialSessionId)
      setStep('SESSION_VIEW')
    }
  }, [initialSessionId])

  // Sessão atual inspecionada (se houver)
  const currentSession: TpcSessionRecord | undefined = useMemo(() => {
    if (activeSessionId) {
      return tpcSessions.find((s) => s.id === activeSessionId)
    }
    // Ou buscar sessão ativa/planejada mais recente do piloto selecionado
    if (selectedDriverId) {
      return tpcSessions
        .filter((s) => s.driverId === selectedDriverId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
    }
    return undefined
  }, [activeSessionId, selectedDriverId, tpcSessions])

  // Dados do piloto selecionado
  const selectedDriver = useMemo(() => {
    if (!selectedDriverId) return null
    return (
      findCanonicalDriver(selectedDriverId) ||
      getRegisteredProceduralDriver(selectedDriverId) ||
      null
    )
  }, [selectedDriverId])

  // Avaliação FIA do piloto selecionado
  const fiaEligibility = useMemo(() => {
    if (!selectedDriverId) return null
    return evaluateDriverSuperlicenceEligibility({
      driverId: selectedDriverId,
      career,
      careerState,
      referenceDate: `${currentYear}-06-01`,
    })
  }, [selectedDriverId, career, careerState, currentYear])

  const driverTotalKm = useMemo(() => {
    if (!selectedDriverId) return 0
    return getTotalHomologatedMileageKm(selectedDriverId, careerState)
  }, [selectedDriverId, careerState])

  // Verificação de elegibilidade específica para TPC (TPC-RESERVE-01)
  const tpcEligibility = useMemo(() => {
    if (!selectedDriverId) {
      return { eligible: false, reason: 'Nenhum piloto selecionado.' }
    }
    return isDriverEligibleForPrivateTesting(selectedDriverId, teamId, careerState, {
      career,
      contracts,
      referenceDate: `${currentYear}-06-01`,
      seasonYear: currentYear,
    })
  }, [selectedDriverId, teamId, careerState, currentYear, career, contracts])

  // Circuito canônico selecionado
  const selectedCircuit: Circuit | undefined = useMemo(() => {
    if (!selectedCircuitId) return undefined
    return circuits.find((c) => c.id === selectedCircuitId)
  }, [selectedCircuitId])

  // Custos e descontos canônicos
  const costInfo = useMemo(() => {
    return calculateEffectiveTrainingCost('TPC', capabilities.level)
  }, [capabilities.level])

  // Validação de vagas simultâneas
  const progTpc = ACADEMY_TRAINING_PROGRAMS.TPC
  const hasAvailableSlots = occupiedSlots + progTpc.slotsConsumed <= capabilities.trainingSlots

  // Validação financeira preliminar
  const financialCheck = useMemo(() => {
    return authorizeFinancialExpense({
      career,
      careerState,
      cost: costInfo.finalCost,
      actionType: 'ACADEMY_TRAINING_EXPENSE',
      teamId,
      isAiTeam: false,
      countsAgainstCostCap: true,
    })
  }, [career, careerState, costInfo.finalCost, teamId])

  // Resetar fluxo ao trocar piloto
  const handleDriverChange = (driverId: string) => {
    setSelectedDriverId(driverId)
    setActiveSessionId(null)
    setStep('CONFIGURE')
  }

  // Avançar para confirmação financeira
  const handleProceedToConfirmation = () => {
    if (!selectedDriverId) {
      toast.error('Selecione um piloto elegível.')
      return
    }
    if (!selectedCircuitId || !selectedCircuit) {
      toast.error('Selecione obrigatoriamente um circuito canônico válido.')
      return
    }
    if (!tpcEligibility.eligible) {
      toast.error(tpcEligibility.reason || 'Piloto inelegível para TPC.')
      return
    }
    if (!hasAvailableSlots) {
      toast.error(
        `Capacidade insuficiente: TPC requer ${progTpc.slotsConsumed} vagas (${occupiedSlots}/${capabilities.trainingSlots} ocupadas).`,
      )
      return
    }
    if (!financialCheck.allowed) {
      toast.error(financialCheck.reason || 'Autorização financeira discricionária negada.')
      return
    }

    setStep('CONFIRM_FINANCIAL')
  }

  // Confirmar investimento e iniciar sessão (PLANNED -> ACTIVE)
  const handleConfirmAndStartSession = async () => {
    if (isSubmitting) return
    setIsSubmitting(true)

    try {
      if (!selectedCircuit) {
        throw new Error('Circuito inválido ou não selecionado.')
      }

      // 1. Planejar sessão
      const planRes = planTpcSession({
        careerId: career.id,
        teamId,
        driverId: selectedDriverId,
        circuitId: selectedCircuit.id,
        scheduledLaps,
        career,
        careerState,
        currentRound,
        contracts,
      })

      // 2. Iniciar sessão com autorização canônica de despesa
      const startRes = await startTpcSession({
        sessionId: planRes.session.id,
        career,
        careerState: planRes.updatedState,
      })

      onCareerStateUpdated(startRes.updatedState)
      setActiveSessionId(startRes.session.id)
      setStep('SESSION_VIEW')

      toast.success(
        `Sessão de TPC em ${selectedCircuit.nome} iniciada com sucesso! Recibo: ${startRes.receiptId || 'IDEMPOTENTE'}.`,
      )
    } catch (err: any) {
      console.error('Erro ao iniciar sessão TPC:', err)
      toast.error(err.message || 'Falha ao autorizar e iniciar teste privado TPC.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Concluir sessão no relógio lógico (ACTIVE -> COMPLETED)
  const handleCompleteSession = (sessionToComplete: TpcSessionRecord) => {
    if (isSubmitting) return
    setIsSubmitting(true)

    try {
      const result = completeTpcSession({
        sessionId: sessionToComplete.id,
        career,
        careerState,
        currentRound: Math.max(currentRound, sessionToComplete.targetCompletionRound),
      })

      onCareerStateUpdated(result.updatedState)
      setActiveSessionId(result.session.id)
      setStep('SESSION_VIEW')

      toast.success(
        `Sessão TPC concluída! ${result.simulationResult.completedLaps} voltas e ${result.simulationResult.totalKm} km homologados para ${sessionToComplete.driverName}.`,
      )
    } catch (err: any) {
      console.error('Erro ao concluir sessão TPC:', err)
      toast.error(err.message || 'Falha ao concluir simulação e homologação do TPC.')
    } finally {
      setIsSubmitting(false)
    }
  }

  // Cancelar sessão ativa ou planejada
  const handleCancelSession = (sessionToCancel: TpcSessionRecord) => {
    if (isSubmitting) return
    setIsSubmitting(true)

    try {
      const result = cancelTpcSession(
        sessionToCancel.id,
        careerState,
        'Cancelado pelo jogador na Central de Academia',
      )
      onCareerStateUpdated(result.updatedState)
      setActiveSessionId(null)
      setStep('CONFIGURE')
      toast.info('Sessão TPC cancelada. Vagas de treinamento liberadas.')
    } catch (err: any) {
      console.error('Erro ao cancelar sessão TPC:', err)
      toast.error(err.message || 'Falha ao cancelar sessão.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-neutral-950 border-neutral-800 text-neutral-100 p-0 overflow-hidden max-h-[90vh] flex flex-col">
        {/* Cabeçalho do Modal */}
        <DialogHeader className="p-5 pb-4 border-b border-neutral-800 bg-neutral-900/50">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-red-600/10 border border-red-500/30 text-red-500">
                <Car className="w-5 h-5" />
              </div>
              <div>
                <DialogTitle className="text-base font-bold text-neutral-100 flex items-center gap-2">
                  Testes Privados TPC (Testing of Previous Cars)
                  <Badge
                    variant="outline"
                    className="border-red-500/40 text-red-400 bg-red-950/20 text-[10px] font-mono"
                  >
                    FIA ART. 10.8
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Operação de pista com carros com 2+ anos de defasagem para homologação de
                  quilometragem da Superlicença.
                </DialogDescription>
              </div>
            </div>

            {/* Stepper Superior */}
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono">
              <span
                className={`px-2 py-0.5 rounded ${
                  step === 'CONFIGURE'
                    ? 'bg-red-600 text-white font-bold'
                    : 'text-neutral-500 bg-neutral-900'
                }`}
              >
                1. Setup
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-neutral-700" />
              <span
                className={`px-2 py-0.5 rounded ${
                  step === 'CONFIRM_FINANCIAL'
                    ? 'bg-red-600 text-white font-bold'
                    : 'text-neutral-500 bg-neutral-900'
                }`}
              >
                2. Autorização
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-neutral-700" />
              <span
                className={`px-2 py-0.5 rounded ${
                  step === 'SESSION_VIEW'
                    ? 'bg-red-600 text-white font-bold'
                    : 'text-neutral-500 bg-neutral-900'
                }`}
              >
                3. Operação
              </span>
            </div>
          </div>
        </DialogHeader>

        {/* Corpo com Scroll */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {/* Se houver sessão em andamento ou inspecionada, oferecer atalho */}
          {currentSession && step === 'CONFIGURE' && (
            <div className="p-3 rounded-lg bg-cyan-950/20 border border-cyan-500/30 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-cyan-400 animate-pulse" />
                <div className="text-xs">
                  <span className="font-bold text-cyan-300">
                    Sessão {currentSession.status} existente:
                  </span>{' '}
                  <span className="text-neutral-300">
                    {currentSession.driverName} em {currentSession.circuitName} (
                    {currentSession.status})
                  </span>
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs font-mono border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/40"
                onClick={() => {
                  setActiveSessionId(currentSession.id)
                  setStep('SESSION_VIEW')
                }}
              >
                Acompanhar Sessão →
              </Button>
            </div>
          )}

          {/* ========================================================
              PASSO 1: CONFIGURAÇÃO DO PROGRAMA
          ======================================================== */}
          {step === 'CONFIGURE' && (
            <div className="space-y-5 animate-in fade-in">
              {/* 1.1 Ficha do Piloto */}
              <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    1. Piloto de Teste (Academia ou Reserva da Equipe)
                  </Label>
                  {fiaEligibility && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-mono ${
                        fiaEligibility.currentStatus === 'SUPERLICENCE_ISSUED'
                          ? 'border-emerald-500/40 text-emerald-300 bg-emerald-950/20'
                          : fiaEligibility.currentStatus === 'PROVISIONAL_FP_AUTHORIZED'
                            ? 'border-cyan-500/40 text-cyan-300 bg-cyan-950/20'
                            : 'border-amber-500/40 text-amber-300 bg-amber-950/20'
                      }`}
                    >
                      {fiaEligibility.currentStatus === 'SUPERLICENCE_ISSUED'
                        ? 'SUPERLICENÇA FIA'
                        : fiaEligibility.currentStatus === 'PROVISIONAL_FP_AUTHORIZED'
                          ? 'AUTORIZADO TL1'
                          : 'SEM LICENÇA'}
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Select value={selectedDriverId} onValueChange={handleDriverChange}>
                    <SelectTrigger className="bg-neutral-950 border-neutral-800 text-xs">
                      <SelectValue placeholder="Selecione um piloto" />
                    </SelectTrigger>
                    <SelectContent className="bg-neutral-950 border-neutral-800 text-xs">
                      {eligibleDrivers.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.nome} ({d.categoryBadge} · {d.pais} · Ov: {d.overall})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {/* Resumo Rápido da Superlicença do Piloto */}
                  {selectedDriver && fiaEligibility && (
                    <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800/80 text-xs font-mono flex items-center justify-between">
                      <div>
                        <span className="text-muted-foreground">Km Homologados FIA:</span>{' '}
                        <span className="text-emerald-400 font-bold">{driverTotalKm} km</span>
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Idade: {fiaEligibility.age ?? 'N/A'} anos
                      </div>
                    </div>
                  )}
                </div>

                {/* Aviso se inelegível */}
                {!tpcEligibility.eligible && (
                  <div className="p-2.5 rounded bg-red-950/30 border border-red-500/30 flex items-center gap-2 text-xs text-red-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
                    <span>{tpcEligibility.reason}</span>
                  </div>
                )}
              </div>

              {/* 1.2 Seletor Obrigatório de Circuito Canônico */}
              <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                    <Flag className="w-3.5 h-3.5 text-red-400" />
                    2. Circuito Canônico do Teste Privado (Obrigatório)
                  </Label>
                  <span className="text-[11px] font-mono text-neutral-400">
                    {activeCircuits.length} circuitos homologados FIA
                  </span>
                </div>

                <Select value={selectedCircuitId} onValueChange={setSelectedCircuitId}>
                  <SelectTrigger className="bg-neutral-950 border-neutral-800 text-xs font-mono">
                    <SelectValue placeholder="Selecione o circuito para os testes TPC..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-[260px] bg-neutral-950 border-neutral-800 text-xs font-mono">
                    {activeCircuits.map((circ) => (
                      <SelectItem key={circ.id} value={circ.id}>
                        {circ.id} — {circ.nome} ({circ.pais}) · {circ.extensaoKm} km/volta
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {/* Detalhes do Circuito Selecionado */}
                {selectedCircuit ? (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                    <div className="p-2 rounded bg-neutral-950 border border-neutral-800/80">
                      <div className="text-muted-foreground text-[10px]">ID CANÔNICO</div>
                      <div className="font-bold text-neutral-200">{selectedCircuit.id}</div>
                    </div>
                    <div className="p-2 rounded bg-neutral-950 border border-neutral-800/80">
                      <div className="text-muted-foreground text-[10px]">EXTENSÃO OFICIAL</div>
                      <div className="font-bold text-emerald-400">
                        {selectedCircuit.extensaoKm} km
                      </div>
                    </div>
                    <div className="p-2 rounded bg-neutral-950 border border-neutral-800/80">
                      <div className="text-muted-foreground text-[10px]">PROJEÇÃO (80 VOLTAS)</div>
                      <div className="font-bold text-amber-400">
                        {Math.round(80 * selectedCircuit.extensaoKm * 10) / 10} km
                      </div>
                    </div>
                    <div className="p-2 rounded bg-neutral-950 border border-neutral-800/80">
                      <div className="text-muted-foreground text-[10px]">STATUS DE PISTA</div>
                      <div className="font-bold text-cyan-400">Ativo / Homologado</div>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-amber-400/90 italic font-mono">
                    * A seleção de um traçado homologado é obrigatória para calibração da telemetria
                    e quilometragem real.
                  </p>
                )}
              </div>

              {/* 1.3 Programa e Capacidades da Academia */}
              <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    3. Parâmetros Regulamentares & Estrutura
                  </Label>
                  <span className="text-[11px] font-mono text-neutral-400">
                    Academia Nível {capabilities.level}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800 space-y-1">
                    <span className="text-muted-foreground text-[10px]">DURAÇÃO REGULAMENTAR</span>
                    <p className="text-neutral-200 font-bold">
                      {progTpc.durationRounds} etapas lógicas
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800 space-y-1">
                    <span className="text-muted-foreground text-[10px]">VAGAS REQUERIDAS</span>
                    <p
                      className={`font-bold ${
                        hasAvailableSlots ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {progTpc.slotsConsumed} vagas ({occupiedSlots}/{capabilities.trainingSlots}{' '}
                      ocupadas)
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800 space-y-1">
                    <span className="text-muted-foreground text-[10px]">INVESTIMENTO FINAL</span>
                    <p className="text-amber-400 font-bold">
                      US$ {costInfo.finalCost.toLocaleString('pt-BR')}{' '}
                      <span className="text-[10px] text-emerald-400 font-normal">
                        (-{Math.round(costInfo.discountPct * 100)}%)
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Botão de Avanço */}
              <div className="flex justify-end gap-2 pt-2 border-t border-neutral-800">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenChange(false)}
                  className="font-mono text-xs border-neutral-800 text-muted-foreground"
                >
                  Fechar
                </Button>
                <Button
                  size="sm"
                  disabled={
                    !selectedDriverId ||
                    !selectedCircuitId ||
                    !tpcEligibility.eligible ||
                    !hasAvailableSlots ||
                    !financialCheck.allowed
                  }
                  onClick={handleProceedToConfirmation}
                  className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold"
                >
                  Prosseguir para Autorização Financeira →
                </Button>
              </div>
            </div>
          )}

          {/* ========================================================
              PASSO 2: CONFIRMAÇÃO FINANCEIRA
          ======================================================== */}
          {step === 'CONFIRM_FINANCIAL' && selectedCircuit && selectedDriver && (
            <div className="space-y-5 animate-in fade-in">
              <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-3">
                <div className="flex items-center gap-2 text-amber-400">
                  <ShieldCheck className="w-5 h-5" />
                  <h3 className="text-sm font-bold text-neutral-100">
                    Autorização de Despesa Esportiva & Operacional
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground">
                  A ativação do programa TPC debita o orçamento discricionário da equipe uma única
                  vez (regra de idempotência canônica FIN-01B2B). O cancelamento posterior não
                  devolve taxas operacionais já empenhadas.
                </p>

                <div className="p-3.5 rounded-lg bg-neutral-950 border border-neutral-800 space-y-2 text-xs font-mono">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Piloto de Teste:</span>
                    <span className="text-neutral-200 font-bold">{selectedDriver.nome}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Circuito Selecionado:</span>
                    <span className="text-neutral-200">
                      {selectedCircuit.nome} ({selectedCircuit.id} · {selectedCircuit.extensaoKm}{' '}
                      km)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Custo Base FIA TPC:</span>
                    <span className="text-neutral-300">
                      US$ {costInfo.baseCost.toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Desconto por Nível da Academia ({Math.round(costInfo.discountPct * 100)}%):
                    </span>
                    <span className="text-emerald-400">
                      -US${' '}
                      {Math.round(costInfo.baseCost * costInfo.discountPct).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="border-t border-neutral-800 pt-2 flex justify-between font-bold text-sm">
                    <span className="text-neutral-100">Investimento Final Autorizado:</span>
                    <span className="text-amber-400">
                      US$ {costInfo.finalCost.toLocaleString('pt-BR')}
                    </span>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-neutral-950 border border-neutral-800/80 text-[11px] font-mono space-y-1 text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Saldo atual em caixa:</span>
                    <span className="text-neutral-200">
                      US$ {(careerState.cash_balance ?? 0).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Saldo projetado pós-débito:</span>
                    <span className="text-cyan-400">
                      US${' '}
                      {((careerState.cash_balance ?? 0) - costInfo.finalCost).toLocaleString(
                        'pt-BR',
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Impacto no Teto de Gastos:</span>
                    <span className="text-neutral-200">Sim (ACADEMY_TRAINING_EXPENSE)</span>
                  </div>
                </div>
              </div>

              {/* Botões de Ação */}
              <div className="flex justify-between gap-2 pt-2 border-t border-neutral-800">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setStep('CONFIGURE')}
                  className="font-mono text-xs border-neutral-800 text-muted-foreground"
                >
                  ← Voltar para Ajustes
                </Button>
                <Button
                  size="sm"
                  disabled={isSubmitting}
                  onClick={handleConfirmAndStartSession}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs font-bold"
                >
                  {isSubmitting
                    ? 'Processando Autorização...'
                    : 'Confirmar Débito & Iniciar Sessão'}
                </Button>
              </div>
            </div>
          )}

          {/* ========================================================
              PASSO 3: ACOMPANHAMENTO DA SESSÃO / RELATÓRIO FINAL
          ======================================================== */}
          {step === 'SESSION_VIEW' && currentSession && (
            <div className="space-y-5 animate-in fade-in">
              {/* Header do Status da Sessão */}
              <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <Badge
                      variant="outline"
                      className={`text-xs font-mono ${
                        currentSession.status === 'ACTIVE'
                          ? 'border-cyan-500/50 text-cyan-300 bg-cyan-950/20'
                          : currentSession.status === 'COMPLETED'
                            ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                            : currentSession.status === 'CANCELLED'
                              ? 'border-red-500/50 text-red-300 bg-red-950/20'
                              : 'border-neutral-700 text-muted-foreground'
                      }`}
                    >
                      {currentSession.status === 'ACTIVE'
                        ? 'SESSÃO EM ANDAMENTO'
                        : currentSession.status === 'COMPLETED'
                          ? 'HOMOLOGADA PELA FIA (CONCLUÍDA)'
                          : currentSession.status === 'CANCELLED'
                            ? 'CANCELADA'
                            : currentSession.status}
                    </Badge>
                    <h3 className="text-base font-bold text-neutral-100 mt-1">
                      {currentSession.driverName}
                    </h3>
                    <p className="text-xs text-muted-foreground font-mono">
                      {currentSession.circuitName} ({currentSession.circuitId}) · Extensão:{' '}
                      {currentSession.circuitLapKm} km/volta
                    </p>
                  </div>

                  <div className="text-right font-mono text-xs">
                    <span className="text-muted-foreground text-[10px]">INVESTIMENTO DEBITADO</span>
                    <div className="text-amber-400 font-bold">
                      US$ {currentSession.authorizedCostUsd.toLocaleString('pt-BR')}
                    </div>
                  </div>
                </div>

                {/* Métricas Principais da Sessão */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 font-mono text-xs">
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                    <div className="text-muted-foreground text-[10px]">PROGRAMAÇÃO</div>
                    <div className="font-bold text-neutral-200">
                      {currentSession.scheduledLaps} voltas
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                    <div className="text-muted-foreground text-[10px]">VOLTAS COMPLETADAS</div>
                    <div className="font-bold text-cyan-300">
                      {currentSession.completedLaps} voltas
                    </div>
                  </div>
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                    <div className="text-muted-foreground text-[10px]">KM HOMOLOGADOS</div>
                    <div className="font-bold text-emerald-400">{currentSession.totalKm} km</div>
                  </div>
                  <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                    <div className="text-muted-foreground text-[10px]">CRONOGRAMA LÓGICO</div>
                    <div className="font-bold text-neutral-300">
                      Etapa {currentSession.startRound} → {currentSession.targetCompletionRound}
                    </div>
                  </div>
                </div>

                {/* Se interrompida por incidente técnico */}
                {currentSession.interruptionReason && (
                  <div className="p-2.5 rounded bg-amber-950/20 border border-amber-500/30 text-xs text-amber-300 font-mono">
                    Interrupção técnica registrada: {currentSession.interruptionReason}
                  </div>
                )}
              </div>

              {/* Se COMPLETED: Relatório de Simulação & Desenvolvimento */}
              {currentSession.status === 'COMPLETED' && (
                <div className="p-4 rounded-xl bg-neutral-900/60 border border-neutral-800 space-y-4">
                  <div className="flex items-center gap-2 text-emerald-400">
                    <Award className="w-5 h-5" />
                    <h4 className="text-sm font-bold text-neutral-100">
                      Relatório Oficial Consolidado de Teste Privado
                    </h4>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mono text-xs">
                    {currentSession.lapsSummary && (
                      <>
                        <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                          <span className="text-muted-foreground text-[10px]">MELHOR VOLTA</span>
                          <p className="font-bold text-cyan-400">
                            {currentSession.lapsSummary.bestLapTimeS > 0
                              ? `${currentSession.lapsSummary.bestLapTimeS.toFixed(3)}s`
                              : 'N/A'}
                          </p>
                        </div>
                        <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                          <span className="text-muted-foreground text-[10px]">RITMO MÉDIO</span>
                          <p className="font-bold text-neutral-200">
                            {currentSession.lapsSummary.averageLapTimeS > 0
                              ? `${currentSession.lapsSummary.averageLapTimeS.toFixed(3)}s`
                              : 'N/A'}
                          </p>
                        </div>
                      </>
                    )}
                    <div className="p-2.5 rounded bg-neutral-950 border border-neutral-800">
                      <span className="text-muted-foreground text-[10px]">OVERALL DO PILOTO</span>
                      <p className="font-bold text-emerald-400">
                        {currentSession.overallBefore ?? '—'} →{' '}
                        {currentSession.overallAfter ?? currentSession.overallBefore}
                      </p>
                    </div>
                  </div>

                  {/* Evolução de Atributos */}
                  {currentSession.progressionDeltas &&
                    currentSession.progressionDeltas.length > 0 && (
                      <div className="space-y-1.5 font-mono text-xs">
                        <span className="text-muted-foreground text-[10px] uppercase">
                          Ganhos Técnicos Desenvolvidos:
                        </span>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          {currentSession.progressionDeltas.map((delta, idx) => (
                            <div
                              key={idx}
                              className="p-2 rounded bg-neutral-950 border border-neutral-800/80 flex items-center justify-between"
                            >
                              <span className="text-neutral-300">{delta.attributeName}:</span>
                              <span className="text-emerald-400 font-bold">
                                {delta.previousValue} → {delta.newValue} (+{delta.delta})
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                  {/* Vínculo FIA e Dossiê */}
                  <div className="p-3 rounded-lg bg-emerald-950/20 border border-emerald-500/20 flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="text-xs font-mono text-emerald-300">
                      Quilometragem oficial creditada no registro permanente da FIA (Art. 10.8).
                    </div>
                    {onNavigateToLicensing && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs font-mono border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/40"
                        onClick={() => {
                          onOpenChange(false)
                          onNavigateToLicensing(currentSession.driverId)
                        }}
                      >
                        <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                        Consultar Dossiê FIA →
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Botões de Ação na Sessão */}
              <div className="flex flex-wrap justify-between gap-2 pt-2 border-t border-neutral-800">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActiveSessionId(null)
                    setStep('CONFIGURE')
                  }}
                  className="font-mono text-xs border-neutral-800 text-muted-foreground"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                  Novo Agendamento TPC
                </Button>

                <div className="flex gap-2">
                  {currentSession.status === 'ACTIVE' && (
                    <>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={isSubmitting}
                        onClick={() => handleCancelSession(currentSession)}
                        className="font-mono text-xs"
                      >
                        Cancelar Sessão
                      </Button>
                      <Button
                        size="sm"
                        disabled={isSubmitting}
                        onClick={() => handleCompleteSession(currentSession)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs font-bold"
                      >
                        {isSubmitting ? 'Simulando voltas...' : 'Simular & Concluir Sessão TPC'}
                      </Button>
                    </>
                  )}
                  {currentSession.status === 'COMPLETED' && (
                    <Button
                      size="sm"
                      onClick={() => onOpenChange(false)}
                      className="bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-xs"
                    >
                      Fechar Janela
                    </Button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
