import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Award,
  Building2,
  CheckCircle2,
  Clock,
  Dumbbell,
  GraduationCap,
  Info,
  Layers,
  Lightbulb,
  Radio,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import { feederSeriesService } from '@/services/feederSeriesService'
import { calculateDriverAgeAtDate } from '@/services/rookieQuotaService'
import { findCanonicalDriver, teams } from '@/data/game'
import { driverMarketService } from '@/services/driverMarketService'
import { evaluateDriverSuperlicenceEligibility } from '@/services/superlicenceService'
import {
  initialRookieBatchService,
  hasInitialRookieV0Batch,
  getPersistedInitialRookieV0Drivers,
} from '@/services/initialRookieBatchService'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  getAcademyOverview,
  getRadarTalents,
  getMyAcademyDrivers,
  type AcademyCapabilities,
  type AcademyDriverItem,
  type AcademyOverviewSummary,
} from '@/services/academyService'
import {
  ACADEMY_TRAINING_PROGRAMS,
  planAcademyTraining,
  startAcademyTraining,
  completeAcademyTraining,
  cancelAcademyTraining,
  calculateEffectiveTrainingCost,
  getActiveTrainingSlotsOccupied,
  ACADEMY_TRACK_TRAINING_CONFIG,
  executeTrackTrainingSession,
  type TrackTrainingType,
  type TrackTrainingLevel,
  type TrackTrainingHistoryEntry,
  type AcademyTrainingSession,
  type TrainingProgramId,
} from '@/services/academyTrainingService'
import { assetsResolver, DRIVER_PORTRAIT_PLACEHOLDER } from '@/services/assetsResolver'
import { FiaDriverLicensingDossier } from '@/components/career/FiaDriverLicensingDossier'
import { TpcSessionModal } from '@/components/career/TpcSessionModal'
import { DriverProfileDialog } from '@/components/career/GridLineupControls'
import { AcademyContractModal } from '@/components/career/AcademyContractModal'
import {
  checkAcademyEligibility,
  academyContractService,
  ACADEMY_MAX_AGE_INCLUSIVE,
} from '@/services/academyContractService'
import {
  calculateAcademyContractCost,
  classifyAcademyProspectTier,
} from '@/config/academyContractEconomyConfig'
import { resolveOperatingCostTier } from '@/config/operatingCostsConfig'
import { getTpcSessions, type TpcSessionRecord } from '@/services/tpcService'
import { reconcileAcademyLedger } from '@/services/academyLedgerReconciliationService'
import { toast } from 'sonner'

export function DriverAcademyPage() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [loading, setLoading] = useState(true)

  // Aba ativa da Academia — UX-ACA-01: entrada padrão é "Minha Academia"
  const [activeTab, setActiveTab] = useState<string>('minha-academia')
  // UX-ACA-01: painel expansível "Estrutura e benefícios" (antiga Visão Geral)
  const [showStructurePanel, setShowStructurePanel] = useState(false)

  // Perfil detalhado do piloto selecionado no Radar (ACADEMY-UX-01B)
  const [profileDriverId, setProfileDriverId] = useState<string | null>(null)
  const [contractSigningDriverId, setContractSigningDriverId] = useState<string | null>(null)
  const feederInitInFlightRef = useRef(false)
  const [isFeederLoading, setIsFeederLoading] = useState(false)
  const [feederLoadError, setFeederLoadError] = useState<string | null>(null)

  const teamId = career?.managed_team_id || 'team_0001'
  const currentYear = career?.current_year || 2026

  // RADAR-DEDUPE-01: contratos reais de todas as equipes (driverId -> equipe)
  const [contractsByDriver, setContractsByDriver] = useState<Record<
    string,
    { teamName: string; role?: string }
  > | null>(null)

  // FEEDER-INIT-01 / FEEDER-INIT-01-QA: Lazy initialization dos grids de F3/F2 ao acessar a aba categorias-base
  useEffect(() => {
    if (activeTab !== 'categorias-base') return
    if (!career || !careerState) return

    const feeder = careerState.contracts_ledger?.feederState
    const f3Missing = !feeder || !feeder.tiers?.F3?.gridDriverIds?.length
    const f2Missing = !feeder || !feeder.tiers?.F2?.gridDriverIds?.length

    if (!f3Missing && !f2Missing) return
    if (feederInitInFlightRef.current) return

    feederInitInFlightRef.current = true
    setIsFeederLoading(true)
    setFeederLoadError(null)

    ;(async () => {
      try {
        const res = await feederSeriesService.ensureFeederSeasonInitialized({
          career,
          careerState,
          seasonYear: currentYear,
        })
        if (res?.updatedCareerState) {
          setCareerState(res.updatedCareerState)
        } else {
          // Fallback para recarregar do careerService
          const refreshed = await careerService.getCareerState(career.id)
          if (refreshed) setCareerState(refreshed)
        }
      } catch (err: unknown) {
        console.warn('[DriverAcademyPage] Falha ao inicializar categorias de base:', err)
        const errMsg =
          err instanceof Error
            ? err.message
            : 'Falha operacional ao inicializar temporadas de F3/F2'
        setFeederLoadError(errMsg)
      } finally {
        setIsFeederLoading(false)
        feederInitInFlightRef.current = false
      }
    })()
  }, [activeTab, career, careerState, currentYear])

  // Modal Operacional TPC (FIA Art. 10.8)
  const [tpcModalOpen, setTpcModalOpen] = useState(false)
  const [tpcModalSessionId, setTpcModalSessionId] = useState<string | undefined>(undefined)

  // Estado de Treinamentos
  const [selectedDriverId, setSelectedDriverId] = useState<string>('')
  const [selectedProgramId, setSelectedProgramId] = useState<TrainingProgramId>('SIMULATOR')
  const [processingTraining, setProcessingTraining] = useState(false)
  const [showConfirmModal, setShowConfirmModal] = useState(false)
  const [pendingActionSessionId, setPendingActionSessionId] = useState<string | null>(null)

  // Estado dos Treinos Técnicos de Pista (ACADEMY-TRACK-TRAINING-01)
  const [trackTrainingDriverId, setTrackTrainingDriverId] = useState<string>('')
  const [trackTrainingType, setTrackTrainingType] = useState<TrackTrainingType>('CONSISTENCY')
  const [trackTrainingLevel, setTrackTrainingLevel] = useState<TrackTrainingLevel>('BASIC')
  const [processingTrackTraining, setProcessingTrackTraining] = useState(false)

  // Filtros do Radar
  const [searchQuery, setSearchQuery] = useState('')
  const [nationalityFilter, setNationalityFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'FREE_AGENT' | 'CONTRACTED'>('ALL')
  const [feederFilter, setFeederFilter] = useState<'ALL' | 'F3' | 'F2' | 'GRADUATED'>('ALL')
  const [ageRangeFilter, setAgeRangeFilter] = useState('ALL')

  // ROOKIE-V0-01: Estado do lote inicial de 6 jovens pilotos
  const [confirmV0ModalOpen, setConfirmV0ModalOpen] = useState(false)
  const [generatingV0, setGeneratingV0] = useState(false)
  const [showV0SuccessDialog, setShowV0SuccessDialog] = useState(false)
  const [showV0AlreadyCompletedDialog, setShowV0AlreadyCompletedDialog] = useState(false)

  // ACADEMY-CONTRACT-02: Estados de Ações em "Minha Academia"
  const [renewTargetDriver, setRenewTargetDriver] = useState<AcademyDriverItem | null>(null)
  const [renewDuration, setRenewDuration] = useState<number>(1)
  const [processingRenew, setProcessingRenew] = useState(false)

  const [releaseTargetDriver, setReleaseTargetDriver] = useState<AcademyDriverItem | null>(null)
  const [processingRelease, setProcessingRelease] = useState(false)

  const [promoteReserveTargetDriver, setPromoteReserveTargetDriver] =
    useState<AcademyDriverItem | null>(null)
  const [processingPromoteReserve, setProcessingPromoteReserve] = useState(false)

  const [promoteSeatTargetDriver, setPromoteSeatTargetDriver] = useState<AcademyDriverItem | null>(
    null,
  )
  const [promoteTargetSeat, setPromoteTargetSeat] = useState<'driver1' | 'driver2'>('driver1')
  const [processingPromoteSeat, setProcessingPromoteSeat] = useState(false)

  const [timelineTargetDriver, setTimelineTargetDriver] = useState<AcademyDriverItem | null>(null)

  // ACADEMY-LEDGER-SYNC-01: reconciliação lazy do ledger da Academia
  const reconcileInFlightRef = useRef(false)

  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const activeCareer = await careerService.getActiveCareer()
      if (!activeCareer) {
        setLoading(false)
        return
      }
      setCareer(activeCareer)

      // ACADEMY-LEDGER-SYNC-01: antes de ler o ledger, sincronizar com academy_contracts
      // (idempotente no servidor; em caso de falha segue com o estado atual).
      let state = await careerService.getCareerState(activeCareer.id)
      if (!reconcileInFlightRef.current) {
        reconcileInFlightRef.current = true
        try {
          const reconciliation = await reconcileAcademyLedger(activeCareer, state)
          if (reconciliation.updatedCareerState) {
            state = reconciliation.updatedCareerState
          }
        } catch (reconcileErr) {
          console.warn('[DriverAcademyPage] Reconciliação da Academy falhou:', reconcileErr)
        } finally {
          reconcileInFlightRef.current = false
        }
      }

      setCareerState(state)

      // RADAR-DEDUPE-01: carrega os contratos de TODAS as equipes da carreira
      // para o Radar parar de rotular como "Livre no mercado" quem tem equipe.
      // Falha aqui não pode derrubar a Academia: o Radar só perde o rótulo real.
      try {
        const contracts = await driverMarketService.listContracts(activeCareer.id)
        const year = activeCareer.current_year || 2026
        const map: Record<string, { teamName: string; role?: string }> = {}
        for (const c of contracts) {
          if (c.contract_status !== 'ACTIVE') continue
          if (c.start_season > year || c.end_season < year) continue
          const driverId = findCanonicalDriver(c.driver_id)?.id || c.driver_id
          if (map[driverId]) continue
          const teamObj = teams.find((t) => t.id === c.team_id)
          map[driverId] = { teamName: teamObj?.nome || c.team_id, role: c.role }
        }
        setContractsByDriver(map)
      } catch (contractErr) {
        console.warn('[DriverAcademyPage] Contratos reais indisponíveis para o Radar:', contractErr)
        setContractsByDriver(null)
      }
    } catch (err) {
      console.warn('Erro ao carregar dados da Academia:', err)
      toast.error('Erro ao sincronizar dados da Academia de Pilotos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const overview: AcademyOverviewSummary = useMemo(() => {
    return getAcademyOverview(teamId, career, careerState)
  }, [teamId, career, careerState])

  const myDrivers: AcademyDriverItem[] = useMemo(() => {
    return getMyAcademyDrivers(teamId, careerState, currentYear)
  }, [teamId, careerState, currentYear])

  // Selecionar primeiro piloto automaticamente se disponível
  useEffect(() => {
    if (myDrivers.length > 0 && !selectedDriverId) {
      setSelectedDriverId(myDrivers[0].id)
    }
    if (myDrivers.length > 0 && !trackTrainingDriverId) {
      setTrackTrainingDriverId(myDrivers[0].id)
    }
  }, [myDrivers, selectedDriverId, trackTrainingDriverId])

  // Histórico de Treinos Técnicos de Pista
  const trackTrainingHistory: TrackTrainingHistoryEntry[] = useMemo(() => {
    return (careerState?.contracts_ledger?.academyTrackTrainings ||
      []) as TrackTrainingHistoryEntry[]
  }, [careerState])

  // Treinamentos persistidos
  const trainingSessions: AcademyTrainingSession[] = useMemo(() => {
    return careerState?.contracts_ledger?.academyTrainings || []
  }, [careerState])

  const activeTrainingsCount = useMemo(() => {
    return getActiveTrainingSlotsOccupied(teamId, careerState)
  }, [teamId, careerState])

  const radarDrivers: AcademyDriverItem[] = useMemo(() => {
    let ageMin: number | undefined = undefined
    let ageMax: number | undefined = undefined
    if (ageRangeFilter === 'UNDER_18') {
      ageMax = 17
    } else if (ageRangeFilter === '18_TO_22') {
      ageMin = 18
      ageMax = 22
    }

    return getRadarTalents(
      career,
      careerState,
      currentYear,
      {
        searchQuery: searchQuery || undefined,
        nationality: nationalityFilter !== 'ALL' ? nationalityFilter : undefined,
        statusFilter,
        feederFilter,
        ageMin,
        ageMax,
      },
      contractsByDriver,
    )
  }, [
    career,
    careerState,
    currentYear,
    searchQuery,
    nationalityFilter,
    statusFilter,
    feederFilter,
    ageRangeFilter,
    contractsByDriver,
  ])

  // Nacionalidades disponíveis para filtro
  const availableNationalities = useMemo(() => {
    const raw = getRadarTalents(career, careerState, currentYear)
    const set = new Set<string>()
    for (const r of raw) {
      if (r.nationality) set.add(r.nationality)
    }
    return Array.from(set).sort()
  }, [career, careerState, currentYear])

  // ROOKIE-V0-01: Status do lote inicial V0
  const isV0Completed = useMemo(() => {
    if (!career?.id) return false
    return hasInitialRookieV0Batch(careerState, career.id)
  }, [career?.id, careerState])

  const v0Drivers = useMemo(() => {
    if (!career?.id) return []
    return getPersistedInitialRookieV0Drivers(careerState, career.id)
  }, [career?.id, careerState])

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] space-y-3">
        <div className="w-10 h-10 border-4 border-red-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-mono text-muted-foreground">
          Carregando Centro da Academia de Pilotos...
        </p>
      </div>
    )
  }

  const handleExecuteV0Generation = async () => {
    if (!career?.id || generatingV0) return
    try {
      setGeneratingV0(true)
      const res = await initialRookieBatchService.executeAndPersistV0Batch(career.id)
      setCareerState(res.state)
      setConfirmV0ModalOpen(false)
      if (res.alreadyCompleted) {
        setShowV0AlreadyCompletedDialog(true)
        toast.info('Turma inicial já incorporada a esta carreira.')
      } else {
        setShowV0SuccessDialog(true)
        toast.success(`Turma inicial incorporada com sucesso: 6 jovens pilotos no Radar e Mercado!`)
      }
    } catch (err: unknown) {
      console.error('[RookieV0] Erro ao incorporar turma inicial:', err)
      toast.error(err instanceof Error ? err.message : 'Falha ao incorporar a turma inicial.')
    } finally {
      setGeneratingV0(false)
    }
  }

  const { capabilities } = overview

  return (
    <div className="space-y-6 animate-in fade-in pb-12">
      {/* Header & Breadcrumb */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <Link
              to="/equipe"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Voltar para Minha Equipe
            </Link>
            <span className="text-muted-foreground/40 text-xs">/</span>
            <Link
              to="/equipe/instalacoes"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground transition-colors"
            >
              <Building2 className="w-3.5 h-3.5" /> Instalações da Equipe
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-red-600/10 border border-red-500/30 flex items-center justify-center text-red-500">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight">
                Academia da Equipe
              </h1>
              <p className="text-xs md:text-sm text-muted-foreground">
                Programa de Desenvolvimento e Formação de Jovens Talentos · {overview.teamName}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge
            variant="outline"
            className="border-red-500/30 bg-red-950/20 text-red-300 font-mono px-3 py-1"
          >
            Nível {capabilities.level}/5 da Instalação
          </Badge>
          <Button
            size="sm"
            variant="outline"
            className="border-neutral-800 hover:border-neutral-700 text-xs font-mono"
            asChild
          >
            <Link to="/equipe/instalacoes">
              <TrendingUp className="w-3.5 h-3.5 mr-1 text-emerald-400" />
              Melhorar Instalação
            </Link>
          </Button>
        </div>
      </div>

      {/* Navegação por Abas */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
        <TabsList className="bg-neutral-900 border border-neutral-800 p-1 flex-wrap">
          <TabsTrigger value="minha-academia" className="text-xs font-mono gap-1.5">
            <Users className="w-3.5 h-3.5" />
            Minha Academia ({myDrivers.length}/{overview.totalCapacity})
          </TabsTrigger>
          <TabsTrigger value="radar" className="text-xs font-mono gap-1.5">
            <Radio className="w-3.5 h-3.5" />
            Radar de Talentos ({radarDrivers.length})
          </TabsTrigger>
          <TabsTrigger value="treinamentos" className="text-xs font-mono gap-1.5">
            <Dumbbell className="w-3.5 h-3.5" />
            Formação & Treinos
          </TabsTrigger>
          <TabsTrigger value="categorias-base" className="text-xs font-mono gap-1.5">
            <Award className="w-3.5 h-3.5 text-amber-400" />
            Categorias de Base (F3 / F2)
          </TabsTrigger>
          <TabsTrigger value="licenciamento" className="text-xs font-mono gap-1.5">
            <UserCheck className="w-3.5 h-3.5" />
            Licenciamento FIA
          </TabsTrigger>
        </TabsList>

        {/* ========================================================
            UX-ACA-01: PAINEL EXPANSÍVEL "ESTRUTURA E BENEFÍCIOS"
            (conteúdo da antiga aba Visão Geral, agora dentro de Minha Academia)
        ======================================================== */}
        {activeTab === 'minha-academia' && showStructurePanel && (
          <div className="space-y-6 animate-in fade-in">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Nível & Instalação */}
              <Card className="bg-neutral-950 border-neutral-800">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-mono uppercase text-muted-foreground">
                    Estrutura Física
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold flex items-center justify-between">
                    <span>Nível {capabilities.level}</span>
                    <Badge
                      variant="outline"
                      className="text-xs font-mono text-emerald-400 border-emerald-500/30"
                    >
                      Operacional
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Progress value={(capabilities.level / 5) * 100} className="h-1.5" />
                  <p className="text-xs text-muted-foreground">
                    Efeito derivado da instalação STR-009 da equipe.
                  </p>
                </CardContent>
              </Card>

              {/* Card 2: Vagas & Capacidade de Formação */}
              <Card className="bg-neutral-950 border-neutral-800">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-mono uppercase text-muted-foreground">
                    Capacidade de Vínculos
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold flex items-center justify-between">
                    <span>
                      {overview.occupiedSlots} / {overview.totalCapacity}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-xs font-mono text-cyan-400 border-cyan-500/30"
                    >
                      {overview.availableSlots} disponíveis
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Progress
                    value={(overview.occupiedSlots / overview.totalCapacity) * 100}
                    className="h-1.5"
                  />
                  <p className="text-xs text-muted-foreground">
                    {capabilities.trainingSlots} vaga(s) simultânea(s) de treino ativo.
                  </p>
                </CardContent>
              </Card>

              {/* Card 3: Eficiência e Scouting */}
              <Card className="bg-neutral-950 border-neutral-800">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-mono uppercase text-muted-foreground">
                    Índice de Scouting
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold flex items-center justify-between">
                    <span>{Math.round(capabilities.scoutingAccuracy * 100)}%</span>
                    <Badge
                      variant="outline"
                      className="text-xs font-mono text-amber-400 border-amber-500/30"
                    >
                      +{Math.round((capabilities.trainingEfficiency - 1.0) * 100)}% Efic.
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <Progress value={capabilities.scoutingAccuracy * 100} className="h-1.5" />
                  <p className="text-xs text-muted-foreground">
                    Precisão analítica no Radar de Jovens Talentos.
                  </p>
                </CardContent>
              </Card>

              {/* Card 4: Economia de Formação */}
              <Card className="bg-neutral-950 border-neutral-800">
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs font-mono uppercase text-muted-foreground">
                    Modificador de Custos
                  </CardDescription>
                  <CardTitle className="text-2xl font-bold flex items-center justify-between">
                    <span>
                      {capabilities.trainingCostModifier < 1.0
                        ? `-${Math.round((1 - capabilities.trainingCostModifier) * 100)}%`
                        : '0%'}
                    </span>
                    <Badge
                      variant="outline"
                      className="text-xs font-mono text-purple-400 border-purple-500/30"
                    >
                      Economia
                    </Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Redução automática nas taxas de programas e cursos da academia.
                  </p>
                </CardContent>
              </Card>
            </div>

            {/* Painel Central: Benefícios Ativos & Atalho para Obras */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <Card className="lg:col-span-2 bg-neutral-950 border-neutral-800">
                <CardHeader>
                  <div className="flex items-center gap-2 text-red-500">
                    <Sparkles className="w-5 h-5" />
                    <CardTitle className="text-lg">
                      Benefícios Ativos no Nível {capabilities.level}
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs">
                    Resumo das capacidades técnicas homologadas no simulador de acordo com a
                    instalação.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {capabilities.benefitsDescription.map((b, idx) => (
                      <div
                        key={idx}
                        className="p-3 rounded-lg border border-neutral-800/80 bg-neutral-900/40 flex items-start gap-2.5"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                        <span className="text-xs text-neutral-200">{b}</span>
                      </div>
                    ))}
                  </div>

                  <div className="mt-4 p-3 rounded-lg bg-red-950/20 border border-red-500/20 flex items-start gap-3">
                    <Info className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
                    <div className="text-xs text-neutral-300 space-y-1">
                      <p className="font-semibold text-red-300">
                        Regra de Proteção do Potencial e Atributos:
                      </p>
                      <p className="text-neutral-400">
                        O potencial máximo (ceiling) e a taxa oculta de evolução dos pilotos
                        permanecem estritamente protegidos. Nenhum nível de instalação revela
                        valores internos nem garante superlicença ou aprovação automática na FIA.
                      </p>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Coluna Lateral: Status das Instalações & Acesso a Upgrades */}
              <Card className="bg-neutral-950 border-neutral-800 flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-center gap-2 text-cyan-400">
                    <Building2 className="w-5 h-5" />
                    <CardTitle className="text-lg">Modernização da Sede</CardTitle>
                  </div>
                  <CardDescription className="text-xs">
                    Melhorias de nível aumentam slots e eficiência de desenvolvimento.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="p-3 rounded-lg bg-neutral-900/60 border border-neutral-800 text-xs space-y-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Instalação:</span>
                      <span className="font-semibold text-neutral-200">Academia de Pilotos</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Manutenção anual:</span>
                      <span className="font-mono text-neutral-200">
                        ${(capabilities.maintenanceAnnual / 1e6).toFixed(1)}M/ano
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Status Atual:</span>
                      <span className="text-emerald-400 font-semibold">Operacional</span>
                    </div>
                  </div>

                  <Button
                    className="w-full bg-red-600 hover:bg-red-700 text-white font-semibold text-xs font-mono"
                    asChild
                  >
                    <Link to="/equipe/instalacoes">Gerenciar Obra na Central de Instalações →</Link>
                  </Button>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ========================================================
            ABA 2: RADAR DE TALENTOS
        ======================================================== */}
        <TabsContent value="radar" className="space-y-6 animate-in fade-in">
          {/* ROOKIE-V0-01 (UX-ACA-01A): ação da Turma Inicial movida do cabeçalho global
              para dentro do Radar de Talentos. Geração única por carreira; não constitui
              contratação automática — apenas incorpora a safra V0 ao universo da carreira. */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-800 bg-neutral-950">
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-300" />
                Turma Inicial de Jovens Pilotos
              </h2>
              <p className="text-xs text-muted-foreground">
                Incorpora a safra inicial V0 ao universo da carreira (Radar e Mercado de Pilotos).
                Ação única por carreira; não constitui contratação automática pela equipe.
              </p>
            </div>
            {isV0Completed ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setShowV0AlreadyCompletedDialog(true)}
                className="border-purple-500/40 bg-purple-950/20 hover:bg-purple-950/40 text-purple-300 font-mono text-xs shrink-0"
              >
                <Users className="w-3.5 h-3.5 mr-1 text-purple-400" />
                Turma inicial já incorporada ({v0Drivers.length})
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => setConfirmV0ModalOpen(true)}
                disabled={generatingV0}
                className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs shadow-md shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 mr-1 text-amber-300" />
                Gerar turma inicial — 6 pilotos
              </Button>
            )}
          </div>

          {/* Barra de Filtros */}
          <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950 space-y-3">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  placeholder="Buscar jovem piloto por nome ou país..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 bg-neutral-900 border-neutral-800 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <Select value={ageRangeFilter} onValueChange={setAgeRangeFilter}>
                  <SelectTrigger className="w-[140px] bg-neutral-900 border-neutral-800 text-xs">
                    <SelectValue placeholder="Faixa etária" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todas idades</SelectItem>
                    <SelectItem value="UNDER_18">&lt; 18 anos</SelectItem>
                    <SelectItem value="18_TO_22">18 a 22 anos</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v as typeof statusFilter)}
                >
                  <SelectTrigger className="w-[140px] bg-neutral-900 border-neutral-800 text-xs">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todos os status</SelectItem>
                    <SelectItem value="FREE_AGENT">Livre no mercado</SelectItem>
                    <SelectItem value="CONTRACTED">Contratado</SelectItem>
                  </SelectContent>
                </Select>

                <Select
                  value={feederFilter}
                  onValueChange={(v) => setFeederFilter(v as typeof feederFilter)}
                >
                  <SelectTrigger className="w-[140px] bg-neutral-900 border-neutral-800 text-xs">
                    <SelectValue placeholder="Categoria" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Todas categorias</SelectItem>
                    <SelectItem value="F3">Fórmula 3 (F3)</SelectItem>
                    <SelectItem value="F2">Fórmula 2 (F2)</SelectItem>
                    <SelectItem value="GRADUATED">Graduados F2</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={nationalityFilter} onValueChange={setNationalityFilter}>
                  <SelectTrigger className="w-[150px] bg-neutral-900 border-neutral-800 text-xs">
                    <SelectValue placeholder="Nacionalidade" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[220px]">
                    <SelectItem value="ALL">Todos os países</SelectItem>
                    {availableNationalities.map((nat) => (
                      <SelectItem key={nat} value={nat}>
                        {nat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
              <span>{radarDrivers.length} pilotos elegíveis localizados pelo Radar</span>
              <span>Precisão analítica: {Math.round(capabilities.scoutingAccuracy * 100)}%</span>
            </div>
          </div>

          {/* Grid de Pilotos do Radar */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {radarDrivers.map((driver) => (
              <Card
                key={driver.id}
                className="bg-neutral-950 border-neutral-800 hover:border-neutral-700 transition-all flex flex-col justify-between overflow-hidden"
              >
                <CardHeader className="p-4 pb-2">
                  <div className="flex items-start gap-3">
                    <div
                      role="button"
                      tabIndex={0}
                      aria-label={`Ver perfil detalhado de ${driver.name}`}
                      onClick={() => setProfileDriverId(driver.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setProfileDriverId(driver.id)
                        }
                      }}
                      className="relative w-14 h-14 rounded-lg overflow-hidden bg-neutral-900 border border-neutral-800 shrink-0 cursor-pointer transition-all hover:ring-2 hover:ring-red-500/70 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-red-500"
                    >
                      <img
                        src={driver.portraitUrl}
                        alt={driver.name}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                        }}
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <CardTitle className="text-sm font-bold truncate">{driver.name}</CardTitle>
                        <Badge
                          variant="outline"
                          className="font-mono text-xs font-bold border-red-500/30 text-red-400 shrink-0"
                        >
                          {driver.overall}
                        </Badge>
                      </div>
                      <CardDescription className="text-xs truncate">
                        {driver.nationality} ·{' '}
                        {driver.age !== null ? `${driver.age} anos` : 'Idade N/D'}
                      </CardDescription>
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant="outline"
                          className={`text-[10px] px-1.5 py-0 ${
                            driver.contractRole === 'FREE_AGENT'
                              ? 'border-emerald-500/40 text-emerald-400'
                              : 'border-amber-500/40 text-amber-400'
                          }`}
                        >
                          {driver.contractStatus}
                        </Badge>
                        {driver.isProcedural && (
                          <Badge
                            variant="outline"
                            className="text-[10px] px-1.5 py-0 border-purple-500/40 text-purple-400"
                          >
                            Safra Procedural
                          </Badge>
                        )}
                        {driver.feederTier && driver.feederTier !== 'NONE' && (
                          <Badge
                            variant="outline"
                            className={`text-[10px] px-1.5 py-0 font-mono ${
                              driver.feederTier === 'F2'
                                ? 'border-blue-500/50 bg-blue-950/30 text-blue-300'
                                : driver.feederTier === 'F3'
                                  ? 'border-amber-500/50 bg-amber-950/30 text-amber-300'
                                  : 'border-emerald-500/50 bg-emerald-950/30 text-emerald-300'
                            }`}
                          >
                            {driver.feederTier === 'GRADUATED'
                              ? 'Graduado'
                              : `${driver.feederTier}${driver.feederPosition ? ` · P${driver.feederPosition}` : ''}`}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="p-4 pt-2 space-y-3">
                  <div className="text-xs space-y-1 font-mono text-neutral-400 bg-neutral-900/50 p-2.5 rounded-lg border border-neutral-800/60">
                    {(() => {
                      const evalFia = evaluateDriverSuperlicenceEligibility({
                        driverId: driver.id,
                        career,
                        careerState,
                      })

                      // Estados regulamentares canônicos exigidos (ACADEMY-UX-01A):
                      // - Superlicença completa emitida → "SUPERLICENÇA EMITIDA"
                      // - Autorização TL1 válida → "AUTORIZADO TL1"
                      // - 16 anos (ou menos de 17) → "IDADE INSUFICIENTE"
                      // - 17+ anos e 300+ km, sem autorização emitida → "APTO A SOLICITAR"
                      // - 17+ anos e menos de 300 km (< 300 km) → "EM FORMAÇÃO"
                      let fpBadgeText = 'EM FORMAÇÃO'
                      let fpBadgeClass = 'text-amber-400'

                      if (evalFia.currentStatus === 'SUPERLICENCE_ISSUED') {
                        fpBadgeText = 'SUPERLICENÇA EMITIDA'
                        fpBadgeClass = 'text-emerald-400'
                      } else if (evalFia.currentStatus === 'PROVISIONAL_FP_AUTHORIZED') {
                        fpBadgeText = 'AUTORIZADO TL1'
                        fpBadgeClass = 'text-emerald-400'
                      } else if (evalFia.age !== null && evalFia.age < 17) {
                        fpBadgeText = 'IDADE INSUFICIENTE'
                        fpBadgeClass = 'text-neutral-500'
                      } else if (evalFia.canObtainFpAuthorization) {
                        fpBadgeText = 'APTO A SOLICITAR'
                        fpBadgeClass = 'text-cyan-400'
                      } else {
                        // >= 17 anos mas ainda sem km suficiente (ex: 17 anos e 299 km)
                        fpBadgeText = 'EM FORMAÇÃO'
                        fpBadgeClass = 'text-amber-400'
                      }

                      const isSuperlicence = evalFia.currentStatus === 'SUPERLICENCE_ISSUED'

                      return (
                        <>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Elegibilidade FP1:</span>
                            <span className={`font-semibold ${fpBadgeClass}`}>{fpBadgeText}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Superlicença:</span>
                            <span
                              className={
                                isSuperlicence ? 'text-emerald-400 font-semibold' : 'text-amber-400'
                              }
                            >
                              {isSuperlicence ? 'Aprovada' : 'Em Formação'}
                            </span>
                          </div>
                        </>
                      )
                    })()}
                  </div>

                  <div className="pt-1 space-y-1.5">
                    {(() => {
                      const acadElig = checkAcademyEligibility({
                        driverId: driver.id,
                        teamId,
                        career,
                        careerState,
                      })

                      return (
                        <>
                          {acadElig.eligible ? (
                            <Button
                              size="sm"
                              className="w-full text-xs font-mono bg-red-600 hover:bg-red-700 text-white font-bold"
                              onClick={() => {
                                setContractSigningDriverId(driver.id)
                              }}
                            >
                              Contratar para Academia
                            </Button>
                          ) : (
                            <div className="p-1.5 rounded bg-neutral-900/60 border border-neutral-800 text-[11px] font-mono text-center text-muted-foreground">
                              <span className="text-amber-400/90 font-bold block">
                                Inelegível para Academia:
                              </span>
                              <span>{acadElig.rejectionReason}</span>
                            </div>
                          )}
                        </>
                      )
                    })()}

                    <Button
                      size="sm"
                      variant="outline"
                      className="w-full text-xs font-mono border-neutral-800 hover:border-neutral-700"
                      onClick={() => {
                        setProfileDriverId(driver.id)
                      }}
                    >
                      Analisar Perfil Completo
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {radarDrivers.length === 0 && (
            <div className="text-center py-12 border border-neutral-800 rounded-xl bg-neutral-950 text-muted-foreground text-sm">
              Nenhum piloto jovem atende aos filtros selecionados no Radar.
            </div>
          )}
        </TabsContent>

        {/* ========================================================
            ABA: CATEGORIAS DE BASE (F3 / F2) — CATEGORIAS-BASE-01 & FEEDER-PROGRESSIVE-01
        ======================================================== */}
        <TabsContent value="categorias-base" className="space-y-6 animate-in fade-in">
          {(() => {
            const feederState = careerState?.contracts_ledger?.feederState
            const champions = feederState?.champions || {}
            const graduatedIds = feederState?.graduatedDriverIds || []

            // Dados F3
            const f3Tier = feederState?.tiers?.F3
            const f3Standings = f3Tier?.standings || []
            const f3CurrentRound = f3Tier?.currentRound || 0
            const f3TotalRounds = f3Tier?.totalRounds || 10
            const f3GridIds = f3Tier?.gridDriverIds || []
            const f3IsCompleted = f3Tier?.isCompleted || false
            const f3RoundResults = f3Tier?.roundResults || []

            // Dados F2
            const f2Tier = feederState?.tiers?.F2
            const f2Standings = f2Tier?.standings || []
            const f2CurrentRound = f2Tier?.currentRound || 0
            const f2TotalRounds = f2Tier?.totalRounds || 12
            const f2GridIds = f2Tier?.gridDriverIds || []
            const f2IsCompleted = f2Tier?.isCompleted || false
            const f2RoundResults = f2Tier?.roundResults || []

            // Standings efetivos a exibir: se tiver standings acumulados exibe; se estiver em R0, exibe o grid inicial montado
            const renderF3Standings =
              f3Standings.length > 0
                ? f3Standings
                : f3GridIds.map((id, idx) => {
                    const drv = findCanonicalDriver(id)
                    return {
                      position: idx + 1,
                      driverId: id,
                      driverName: drv?.nome || id,
                      points: 0,
                      wins: 0,
                      podiums: 0,
                      racesCount: 0,
                      seasonYear: currentYear,
                      tier: 'F3' as const,
                      previousOvr: drv?.overall || 60,
                      currentOvr: drv?.overall || 60,
                    }
                  })

            const renderF2Standings =
              f2Standings.length > 0
                ? f2Standings
                : f2GridIds.map((id, idx) => {
                    const drv = findCanonicalDriver(id)
                    return {
                      position: idx + 1,
                      driverId: id,
                      driverName: drv?.nome || id,
                      points: 0,
                      wins: 0,
                      podiums: 0,
                      racesCount: 0,
                      seasonYear: currentYear,
                      tier: 'F2' as const,
                      previousOvr: drv?.overall || 65,
                      currentOvr: drv?.overall || 65,
                    }
                  })

            return (
              <div className="space-y-6">
                {/* Cabeçalho do Feeder Series */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-800 bg-neutral-950">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Award className="w-5 h-5 text-amber-400" />
                      <h2 className="text-base font-bold text-neutral-100">
                        Categorias de Base do Automobilismo Mundial
                      </h2>
                      <Badge
                        variant="outline"
                        className="border-amber-500/40 text-amber-300 font-mono text-xs"
                      >
                        Fórmula 3 & Fórmula 2
                      </Badge>
                      <Badge
                        variant="outline"
                        className="border-emerald-500/40 text-emerald-400 font-mono text-[11px]"
                      >
                        Campeonatos Vivos
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Grids persistidos desde o início da carreira. Simulação progressiva etapa a
                      etapa, standings acumulados em tempo real e promoções oficiais ao fim da
                      temporada.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className="text-xs font-mono border-neutral-800 text-neutral-300"
                    >
                      Temporada: {currentYear}
                    </Badge>
                  </div>
                </div>

                {/* Duas Colunas: F3 e F2 */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Bloco 1: Fórmula 3 */}
                  <Card className="bg-neutral-950 border-neutral-800 space-y-3">
                    <CardHeader className="p-4 pb-2 border-b border-neutral-800/80">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base font-bold text-amber-400 flex items-center gap-2">
                              Fórmula 3 Internacional
                            </CardTitle>
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-amber-500/40 text-amber-300"
                            >
                              {f3IsCompleted
                                ? 'Encerrada'
                                : `Rodada ${f3CurrentRound}/${f3TotalRounds}`}
                            </Badge>
                          </div>
                          <CardDescription className="text-xs text-neutral-400 mt-0.5">
                            Porta de entrada · Grid: {f3GridIds.length || 20} pilotos · 10 Etapas
                          </CardDescription>
                        </div>
                        {champions[currentYear]?.F3 && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/50 bg-amber-950/30 text-amber-300 text-xs font-mono"
                          >
                            Campeão: {champions[currentYear].F3?.driverName}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 space-y-3">
                      {feederLoadError && renderF3Standings.length === 0 ? (
                        <div className="text-center py-8 text-xs text-red-400 border border-dashed border-red-900/50 bg-red-950/20 rounded-lg p-3">
                          Falha ao carregar grid da Fórmula 3: {feederLoadError}
                        </div>
                      ) : renderF3Standings.length === 0 ? (
                        <div className="text-center py-8 text-xs text-muted-foreground border border-dashed border-neutral-800 rounded-lg flex items-center justify-center gap-2">
                          {isFeederLoading && (
                            <div className="w-3.5 h-3.5 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
                          )}
                          <span>Carregando grid da Fórmula 3...</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-[440px] overflow-y-auto pr-1">
                          {renderF3Standings.map((st) => {
                            const isMyAcademy = myDrivers.some((md) => md.id === st.driverId)
                            // Últimos resultados da temporada para este piloto
                            const recentFinishes = f3RoundResults
                              .map((rr) => {
                                const entry = rr.results.find((e) => e.driverId === st.driverId)
                                return entry ? `P${entry.position}` : null
                              })
                              .filter(Boolean)
                              .slice(-3)

                            return (
                              <div
                                key={st.driverId}
                                className={cn(
                                  'flex items-center justify-between p-2 rounded-lg border text-xs font-mono transition-colors',
                                  isMyAcademy
                                    ? 'bg-amber-950/20 border-amber-500/40'
                                    : 'bg-neutral-900/60 border-neutral-800/80 hover:border-neutral-700',
                                )}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-5 text-center font-bold text-neutral-400">
                                    {st.position}º
                                  </span>
                                  <div className="truncate">
                                    <span
                                      className="font-bold text-neutral-200 cursor-pointer hover:underline"
                                      onClick={() => setProfileDriverId(st.driverId)}
                                    >
                                      {st.driverName}
                                    </span>
                                    {isMyAcademy && (
                                      <Badge
                                        variant="outline"
                                        className="ml-2 text-[9px] border-emerald-500/40 text-emerald-400 py-0"
                                      >
                                        Academia
                                      </Badge>
                                    )}
                                    {recentFinishes.length > 0 && (
                                      <span className="ml-2 text-[10px] text-muted-foreground hidden sm:inline">
                                        ({recentFinishes.join(', ')})
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="text-neutral-400 text-[11px]">
                                    {st.wins}V · {st.podiums}P
                                  </span>
                                  <span className="text-neutral-300 font-bold">
                                    {st.points} pts
                                  </span>
                                  <span className="text-neutral-400 text-[11px]">
                                    OVR {st.currentOvr}
                                  </span>
                                  {st.promotedTo && (
                                    <Badge
                                      variant="outline"
                                      className="text-[9px] border-blue-500/40 text-blue-300 py-0"
                                    >
                                      Promovido F2
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* Bloco 2: Fórmula 2 */}
                  <Card className="bg-neutral-950 border-neutral-800 space-y-3">
                    <CardHeader className="p-4 pb-2 border-b border-neutral-800/80">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <CardTitle className="text-base font-bold text-blue-400 flex items-center gap-2">
                              Fórmula 2 Internacional
                            </CardTitle>
                            <Badge
                              variant="outline"
                              className="text-[10px] font-mono border-blue-500/40 text-blue-300"
                            >
                              {f2IsCompleted
                                ? 'Encerrada'
                                : `Rodada ${f2CurrentRound}/${f2TotalRounds}`}
                            </Badge>
                          </div>
                          <CardDescription className="text-xs text-neutral-400 mt-0.5">
                            Último degrau antes da F1 · Grid: {f2GridIds.length || 20} pilotos · 12
                            Etapas
                          </CardDescription>
                        </div>
                        {champions[currentYear]?.F2 && (
                          <Badge
                            variant="outline"
                            className="border-blue-500/50 bg-blue-950/30 text-blue-300 text-xs font-mono"
                          >
                            Campeão: {champions[currentYear].F2?.driverName}
                          </Badge>
                        )}
                      </div>
                    </CardHeader>
                    <CardContent className="p-4 pt-2 space-y-3">
                      {feederLoadError && renderF2Standings.length === 0 ? (
                        <div className="text-center py-8 text-xs text-red-400 border border-dashed border-red-900/50 bg-red-950/20 rounded-lg p-3">
                          Falha ao carregar grid da Fórmula 2: {feederLoadError}
                        </div>
                      ) : renderF2Standings.length === 0 ? (
                        <div className="text-center py-8 text-xs text-muted-foreground border border-dashed border-neutral-800 rounded-lg flex items-center justify-center gap-2">
                          {isFeederLoading && (
                            <div className="w-3.5 h-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                          )}
                          <span>Carregando grid da Fórmula 2...</span>
                        </div>
                      ) : (
                        <div className="space-y-1.5 max-h-[440px] overflow-y-auto pr-1">
                          {renderF2Standings.map((st) => {
                            const isMyAcademy = myDrivers.some((md) => md.id === st.driverId)
                            const recentFinishes = f2RoundResults
                              .map((rr) => {
                                const entry = rr.results.find((e) => e.driverId === st.driverId)
                                return entry ? `P${entry.position}` : null
                              })
                              .filter(Boolean)
                              .slice(-3)

                            return (
                              <div
                                key={st.driverId}
                                className={cn(
                                  'flex items-center justify-between p-2 rounded-lg border text-xs font-mono transition-colors',
                                  isMyAcademy
                                    ? 'bg-blue-950/20 border-blue-500/40'
                                    : 'bg-neutral-900/60 border-neutral-800/80 hover:border-neutral-700',
                                )}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span className="w-5 text-center font-bold text-neutral-400">
                                    {st.position}º
                                  </span>
                                  <div className="truncate">
                                    <span
                                      className="font-bold text-neutral-200 cursor-pointer hover:underline"
                                      onClick={() => setProfileDriverId(st.driverId)}
                                    >
                                      {st.driverName}
                                    </span>
                                    {isMyAcademy && (
                                      <Badge
                                        variant="outline"
                                        className="ml-2 text-[9px] border-emerald-500/40 text-emerald-400 py-0"
                                      >
                                        Academia
                                      </Badge>
                                    )}
                                    {recentFinishes.length > 0 && (
                                      <span className="ml-2 text-[10px] text-muted-foreground hidden sm:inline">
                                        ({recentFinishes.join(', ')})
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3 shrink-0">
                                  <span className="text-neutral-400 text-[11px]">
                                    {st.wins}V · {st.podiums}P
                                  </span>
                                  <span className="text-neutral-300 font-bold">
                                    {st.points} pts
                                  </span>
                                  <span className="text-neutral-400 text-[11px]">
                                    OVR {st.currentOvr}
                                  </span>
                                  {st.promotedTo === 'GRADUATED' && (
                                    <Badge
                                      variant="outline"
                                      className="text-[9px] border-emerald-500/40 text-emerald-300 py-0"
                                    >
                                      Graduado
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </div>

                {/* Bloco 3: Pilotos Graduados da Base */}
                {graduatedIds.length > 0 && (
                  <Card className="bg-neutral-950 border-neutral-800">
                    <CardHeader className="p-4 pb-2">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-sm font-bold text-emerald-400 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4" />
                          Talentos Graduados das Categorias de Base ({graduatedIds.length})
                        </CardTitle>
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 text-emerald-300 text-xs font-mono"
                        >
                          Disponíveis no Mercado IA
                        </Badge>
                      </div>
                      <CardDescription className="text-xs text-neutral-400">
                        Pilotos que completaram sua formação na F2 e estão prontos para assentos de
                        reserva ou titular na F1.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-4 pt-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {graduatedIds.map((gId) => {
                          const drv = findCanonicalDriver(gId)
                          const name = drv?.nome || gId
                          const ovr = drv?.overall || '—'
                          return (
                            <div
                              key={gId}
                              onClick={() => setProfileDriverId(gId)}
                              className="p-2.5 rounded-lg bg-neutral-900/70 border border-neutral-800 hover:border-emerald-500/50 cursor-pointer transition-all flex items-center justify-between font-mono text-xs"
                            >
                              <span className="truncate text-neutral-200 font-bold">{name}</span>
                              <Badge
                                variant="outline"
                                className="border-emerald-500/40 text-emerald-400 text-[10px]"
                              >
                                OVR {ovr}
                              </Badge>
                            </div>
                          )
                        })}
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )
          })()}
        </TabsContent>

        {/* ========================================================
            ABA 3: MINHA ACADEMIA
        ======================================================== */}
        <TabsContent value="minha-academia" className="space-y-6 animate-in fade-in">
          {(() => {
            const teamSpend = academyContractService.calculateTeamAcademyAnnualSpend({
              teamId,
              careerState,
              seasonYear: currentYear,
            })
            return (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-800 bg-neutral-950">
                <div>
                  <h2 className="text-sm font-bold text-neutral-100">
                    Talentos Vinculados à Equipe ({myDrivers.length}/{overview.totalCapacity})
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Pilotos que assinaram contrato de formação formal (Role: ACADEMIA).
                  </p>
                  <p className="text-xs font-mono text-emerald-400 font-semibold mt-1">
                    Custo anual da Academy: US${' '}
                    {teamSpend.totalAnnualCostUsd.toLocaleString('pt-BR')}{' '}
                    <span className="text-[11px] text-muted-foreground font-normal">
                      (~US$ {Math.round(teamSpend.totalAnnualCostUsd / 12).toLocaleString('pt-BR')}
                      /mês)
                    </span>
                  </p>
                </div>
                <div className="flex flex-col items-start sm:items-end gap-2 self-start sm:self-auto">
                  <div className="flex items-center gap-2 flex-wrap sm:justify-end">
                    <Badge
                      variant="outline"
                      className="font-mono text-xs border-cyan-500/40 text-cyan-300"
                    >
                      {overview.availableSlots} vagas restantes
                    </Badge>
                    <Badge
                      variant="outline"
                      className="font-mono text-xs border-amber-500/40 text-amber-300"
                    >
                      Treinos ativos: {activeTrainingsCount}/{capabilities.trainingSlots}
                    </Badge>
                    <Badge
                      variant="outline"
                      className="font-mono text-xs border-emerald-500/40 text-emerald-300"
                    >
                      Estrutura: Nível {capabilities.level}/5
                    </Badge>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs font-mono border-neutral-800 hover:border-neutral-700"
                    onClick={() => setShowStructurePanel((v) => !v)}
                  >
                    <Building2 className="w-3.5 h-3.5 mr-1" />
                    {showStructurePanel
                      ? 'Ocultar estrutura e benefícios'
                      : 'Estrutura e benefícios'}
                  </Button>
                </div>
              </div>
            )
          })()}

          {myDrivers.length === 0 ? (
            <div className="text-center py-16 border border-neutral-800/80 rounded-xl bg-neutral-950 space-y-4">
              <div className="w-12 h-12 rounded-full bg-neutral-900 border border-neutral-800 mx-auto flex items-center justify-center text-muted-foreground">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-neutral-200">
                  Nenhum jovem piloto vinculado no momento
                </p>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  A equipe ainda não contratou pilotos sob o contrato oficial de Academia (Role:
                  ACADEMIA). Explore o Radar de Talentos para monitorar promessas ou consulte o
                  mercado de pilotos.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="text-xs font-mono border-neutral-800"
                asChild
              >
                <Link to="/equipe/pilotos">Consultar Mercado de Pilotos</Link>
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {myDrivers.map((driver) => {
                // Obter metadados do vínculo no ledger
                const rawAcademy = (
                  careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
                )?.academyDrivers
                const academyList = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
                  driverId?: string
                  id?: string
                  teamId?: string
                  status?: string
                  endSeason?: number
                  durationSeasons?: number
                }>
                const driverRecord = academyList.find(
                  (d) => (d.driverId || d.id) === driver.id && (d.teamId || teamId) === teamId,
                )
                const currentEndSeason =
                  driverRecord?.endSeason ?? currentYear + (driverRecord?.durationSeasons ?? 1) - 1

                // Avaliações de Elegibilidade para Promoção
                const evalFia =
                  career && careerState
                    ? evaluateDriverSuperlicenceEligibility({
                        driverId: driver.id,
                        career,
                        careerState,
                        referenceDate: `${currentYear}-06-01`,
                      })
                    : null

                const hasSuperlicence = evalFia?.currentStatus === 'SUPERLICENCE_ISSUED'
                const reserveOccupant = careerState?.contracts_ledger?.reserveDriver?.driverId
                const hasReserveSlot = !reserveOccupant || reserveOccupant === driver.id

                const d1Occupant = careerState?.contracts_ledger?.driver1?.driverId
                const d2Occupant = careerState?.contracts_ledger?.driver2?.driverId
                const hasRaceSlot =
                  !d1Occupant || d1Occupant === driver.id || !d2Occupant || d2Occupant === driver.id

                // Motivos de bloqueio específicos
                const reserveBlockReason = !hasReserveSlot ? 'Sem vaga de piloto reserva' : null
                const raceBlockReason = !hasSuperlicence
                  ? 'Superlicença necessária para promoção'
                  : !hasRaceSlot
                    ? 'Sem vaga de titular'
                    : null

                // Renovação: verificar limite de idade
                const nextEndYear = currentEndSeason + 1
                const ageAtNextEnd = calculateDriverAgeAtDate(
                  findCanonicalDriver(driver.id)?.dataNascimento,
                  `${nextEndYear}-06-01`,
                )
                const canRenewAge =
                  ageAtNextEnd === null || ageAtNextEnd <= ACADEMY_MAX_AGE_INCLUSIVE
                const renewBlockReason = !canRenewAge
                  ? `Idade em ${nextEndYear} (${ageAtNextEnd} anos) ultrapassará o limite de ${ACADEMY_MAX_AGE_INCLUSIVE} anos`
                  : null

                return (
                  <Card
                    key={driver.id}
                    className="bg-neutral-950 border-neutral-800 flex flex-col justify-between"
                  >
                    <div>
                      <CardHeader className="p-4 pb-2">
                        <div className="flex items-start gap-3">
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => setProfileDriverId(driver.id)}
                            className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-900 border border-neutral-800 shrink-0 cursor-pointer hover:ring-2 hover:ring-red-500 transition-all"
                            title="Ver Ficha Técnica"
                          >
                            <img
                              src={driver.portraitUrl}
                              alt={driver.name}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                              }}
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <CardTitle className="text-sm font-bold truncate">
                              {driver.name}
                            </CardTitle>
                            <CardDescription className="text-xs">
                              {driver.nationality} · {driver.age} anos
                            </CardDescription>
                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                              <Badge
                                variant="outline"
                                className={`text-[10px] font-mono ${
                                  driver.isPendingResolution
                                    ? 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                                    : 'border-emerald-500/40 text-emerald-400'
                                }`}
                              >
                                {driver.contractStatus}
                              </Badge>
                              <Badge
                                variant="outline"
                                className="text-[10px] border-cyan-500/30 text-cyan-300 font-mono"
                              >
                                Fim: {currentEndSeason}
                              </Badge>
                              {driver.resolutionDiagnostic && (
                                <Badge
                                  variant="outline"
                                  className="text-[9px] border-red-500/40 text-red-400 font-mono"
                                  title={driver.resolutionDiagnostic}
                                >
                                  Diagnóstico Ativo
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="p-4 pt-2 space-y-2 text-xs font-mono text-muted-foreground">
                        <div className="flex justify-between">
                          <span>Overall:</span>
                          <span className="text-neutral-200 font-bold">{driver.overall}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Desenvolvimento acumulado:</span>
                          <span className="text-cyan-400">
                            +{driver.accumulatedDevelopment} pts
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Status FIA:</span>
                          <span
                            className={
                              hasSuperlicence ? 'text-emerald-400 font-bold' : 'text-amber-400'
                            }
                          >
                            {hasSuperlicence ? 'Superlicença Homologada' : 'Treinos Livres (TL1)'}
                          </span>
                        </div>
                        {(() => {
                          const costCalc = calculateAcademyContractCost({
                            overall: driver.overall,
                            age: driver.age,
                            durationSeasons: driverRecord?.durationSeasons ?? 1,
                          })
                          const annualCost =
                            (driverRecord as any)?.periodicCost ?? costCalc.annualCostUsd
                          return (
                            <div className="flex justify-between border-t border-neutral-900 pt-1 text-[11px]">
                              <span>Custo Anual:</span>
                              <span className="text-emerald-400 font-bold">
                                US$ {annualCost.toLocaleString('pt-BR')}
                              </span>
                            </div>
                          )
                        })()}
                      </CardContent>
                    </div>

                    {/* ACADEMY-CONTRACT-02: Ações de Ciclo de Vida */}
                    <div className="p-4 pt-0 space-y-2 border-t border-neutral-900 mt-2">
                      <div className="grid grid-cols-2 gap-1.5 pt-2">
                        {/* 1. Renovar vínculo */}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!canRenewAge}
                          title={renewBlockReason || 'Estender permanência do piloto na Academia'}
                          onClick={() => {
                            setRenewDuration(1)
                            setRenewTargetDriver(driver)
                          }}
                          className={`text-[11px] font-mono h-8 ${
                            !canRenewAge
                              ? 'opacity-50 cursor-not-allowed text-neutral-500 border-neutral-800'
                              : 'border-neutral-800 hover:border-neutral-700 text-neutral-200'
                          }`}
                        >
                          Renovar vínculo
                        </Button>

                        {/* 2. Liberar piloto */}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setReleaseTargetDriver(driver)}
                          className="text-[11px] font-mono h-8 border-red-900/40 text-red-400 hover:bg-red-950/30"
                        >
                          Liberar piloto
                        </Button>

                        {/* 3. Promover para Reserva */}
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!hasReserveSlot}
                          title={
                            reserveBlockReason ||
                            'Promover piloto da Academia para o assento Reserva da equipe'
                          }
                          onClick={() => setPromoteReserveTargetDriver(driver)}
                          className={`text-[11px] font-mono h-8 ${
                            !hasReserveSlot
                              ? 'opacity-50 cursor-not-allowed text-neutral-500 border-neutral-800'
                              : 'border-cyan-800/50 text-cyan-300 hover:bg-cyan-950/30'
                          }`}
                        >
                          Promover Reserva
                        </Button>

                        {/* 4. Promover para Titular */}
                        <Button
                          size="sm"
                          disabled={!hasSuperlicence || !hasRaceSlot}
                          title={
                            raceBlockReason ||
                            'Promover piloto da Academia para assento Titular de F1'
                          }
                          onClick={() => {
                            const defaultSeat = !d1Occupant ? 'driver1' : 'driver2'
                            setPromoteTargetSeat(defaultSeat)
                            setPromoteSeatTargetDriver(driver)
                          }}
                          className={`text-[11px] font-mono h-8 ${
                            !hasSuperlicence || !hasRaceSlot
                              ? 'opacity-50 cursor-not-allowed bg-neutral-900 text-neutral-500'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white font-bold'
                          }`}
                        >
                          Promover Titular
                        </Button>
                      </div>

                      {/* Exibir motivo de bloqueio explícito se houver ação com restrição */}
                      {(renewBlockReason || reserveBlockReason || raceBlockReason) && (
                        <div className="text-[10px] text-amber-400/90 font-mono bg-amber-950/20 border border-amber-900/30 rounded p-1.5 leading-tight space-y-0.5">
                          {renewBlockReason && <div>• Renovação: {renewBlockReason}</div>}
                          {reserveBlockReason && <div>• Reserva: {reserveBlockReason}</div>}
                          {raceBlockReason && <div>• Titular: {raceBlockReason}</div>}
                        </div>
                      )}

                      {/* Botão de Histórico do Piloto */}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setTimelineTargetDriver(driver)}
                        className="w-full text-[11px] font-mono text-muted-foreground hover:text-neutral-200 h-7"
                      >
                        Linha Temporal & Histórico →
                      </Button>
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </TabsContent>

        {/* ========================================================
            ABA 4: FORMAÇÃO & TREINAMENTOS (ACADEMY-01B1)
        ======================================================== */}
        <TabsContent value="treinamentos" className="space-y-6 animate-in fade-in">
          {/* Barra de Status e Vagas */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 rounded-xl border border-neutral-800 bg-neutral-950">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-neutral-100">
                  Centro de Treinamento da Academia
                </h2>
                <Badge
                  variant="outline"
                  className="text-xs font-mono border-emerald-500/40 text-emerald-400"
                >
                  Nível {capabilities.level} Ativo
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Vagas simultâneas ocupadas: {activeTrainingsCount} / {capabilities.trainingSlots} ·
                Eficiência técnica: +{Math.round((capabilities.trainingEfficiency - 1.0) * 100)}% ·
                Desconto em cursos:{' '}
                {capabilities.trainingCostModifier < 1.0
                  ? `-${Math.round((1 - capabilities.trainingCostModifier) * 100)}%`
                  : '0%'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-xs font-mono ${
                  activeTrainingsCount >= capabilities.trainingSlots
                    ? 'border-red-500/40 text-red-400 bg-red-950/20'
                    : 'border-cyan-500/40 text-cyan-300 bg-cyan-950/20'
                }`}
              >
                {Math.max(0, capabilities.trainingSlots - activeTrainingsCount)} vaga(s) livre(s)
              </Badge>
            </div>
          </div>

          {/* Seção 1: Configuração e Início de Novo Treino */}
          <Card className="bg-neutral-950 border-neutral-800">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-red-500">
                <Sparkles className="w-5 h-5" />
                <CardTitle className="text-base">Iniciar Novo Treinamento</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Selecione um piloto com contrato ativo de Academia e configure o programa de
                desenvolvimento.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {myDrivers.length === 0 ? (
                <div className="p-4 rounded-lg bg-neutral-900/40 border border-neutral-800 text-center space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Nenhum piloto com contrato ativo de Academia (Role: ACADEMIA) cadastrado na
                    equipe.
                  </p>
                  <p className="text-[11px] text-neutral-500">
                    Apenas jovens vinculados podem participar de sessões de formação técnica e
                    física.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Seletor de Piloto */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-muted-foreground uppercase">
                      Piloto Vinculado
                    </label>
                    <Select value={selectedDriverId} onValueChange={setSelectedDriverId}>
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue placeholder="Selecione um piloto" />
                      </SelectTrigger>
                      <SelectContent>
                        {myDrivers.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name} ({d.nationality} · Ov: {d.overall})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Seletor de Programa */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-muted-foreground uppercase">
                      Programa de Treinamento
                    </label>
                    <Select
                      value={selectedProgramId}
                      onValueChange={(v) => {
                        const val = v as TrainingProgramId
                        setSelectedProgramId(val)
                        if (val === 'TPC') {
                          setTpcModalSessionId(undefined)
                          setTpcModalOpen(true)
                        }
                      }}
                    >
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue placeholder="Selecione o programa" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="SIMULATOR">Simulador Dinâmico (Técnico)</SelectItem>
                        <SelectItem value="PHYSICAL">
                          Preparação Física & Mental (Fisiologia)
                        </SelectItem>
                        <SelectItem value="TECHNICAL_TRACK">
                          Treinos Técnicos de Pista (Ativo no Painel)
                        </SelectItem>
                        <SelectItem value="TPC">Testes Privados TPC (Pista Real)</SelectItem>
                        <SelectItem value="JUNIOR_SERIES">
                          Categorias de Base (Ver F3 / F2 na Aba)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Resumo Financeiro & Ação */}
                  <div className="space-y-2 bg-neutral-900/60 p-3 rounded-lg border border-neutral-800 flex flex-col justify-between">
                    {(() => {
                      const costInfo = calculateEffectiveTrainingCost(
                        selectedProgramId,
                        capabilities.level,
                      )
                      const prog = ACADEMY_TRAINING_PROGRAMS[selectedProgramId]
                      return (
                        <>
                          <div className="space-y-1 text-xs font-mono">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">Custo Base:</span>
                              <span className="text-neutral-300">
                                US$ {costInfo.baseCost.toLocaleString('pt-BR')}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">
                                Desconto ({Math.round(costInfo.discountPct * 100)}%):
                              </span>
                              <span className="text-emerald-400">
                                -US${' '}
                                {Math.round(
                                  costInfo.baseCost * costInfo.discountPct,
                                ).toLocaleString('pt-BR')}
                              </span>
                            </div>
                            <div className="flex justify-between border-t border-neutral-800 pt-1 font-bold">
                              <span className="text-neutral-200">Investimento Final:</span>
                              <span className="text-amber-400">
                                US$ {costInfo.finalCost.toLocaleString('pt-BR')}
                              </span>
                            </div>
                            <div className="flex justify-between text-[11px] text-muted-foreground">
                              <span>Duração estimada:</span>
                              <span>{prog.durationRounds} etapa(s) lógica(s)</span>
                            </div>
                          </div>

                          {selectedProgramId === 'TPC' ? (
                            <Button
                              size="sm"
                              disabled={!selectedDriverId}
                              onClick={() => {
                                setTpcModalSessionId(undefined)
                                setTpcModalOpen(true)
                              }}
                              className="w-full bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs font-bold mt-1"
                            >
                              Configurar Operação TPC (Circuito) →
                            </Button>
                          ) : selectedProgramId === 'JUNIOR_SERIES' ? (
                            <Button
                              size="sm"
                              onClick={() => setActiveTab('categorias-base')}
                              className="w-full bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs font-bold mt-1"
                            >
                              Acessar Campeonatos F3 / F2 →
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={
                                processingTraining ||
                                !selectedDriverId ||
                                activeTrainingsCount + prog.slotsConsumed >
                                  capabilities.trainingSlots
                              }
                              onClick={async () => {
                                try {
                                  setProcessingTraining(true)
                                  if (!career || !careerState) return
                                  const plan = planAcademyTraining({
                                    careerId: career.id,
                                    teamId,
                                    driverId: selectedDriverId,
                                    programId: selectedProgramId,
                                    career,
                                    careerState,
                                    currentRound: 1,
                                  })
                                  const started = await startAcademyTraining({
                                    sessionId: plan.session.id,
                                    career,
                                    careerState: {
                                      ...careerState,
                                      contracts_ledger: {
                                        ...careerState.contracts_ledger,
                                        academyTrainings: plan.updatedTrainings,
                                      },
                                    },
                                  })
                                  setCareerState(started.updatedState)
                                  toast.success(
                                    `Treinamento ${prog.name} iniciado com sucesso! Recibo: ${started.receiptId || 'idempotente'}.`,
                                  )
                                } catch (err: any) {
                                  console.error('Erro ao iniciar treinamento:', err)
                                  toast.error(err.message || 'Erro ao processar treinamento.')
                                } finally {
                                  setProcessingTraining(false)
                                }
                              }}
                              className="w-full bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold mt-1"
                            >
                              {processingTraining ? 'Autorizando...' : 'Autorizar & Iniciar Treino'}
                            </Button>
                          )}
                        </>
                      )
                    })()}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* ACADEMY-TRACK-TRAINING-01: Painel Oficial de Treinos Técnicos de Pista */}
          <Card className="bg-neutral-950 border-neutral-800 border-l-4 border-l-cyan-500">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-cyan-400">
                  <Dumbbell className="w-5 h-5" />
                  <CardTitle className="text-base font-bold">
                    Treinos Técnicos de Pista (Sessão Privada)
                  </CardTitle>
                </div>
                <Badge
                  variant="outline"
                  className="border-cyan-500/30 text-cyan-300 font-mono text-[10px]"
                >
                  1 Treino / Período por Piloto
                </Badge>
              </div>
              <CardDescription className="text-xs text-muted-foreground">
                Sessões em circuito fechado com foco em atributos canônicos específicos: Adaptação
                (Controle), Feedback (Experiência), Consistência, Ritmo de Corrida e Gestão de
                Pneus. Retornos decrescentes com teto regulamentar em 99.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {myDrivers.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nenhum piloto de Academia vinculado para realizar treinos técnicos de pista.
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  {/* 1. Seleção de Piloto */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-muted-foreground uppercase">
                      Piloto da Academia
                    </label>
                    <Select value={trackTrainingDriverId} onValueChange={setTrackTrainingDriverId}>
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue placeholder="Selecione o piloto" />
                      </SelectTrigger>
                      <SelectContent>
                        {myDrivers.map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name} ({d.nationality} · Ov: {d.overall})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* 2. Seleção de Tipo de Treino */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-muted-foreground uppercase">
                      Tipo de Treino
                    </label>
                    <Select
                      value={trackTrainingType}
                      onValueChange={(v) => setTrackTrainingType(v as TrackTrainingType)}
                    >
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue placeholder="Selecione o tipo" />
                      </SelectTrigger>
                      <SelectContent>
                        {Object.values(ACADEMY_TRACK_TRAINING_CONFIG).map((cfg) => (
                          <SelectItem key={cfg.type} value={cfg.type}>
                            {cfg.name} (Atributo: {cfg.targetDriverAttr})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* 3. Seleção de Nível */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-mono text-muted-foreground uppercase">
                      Nível de Intensidade
                    </label>
                    <Select
                      value={trackTrainingLevel}
                      onValueChange={(v) => setTrackTrainingLevel(v as TrackTrainingLevel)}
                    >
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue placeholder="Selecione o nível" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="BASIC">Básico (US$ 150k · Ganho Base +1)</SelectItem>
                        <SelectItem value="INTERMEDIATE">
                          Intermediário (US$ 400k · Ganho Base +2)
                        </SelectItem>
                        <SelectItem value="ADVANCED">
                          Avançado (US$ 900k · Ganho Base +3)
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* 4. Resumo de Custo & Botão de Execução */}
                  <div className="space-y-2">
                    {(() => {
                      const cfg = ACADEMY_TRACK_TRAINING_CONFIG[trackTrainingType]
                      const lvl = cfg?.levels[trackTrainingLevel]
                      const cost = lvl?.costUsd || 150_000
                      const periodKey = `R${currentYear}_${careerState?.cost_cap_spent || 0}`
                      const isCooldown = trackTrainingHistory.some(
                        (h) => h.driverId === trackTrainingDriverId && h.periodKey === periodKey,
                      )

                      return (
                        <Button
                          size="sm"
                          disabled={processingTrackTraining || !trackTrainingDriverId || isCooldown}
                          onClick={async () => {
                            if (!career || !careerState || !trackTrainingDriverId) return
                            try {
                              setProcessingTrackTraining(true)
                              const result = executeTrackTrainingSession({
                                career,
                                careerState,
                                driverId: trackTrainingDriverId,
                                trainingType: trackTrainingType,
                                trainingLevel: trackTrainingLevel,
                                periodKey,
                              })

                              if (result.success) {
                                setCareerState(result.updatedState)
                                const h = result.historyEntry
                                const attrName = cfg.targetDriverAttr
                                if (result.idempotentReplayed) {
                                  toast.info(
                                    'Treino já executado anteriormente neste período (operação idempotente).',
                                  )
                                } else if (h.gainedValue > 0) {
                                  toast.success(
                                    `Treino concluído com sucesso! ${attrName}: ${h.previousValue} → ${h.resultingValue} (+${h.gainedValue}). Custo: US$ ${h.cost.toLocaleString('pt-BR')}.`,
                                  )
                                } else {
                                  toast.info(
                                    `Treino executado. ${attrName} permaneceu em ${h.resultingValue} (teto ou retornos decrescentes). Custo: US$ ${h.cost.toLocaleString('pt-BR')}.`,
                                  )
                                }
                              } else {
                                toast.error(result.error || 'Falha ao executar treino.')
                              }
                            } catch (err: any) {
                              toast.error(err.message || 'Erro ao autorizar treino de pista.')
                            } finally {
                              setProcessingTrackTraining(false)
                            }
                          }}
                          className="w-full bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs font-bold"
                        >
                          {processingTrackTraining
                            ? 'Executando...'
                            : isCooldown
                              ? 'Cooldown Ativo (1/Período)'
                              : `Executar Treino (US$ ${cost.toLocaleString('pt-BR')})`}
                        </Button>
                      )
                    })()}
                  </div>
                </div>
              )}

              {/* Histórico dos Treinos Técnicos Recentes */}
              {trackTrainingHistory.length > 0 && (
                <div className="pt-3 border-t border-neutral-800/80 space-y-2">
                  <span className="text-xs font-mono font-bold text-neutral-300">
                    Histórico de Treinos Técnicos de Pista ({trackTrainingHistory.length})
                  </span>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {trackTrainingHistory
                      .slice(-6)
                      .reverse()
                      .map((h) => {
                        const drv = myDrivers.find((d) => d.id === h.driverId)
                        const drvName = drv?.name || h.driverId
                        return (
                          <div
                            key={h.trainingId}
                            className="p-2.5 rounded bg-neutral-900/70 border border-neutral-800 text-xs font-mono space-y-1"
                          >
                            <div className="flex justify-between items-center">
                              <span className="font-bold text-neutral-200 truncate">{drvName}</span>
                              <Badge
                                variant="outline"
                                className="text-[9px] border-cyan-500/30 text-cyan-300"
                              >
                                {h.trainingLevel}
                              </Badge>
                            </div>
                            <div className="flex justify-between text-[11px] text-muted-foreground">
                              <span>Atributo: {h.affectedAttribute}</span>
                              <span
                                className={
                                  h.gainedValue > 0
                                    ? 'text-emerald-400 font-bold'
                                    : 'text-neutral-400'
                                }
                              >
                                {h.previousValue} → {h.resultingValue} (
                                {h.gainedValue >= 0 ? `+${h.gainedValue}` : h.gainedValue})
                              </span>
                            </div>
                            <div className="flex justify-between text-[10px] text-neutral-500">
                              <span>{new Date(h.date).toLocaleDateString('pt-BR')}</span>
                              <span>US$ {h.cost.toLocaleString('pt-BR')}</span>
                            </div>
                          </div>
                        )
                      })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Seção 2: Sessões Ativas e Histórico */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-neutral-200 flex items-center gap-2">
              <Clock className="w-4 h-4 text-cyan-400" />
              Sessões de Treinamento em Andamento e Concluídas ({trainingSessions.length})
            </h3>

            {trainingSessions.length === 0 ? (
              <div className="text-center py-8 border border-neutral-800 rounded-xl bg-neutral-950 text-muted-foreground text-xs">
                Nenhum treinamento planejado ou executado até o momento.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {trainingSessions.map((session) => {
                  const prog = ACADEMY_TRAINING_PROGRAMS[session.programId]
                  const driverObj = myDrivers.find((d) => d.id === session.driverId)
                  const driverName = driverObj?.name || session.driverId

                  return (
                    <Card
                      key={session.id}
                      className="bg-neutral-950 border-neutral-800 space-y-3 p-4"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <Badge
                            variant="outline"
                            className={`text-[10px] font-mono ${
                              session.status === 'ACTIVE'
                                ? 'border-cyan-500/50 text-cyan-300 bg-cyan-950/20'
                                : session.status === 'COMPLETED'
                                  ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                                  : 'border-neutral-700 text-muted-foreground'
                            }`}
                          >
                            {session.status === 'ACTIVE'
                              ? 'EM ANDAMENTO'
                              : session.status === 'COMPLETED'
                                ? 'CONCLUÍDO'
                                : session.status}
                          </Badge>
                          <h4 className="text-sm font-bold text-neutral-100 mt-1">{driverName}</h4>
                          <p className="text-xs text-muted-foreground">
                            {prog?.name || session.programId}
                          </p>
                        </div>
                        <span className="text-xs font-mono text-amber-400">
                          US$ {session.authorizedCostUsd.toLocaleString('pt-BR')}
                        </span>
                      </div>

                      <div className="p-2.5 rounded bg-neutral-900/60 border border-neutral-800/80 font-mono text-[11px] space-y-1 text-muted-foreground">
                        <div className="flex justify-between">
                          <span>Nível aplicado:</span>
                          <span className="text-neutral-200">
                            Nível {session.academyLevelApplied}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Etapa prevista conclusão:</span>
                          <span className="text-neutral-200">
                            Etapa {session.targetCompletionRound}
                          </span>
                        </div>
                        {session.overallBefore !== undefined && (
                          <div className="flex justify-between">
                            <span>Overall inicial:</span>
                            <span className="text-neutral-200">{session.overallBefore}</span>
                          </div>
                        )}
                        {session.overallAfter !== undefined && (
                          <div className="flex justify-between">
                            <span>Overall após conclusão:</span>
                            <span className="text-emerald-400 font-bold">
                              {session.overallAfter}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Ações da Sessão */}
                      <div className="flex gap-2 pt-1">
                        {session.status === 'ACTIVE' && (
                          <>
                            {session.programId === 'TPC' ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="flex-1 text-xs font-mono border-cyan-500/40 text-cyan-300 hover:bg-cyan-950/30"
                                onClick={() => {
                                  setTpcModalSessionId(session.id)
                                  setSelectedDriverId(session.driverId)
                                  setTpcModalOpen(true)
                                }}
                              >
                                Operar / Concluir TPC →
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="flex-1 text-xs font-mono border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/30"
                                onClick={() => {
                                  try {
                                    if (!career || !careerState) return
                                    const comp = completeAcademyTraining({
                                      sessionId: session.id,
                                      career,
                                      careerState,
                                      currentRound: session.targetCompletionRound,
                                    })
                                    setCareerState(comp.updatedState)
                                    toast.success(
                                      `Treinamento de ${driverName} concluído com sucesso!`,
                                    )
                                  } catch (e: any) {
                                    toast.error(e.message || 'Erro ao concluir treinamento.')
                                  }
                                }}
                              >
                                Concluir Etapa
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-xs font-mono text-red-400 hover:bg-red-950/20"
                              onClick={() => {
                                if (!careerState) return
                                const canc = cancelAcademyTraining(session.id, careerState)
                                setCareerState(canc.updatedState)
                                toast.info('Sessão de treinamento cancelada.')
                              }}
                            >
                              Cancelar
                            </Button>
                          </>
                        )}
                        {session.status === 'COMPLETED' && (
                          <div className="w-full flex items-center justify-between px-2 py-1 bg-emerald-950/20 rounded border border-emerald-500/20 text-[11px] font-mono">
                            <span className="text-emerald-400/90">Evolução consolidada</span>
                            {session.programId === 'TPC' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 text-[10px] text-cyan-300 hover:text-cyan-200 p-0 hover:bg-transparent"
                                onClick={() => {
                                  setTpcModalSessionId(session.id)
                                  setSelectedDriverId(session.driverId)
                                  setTpcModalOpen(true)
                                }}
                              >
                                Ver Relatório TPC →
                              </Button>
                            )}
                          </div>
                        )}
                      </div>
                    </Card>
                  )
                })}
              </div>
            )}
          </div>

          {/* Seção 3: Catálogo Geral dos 5 Programas */}
          <div className="space-y-2 pt-4">
            <h3 className="text-sm font-bold text-neutral-200">
              Catálogo Oficial de Programas de Formação
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(
                Object.values(
                  ACADEMY_TRAINING_PROGRAMS,
                ) as (typeof ACADEMY_TRAINING_PROGRAMS)['SIMULATOR'][]
              ).map((program) => (
                <Card key={program.id} className="bg-neutral-950 border-neutral-800">
                  <CardHeader className="p-4 pb-2">
                    <div className="flex items-center justify-between">
                      <Badge variant="outline" className="text-[10px] font-mono border-neutral-700">
                        {program.category}
                      </Badge>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {program.slotsConsumed} vaga(s) · {program.durationRounds} rodadas
                      </span>
                    </div>
                    <CardTitle className="text-sm font-bold mt-2">{program.name}</CardTitle>
                    <CardDescription className="text-xs">{program.description}</CardDescription>
                  </CardHeader>
                  <CardContent className="p-4 pt-3 space-y-2">
                    <div className="text-[11px] font-mono flex justify-between text-muted-foreground">
                      <span>Custo base regulamentar:</span>
                      <span className="text-neutral-200">
                        US$ {program.baseCostUsd.toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <div className="text-[10px] text-neutral-400 space-y-0.5">
                      {program.benefitsDescription.map((b, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="text-emerald-400">•</span>
                          <span>{b}</span>
                        </div>
                      ))}
                    </div>
                    <div className="pt-2">
                      {program.id === 'TPC' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setTpcModalSessionId(undefined)
                            setTpcModalOpen(true)
                          }}
                          className="w-full justify-center text-[10px] font-mono py-1 border-cyan-500/40 text-cyan-300 bg-cyan-950/20 hover:bg-cyan-950/40"
                        >
                          Configurar Teste Privado TPC →
                        </Button>
                      ) : program.id === 'JUNIOR_SERIES' ? (
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className="text-[10px] font-mono py-1 border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
                          >
                            CAMPEONATOS ATIVOS
                          </Badge>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setActiveTab('categorias-base')}
                            className="flex-1 justify-center text-[10px] font-mono py-1 border-amber-500/40 text-amber-300 bg-amber-950/20 hover:bg-amber-950/40"
                          >
                            Ver F3 / F2 →
                          </Button>
                        </div>
                      ) : (
                        <Badge
                          variant="outline"
                          className={`w-full justify-center text-[10px] font-mono py-1 ${
                            program.isOperational
                              ? 'border-emerald-500/40 text-emerald-300 bg-emerald-500/10'
                              : 'border-amber-500/30 text-amber-400 bg-amber-500/10'
                          }`}
                        >
                          {program.isOperational ? 'OPERACIONAL' : 'EM BREVE'}
                        </Badge>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* ========================================================
            ABA 5: LICENCIAMENTO FIA (DOSSIÊ FIA CANÔNICO ACADEMY-01C1 B2)
        ======================================================== */}
        <TabsContent value="licenciamento" className="space-y-6 animate-in fade-in">
          {career && careerState ? (
            <FiaDriverLicensingDossier
              career={career}
              careerState={careerState}
              onCareerStateUpdated={(newState) => setCareerState(newState)}
              initialSelectedDriverId={selectedDriverId}
            />
          ) : (
            <Card className="bg-neutral-950 border-neutral-800">
              <CardContent className="p-8 text-center text-xs font-mono text-muted-foreground">
                Carregando Dossiê FIA de Licenciamento...
              </CardContent>
            </Card>
          )}

          {/* Resumo Regulamentar Oficial de Apoio */}
          <Card className="bg-neutral-950 border-neutral-800">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-cyan-400">
                <ShieldAlert className="w-4 h-4" />
                <CardTitle className="text-sm font-bold">
                  Diretrizes Regulamentares FIA APEX GP
                </CardTitle>
              </div>
              <CardDescription className="text-xs">
                Resumo comparativo dos requisitos desportivos oficiais entre Treinos Livres e
                Superlicença.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="p-4 rounded-lg bg-neutral-900/60 border border-neutral-800 space-y-2">
                  <h3 className="text-xs font-bold text-neutral-200 font-mono uppercase tracking-wider">
                    Autorização Provisória TL1 (Treinos Livres)
                  </h3>
                  <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4">
                    <li>Idade mínima regulamentar de 17 anos completos;</li>
                    <li>Mínimo de 300 km de pista homologados em testes de formação;</li>
                    <li>Libera apenas participação em TL1 e TL2 (sem acesso a Quali ou GP);</li>
                    <li>Sem cobrança de taxa de emissão financeira.</li>
                  </ul>
                </div>

                <div className="p-4 rounded-lg bg-neutral-900/60 border border-neutral-800 space-y-2">
                  <h3 className="text-xs font-bold text-neutral-200 font-mono uppercase tracking-wider">
                    Superlicença Plena & Vitalícia
                  </h3>
                  <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4">
                    <li>Idade mínima regulamentar de 17 anos completos;</li>
                    <li>Mínimo de 1.200 km de pista homologados no histórico da carreira;</li>
                    <li>Taxa regulamentar canônica com contabilidade no teto de gastos;</li>
                    <li>
                      Libera permanentemente Q1-Q3, Sprint e Grande Prêmio (mesmo pós-academia).
                    </li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal Operacional Dedicado TPC (FIA Art. 10.8) */}
      {career && careerState && (
        <TpcSessionModal
          open={tpcModalOpen}
          onOpenChange={setTpcModalOpen}
          career={career}
          careerState={careerState}
          onCareerStateUpdated={(newState) => setCareerState(newState)}
          initialDriverId={selectedDriverId}
          initialSessionId={tpcModalSessionId}
          onNavigateToLicensing={(driverId) => {
            setSelectedDriverId(driverId)
            setActiveTab('licenciamento')
          }}
        />
      )}

      {/* Modal Canônico de Perfil Detalhado do Piloto (ACADEMY-UX-01B) */}
      <DriverProfileDialog
        driverId={profileDriverId ?? undefined}
        open={!!profileDriverId}
        onOpenChange={(open) => {
          if (!open) setProfileDriverId(null)
        }}
        career={career}
        careerState={careerState}
        onContractSigned={(updatedState) => {
          setCareerState(updatedState)
        }}
      />

      {/* Modal Canônico de Contratação para a Academia (ACADEMY-CONTRACT-01) */}
      {contractSigningDriverId && (
        <AcademyContractModal
          open={!!contractSigningDriverId}
          onOpenChange={(open) => {
            if (!open) setContractSigningDriverId(null)
          }}
          driverId={contractSigningDriverId}
          career={career}
          careerState={careerState}
          teamId={teamId}
          onContractSigned={(updatedState) => {
            setCareerState(updatedState)
          }}
        />
      )}

      {/* ROOKIE-V0-01: Modal de Confirmação Exata */}
      <Dialog open={confirmV0ModalOpen} onOpenChange={setConfirmV0ModalOpen}>
        <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-neutral-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Sparkles className="w-5 h-5 text-amber-400" />
              Gerar turma inicial — 6 pilotos
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400 pt-2 space-y-3">
              <p className="text-neutral-200 leading-relaxed font-sans">
                Serão incorporados seis jovens pilotos ao universo permanente desta carreira. Eles
                ficarão disponíveis para observação, contratação e formação. Esta geração poderá ser
                realizada apenas uma vez por carreira.
              </p>
              <div className="p-2.5 rounded-lg bg-neutral-900/80 border border-neutral-800 font-mono text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Carreira destino:</span>
                  <span className="text-neutral-200 font-bold">{career?.name || career?.id}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Equipe atual:</span>
                  <span className="text-neutral-200">{overview.teamName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Temporada esportiva:</span>
                  <span className="text-cyan-400">{currentYear}</span>
                </div>
              </div>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 mt-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setConfirmV0ModalOpen(false)}
              disabled={generatingV0}
              className="text-xs font-mono border-neutral-800 hover:bg-neutral-900"
            >
              Cancelar
            </Button>
            <Button
              size="sm"
              onClick={() => void handleExecuteV0Generation()}
              disabled={generatingV0}
              className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs"
            >
              {generatingV0 ? 'Incorporando...' : 'Confirmar e Incorporar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ROOKIE-V0-01: Modal de Sucesso com os 6 Pilotos Incorporados */}
      <Dialog open={showV0SuccessDialog} onOpenChange={setShowV0SuccessDialog}>
        <DialogContent className="max-w-2xl bg-neutral-950 border-neutral-800 text-neutral-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-emerald-400">
              <CheckCircle2 className="w-5 h-5" />
              Turma Inicial Incorporada com Sucesso
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Os 6 jovens pilotos abaixo foram gerados deterministicamente e incorporados ao
              universo permanente desta carreira. Eles já constam no Radar de Talentos e no Mercado
              de Pilotos como agentes livres.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto py-2 pr-1">
            {v0Drivers.map((driver) => (
              <div
                key={driver.id}
                className="p-3 rounded-lg bg-neutral-900/60 border border-neutral-800 flex items-center gap-3"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setShowV0SuccessDialog(false)
                    setProfileDriverId(driver.id)
                  }}
                  className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-950 border border-neutral-800 shrink-0 cursor-pointer hover:ring-2 hover:ring-red-500 transition-all"
                >
                  <img
                    src={driver.imagem || DRIVER_PORTRAIT_PLACEHOLDER}
                    alt={driver.nome}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0 text-xs">
                  <div className="flex items-center justify-between">
                    <p className="font-bold truncate text-neutral-200">{driver.nome}</p>
                    <Badge
                      variant="outline"
                      className="font-mono text-[10px] border-red-500/30 text-red-400"
                    >
                      Ov: {driver.overall}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-[11px] truncate">
                    {driver.pais} · {driver.ageAtGeneration} anos · {driver.genero}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1 py-0 border-emerald-500/40 text-emerald-400"
                    >
                      Livre no Mercado
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1 py-0 border-purple-500/40 text-purple-400"
                    >
                      Turma Inicial V0
                    </Badge>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button
              size="sm"
              onClick={() => {
                setShowV0SuccessDialog(false)
                setActiveTab('radar')
              }}
              className="bg-neutral-800 hover:bg-neutral-700 text-white font-mono text-xs"
            >
              Ir ao Radar de Talentos →
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ROOKIE-V0-01: Modal de Turma Já Concluída */}
      <Dialog open={showV0AlreadyCompletedDialog} onOpenChange={setShowV0AlreadyCompletedDialog}>
        <DialogContent className="max-w-2xl bg-neutral-950 border-neutral-800 text-neutral-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold text-purple-400">
              <Users className="w-5 h-5" />
              Turma inicial já incorporada
            </DialogTitle>
            <DialogDescription className="text-xs text-neutral-400">
              Esta carreira já possui sua turma inicial de 6 jovens pilotos incorporada de forma
              permanente e determinística.
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[60vh] overflow-y-auto py-2 pr-1">
            {v0Drivers.map((driver) => (
              <div
                key={driver.id}
                className="p-3 rounded-lg bg-neutral-900/60 border border-neutral-800 flex items-center gap-3"
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setShowV0AlreadyCompletedDialog(false)
                    setProfileDriverId(driver.id)
                  }}
                  className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-950 border border-neutral-800 shrink-0 cursor-pointer hover:ring-2 hover:ring-red-500 transition-all"
                >
                  <img
                    src={driver.imagem || DRIVER_PORTRAIT_PLACEHOLDER}
                    alt={driver.nome}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                    }}
                  />
                </div>
                <div className="flex-1 min-w-0 text-xs">
                  <div className="flex items-center justify-between">
                    <p className="font-bold truncate text-neutral-200">{driver.nome}</p>
                    <Badge
                      variant="outline"
                      className="font-mono text-[10px] border-red-500/30 text-red-400"
                    >
                      Ov: {driver.overall}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground text-[11px] truncate">
                    {driver.pais} · {driver.ageAtGeneration} anos · {driver.genero}
                  </p>
                  <div className="flex items-center gap-1.5 mt-1">
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1 py-0 border-emerald-500/40 text-emerald-400"
                    >
                      Livre no Mercado
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1 py-0 border-purple-500/40 text-purple-400"
                    >
                      Turma Inicial V0
                    </Badge>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowV0AlreadyCompletedDialog(false)}
              className="text-xs font-mono border-neutral-800 hover:bg-neutral-900"
            >
              Fechar
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setShowV0AlreadyCompletedDialog(false)
                setActiveTab('radar')
              }}
              className="bg-purple-600 hover:bg-purple-700 text-white font-mono text-xs"
            >
              Ver no Radar de Talentos →
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ========================================================
          ACADEMY-CONTRACT-02: MODAIS DE CICLO DE VIDA DO PILOTO
      ======================================================== */}

      {/* 1. Modal de Renovação de Vínculo */}
      {renewTargetDriver && (
        <Dialog
          open={!!renewTargetDriver}
          onOpenChange={(open) => !open && setRenewTargetDriver(null)}
        >
          <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-neutral-100">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Sparkles className="w-5 h-5 text-amber-400" />
                Renovar Vínculo de Formação — {renewTargetDriver.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-400 pt-1">
                Estender a permanência do jovem piloto na Academia de Pilotos da equipe.
              </DialogDescription>
            </DialogHeader>

            {(() => {
              const rawAcademy = (
                careerState?.contracts_ledger as unknown as Record<string, unknown> | undefined
              )?.academyDrivers
              const academyList = (Array.isArray(rawAcademy) ? rawAcademy : []) as Array<{
                driverId?: string
                id?: string
                teamId?: string
                endSeason?: number
              }>
              const driverRec = academyList.find(
                (d) =>
                  (d.driverId || d.id) === renewTargetDriver.id && (d.teamId || teamId) === teamId,
              )
              const curEnd = driverRec?.endSeason ?? currentYear
              const newEnd = curEnd + renewDuration

              const canon = findCanonicalDriver(renewTargetDriver.id)
              const ageAtNewEnd = calculateDriverAgeAtDate(canon?.dataNascimento, `${newEnd}-06-01`)
              const isOverAge = ageAtNewEnd !== null && ageAtNewEnd > ACADEMY_MAX_AGE_INCLUSIVE

              const evalFia =
                career && careerState
                  ? evaluateDriverSuperlicenceEligibility({
                      driverId: renewTargetDriver.id,
                      career,
                      careerState,
                      referenceDate: `${currentYear}-06-01`,
                    })
                  : null

              return (
                <div className="space-y-4 py-2 font-mono text-xs">
                  <div className="p-3 rounded-lg bg-neutral-900/80 border border-neutral-800 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Piloto:</span>
                      <span className="text-neutral-100 font-bold">{renewTargetDriver.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Idade atual:</span>
                      <span className="text-neutral-200">{renewTargetDriver.age} anos</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Término atual do contrato:</span>
                      <span className="text-amber-400">Temporada {curEnd}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Novo término projetado:</span>
                      <span className="text-emerald-400 font-bold">Temporada {newEnd}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Idade ao término:</span>
                      <span className={isOverAge ? 'text-red-400 font-bold' : 'text-neutral-200'}>
                        {ageAtNewEnd ?? '—'} anos{' '}
                        {isOverAge && `(Limite máx: ${ACADEMY_MAX_AGE_INCLUSIVE})`}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-neutral-800 pt-1.5">
                      <span className="text-muted-foreground">Autorização TL1:</span>
                      <span
                        className={evalFia?.currentStatus ? 'text-cyan-400' : 'text-neutral-400'}
                      >
                        {evalFia?.currentStatus || 'Apto'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Superlicença FIA:</span>
                      <span
                        className={
                          evalFia?.currentStatus === 'SUPERLICENCE_ISSUED'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }
                      >
                        {evalFia?.currentStatus === 'SUPERLICENCE_ISSUED'
                          ? 'Homologada'
                          : 'Em formação'}
                      </span>
                    </div>
                    {(() => {
                      const costCalc = calculateAcademyContractCost({
                        overall: renewTargetDriver.overall,
                        age: ageAtNewEnd,
                        durationSeasons: renewDuration,
                      })
                      return (
                        <div className="space-y-1 border-t border-neutral-800 pt-1.5 font-mono text-xs">
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Classificação:</span>
                            <span className="text-amber-400 font-bold">
                              {costCalc.prospectLabel}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-neutral-300 font-bold">Taxa de Renovação:</span>
                            <span className="text-amber-400 font-bold">
                              US$ {costCalc.initialSigningFeeUsd.toLocaleString('pt-BR')}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Novo Custo Anual:</span>
                            <span className="text-emerald-400 font-bold">
                              US$ {costCalc.annualCostUsd.toLocaleString('pt-BR')}/ano
                            </span>
                          </div>
                        </div>
                      )
                    })()}
                  </div>

                  {/* Seleção de Duração adicional */}
                  <div className="space-y-1.5">
                    <label className="text-xs text-muted-foreground font-sans">
                      Duração adicional do vínculo:
                    </label>
                    <Select
                      value={String(renewDuration)}
                      onValueChange={(v) => setRenewDuration(Number(v))}
                    >
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="1">+1 Temporada (até {curEnd + 1})</SelectItem>
                        <SelectItem value="2">+2 Temporadas (até {curEnd + 2})</SelectItem>
                        <SelectItem value="3">+3 Temporadas (até {curEnd + 3})</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {isOverAge && (
                    <div className="p-2.5 rounded bg-red-950/30 border border-red-900/50 text-red-300 text-[11px] leading-tight">
                      A extensão ultrapassará a idade limite de {ACADEMY_MAX_AGE_INCLUSIVE} anos da
                      Academia. Reduza o período ou promova o piloto.
                    </div>
                  )}

                  <DialogFooter className="gap-2 sm:gap-0 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setRenewTargetDriver(null)}
                      className="text-xs font-mono border-neutral-800"
                    >
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      disabled={isOverAge || processingRenew}
                      onClick={async () => {
                        if (!career || !careerState) return
                        try {
                          setProcessingRenew(true)
                          const res = await academyContractService.renewAcademyContract({
                            career,
                            careerState,
                            driverId: renewTargetDriver.id,
                            teamId,
                            additionalSeasons: renewDuration,
                          })
                          if (res.success) {
                            setCareerState(res.updatedState)
                            setRenewTargetDriver(null)
                            toast.success(
                              `Vínculo de ${renewTargetDriver.name} estendido com sucesso!`,
                            )
                          } else {
                            toast.error(res.rejectionReason || 'Falha na renovação do vínculo.')
                          }
                        } catch (err: unknown) {
                          toast.error(
                            err instanceof Error ? err.message : 'Erro ao renovar contrato.',
                          )
                        } finally {
                          setProcessingRenew(false)
                        }
                      }}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs font-bold"
                    >
                      {processingRenew ? 'Processando...' : 'Confirmar Renovação'}
                    </Button>
                  </DialogFooter>
                </div>
              )
            })()}
          </DialogContent>
        </Dialog>
      )}

      {/* 2. Modal de Liberação de Piloto */}
      {releaseTargetDriver && (
        <Dialog
          open={!!releaseTargetDriver}
          onOpenChange={(open) => !open && setReleaseTargetDriver(null)}
        >
          <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-neutral-100">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold text-red-400">
                <ShieldAlert className="w-5 h-5" />
                Liberar Piloto da Academia — {releaseTargetDriver.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-400 pt-1">
                Encerramento formal do vínculo de formação institucional.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 rounded-lg bg-red-950/20 border border-red-900/40 text-neutral-300 space-y-2">
                <p className="font-bold text-red-300">
                  Este piloto deixará sua Academia e a vaga será liberada.
                </p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  O histórico completo, quilometragem em TPC, registros de desenvolvimento e
                  autorizações FIA do piloto serão integralmente preservados. Ele poderá voltar ao
                  Radar ou ao mercado aberto se elegível.
                </p>
              </div>

              <DialogFooter className="gap-2 sm:gap-0 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setReleaseTargetDriver(null)}
                  className="text-xs font-mono border-neutral-800"
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  disabled={processingRelease}
                  onClick={async () => {
                    if (!career || !careerState) return
                    try {
                      setProcessingRelease(true)
                      const res = await academyContractService.releaseAcademyDriver({
                        career,
                        careerState,
                        driverId: releaseTargetDriver.id,
                        teamId,
                        round: 1,
                      })
                      if (res.success) {
                        setCareerState(res.updatedState)
                        setReleaseTargetDriver(null)
                        toast.success(
                          `${releaseTargetDriver.name} liberado da Academia. Vaga liberada imediatamente!`,
                        )
                      } else {
                        toast.error(res.rejectionReason || 'Falha ao liberar piloto.')
                      }
                    } catch (err: unknown) {
                      toast.error(err instanceof Error ? err.message : 'Erro ao liberar piloto.')
                    } finally {
                      setProcessingRelease(false)
                    }
                  }}
                  className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs font-bold"
                >
                  {processingRelease ? 'Liberando...' : 'Confirmar e Liberar Vaga'}
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 3. Modal de Promoção para Reserva */}
      {promoteReserveTargetDriver && (
        <Dialog
          open={!!promoteReserveTargetDriver}
          onOpenChange={(open) => !open && setPromoteReserveTargetDriver(null)}
        >
          <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-neutral-100">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold text-cyan-400">
                <UserCheck className="w-5 h-5" />
                Promover para Piloto Reserva — {promoteReserveTargetDriver.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-400 pt-1">
                Efetivação do piloto da Academia como Piloto Reserva oficial da equipe na F1.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 py-2 text-xs font-mono">
              <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Piloto:</span>
                  <span className="text-neutral-100 font-bold">
                    {promoteReserveTargetDriver.name}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Nova Função:</span>
                  <span className="text-cyan-400 font-bold">Piloto Reserva Oficial</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Salário Regulamentar:</span>
                  <span className="text-neutral-200">US$ 1.000.000 / ano</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Vaga na Academia:</span>
                  <span className="text-emerald-400 font-bold">Liberada Imediatamente</span>
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground font-sans leading-relaxed">
                Ao confirmar, o vínculo de formação será concluído (status: PROMOTED) e um contrato
                canônico de Piloto Reserva será emitido. O piloto deixará a Academia ativa e passará
                a integrar o elenco principal.
              </p>

              <DialogFooter className="gap-2 sm:gap-0 pt-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPromoteReserveTargetDriver(null)}
                  className="text-xs font-mono border-neutral-800"
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  disabled={processingPromoteReserve}
                  onClick={async () => {
                    if (!career || !careerState) return
                    try {
                      setProcessingPromoteReserve(true)
                      const res = await academyContractService.promoteAcademyDriverToReserve({
                        career,
                        careerState,
                        driverId: promoteReserveTargetDriver.id,
                        teamId,
                        startSeason: currentYear,
                      })
                      if (res.success) {
                        setCareerState(res.updatedState)
                        setPromoteReserveTargetDriver(null)
                        toast.success(
                          `${promoteReserveTargetDriver.name} promovido a Piloto Reserva com sucesso!`,
                        )
                      } else {
                        toast.error(res.rejectionReason || 'Falha na promoção.')
                      }
                    } catch (err: unknown) {
                      toast.error(err instanceof Error ? err.message : 'Erro ao promover piloto.')
                    } finally {
                      setProcessingPromoteReserve(false)
                    }
                  }}
                  className="bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs font-bold"
                >
                  {processingPromoteReserve ? 'Promovendo...' : 'Confirmar Promoção para Reserva'}
                </Button>
              </DialogFooter>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 4. Modal de Promoção para Titular */}
      {promoteSeatTargetDriver && (
        <Dialog
          open={!!promoteSeatTargetDriver}
          onOpenChange={(open) => !open && setPromoteSeatTargetDriver(null)}
        >
          <DialogContent className="max-w-md bg-neutral-950 border-neutral-800 text-neutral-100">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold text-emerald-400">
                <CheckCircle2 className="w-5 h-5" />
                Promover para Piloto Titular — {promoteSeatTargetDriver.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-400 pt-1">
                Efetivação de titularidade em assento de corrida oficial no grid de F1.
              </DialogDescription>
            </DialogHeader>

            {(() => {
              const d1Occupant = careerState?.contracts_ledger?.driver1?.driverId
              const d2Occupant = careerState?.contracts_ledger?.driver2?.driverId

              return (
                <div className="space-y-4 py-2 text-xs font-mono">
                  <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800 space-y-2">
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Piloto:</span>
                      <span className="text-neutral-100 font-bold">
                        {promoteSeatTargetDriver.name}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Exigência FIA:</span>
                      <span className="text-emerald-400 font-bold">Superlicença Homologada ✓</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Vaga na Academia:</span>
                      <span className="text-emerald-400 font-bold">Liberada Imediatamente</span>
                    </div>
                  </div>

                  {/* Seletor explícito de assento */}
                  <div className="space-y-1.5">
                    <label className="text-xs text-muted-foreground font-sans">
                      Selecione o assento de destino:
                    </label>
                    <Select
                      value={promoteTargetSeat}
                      onValueChange={(v) => setPromoteTargetSeat(v as 'driver1' | 'driver2')}
                    >
                      <SelectTrigger className="bg-neutral-900 border-neutral-800 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem
                          value="driver1"
                          disabled={!!d1Occupant && d1Occupant !== promoteSeatTargetDriver.id}
                        >
                          Cockpit 1 (Carro 1){' '}
                          {d1Occupant
                            ? `[Ocupado: ${findCanonicalDriver(d1Occupant)?.nome || d1Occupant}]`
                            : '[Vago]'}
                        </SelectItem>
                        <SelectItem
                          value="driver2"
                          disabled={!!d2Occupant && d2Occupant !== promoteSeatTargetDriver.id}
                        >
                          Cockpit 2 (Carro 2){' '}
                          {d2Occupant
                            ? `[Ocupado: ${findCanonicalDriver(d2Occupant)?.nome || d2Occupant}]`
                            : '[Vago]'}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <p className="text-[11px] text-muted-foreground font-sans leading-relaxed">
                    A vaga da Academia será imediatamente liberada e o piloto assume o cockpit
                    selecionado com contrato titular de F1 ativo.
                  </p>

                  <DialogFooter className="gap-2 sm:gap-0 pt-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPromoteSeatTargetDriver(null)}
                      className="text-xs font-mono border-neutral-800"
                    >
                      Cancelar
                    </Button>
                    <Button
                      size="sm"
                      disabled={processingPromoteSeat}
                      onClick={async () => {
                        if (!career || !careerState) return
                        try {
                          setProcessingPromoteSeat(true)
                          const res = await academyContractService.promoteAcademyDriverToRaceSeat({
                            career,
                            careerState,
                            driverId: promoteSeatTargetDriver.id,
                            targetSeat: promoteTargetSeat,
                            teamId,
                            startSeason: currentYear,
                          })
                          if (res.success) {
                            setCareerState(res.updatedState)
                            setPromoteSeatTargetDriver(null)
                            toast.success(
                              `${promoteSeatTargetDriver.name} promovido a Piloto Titular (${promoteTargetSeat === 'driver1' ? 'Carro 1' : 'Carro 2'}) com sucesso!`,
                            )
                          } else {
                            toast.error(res.rejectionReason || 'Falha na promoção.')
                          }
                        } catch (err: unknown) {
                          toast.error(
                            err instanceof Error ? err.message : 'Erro ao promover titular.',
                          )
                        } finally {
                          setProcessingPromoteSeat(false)
                        }
                      }}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs font-bold"
                    >
                      {processingPromoteSeat ? 'Promovendo...' : 'Confirmar e Assumir Cockpit'}
                    </Button>
                  </DialogFooter>
                </div>
              )
            })()}
          </DialogContent>
        </Dialog>
      )}

      {/* 5. Modal de Linha Temporal & Histórico do Piloto */}
      {timelineTargetDriver && (
        <Dialog
          open={!!timelineTargetDriver}
          onOpenChange={(open) => !open && setTimelineTargetDriver(null)}
        >
          <DialogContent className="max-w-xl bg-neutral-950 border-neutral-800 text-neutral-100 max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base font-bold">
                <Clock className="w-5 h-5 text-cyan-400" />
                Histórico de Desenvolvimento — {timelineTargetDriver.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-400 pt-1">
                Linha temporal completa de eventos na Academia e no automobilismo.
              </DialogDescription>
            </DialogHeader>

            {(() => {
              const events = academyContractService.getDriverAcademyTimeline({
                driverId: timelineTargetDriver.id,
                teamId,
                career,
                careerState,
              })

              return (
                <div className="space-y-3 py-2">
                  {events.length === 0 ? (
                    <div className="text-center py-6 text-xs text-muted-foreground border border-neutral-900 rounded-lg">
                      Nenhum marco registrado até o momento.
                    </div>
                  ) : (
                    <div className="relative pl-6 space-y-4 border-l border-neutral-800 ml-2 py-1">
                      {events.map((ev, idx) => (
                        <div key={idx} className="relative group">
                          {/* Ponto indicador */}
                          <div
                            className={`absolute -left-[31px] top-1 w-3 h-3 rounded-full border-2 border-neutral-950 ${
                              ev.eventType === 'SUPERLICENCE_ISSUED'
                                ? 'bg-emerald-400'
                                : ev.eventType === 'ACADEMY_PROMOTED'
                                  ? 'bg-cyan-400'
                                  : ev.eventType === 'ACADEMY_RELEASED'
                                    ? 'bg-red-400'
                                    : 'bg-amber-400'
                            }`}
                          />

                          <div className="bg-neutral-900/60 p-3 rounded-lg border border-neutral-800/80 space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-mono">
                              <span className="font-bold text-neutral-200">{ev.title}</span>
                              <Badge
                                variant="outline"
                                className="text-[10px] font-mono border-neutral-800 text-muted-foreground"
                              >
                                {ev.seasonYear}
                              </Badge>
                            </div>
                            <p className="text-xs text-neutral-400 font-sans">{ev.description}</p>
                            <span className="text-[10px] text-neutral-600 font-mono block pt-0.5">
                              {new Date(ev.date).toLocaleDateString('pt-BR')}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <DialogFooter className="pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setTimelineTargetDriver(null)}
                      className="text-xs font-mono border-neutral-800"
                    >
                      Fechar Histórico
                    </Button>
                  </DialogFooter>
                </div>
              )
            })()}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
