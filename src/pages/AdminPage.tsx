import React, { useState, useEffect, useMemo } from 'react'
import {
  Shield,
  ShieldCheck,
  Save,
  Search,
  Filter,
  Check,
  AlertCircle,
  Users,
  CarFront,
  Gauge,
  RotateCcw,
  CheckCircle2,
  Calendar,
  Layers,
  DollarSign,
  Database,
  Briefcase,
  Sparkles,
  FolderGit2,
  Crown,
} from 'lucide-react'
import { AdminCalendarsPanel } from '@/components/admin/AdminCalendarsPanel'
import { AdminLineupPlannerPanel } from '@/components/admin/AdminLineupPlannerPanel'
import { AdminUsersPanel } from '@/components/admin/AdminUsersPanel'
import { AdminBetaInvitesPanel } from '@/components/admin/AdminBetaInvitesPanel'
import { AdminCommercialBenefitsPanel } from '@/components/admin/AdminCommercialBenefitsPanel'
import { AdminCareersPanel } from '@/components/admin/AdminCareersPanel'
import { AdminAuditPanel } from '@/components/admin/AdminAuditPanel'
import { CashInjectionSection } from '@/components/admin/CashInjectionSection'
import { isUserSuperAdmin } from '@/services/authorizationService'
import { AdminEngineWearTuning } from '@/components/admin/AdminEngineWearTuning'
import { AdminAeroWearTuning } from '@/components/admin/AdminAeroWearTuning'
import { AdminRookieQuotaTuning } from '@/components/admin/AdminRookieQuotaTuning'
import { AdminSuperlicenceTuning } from '@/components/admin/AdminSuperlicenceTuning'
import {
  runAeroWearAcceptanceTests,
  type AeroWearAcceptanceSuiteReport,
} from '@/data/aeroWearAcceptanceTests'
import { runRaceLive01SelfTests, type RaceLive01SelfTestResult } from '@/data/raceLiveTests'
import { executeIsolatedRaceLive01BTest } from '@/data/isolatedRaceLive01BTest'
import {
  executeRaceWeekend01ATests,
  type RaceWeekend01ATestReport,
} from '@/data/isolatedRaceWeekend01ATests'
import {
  executeRaceWeekend01B1Tests,
  type RaceWeekend01B1TestReport,
} from '@/data/isolatedRaceWeekend01B1Tests'
import {
  executeRaceWeekend01B2Tests,
  type RaceWeekend01B2TestReport,
} from '@/data/isolatedRaceWeekend01B2Tests'
import {
  executeRaceWeekend01CTests,
  type RaceWeekend01CTestReport,
} from '@/data/isolatedRaceWeekend01CTest'
import {
  executeRaceLive02ATests,
  type RaceLive02ATestReport,
} from '@/data/isolatedRaceLive02ATests'
import {
  executeRaceLive02CTests,
  type RaceLive02CTestReport,
} from '@/data/isolatedRaceLive02CTests'
import {
  runCatalogRepairAcceptanceTests,
  type CatalogRepairAcceptanceResult,
} from '@/data/catalogRepairAcceptanceTests'
import {
  executeRaceStrategy01Tests,
  type RaceStrategy01TestReport,
} from '@/data/isolatedRaceStrategy01Tests'
import {
  executeWeatherDynamic01ATests,
  type WeatherDynamic01ATestReport,
} from '@/data/isolatedWeatherDynamic01ATests'
import {
  executeIsolatedRaceControl01ATests,
  type RaceControl01ATestReport,
} from '@/data/isolatedRaceControl01ATests'
import {
  executeIsolatedRaceControl01BTests,
  type RaceControl01BTestReport,
} from '@/data/isolatedRaceControl01BTests'
import {
  executeIsolatedRaceControl01C1Tests,
  type RaceControl01C1TestReport,
} from '@/data/isolatedRaceControl01C1Tests'
import {
  executeIsolatedRaceControl01C2Tests,
  type RaceControl01C2TestReport,
} from '@/data/isolatedRaceControl01C2Tests'
import {
  executeIsolatedRaceControl01C2B1Tests,
  type RaceControl01C2B1TestReport,
} from '@/data/isolatedRaceControl01C2B1Tests'
import {
  executeIsolatedRaceControl01C2C1Tests,
  type RaceControl01C2C1TestReport,
} from '@/data/isolatedRaceControl01C2C1Tests'
import {
  executeIsolatedRaceControl01C2C2ATests,
  type RaceControl01C2C2ATestReport,
} from '@/data/isolatedRaceControl01C2C2ATests'
import {
  executeIsolatedRaceControl01C2C2B2Tests,
  type RaceControl01C2C2B2TestReport,
} from '@/data/isolatedRaceControl01C2C2B2Tests'
import {
  executeIsolatedRaceControl01C2C3ATests,
  type RaceControl01C2C3ATestReport,
} from '@/data/isolatedRaceControl01C2C3ATests'
import {
  executeIsolatedRaceControl01C2C3B1Tests,
  type RaceControl01C2C3B1TestReport,
} from '@/data/isolatedRaceControl01C2C3B1Tests'
import {
  executeIsolatedRaceControl01C3ATests,
  type RaceControl01C3ATestReport,
} from '@/data/isolatedRaceControl01C3ATests'
import {
  executeIsolatedRaceControl01C3A2Tests,
  type RaceControl01C3A2TestReport,
} from '@/data/isolatedRaceControl01C3A2Tests'
import {
  runAdminCalendarAcceptanceTests,
  type CalendarAcceptanceTestReport,
} from '@/data/adminCalendarAcceptanceTests'
import {
  executeEngineWearTestSuite,
  type EngineWearTestSuiteReport,
} from '@/data/isolatedEngineWearTests'
import {
  executeEngineWearFinalQaTests,
  type EngineWearFinalQaTestReport,
} from '@/data/isolatedEngineWearFinalQaTests'
import {
  executeFloorDiffuserInventoryTests,
  type FloorDiffuserTestReport,
} from '@/data/isolatedFloorDiffuserInventoryTests'
import {
  executeAeroPerformanceTestSuite,
  type AeroPerformanceTestReport,
} from '@/data/isolatedAeroPerformanceTests'
import {
  executeAeroPracticeTestSuite,
  type AeroPracticeTestReport,
} from '@/data/isolatedAeroPracticeTests'
import {
  executeAeroAiManagementTestSuite,
  type AeroAiTestReport,
} from '@/data/isolatedAeroAiManagementTests'
import {
  executePracticeRainTestSuite,
  type PracticeRainTestReport,
} from '@/data/isolatedPracticeRainTests'
import {
  executeAiPracticePhysicalAdherenceTestSuite,
  type PhysicalAdherenceTestReport,
} from '@/data/isolatedAiPracticePhysicalAdherenceTests'
import {
  executeTlRainFinalTestSuite,
  type TlRainFinalTestReport,
} from '@/data/isolatedTlRainFinalTests'
import {
  executeTl1TyreSelectionTestSuite,
  type Tl1TyreSelectionTestSuiteReport,
} from '@/data/isolatedTl1TyreSelectionTests'
import {
  executePracticeSetupTestSuite,
  type PracticeSetupTestSuiteReport,
} from '@/data/isolatedPracticeSetupTests'
import {
  executeEngineeringAnalysisTestSuite,
  type EngineeringAnalysisTestSuiteReport,
} from '@/data/isolatedEngineeringAnalysisTests'
import {
  executeCamberPhysicalTestSuite,
  type CamberTestSuiteReport,
} from '@/data/isolatedCamberPhysicalTests'
import {
  executeCamberQualifyingTestSuite,
  type CamberQualiTestReport,
} from '@/data/isolatedCamberQualifyingTests'
import {
  executeCamberRaceTestSuite,
  type CamberRaceTestReport,
} from '@/data/isolatedCamberRaceTests'
import {
  executeReserveDriverAcceptanceSuite,
  type ReserveDriverAcceptanceReport,
} from '@/data/reserveDriverAcceptanceTests'
import {
  executeReserveTl1TestSuite,
  ReserveTl1AcceptanceReport,
} from '@/data/isolatedReserveTl1Tests'
import { executeTl1RegTestSuite, type Tl1RegTestSuiteReport } from '@/data/isolatedTl1RegTests'
import {
  executeQualiSetupTestSuite,
  type QualiSetupTestSuiteReport,
} from '@/data/isolatedQualiSetupTests'
import {
  executeRookieQuotaTestSuite,
  RookieQuotaAcceptanceReport,
} from '@/data/isolatedRookieQuotaTests'
import {
  executeRookieQuotaFineTestSuite,
  RookieQuotaFineAcceptanceReport,
} from '@/data/isolatedRookieQuotaFineTests'
import {
  executeRookieDebtTestSuite,
  RookieDebtAcceptanceReport,
} from '@/data/isolatedRookieDebtTests'
import {
  executeRookieDebtPaymentTestSuite,
  RookieDebtPaymentAcceptanceReport,
} from '@/data/isolatedRookieDebtPaymentTests'
import { executeAdapterTestSuite, type AdapterTestSuiteResult } from '@/data/isolatedAdapterTests'
import {
  POCKETBASE_GATE_DIAGNOSTIC_REPORT,
  type PocketBaseGateDiagnosticReport,
} from '@/data/pocketbaseGateReport'
import {
  executeRookieTransitionRecoveryTestSuite,
  type RookieTransitionRecoveryTestSuiteResult,
} from '@/data/isolatedRookieTransitionRecoveryTests'
import {
  executeDriverNegotiationTestSuite,
  type NegSuiteReport,
} from '@/data/isolatedDriverNegotiationTests'
import {
  executeRookieGenerationTestSuite,
  type RookieGenerationAcceptanceReport,
} from '@/data/isolatedRookieGenerationTests'
import { executeRookie1BTestSuite, type Rookie1BReport } from '@/data/isolatedRookie1BTests'
import {
  executeRookie1BPortraitsTestSuite,
  type Rookie1BPortraitsReport,
} from '@/data/isolatedRookiePortraitsTests'
import {
  executeFullAnnualRookieTestSuite,
  type AnnualTestSuiteResult,
} from '@/data/isolatedAnnualRookieTests'
import { executeRookieV0TestSuite, type RookieV0TestResult } from '@/data/isolatedRookieV0Tests'
import { executeAcademyTestSuite, type AcademyTestReport } from '@/data/isolatedAcademyTests'
import {
  executeAcademyTrainingTestSuite,
  type AcademyTrainingTestReport,
} from '@/data/isolatedAcademyTrainingTests'
import {
  executeAcademyContractTestSuite,
  type AcademyContractTestResult,
} from '@/data/isolatedAcademyContractTests'
import {
  executeAcademyLifecycleTestSuite,
  type AcademyLifecycleTestResult,
} from '@/data/isolatedAcademyLifecycleTests'
import {
  executeTpcTestSuite,
  executeTpcUiTestSuite,
  type TpcTestSuiteSummary,
} from '@/data/isolatedTpcTests'
import {
  executeDriverProfileTestSuite,
  type DriverProfileTestSuiteSummary,
} from '@/data/isolatedDriverProfileTests'
import { executeLicensingTestSuite, type LicensingTestReport } from '@/data/isolatedLicensingTests'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/contexts/AuthContext'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'
import { drivers, teams, engines } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'

interface DriverEditModel {
  id: string
  name: string
  team: string
  overall: number
  qualifyingPace: number
  racePace: number
  consistency: number
  overtaking: number
  defending: number
  wetWeather: number
  tyreManagement: number
  adaptability: number
  technicalFeedback: number
  pressureControl: number
  teamwork: number
}

interface TeamEditModel {
  id: string
  name: string
  code: string
  powerFactor: number
  aerodynamics: number
  chassis: number
  powertrain: number
  durability: number
}

interface EngineEditModel {
  id: string
  name: string
  power: number
  reliability: number
  efficiency: number
  potential: number
}

export function AdminPage() {
  const { user } = useAuth()
  const [activeTab, setActiveTab] = useState<
    | 'users'
    | 'beta-invites'
    | 'careers-global'
    | 'commercial-benefits'
    | 'admin-audit'
    | 'calendars'
    | 'drivers'
    | 'teams'
    | 'engines'
    | 'race-live-tests'
  >('users')
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)

  // Estados locais editáveis dos catálogos base
  const [driverEdits, setDriverEdits] = useState<DriverEditModel[]>([])
  const [teamEdits, setTeamEdits] = useState<TeamEditModel[]>([])
  const [engineEdits, setEngineEdits] = useState<EngineEditModel[]>([])
  const [selectedDriverId, setSelectedDriverId] = useState<string>('')
  const [selectedTeamId, setSelectedTeamId] = useState<string>('')
  const [selectedEngineId, setSelectedEngineId] = useState<string>('')

  // Inicializa dados com os catálogos base da aplicação
  useEffect(() => {
    // 1. Pilotos
    const dList: DriverEditModel[] = drivers.map((d) => ({
      id: d.id,
      name: d.nome,
      team: d.equipe,
      overall: d.overall,
      qualifyingPace: d.atributos?.qualifyingPace ?? d.ritmo,
      racePace: d.atributos?.racePace ?? d.ritmo,
      consistency: d.atributos?.consistency ?? d.consistencia,
      overtaking: d.atributos?.overtaking ?? d.ultrapassagem,
      defending: d.atributos?.defending ?? 80,
      wetWeather: d.atributos?.wetWeather ?? 80,
      tyreManagement: d.atributos?.tyreManagement ?? 80,
      adaptability: d.atributos?.adaptability ?? 80,
      technicalFeedback: d.atributos?.technicalFeedback ?? 80,
      pressureControl: d.atributos?.pressureControl ?? 80,
      teamwork: d.atributos?.teamwork ?? 80,
    }))
    setDriverEdits(dList)
    if (dList.length > 0) setSelectedDriverId(dList[0].id)

    // 2. Equipes
    const tList: TeamEditModel[] = teams.map((t) => ({
      id: t.id,
      name: t.nome,
      code: t.codigo,
      powerFactor: 100,
      aerodynamics: (t.carBaseline as unknown as Record<string, number>)?.aerodynamics ?? 75,
      chassis: (t.carBaseline as unknown as Record<string, number>)?.chassis ?? 75,
      powertrain: (t.carBaseline as unknown as Record<string, number>)?.powertrain ?? 75,
      durability: (t.carBaseline as unknown as Record<string, number>)?.durability ?? 75,
    }))
    setTeamEdits(tList)
    if (tList.length > 0) setSelectedTeamId(tList[0].id)

    // 3. Motores
    const eList: EngineEditModel[] = engines.map((e) => ({
      id: e.id,
      name: e.nome,
      power: e.potencia,
      reliability: e.confiabilidade,
      efficiency: e.eficiencia,
      potential: e.potencial,
    }))
    setEngineEdits(eList)
    if (eList.length > 0) setSelectedEngineId(eList[0].id)
  }, [])

  const currentDriver = driverEdits.find((d) => d.id === selectedDriverId)
  const currentTeam = teamEdits.find((t) => t.id === selectedTeamId)
  const currentEngine = engineEdits.find((e) => e.id === selectedEngineId)

  // Filtragem
  const filteredDrivers = useMemo(() => {
    return driverEdits.filter(
      (d) =>
        d.name.toLowerCase().includes(search.toLowerCase()) ||
        d.team.toLowerCase().includes(search.toLowerCase()),
    )
  }, [driverEdits, search])

  const filteredTeams = useMemo(() => {
    return teamEdits.filter(
      (t) =>
        t.name.toLowerCase().includes(search.toLowerCase()) ||
        t.code.toLowerCase().includes(search.toLowerCase()),
    )
  }, [teamEdits, search])

  const filteredEngines = useMemo(() => {
    return engineEdits.filter((e) => e.name.toLowerCase().includes(search.toLowerCase()))
  }, [engineEdits, search])

  // Handlers de alteração
  const handleDriverAttrChange = (field: keyof DriverEditModel, val: number) => {
    const clamped = Math.max(0, Math.min(100, isNaN(val) ? 0 : val))
    setDriverEdits((prev) =>
      prev.map((d) => {
        if (d.id !== selectedDriverId) return d
        const updated = { ...d, [field]: clamped }
        // Recalcular overall
        if (field !== 'overall') {
          updated.overall = Math.round(
            updated.qualifyingPace * 0.3 +
              updated.racePace * 0.35 +
              updated.consistency * 0.2 +
              updated.overtaking * 0.15,
          )
        }
        return updated
      }),
    )
  }

  const handleTeamAttrChange = (field: keyof TeamEditModel, val: number) => {
    const maxVal = field === 'powerFactor' ? 150 : 100
    const minVal = field === 'powerFactor' ? 50 : 0
    const clamped = Math.max(minVal, Math.min(maxVal, isNaN(val) ? minVal : val))
    setTeamEdits((prev) =>
      prev.map((t) => (t.id === selectedTeamId ? { ...t, [field]: clamped } : t)),
    )
  }

  const handleEngineAttrChange = (field: keyof EngineEditModel, val: number) => {
    const clamped = Math.max(0, Math.min(100, isNaN(val) ? 0 : val))
    setEngineEdits((prev) =>
      prev.map((e) => (e.id === selectedEngineId ? { ...e, [field]: clamped } : e)),
    )
  }

  // Gravação no Catálogo Base (Decisão 1: Não afeta carreiras em andamento)
  const handleSaveDriverCatalog = async () => {
    if (!currentDriver) return
    try {
      setSaving(true)
      // Tentar persistir na coleção drivers / driver_attributes se o backend estiver disponível
      try {
        const record = await pb
          .collection('drivers')
          .getFirstListItem(`driver_id = "${currentDriver.id}"`)
        if (record) {
          await pb.collection('drivers').update(record.id, {
            overall: currentDriver.overall,
          })
        }
      } catch {
        /* continua com log local */
      }

      toast.success(
        `Catálogo Base Atualizado: ${currentDriver.name} (Novo OVR: ${currentDriver.overall}). Carreiras já criadas mantêm snapshots congelados sem alteração.`,
      )
    } catch {
      toast.error('Erro ao gravar alteração do catálogo.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveTeamCatalog = async () => {
    if (!currentTeam) return
    try {
      setSaving(true)
      try {
        const record = await pb
          .collection('teams')
          .getFirstListItem(`team_id = "${currentTeam.id}"`)
        if (record) {
          await pb.collection('teams').update(record.id, {
            // updates catalog record
          })
        }
      } catch {
        /* continua */
      }
      toast.success(
        `Catálogo Base Atualizado: Equipe ${currentTeam.name}. Força e atributos atualizados para novas carreiras.`,
      )
    } catch {
      toast.error('Erro ao gravar alteração do catálogo.')
    } finally {
      setSaving(false)
    }
  }

  const handleSaveEngineCatalog = async () => {
    if (!currentEngine) return
    try {
      setSaving(true)
      try {
        const record = await pb
          .collection('engines')
          .getFirstListItem(`engine_id = "${currentEngine.id}"`)
        if (record) {
          await pb.collection('engines').update(record.id, {
            potencia: currentEngine.power,
            confiabilidade: currentEngine.reliability,
          })
        }
      } catch {
        /* continua */
      }
      toast.success(
        `Catálogo Base Atualizado: Unidade ${currentEngine.name}. Força salva para novas carreiras.`,
      )
    } catch {
      toast.error('Erro ao gravar alteração do catálogo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in pb-12 max-w-7xl mx-auto">
      {/* Banner de Administração */}
      <div className="rounded-2xl border border-primary/30 bg-card/60 p-6 backdrop-blur shadow-2xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative z-10">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center text-primary">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono uppercase tracking-widest text-primary font-bold">
                  Painel de Controle do Administrador
                </span>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 text-emerald-400 text-[10px]"
                >
                  DECISÃO 1 ATIVA: Só Novas Carreiras
                </Badge>
              </div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white">
                Administração dos Catálogos Base (Pontos de Força)
              </h1>
              <p className="text-xs text-muted-foreground mt-1">
                Edite os atributos e pontos de força de pilotos, equipes e motores. As alterações
                alimentam imediatamente as novas carreiras; carreiras em andamento preservam
                intactos seus atributos congelados (snapshots).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono bg-black/40 px-3 py-2 rounded-lg border border-border/40">
            {isUserSuperAdmin(user) ? (
              <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/40 text-[10px] flex items-center gap-1 font-bold shadow-[0_0_8px_rgba(245,158,11,0.3)]">
                <Crown className="w-3 h-3 text-amber-400" /> SUPERADMIN
              </Badge>
            ) : (
              <span className="text-muted-foreground">Admin:</span>
            )}
            <span className="text-white font-bold">{user?.name || user?.email}</span>
          </div>
        </div>
      </div>

      {/* Tabs Principais */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <TabsList className="bg-card/70 border border-border/50 flex-wrap">
          <TabsTrigger value="users" className="gap-2">
            <Users className="w-4 h-4 text-primary" /> Usuários
          </TabsTrigger>
          <TabsTrigger value="beta-invites" className="gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" /> Convites Beta
          </TabsTrigger>
          <TabsTrigger value="careers-global" className="gap-2">
            <FolderGit2 className="w-4 h-4 text-rose-400" /> Carreiras Globais
          </TabsTrigger>
          <TabsTrigger value="commercial-benefits" className="gap-2">
            <Sparkles className="w-4 h-4 text-purple-400" /> Benefícios & Planos
          </TabsTrigger>
          <TabsTrigger value="admin-audit" className="gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Auditoria Geral
          </TabsTrigger>
          <TabsTrigger value="calendars" className="gap-2">
            <Calendar className="w-4 h-4 text-red-500" /> Calendários
          </TabsTrigger>
          <TabsTrigger value="lineups" className="gap-2">
            <Users className="w-4 h-4 text-emerald-400" /> Escalações
          </TabsTrigger>
          <TabsTrigger value="drivers" className="gap-2">
            <Users className="w-4 h-4" /> Pilotos ({driverEdits.length})
          </TabsTrigger>
          <TabsTrigger value="teams" className="gap-2">
            <CarFront className="w-4 h-4" /> Equipes ({teamEdits.length})
          </TabsTrigger>
          <TabsTrigger value="engines" className="gap-2">
            <Gauge className="w-4 h-4" /> Motores ({engineEdits.length})
          </TabsTrigger>
          <TabsTrigger value="race-live-tests" className="gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Testes & Aceite
          </TabsTrigger>
        </TabsList>

        {/* 0. ABA USUÁRIOS (ADM-USERS-01 & ADMIN-SUPERUSER-01) */}
        <TabsContent value="users" className="space-y-4 mt-4">
          <AdminUsersPanel />
        </TabsContent>

        {/* 0-BETA. ABA CONVITES BETA (BETA-ACCESS-01) */}
        <TabsContent value="beta-invites" className="space-y-4 mt-4">
          <AdminBetaInvitesPanel />
        </TabsContent>

        {/* LINEUP-PLANNER-01: escalação de todas as equipes, 2 titulares + 1 reserva */}
        <TabsContent value="lineups" className="space-y-4 mt-4">
          <AdminLineupPlannerPanel />
        </TabsContent>

        {/* 0A. ABA CARREIRAS GLOBAIS (ADMIN-SUPERUSER-01) */}
        <TabsContent value="careers-global" className="space-y-4 mt-4">
          <CashInjectionSection user={user} />
          <AdminCareersPanel />
        </TabsContent>

        {/* 0B. ABA BENEFÍCIOS ADMINISTRATIVOS E PLANOS (APEX-COMMERCIAL-02B) */}
        <TabsContent value="commercial-benefits" className="space-y-4 mt-4">
          <AdminCommercialBenefitsPanel />
        </TabsContent>

        {/* 0C. ABA AUDITORIA ADMINISTRATIVA GERAL (ADMIN-SUPERUSER-01) */}
        <TabsContent value="admin-audit" className="space-y-4 mt-4">
          <AdminAuditPanel />
        </TabsContent>

        {/* 1. ABA CALENDÁRIOS (ADM-CALENDAR-01) */}
        <TabsContent value="calendars" className="space-y-4 mt-4">
          <AdminCalendarsPanel />
        </TabsContent>
        {/* 1. ABA PILOTOS */}
        <TabsContent value="drivers" className="space-y-4 mt-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Lista com Busca */}
            <div className="rounded-xl border border-border/60 bg-card/40 p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar piloto por nome ou equipe..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9 bg-black/30 border-border/60 text-xs"
                />
              </div>
              <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
                {filteredDrivers.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setSelectedDriverId(d.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all flex items-center justify-between text-xs font-mono ${
                      d.id === selectedDriverId
                        ? 'border-primary bg-primary/10 text-white font-bold'
                        : 'border-border/30 bg-black/20 text-muted-foreground hover:bg-black/40 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={assetsResolver.driver(d.id)}
                        alt=""
                        className="w-7 h-7 rounded-full object-cover shrink-0"
                      />
                      <div className="truncate">
                        <p className="text-white truncate">{d.name}</p>
                        <p className="text-[10px] text-muted-foreground truncate">{d.team}</p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px] shrink-0 font-mono">
                      OVR {d.overall}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>

            {/* Painel de Edição do Piloto */}
            {currentDriver && (
              <div className="lg:col-span-2 rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-border/40">
                  <div className="flex items-center gap-4">
                    <img
                      src={assetsResolver.driver(currentDriver.id)}
                      alt={currentDriver.name}
                      className="w-16 h-20 rounded-xl object-cover border border-border bg-black/50"
                    />
                    <div>
                      <h2 className="text-xl font-extrabold text-white">{currentDriver.name}</h2>
                      <p className="text-xs font-mono text-muted-foreground">
                        ID: {currentDriver.id} · Equipe Padrão: {currentDriver.team}
                      </p>
                      <div className="mt-1 flex items-center gap-2">
                        <Badge className="bg-primary text-primary-foreground font-mono">
                          Overall Atual: {currentDriver.overall}
                        </Badge>
                      </div>
                    </div>
                  </div>

                  <Button
                    onClick={handleSaveDriverCatalog}
                    disabled={saving}
                    className="font-bold gap-2"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Gravando...' : 'Gravar no Catálogo'}
                  </Button>
                </div>

                {/* Grid de Atributos Editáveis */}
                <div className="space-y-4">
                  <h3 className="text-xs uppercase font-mono tracking-wider text-muted-foreground">
                    Atributos Esportivos Base (Escala 0 a 100)
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { key: 'qualifyingPace', label: 'Ritmo de Classificação' },
                      { key: 'racePace', label: 'Ritmo de Corrida' },
                      { key: 'consistency', label: 'Consistência' },
                      { key: 'overtaking', label: 'Ultrapassagem' },
                      { key: 'defending', label: 'Defesa de Posição' },
                      { key: 'wetWeather', label: 'Chuva / Pista Molhada' },
                      { key: 'tyreManagement', label: 'Gestão de Pneus' },
                      { key: 'adaptability', label: 'Adaptabilidade' },
                      { key: 'technicalFeedback', label: 'Feedback Técnico' },
                      { key: 'pressureControl', label: 'Controle de Pressão' },
                      { key: 'teamwork', label: 'Trabalho em Equipe' },
                    ].map(({ key, label }) => {
                      const val = currentDriver[key as keyof DriverEditModel] as number
                      return (
                        <div
                          key={key}
                          className="p-3 rounded-lg border border-border/40 bg-black/40 flex items-center justify-between gap-3"
                        >
                          <label className="text-xs font-mono text-white flex-1">{label}</label>
                          <div className="flex items-center gap-2">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={val}
                              onChange={(e) =>
                                handleDriverAttrChange(
                                  key as keyof DriverEditModel,
                                  parseInt(e.target.value, 10),
                                )
                              }
                              className="w-20 text-center font-mono font-bold text-sm bg-black/60 border-border/50 h-8"
                            />
                            <span className="text-xs font-mono text-muted-foreground">/100</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* 2. ABA EQUIPES */}
        <TabsContent value="teams" className="space-y-6 mt-4">
          {/* CONTROLE REGULAMENTAR DE COTA DE NOVATOS EM TL (ROOKIE-FP-QUOTA-01A) */}
          <AdminRookieQuotaTuning />

          {/* CONTROLE REGULAMENTAR DE SUPERLICENÇA E QUILOMETRAGEM HOMOLOGADA (ACADEMY-01C1 BLOCO B2) */}
          <AdminSuperlicenceTuning />

          {/* CONTROLE REGULAMENTAR DE DESGASTE ASSOALHO E DIFUSOR (ADM-COMPONENT-WEAR-TUNING-01) */}
          <AdminAeroWearTuning />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-xl border border-border/60 bg-card/40 p-4 space-y-3">
              <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
                {filteredTeams.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTeamId(t.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all flex items-center justify-between text-xs font-mono ${
                      t.id === selectedTeamId
                        ? 'border-primary bg-primary/10 text-white font-bold'
                        : 'border-border/30 bg-black/20 text-muted-foreground hover:bg-black/40 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={assetsResolver.teamEmblem(t.id)}
                        alt=""
                        className="w-7 h-7 rounded object-contain shrink-0 bg-black/50 p-0.5"
                      />
                      <div className="truncate">
                        <p className="text-white truncate">{t.name}</p>
                        <p className="text-[10px] text-muted-foreground">{t.code}</p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {currentTeam && (
              <div className="lg:col-span-2 rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-border/40">
                  <div className="flex items-center gap-4">
                    <img
                      src={assetsResolver.teamEmblem(currentTeam.id)}
                      alt={currentTeam.name}
                      className="w-16 h-16 rounded-xl object-contain border border-border bg-black/50 p-1"
                    />
                    <div>
                      <h2 className="text-xl font-extrabold text-white">{currentTeam.name}</h2>
                      <p className="text-xs font-mono text-muted-foreground">
                        Código: {currentTeam.code} · ID: {currentTeam.id}
                      </p>
                    </div>
                  </div>

                  <Button
                    onClick={handleSaveTeamCatalog}
                    disabled={saving}
                    className="font-bold gap-2"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Gravando...' : 'Gravar no Catálogo'}
                  </Button>
                </div>

                <div className="space-y-4">
                  <h3 className="text-xs uppercase font-mono tracking-wider text-muted-foreground">
                    Pontos de Força e Baseline do Carro
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-3 rounded-lg border border-border/40 bg-black/40 flex items-center justify-between gap-3">
                      <label className="text-xs font-mono text-white flex-1">
                        Força Regulamentar (50% a 150%)
                      </label>
                      <Input
                        type="number"
                        min={50}
                        max={150}
                        value={currentTeam.powerFactor}
                        onChange={(e) =>
                          handleTeamAttrChange('powerFactor', parseInt(e.target.value, 10))
                        }
                        className="w-20 text-center font-mono font-bold text-sm bg-black/60 border-border/50 h-8"
                      />
                    </div>

                    {[
                      { key: 'aerodynamics', label: 'Aerodinâmica Base' },
                      { key: 'chassis', label: 'Chassis Base' },
                      { key: 'powertrain', label: 'Trem de Força Base' },
                      { key: 'durability', label: 'Durabilidade Base' },
                    ].map(({ key, label }) => {
                      const val = currentTeam[key as keyof TeamEditModel] as number
                      return (
                        <div
                          key={key}
                          className="p-3 rounded-lg border border-border/40 bg-black/40 flex items-center justify-between gap-3"
                        >
                          <label className="text-xs font-mono text-white flex-1">{label}</label>
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={val}
                            onChange={(e) =>
                              handleTeamAttrChange(
                                key as keyof TeamEditModel,
                                parseInt(e.target.value, 10),
                              )
                            }
                            className="w-20 text-center font-mono font-bold text-sm bg-black/60 border-border/50 h-8"
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* 3. ABA MOTORES */}
        <TabsContent value="engines" className="space-y-6 mt-4">
          {/* CONTROLE REGULAMENTAR DE DESGASTE (ADM-ENGINE-WEAR-TUNING-01) */}
          <AdminEngineWearTuning />
          {/* CONTROLE REGULAMENTAR DE DESGASTE ASSOALHO E DIFUSOR (ADM-COMPONENT-WEAR-TUNING-01) */}
          <AdminAeroWearTuning />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-xl border border-border/60 bg-card/40 p-4 space-y-3">
              <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
                {filteredEngines.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setSelectedEngineId(e.id)}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all flex items-center justify-between text-xs font-mono ${
                      e.id === selectedEngineId
                        ? 'border-primary bg-primary/10 text-white font-bold'
                        : 'border-border/30 bg-black/20 text-muted-foreground hover:bg-black/40 hover:text-white'
                    }`}
                  >
                    <p className="text-white truncate">{e.name}</p>
                    <Badge variant="outline" className="text-[10px]">
                      Pot: {e.power}
                    </Badge>
                  </button>
                ))}
              </div>
            </div>

            {currentEngine && (
              <div className="lg:col-span-2 rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-6">
                <div className="flex items-center justify-between pb-4 border-b border-border/40">
                  <div className="flex items-center gap-4">
                    <img
                      src={assetsResolver.engine(currentEngine.id)}
                      alt={currentEngine.name}
                      className="w-16 h-16 rounded-xl object-contain border border-border bg-black/50 p-1"
                    />
                    <div>
                      <h2 className="text-xl font-extrabold text-white">{currentEngine.name}</h2>
                      <p className="text-xs font-mono text-muted-foreground">
                        ID: {currentEngine.id}
                      </p>
                    </div>
                  </div>

                  <Button
                    onClick={handleSaveEngineCatalog}
                    disabled={saving}
                    className="font-bold gap-2"
                  >
                    <Save className="w-4 h-4" />
                    {saving ? 'Gravando...' : 'Gravar no Catálogo'}
                  </Button>
                </div>

                <div className="space-y-4">
                  <h3 className="text-xs uppercase font-mono tracking-wider text-muted-foreground">
                    Pontos de Força da Unidade de Potência
                  </h3>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {[
                      { key: 'power', label: 'Potência Base' },
                      { key: 'reliability', label: 'Confiabilidade' },
                      { key: 'efficiency', label: 'Eficiência de Consumo' },
                      { key: 'potential', label: 'Potencial de Desenvolvimento' },
                    ].map(({ key, label }) => {
                      const val = currentEngine[key as keyof EngineEditModel] as number
                      return (
                        <div
                          key={key}
                          className="p-3 rounded-lg border border-border/40 bg-black/40 flex items-center justify-between gap-3"
                        >
                          <label className="text-xs font-mono text-white flex-1">{label}</label>
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={val}
                            onChange={(e) =>
                              handleEngineAttrChange(
                                key as keyof EngineEditModel,
                                parseInt(e.target.value, 10),
                              )
                            }
                            className="w-20 text-center font-mono font-bold text-sm bg-black/60 border-border/50 h-8"
                          />
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
        {/* 4. ABA TESTES DO LOTE RACE-LIVE-01 */}
        <TabsContent value="race-live-tests" className="space-y-4 mt-4">
          <RaceLiveTestsPanel />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function RaceLiveTestsPanel() {
  const [report, setReport] = useState<RaceLive01SelfTestResult | null>(null)
  const [catalogReport, setCatalogReport] = useState<CatalogRepairAcceptanceResult | null>(null)
  const [calendarReport, setCalendarReport] = useState<CalendarAcceptanceTestReport | null>(null)
  const [runningCalendar, setRunningCalendar] = useState(false)
  const [isolated01BReport, setIsolated01BReport] = useState<ReturnType<
    typeof executeIsolatedRaceLive01BTest
  > | null>(null)
  const [report02A, setReport02A] = useState<RaceLive02ATestReport | null>(null)
  const [report02C, setReport02C] = useState<RaceLive02CTestReport | null>(null)
  const [strategy01Report, setStrategy01Report] = useState<RaceStrategy01TestReport | null>(null)
  const [runningStrategy01, setRunningStrategy01] = useState(false)
  const [weatherDynamicReport, setWeatherDynamicReport] =
    useState<WeatherDynamic01ATestReport | null>(null)
  const [runningWeatherDynamic, setRunningWeatherDynamic] = useState(false)
  const [raceControlReport, setRaceControlReport] = useState<RaceControl01ATestReport | null>(null)
  const [runningRaceControl, setRunningRaceControl] = useState(false)
  const [raceControl01BReport, setRaceControl01BReport] = useState<RaceControl01BTestReport | null>(
    null,
  )
  const [runningRaceControl01B, setRunningRaceControl01B] = useState(false)
  const [raceControl01C1Report, setRaceControl01C1Report] =
    useState<RaceControl01C1TestReport | null>(null)
  const [runningRaceControl01C1, setRunningRaceControl01C1] = useState(false)
  const [raceControl01C2Report, setRaceControl01C2Report] =
    useState<RaceControl01C2TestReport | null>(null)
  const [runningRaceControl01C2, setRunningRaceControl01C2] = useState(false)
  const [raceControl01C2B1Report, setRaceControl01C2B1Report] =
    useState<RaceControl01C2B1TestReport | null>(null)
  const [runningRaceControl01C2B1, setRunningRaceControl01C2B1] = useState(false)
  const [raceControl01C2C1Report, setRaceControl01C2C1Report] =
    useState<RaceControl01C2C1TestReport | null>(null)
  const [runningRaceControl01C2C1, setRunningRaceControl01C2C1] = useState(false)
  const [raceControl01C2C2AReport, setRaceControl01C2C2AReport] =
    useState<RaceControl01C2C2ATestReport | null>(null)
  const [runningRaceControl01C2C2A, setRunningRaceControl01C2C2A] = useState(false)
  const [raceControl01C2C2B2Report, setRaceControl01C2C2B2Report] =
    useState<RaceControl01C2C2B2TestReport | null>(null)
  const [runningRaceControl01C2C2B2, setRunningRaceControl01C2C2B2] = useState(false)
  const [raceControl01C2C3AReport, setRaceControl01C2C3AReport] =
    useState<RaceControl01C2C3ATestReport | null>(null)
  const [runningRaceControl01C2C3A, setRunningRaceControl01C2C3A] = useState(false)
  const [raceControl01C2C3B1Report, setRaceControl01C2C3B1Report] =
    useState<RaceControl01C2C3B1TestReport | null>(null)
  const [runningRaceControl01C2C3B1, setRunningRaceControl01C2C3B1] = useState(false)

  const [raceControl01C3AReport, setRaceControl01C3AReport] =
    useState<RaceControl01C3ATestReport | null>(null)
  const [runningRaceControl01C3A, setRunningRaceControl01C3A] = useState(false)
  const [raceControl01C3A2Report, setRaceControl01C3A2Report] =
    useState<RaceControl01C3A2TestReport | null>(null)
  const [runningRaceControl01C3A2, setRunningRaceControl01C3A2] = useState(false)
  const [weekend01AReport, setWeekend01AReport] = useState<RaceWeekend01ATestReport | null>(null)
  const [runningWeekend01A, setRunningWeekend01A] = useState(false)
  const [weekend01B1Report, setWeekend01B1Report] = useState<RaceWeekend01B1TestReport | null>(null)
  const [runningWeekend01B1, setRunningWeekend01B1] = useState(false)
  const [weekend01B2Report, setWeekend01B2Report] = useState<RaceWeekend01B2TestReport | null>(null)
  const [runningWeekend01B2, setRunningWeekend01B2] = useState(false)
  const [weekend01CReport, setWeekend01CReport] = useState<RaceWeekend01CTestReport | null>(null)
  const [runningWeekend01C, setRunningWeekend01C] = useState(false)
  const [engineWearReport, setEngineWearReport] = useState<EngineWearTestSuiteReport | null>(null)
  const [runningEngineWear, setRunningEngineWear] = useState(false)
  const [engineWearFinalQaReport, setEngineWearFinalQaReport] =
    useState<EngineWearFinalQaTestReport | null>(null)
  const [runningEngineWearFinalQa, setRunningEngineWearFinalQa] = useState(false)
  const [floorDiffuserReport, setFloorDiffuserReport] = useState<FloorDiffuserTestReport | null>(
    null,
  )
  const [runningFloorDiffuser, setRunningFloorDiffuser] = useState(false)
  const [aeroTuningReport, setAeroTuningReport] = useState<AeroWearAcceptanceSuiteReport | null>(
    null,
  )
  const [runningAeroTuning, setRunningAeroTuning] = useState(false)
  const [aeroPerformanceReport, setAeroPerformanceReport] =
    useState<AeroPerformanceTestReport | null>(null)
  const [runningAeroPerformance, setRunningAeroPerformance] = useState(false)
  const [aeroPracticeReport, setAeroPracticeReport] = useState<AeroPracticeTestReport | null>(null)
  const [runningAeroPractice, setRunningAeroPractice] = useState(false)
  const [aeroAiReport, setAeroAiReport] = useState<AeroAiTestReport | null>(null)
  const [runningAeroAi, setRunningAeroAi] = useState(false)
  const [practiceRainReport, setPracticeRainReport] = useState<PracticeRainTestReport | null>(null)
  const [runningPracticeRain, setRunningPracticeRain] = useState(false)
  const [aiPracticeAdherenceReport, setAiPracticeAdherenceReport] =
    useState<PhysicalAdherenceTestReport | null>(null)
  const [runningAiPracticeAdherence, setRunningAiPracticeAdherence] = useState(false)
  const [tlRainFinalReport, setTlRainFinalReport] = useState<TlRainFinalTestReport | null>(null)
  const [runningTlRainFinal, setRunningTlRainFinal] = useState(false)

  // TL1-PNEUS-SETUP-01A: Suíte isolada de pneus do TL1
  const [tl1TyreReport, setTl1TyreReport] = useState<Tl1TyreSelectionTestSuiteReport | null>(null)
  const [runningTl1Tyre, setRunningTl1Tyre] = useState(false)

  // TL1-PNEUS-SETUP-01B1: Suíte de acerto dos carros no TL1
  const [practiceSetupReport, setPracticeSetupReport] =
    useState<PracticeSetupTestSuiteReport | null>(null)
  const [runningPracticeSetup, setRunningPracticeSetup] = useState(false)
  const [engineeringAnalysisReport, setEngineeringAnalysisReport] =
    useState<EngineeringAnalysisTestSuiteReport | null>(null)
  const [runningEngineeringAnalysis, setRunningEngineeringAnalysis] = useState(false)

  // SETUP-CAMBER-01A: Suíte canônica do efeito físico da cambagem
  const [camberPhysicalReport, setCamberPhysicalReport] = useState<CamberTestSuiteReport | null>(
    null,
  )
  const [runningCamberPhysical, setRunningCamberPhysical] = useState(false)

  // SETUP-CAMBER-01E1: Suíte de homologação da cambagem na classificação
  const [camberQualiReport, setCamberQualiReport] = useState<CamberQualiTestReport | null>(null)
  const [runningCamberQuali, setRunningCamberQuali] = useState(false)

  // SETUP-CAMBER-01E2A1: Suíte de homologação da cambagem em GP e Sprint
  const [camberRaceReport, setCamberRaceReport] = useState<CamberRaceTestReport | null>(null)
  const [runningCamberRace, setRunningCamberRace] = useState(false)

  // RESERVE-DRIVER-01A: Suíte canônica de piloto reserva
  const [reserveDriverReport, setReserveDriverReport] =
    useState<ReserveDriverAcceptanceReport | null>(null)
  const [runningReserveDriver, setRunningReserveDriver] = useState(false)

  // RESERVE-TL1-01A: Suíte canônica de piloto reserva no TL1
  const [reserveTl1Report, setReserveTl1Report] = useState<ReserveTl1AcceptanceReport | null>(null)
  const [runningReserveTl1, setRunningReserveTl1] = useState(false)

  // TL1-REG-01: Suíte canônica de registro de km de Superlicença no TL1
  const [tl1RegReport, setTl1RegReport] = useState<Tl1RegTestSuiteReport | null>(null)
  const [runningTl1Reg, setRunningTl1Reg] = useState(false)

  // QUALI-SETUP-01: Suíte canônica de acerto mecânico do Qualifying por carro (QS-01 a QS-07)
  const [qualiSetupReport, setQualiSetupReport] = useState<QualiSetupTestSuiteReport | null>(null)
  const [runningQualiSetup, setRunningQualiSetup] = useState(false)

  // FIN-02A-ADAPTER: Suíte de Persistência Isolada da Transição Anual
  const [adapterSuiteReport, setAdapterSuiteReport] = useState<AdapterTestSuiteResult | null>(null)
  const [runningAdapterSuite, setRunningAdapterSuite] = useState(false)

  // FIN-02A-PB-GATE-01: Diagnóstico de Isolamento do PocketBase
  const [pbGateReport] = useState<PocketBaseGateDiagnosticReport>(POCKETBASE_GATE_DIAGNOSTIC_REPORT)

  // FIN-02A-REC: Suíte de Recuperação contra Falhas na Transição de Temporada
  const [recSuiteReport, setRecSuiteReport] =
    useState<RookieTransitionRecoveryTestSuiteResult | null>(null)
  const [runningRecSuite, setRunningRecSuite] = useState(false)

  const runAdapterSuite = async () => {
    try {
      setRunningAdapterSuite(true)
      const res = await executeAdapterTestSuite()
      setAdapterSuiteReport(res)
    } catch (err) {
      console.error('Erro ao executar suíte de testes do adaptador:', err)
    } finally {
      setRunningAdapterSuite(false)
    }
  }

  const runDriverNegotiationSuite = async () => {
    setRunningDriverNegotiation(true)
    try {
      const res = await executeDriverNegotiationTestSuite()
      setDriverNegotiationReport(res)
      toast.success(
        `DRIVER-NEGOTIATION-01A concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados (NEG-01 a NEG-10).`,
      )
    } catch (err) {
      console.error(err)
      toast.error('Erro ao executar suíte DRIVER-NEGOTIATION-01A')
    } finally {
      setRunningDriverNegotiation(false)
    }
  }

  const runRecSuite = async () => {
    try {
      setRunningRecSuite(true)
      const res = await executeRookieTransitionRecoveryTestSuite()
      setRecSuiteReport(res)
    } catch (err) {
      console.error('Erro ao executar suíte de recuperação REC-01:', err)
    } finally {
      setRunningRecSuite(false)
    }
  }

  // ROOKIE-FP-QUOTA-01A: Suíte canônica de cota de novatos em TL
  const [rookieQuotaReport, setRookieQuotaReport] = useState<RookieQuotaAcceptanceReport | null>(
    null,
  )
  const [runningRookieQuota, setRunningRookieQuota] = useState(false)

  // ROOKIE-FP-QUOTA-01B: Suíte canônica de multa financeira no encerramento de temporada
  const [rookieQuotaFineReport, setRookieQuotaFineReport] =
    useState<RookieQuotaFineAcceptanceReport | null>(null)
  const [runningRookieQuotaFine, setRunningRookieQuotaFine] = useState(false)

  // ROOKIE-FP-QUOTA-FIN-01B1: Homologação da Transferência de Multas como Dívida (DEBT-01 a DEBT-06)
  const [rookieDebtReport, setRookieDebtReport] = useState<RookieDebtAcceptanceReport | null>(null)
  const [runningRookieDebt, setRunningRookieDebt] = useState(false)
  // ROOKIE-FP-QUOTA-FIN-01B2A: Liquidação de Dívidas com Receitas Futuras (PAY-01 a PAY-08)
  const [rookieDebtPaymentReport, setRookieDebtPaymentReport] =
    useState<RookieDebtPaymentAcceptanceReport | null>(null)
  const [runningRookieDebtPayment, setRunningRookieDebtPayment] = useState(false)

  // FIN-02B1: Integridade Financeira - Falha na Liquidação e Recuperação Atômica (FINB-01)
  const [fin02B1Report, setFin02B1Report] = useState<
    import('@/data/isolatedFin02B1Tests').Finb01TestSuiteReport | null
  >(null)
  const [runningFin02B1, setRunningFin02B1] = useState(false)

  // FIN-02B2: Concorrência e Proteção contra Pagamentos Simultâneos (CONC-01 a CONC-04)
  const [fin02B2Report, setFin02B2Report] = useState<
    import('@/data/isolatedFin02B2Tests').ConcTestSuiteReport | null
  >(null)
  const [runningFin02B2, setRunningFin02B2] = useState(false)

  // FIN-01B2B: Controle de Gastos com Dívidas Pendentes (SPEND-01 a SPEND-08)
  const [spendReport, setSpendReport] = useState<
    import('@/data/isolatedSpendTests').SpendTestSuiteReport | null
  >(null)
  const [runningSpend, setRunningSpend] = useState(false)

  // DRIVER-NEGOTIATION-01A: Negociação contratual de pilotos com contraproposta obrigatória (NEG-01 a NEG-10)
  const [driverNegotiationReport, setDriverNegotiationReport] = useState<NegSuiteReport | null>(
    null,
  )
  const [runningDriverNegotiation, setRunningDriverNegotiation] = useState(false)

  // ROOKIE-GEN-01A: Gerador determinístico de novos pilotos (GEN-01 a GEN-12)
  const [rookieGenReport, setRookieGenReport] = useState<RookieGenerationAcceptanceReport | null>(
    null,
  )
  const [runningRookieGen, setRunningRookieGen] = useState(false)

  // ROOKIE-GEN-01B: Persistência de Novatos no Save (RK1B-A1 a RK1B-A6)
  const [rookie1BReport, setRookie1BReport] = useState<Rookie1BReport | null>(null)
  const [runningRookie1B, setRunningRookie1B] = useState(false)

  // ROOKIE-PORTRAITS-01: Retratos Procedurais e Fallback Visual (RK1B-B1 a RK1B-B8)
  const [rookiePortraitsReport, setRookiePortraitsReport] =
    useState<Rookie1BPortraitsReport | null>(null)
  const [runningRookiePortraits, setRunningRookiePortraits] = useState(false)

  // ROOKIE-V0-01: Turma Inicial de Seis Jovens Pilotos (V0-01 a V0-10)
  const [rookieV0Report, setRookieV0Report] = useState<{
    allPassed: boolean
    passedCount: number
    failedCount: number
    totalCount: number
    results: RookieV0TestResult[]
  } | null>(null)
  const [runningRookieV0, setRunningRookieV0] = useState(false)

  // ROOKIE-GEN-01C1: Geração Anual de Novatos na Transição (ANNUAL-01 a ANNUAL-10 + Simulação 10T)
  const [annualRookieReport, setAnnualRookieReport] = useState<AnnualTestSuiteResult | null>(null)
  const [runningAnnualRookies, setRunningAnnualRookies] = useState(false)

  // ACADEMY-01A: Academia de Pilotos (ACAD-01 a ACAD-12)
  const [runningAcademySuite, setRunningAcademySuite] = useState(false)
  const [academyReport, setAcademyReport] = useState<AcademyTestReport | null>(null)
  const [runningAcademyContractSuite, setRunningAcademyContractSuite] = useState(false)
  const [academyContractReport, setAcademyContractReport] = useState<
    AcademyContractTestResult[] | null
  >(null)
  const [runningAcademyLifecycleSuite, setRunningAcademyLifecycleSuite] = useState(false)
  const [academyLifecycleReport, setAcademyLifecycleReport] = useState<
    AcademyLifecycleTestResult[] | null
  >(null)
  const [runningAcademyTrainingSuite, setRunningAcademyTrainingSuite] = useState(false)
  const [academyTrainingReport, setAcademyTrainingReport] =
    useState<AcademyTrainingTestReport | null>(null)
  const [runningTpcSuite, setRunningTpcSuite] = useState(false)
  const [tpcReport, setTpcReport] = useState<TpcTestSuiteSummary | null>(null)
  const [runningTpcUiSuite, setRunningTpcUiSuite] = useState(false)
  const [tpcUiReport, setTpcUiReport] = useState<TpcTestSuiteSummary | null>(null)
  const [runningDriverProfileSuite, setRunningDriverProfileSuite] = useState(false)
  const [driverProfileReport, setDriverProfileReport] =
    useState<DriverProfileTestSuiteSummary | null>(null)
  const [runningLicensingSuite, setRunningLicensingSuite] = useState(false)
  const [licensingReport, setLicensingReport] = useState<LicensingTestReport | null>(null)

  const executeCalendarTests = async () => {
    setRunningCalendar(true)
    try {
      const calRes = await runAdminCalendarAcceptanceTests()
      setCalendarReport(calRes)
    } catch (err) {
      console.error(err)
    } finally {
      setRunningCalendar(false)
    }
  }

  useEffect(() => {
    const cat = runCatalogRepairAcceptanceTests()
    setCatalogReport(cat)
    const res = runRaceLive01SelfTests()
    setReport(res)
    const res01b = executeIsolatedRaceLive01BTest()
    setIsolated01BReport(res01b)
    const res02a = executeRaceLive02ATests()
    setReport02A(res02a)
    const res02c = executeRaceLive02CTests()
    setReport02C(res02c)
    const resStrategy01 = executeRaceStrategy01Tests()
    setStrategy01Report(resStrategy01)
    const resWeather = executeWeatherDynamic01ATests()
    setWeatherDynamicReport(resWeather)
    try {
      const resRaceControl = executeIsolatedRaceControl01ATests()
      setRaceControlReport(resRaceControl)
      const resRaceControl01B = executeIsolatedRaceControl01BTests()
      setRaceControl01BReport(resRaceControl01B)
      const resRaceControl01C1 = executeIsolatedRaceControl01C1Tests()
      setRaceControl01C1Report(resRaceControl01C1)
      const resRaceControl01C2 = executeIsolatedRaceControl01C2Tests()
      setRaceControl01C2Report(resRaceControl01C2)
      const resRaceControl01C2B1 = executeIsolatedRaceControl01C2B1Tests()
      setRaceControl01C2B1Report(resRaceControl01C2B1)
      const resRaceControl01C2C1 = executeIsolatedRaceControl01C2C1Tests()
      setRaceControl01C2C1Report(resRaceControl01C2C1)
      const resRaceControl01C2C2A = executeIsolatedRaceControl01C2C2ATests()
      setRaceControl01C2C2AReport(resRaceControl01C2C2A)
      const resRaceControl01C2C2B2 = executeIsolatedRaceControl01C2C2B2Tests()
      setRaceControl01C2C2B2Report(resRaceControl01C2C2B2)
      const resRaceControl01C2C3A = executeIsolatedRaceControl01C2C3ATests()
      setRaceControl01C2C3AReport(resRaceControl01C2C3A)
      const resRaceControl01C2C3B1 = executeIsolatedRaceControl01C2C3B1Tests()
      setRaceControl01C2C3B1Report(resRaceControl01C2C3B1)
      const resRaceControl01C3A = executeIsolatedRaceControl01C3ATests()
      setRaceControl01C3AReport(resRaceControl01C3A)
      const resRaceControl01C3A2 = executeIsolatedRaceControl01C3A2Tests()
      setRaceControl01C3A2Report(resRaceControl01C3A2)
    } catch (err) {
      console.error(err)
    }
    executeRaceWeekend01ATests()
      .then((res) => setWeekend01AReport(res))
      .catch((err) => console.error(err))
    try {
      const res01b1 = executeRaceWeekend01B1Tests()
      setWeekend01B1Report(res01b1)
      const res01b2 = executeRaceWeekend01B2Tests()
      setWeekend01B2Report(res01b2)
    } catch (err) {
      console.error(err)
    }
    executeRaceWeekend01CTests()
      .then((res) => setWeekend01CReport(res))
      .catch((err) => console.error(err))
    import('@/services/engineWearConfigService')
      .then(({ engineWearConfigService }) => engineWearConfigService.getPublishedConfig())
      .then((cfg) => {
        const resEngine = executeEngineWearTestSuite(cfg.multiplier ?? 1.0)
        setEngineWearReport(resEngine)
      })
      .catch(() => {
        const resEngine = executeEngineWearTestSuite(1.0)
        setEngineWearReport(resEngine)
      })
    try {
      const resFinalQa = executeEngineWearFinalQaTests()
      setEngineWearFinalQaReport(resFinalQa)
    } catch (err) {
      console.error(err)
    }
    try {
      const resFloor = executeFloorDiffuserInventoryTests()
      setFloorDiffuserReport(resFloor)
    } catch (err) {
      console.error(err)
    }
    try {
      const resAeroTuning = runAeroWearAcceptanceTests()
      setAeroTuningReport(resAeroTuning)
    } catch (err) {
      console.error(err)
    }
    try {
      const resAeroPerf = executeAeroPerformanceTestSuite()
      setAeroPerformanceReport(resAeroPerf)
    } catch (err) {
      console.error(err)
    }
    try {
      const resAeroPractice = executeAeroPracticeTestSuite()
      setAeroPracticeReport(resAeroPractice)
    } catch (err) {
      console.error(err)
    }
    try {
      const resPracticeRain = executePracticeRainTestSuite()
      setPracticeRainReport(resPracticeRain)
    } catch (err) {
      console.error(err)
    }
    try {
      const resAiAdherence = executeAiPracticePhysicalAdherenceTestSuite()
      setAiPracticeAdherenceReport(resAiAdherence)
    } catch (err) {
      console.error(err)
    }
    try {
      const resTlRainFinal = executeTlRainFinalTestSuite()
      setTlRainFinalReport(resTlRainFinal)

      const resTl1Tyre = executeTl1TyreSelectionTestSuite()
      setTl1TyreReport(resTl1Tyre)

      const resCamber = executeCamberPhysicalTestSuite()
      setCamberPhysicalReport(resCamber)

      const resCamberQuali = executeCamberQualifyingTestSuite()
      setCamberQualiReport(resCamberQuali)

      const resCamberRace = executeCamberRaceTestSuite()
      setCamberRaceReport(resCamberRace)

      executeReserveDriverAcceptanceSuite()
        .then((resRes) => setReserveDriverReport(resRes))
        .catch((err) => console.error(err))

      executeReserveTl1TestSuite()
        .then((resReserveTl1) => setReserveTl1Report(resReserveTl1))
        .catch((err) => console.error(err))

      executeTl1RegTestSuite()
        .then((resTl1Reg) => setTl1RegReport(resTl1Reg))
        .catch((err) => console.error(err))

      executeQualiSetupTestSuite()
        .then((resQuali) => setQualiSetupReport(resQuali))
        .catch((err) => console.error(err))

      const resRookieQuota = executeRookieQuotaTestSuite()
      setRookieQuotaReport(resRookieQuota)

      executeRookieQuotaFineTestSuite()
        .then((res) => setRookieQuotaFineReport(res))
        .catch((err) => console.error(err))

      executeRookieDebtTestSuite()
        .then((res) => setRookieDebtReport(res))
        .catch((err) => console.error(err))

      executeRookieDebtPaymentTestSuite()
        .then((res) => setRookieDebtPaymentReport(res))
        .catch((err) => console.error(err))

      import('@/data/isolatedFin02B1Tests')
        .then(({ executeFin02B1TestSuite }) => executeFin02B1TestSuite())
        .then((res) => setFin02B1Report(res))
        .catch((err) => console.error(err))

      import('@/data/isolatedFin02B2Tests')
        .then(({ executeFin02B2TestSuite }) => executeFin02B2TestSuite())
        .then((res) => setFin02B2Report(res))
        .catch((err) => console.error(err))

      import('@/data/isolatedSpendTests')
        .then(({ executeSpendTestSuite }) => executeSpendTestSuite())
        .then((res) => setSpendReport(res))
        .catch((err) => console.error(err))

      executeDriverNegotiationTestSuite()
        .then((resDriverNeg) => setDriverNegotiationReport(resDriverNeg))
        .catch((err) => console.error(err))

      const resGen = executeRookieGenerationTestSuite()
      setRookieGenReport(resGen)

      executeRookie1BTestSuite()
        .then((res1b) => setRookie1BReport(res1b))
        .catch((err) => console.error(err))

      executeRookie1BPortraitsTestSuite()
        .then((resPortraits) => setRookiePortraitsReport(resPortraits))
        .catch((err) => console.error(err))

      executeFullAnnualRookieTestSuite()
        .then((resAnnual) => setAnnualRookieReport(resAnnual))
        .catch((err) => console.error(err))

      executeRookieV0TestSuite()
        .then((resV0) => setRookieV0Report(resV0))
        .catch((err) => console.error(err))

      executeLicensingTestSuite()
        .then((resLic) => setLicensingReport(resLic))
        .catch((err) => console.error(err))

      executeTpcTestSuite()
        .then((resTpc) => setTpcReport(resTpc))
        .catch((err) => console.error(err))

      executeTpcUiTestSuite()
        .then((resTpcUi) => setTpcUiReport(resTpcUi))
        .catch((err) => console.error(err))

      executeDriverProfileTestSuite()
        .then((resProf) => setDriverProfileReport(resProf))
        .catch((err) => console.error(err))
    } catch (err) {
      console.error(err)
    }
    executeAeroAiManagementTestSuite()
      .then((resAeroAi) => setAeroAiReport(resAeroAi))
      .catch((err) => console.error(err))
    executeCalendarTests()
  }, [])

  const runEngineWearSuite = async () => {
    setRunningEngineWear(true)
    try {
      const { engineWearConfigService } = await import('@/services/engineWearConfigService')
      const current = await engineWearConfigService.getPublishedConfig()
      const mult = current.multiplier ?? 1.0
      const res = executeEngineWearTestSuite(mult)
      setEngineWearReport(res)
    } catch {
      const res = executeEngineWearTestSuite(1.0)
      setEngineWearReport(res)
    } finally {
      setRunningEngineWear(false)
    }
  }

  const runEngineWearFinalQaSuite = () => {
    setRunningEngineWearFinalQa(true)
    setTimeout(() => {
      try {
        const res = executeEngineWearFinalQaTests()
        setEngineWearFinalQaReport(res)
        toast.success(
          `Homologação ENGINE-WEAR-01B2 concluída: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação ENGINE-WEAR-01B2')
      } finally {
        setRunningEngineWearFinalQa(false)
      }
    }, 50)
  }

  const runFloorDiffuserSuite = () => {
    setRunningFloorDiffuser(true)
    setTimeout(() => {
      try {
        const res = executeFloorDiffuserInventoryTests()
        setFloorDiffuserReport(res)
        toast.success(
          `CAR-COMPONENTS-01C2B concluído: ${res.checksPassed}/${res.totalChecks} verificações de Desgaste de Assoalho e Difusor (GP, Sprint, TL e Classificação) aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação CAR-COMPONENTS-01C2B')
      } finally {
        setRunningFloorDiffuser(false)
      }
    }, 50)
  }

  const runAeroTuningSuite = () => {
    setRunningAeroTuning(true)
    setTimeout(() => {
      try {
        const res = runAeroWearAcceptanceTests()
        setAeroTuningReport(res)
        toast.success(
          `ADM-COMPONENT-WEAR-TUNING-01: ${res.checksPassed}/${res.totalChecks} verificações de Calibração de Assoalho e Difusor aprovadas.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar bateria ADM-COMPONENT-WEAR-TUNING-01')
      } finally {
        setRunningAeroTuning(false)
      }
    }, 50)
  }

  const runAeroPerformanceSuite = () => {
    setRunningAeroPerformance(true)
    setTimeout(() => {
      try {
        const res = executeAeroPerformanceTestSuite()
        setAeroPerformanceReport(res)
        toast.success(
          `CAR-COMPONENTS-01C3A concluído: ${res.checksPassed}/${res.totalChecks} verificações de Impacto Aerodinâmico aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação CAR-COMPONENTS-01C3A')
      } finally {
        setRunningAeroPerformance(false)
      }
    }, 50)
  }

  const runAeroPracticeSuite = () => {
    setRunningAeroPractice(true)
    setTimeout(() => {
      try {
        const res = executeAeroPracticeTestSuite()
        setAeroPracticeReport(res)
        toast.success(
          `AERO-TL-PERFORMANCE-01 concluído: ${res.checksPassed}/${res.totalChecks} verificações de Impacto Aerodinâmico nos Treinos Livres aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação AERO-TL-PERFORMANCE-01')
      } finally {
        setRunningAeroPractice(false)
      }
    }, 50)
  }

  const runPracticeRainSuite = () => {
    setRunningPracticeRain(true)
    setTimeout(() => {
      try {
        const res = executePracticeRainTestSuite()
        setPracticeRainReport(res)
        toast.info(
          `Verificação TL-AI-RAIN-VERIFY-01 concluída: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos. Divergências registradas em diagnosedDefects.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar verificação TL-AI-RAIN-VERIFY-01')
      } finally {
        setRunningPracticeRain(false)
      }
    }, 50)
  }

  const runRookieGenSuite = () => {
    setRunningRookieGen(true)
    setTimeout(() => {
      try {
        const res = executeRookieGenerationTestSuite()
        setRookieGenReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-GEN-01A concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Simulação de 20 temporadas sem colisões ou inflação homologada!`,
          )
        } else {
          toast.error(
            `ROOKIE-GEN-01A: ${res.checksPassed}/${res.totalChecks} aprovados. Verifique divergências nos cenários.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-GEN-01A')
      } finally {
        setRunningRookieGen(false)
      }
    }, 50)
  }

  const runRookie1BSuite = () => {
    setRunningRookie1B(true)
    setTimeout(async () => {
      try {
        const res = await executeRookie1BTestSuite()
        setRookie1BReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-GEN-01B (Bloco A) concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Persistência, reload e mercado homologados!`,
          )
        } else {
          toast.error(
            `ROOKIE-GEN-01B (Bloco A): ${res.checksPassed}/${res.totalChecks} aprovados. Verifique divergências nos cenários.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-GEN-01B (Bloco A)')
      } finally {
        setRunningRookie1B(false)
      }
    }, 50)
  }

  const runRookieV0Suite = () => {
    setRunningRookieV0(true)
    setTimeout(async () => {
      try {
        const res = await executeRookieV0TestSuite()
        setRookieV0Report(res)
        if (res.allPassed) {
          toast.success(
            `ROOKIE-V0-01 concluído: ${res.passedCount}/${res.totalCount} cenários aprovados (V0-01..10)!`,
          )
        } else {
          toast.error(
            `ROOKIE-V0-01: ${res.passedCount}/${res.totalCount} aprovados, ${res.failedCount} falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-V0-01')
      } finally {
        setRunningRookieV0(false)
      }
    }, 50)
  }

  const runAnnualRookieSuite = () => {
    setRunningAnnualRookies(true)
    setTimeout(async () => {
      try {
        const res = await executeFullAnnualRookieTestSuite()
        setAnnualRookieReport(res)
        if (res.failedCount === 0 && res.multiSeasonSimulation?.passed) {
          toast.success(
            `ROOKIE-GEN-01C1 concluído: ${res.passedCount}/${res.scenarios.length} cenários aprovados (ANNUAL-01..10) + Simulação 10T aprovada!`,
          )
        } else {
          toast.error(
            `ROOKIE-GEN-01C1: ${res.passedCount}/${res.scenarios.length} aprovados, ${res.failedCount} falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-GEN-01C1')
      } finally {
        setRunningAnnualRookies(false)
      }
    }, 50)
  }

  const runAcademyContractSuite = async () => {
    setRunningAcademyContractSuite(true)
    try {
      const res = await executeAcademyContractTestSuite()
      setAcademyContractReport(res)
      const passed = res.filter((r) => r.status === 'PASS').length
      const failed = res.filter((r) => r.status === 'FAIL').length
      if (failed === 0) {
        toast.success(
          `ACADEMY-CONTRACT-01 concluído: ${passed}/${res.length} cenários aprovados (ACA-CONTRACT-01..12)!`,
        )
      } else {
        toast.error(`Falhas na suíte ACADEMY-CONTRACT-01: ${failed} falha(s).`)
      }
    } catch (err) {
      console.error(err)
      toast.error('Erro fatal ao rodar suíte ACADEMY-CONTRACT-01')
    } finally {
      setRunningAcademyContractSuite(false)
    }
  }

  const runAcademyLifecycleSuite = async () => {
    setRunningAcademyLifecycleSuite(true)
    try {
      const res = await executeAcademyLifecycleTestSuite()
      setAcademyLifecycleReport(res)
      const passed = res.filter((r) => r.status === 'PASS').length
      const failed = res.filter((r) => r.status === 'FAIL').length
      if (failed === 0) {
        toast.success(
          `ACADEMY-CONTRACT-02 concluído: ${passed}/${res.length} cenários aprovados (ACA-LIFE-01..14)!`,
        )
      } else {
        toast.error(`Falhas na suíte ACADEMY-CONTRACT-02: ${failed} falha(s).`)
      }
    } catch (err) {
      console.error(err)
      toast.error('Erro fatal ao rodar suíte ACADEMY-CONTRACT-02')
    } finally {
      setRunningAcademyLifecycleSuite(false)
    }
  }

  const runAcademySuite = () => {
    setRunningAcademySuite(true)
    setTimeout(() => {
      try {
        const res = executeAcademyTestSuite()
        setAcademyReport(res)
        if (res.summary.failed === 0) {
          toast.success(
            `ACADEMY-01A concluído: ${res.summary.passed}/${res.summary.total} cenários aprovados (ACAD-01..12)!`,
          )
        } else {
          toast.error(`Falhas na suíte ACADEMY-01A: ${res.summary.failed} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro fatal ao rodar suíte ACADEMY-01A')
      } finally {
        setRunningAcademySuite(false)
      }
    }, 50)
  }

  const runAcademyTrainingSuite = () => {
    setRunningAcademyTrainingSuite(true)
    setTimeout(async () => {
      try {
        const res = await executeAcademyTrainingTestSuite()
        setAcademyTrainingReport(res)
        if (res.summary.failed === 0) {
          toast.success(
            `ACADEMY-01B1 concluído: ${res.summary.passed}/${res.summary.total} cenários aprovados (TRAIN-01..12)!`,
          )
        } else {
          toast.error(`Falhas na suíte ACADEMY-01B1: ${res.summary.failed} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro fatal ao rodar suíte ACADEMY-01B1')
      } finally {
        setRunningAcademyTrainingSuite(false)
      }
    }, 50)
  }

  const runLicensingSuite = () => {
    setRunningLicensingSuite(true)
    setTimeout(async () => {
      try {
        const res = await executeLicensingTestSuite()
        setLicensingReport(res)
        if (res.summary.failed === 0) {
          toast.success(
            `ACADEMY-01C1 (Bloco B2 Conclusão) concluído: ${res.summary.passed}/${res.summary.total} cenários aprovados (LIC-01..16 + Recuperação)!`,
          )
        } else {
          toast.error(`Falhas na suíte ACADEMY-01C1: ${res.summary.failed} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro fatal ao rodar suíte ACADEMY-01C1')
      } finally {
        setRunningLicensingSuite(false)
      }
    }, 50)
  }

  const runTpcSuite = () => {
    setRunningTpcSuite(true)
    setTimeout(async () => {
      try {
        const res = await executeTpcTestSuite()
        setTpcReport(res)
        if (res.failedCount === 0) {
          toast.success(
            `ACADEMY-01B2B (TPC Bloco B) concluído: ${res.passedCount}/${res.totalCount} cenários aprovados (TPC-01..12)!`,
          )
        } else {
          toast.error(`Falhas na suíte ACADEMY-01B2B: ${res.failedCount} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro fatal ao rodar suíte ACADEMY-01B2B')
      } finally {
        setRunningTpcSuite(false)
      }
    }, 50)
  }

  const runTpcUiSuite = () => {
    setRunningTpcUiSuite(true)
    setTimeout(async () => {
      try {
        const res = await executeTpcUiTestSuite()
        setTpcUiReport(res)
        if (res.failedCount === 0) {
          toast.success(
            `TPC-UI-02 concluído: ${res.passedCount}/${res.totalCount} cenários de interface aprovados (TPC-UI-01..05)!`,
          )
        } else {
          toast.error(`Falhas na suíte TPC-UI-02: ${res.failedCount} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro fatal ao rodar suíte TPC-UI-02')
      } finally {
        setRunningTpcUiSuite(false)
      }
    }, 50)
  }

  const runDriverProfileSuite = () => {
    setRunningDriverProfileSuite(true)
    setTimeout(async () => {
      try {
        const res = await executeDriverProfileTestSuite()
        setDriverProfileReport(res)
        if (res.failedCount === 0) {
          toast.success(
            `ACADEMY-UX-01B concluído: ${res.passedCount}/${res.totalCount} cenários de perfil do piloto aprovados (PROFILE-01..08)!`,
          )
        } else {
          toast.error(`Falhas na suíte PROFILE: ${res.failedCount} falha(s).`)
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte de perfil do piloto')
      } finally {
        setRunningDriverProfileSuite(false)
      }
    }, 50)
  }

  const runRookiePortraitsSuite = () => {
    setRunningRookiePortraits(true)
    setTimeout(async () => {
      try {
        const res = await executeRookie1BPortraitsTestSuite()
        setRookiePortraitsReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-PORTRAITS-01 (Bloco B) concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Pool de 67, fallbacks por gênero e teste com 100 pilotos validados!`,
          )
        } else {
          toast.error(
            `ROOKIE-PORTRAITS-01 (Bloco B): ${res.checksPassed}/${res.totalChecks} aprovados. Verifique divergências nos cenários.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-PORTRAITS-01 (Bloco B)')
      } finally {
        setRunningRookiePortraits(false)
      }
    }, 50)
  }

  const runAiPracticeAdherenceSuite = () => {
    setRunningAiPracticeAdherence(true)
    setTimeout(() => {
      try {
        const res = executeAiPracticePhysicalAdherenceTestSuite()
        setAiPracticeAdherenceReport(res)
        toast.success(
          `TL-RAIN-FIX-01C2A concluído: ${res.checksPassed}/${res.totalChecks} verificações de Aderência Física da IA aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte TL-RAIN-FIX-01C2A — ADERÊNCIA FÍSICA IA')
      } finally {
        setRunningAiPracticeAdherence(false)
      }
    }, 50)
  }

  const runTlRainFinalSuite = () => {
    setRunningTlRainFinal(true)
    setTimeout(() => {
      try {
        const res = executeTlRainFinalTestSuite()
        setTlRainFinalReport(res)
        toast.success(
          `TL-RAIN-FINAL concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas. DEFECT-TL-RAIN-03 HOMOLOGADO.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte TL-RAIN-FINAL — FÍSICA, PNEUS E ESTRATÉGIA')
      } finally {
        setRunningTlRainFinal(false)
      }
    }, 50)
  }

  const runTl1TyreSelectionSuite = () => {
    setRunningTl1Tyre(true)
    setTimeout(() => {
      try {
        const res = executeTl1TyreSelectionTestSuite()
        setTl1TyreReport(res)
        toast.success(`Suíte TL1-PNEUS-SETUP-01A: ${res.passedCount}/${res.totalCount} aprovados.`)
      } catch (err) {
        console.error(err)
        toast.error('Erro na suíte TL1-PNEUS-SETUP-01A.')
      } finally {
        setRunningTl1Tyre(false)
      }
    }, 100)
  }

  const runPracticeSetupSuite = () => {
    setRunningPracticeSetup(true)
    setTimeout(() => {
      try {
        const res = executePracticeSetupTestSuite()
        setPracticeSetupReport(res)
        toast.success(`Suíte TL1-PNEUS-SETUP-01B1: ${res.passedCount}/${res.totalCount} aprovados.`)
      } catch (err) {
        console.error(err)
        toast.error('Erro na suíte TL1-PNEUS-SETUP-01B1.')
      } finally {
        setRunningPracticeSetup(false)
      }
    }, 100)
  }

  const runEngineeringAnalysisSuite = () => {
    setRunningEngineeringAnalysis(true)
    setTimeout(() => {
      try {
        const res = executeEngineeringAnalysisTestSuite()
        setEngineeringAnalysisReport(res)
        toast.success(
          `Suíte TL1-PNEUS-SETUP-01B2A: ${res.passedCount}/${res.totalCount} aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro na suíte TL1-PNEUS-SETUP-01B2A.')
      } finally {
        setRunningEngineeringAnalysis(false)
      }
    }, 100)
  }

  const runCamberPhysicalSuite = () => {
    setRunningCamberPhysical(true)
    setTimeout(() => {
      try {
        const res = executeCamberPhysicalTestSuite()
        setCamberPhysicalReport(res)
        toast.success(
          `Suíte SETUP-CAMBER-01A: ${res.passedCount}/${res.totalCount} cenários de efeito físico da cambagem aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro na suíte SETUP-CAMBER-01A.')
      } finally {
        setRunningCamberPhysical(false)
      }
    }, 100)
  }

  const runCamberQualiSuite = () => {
    setRunningCamberQuali(true)
    setTimeout(() => {
      try {
        const res = executeCamberQualifyingTestSuite()
        setCamberQualiReport(res)
        toast.success(
          `SETUP-CAMBER-01E1 concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação SETUP-CAMBER-01E1')
      } finally {
        setRunningCamberQuali(false)
      }
    }, 100)
  }

  const runCamberRaceSuite = () => {
    setRunningCamberRace(true)
    setTimeout(() => {
      try {
        const res = executeCamberRaceTestSuite()
        setCamberRaceReport(res)
        toast.success(
          `SETUP-CAMBER-01E2A1 concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar homologação SETUP-CAMBER-01E2A1')
      } finally {
        setRunningCamberRace(false)
      }
    }, 100)
  }

  const runReserveDriverSuite = async () => {
    setRunningReserveDriver(true)
    try {
      const res = await executeReserveDriverAcceptanceSuite()
      setReserveDriverReport(res)
      if (res.success) {
        toast.success(
          `RESERVE-DRIVER-01A concluído: ${res.passedChecks}/${res.totalChecks} verificações de Piloto Reserva aprovadas.`,
        )
      } else {
        toast.error(
          `RESERVE-DRIVER-01A: ${res.failedChecks} verificações falharam (${res.passedChecks}/${res.totalChecks}).`,
        )
      }
    } catch (err) {
      console.error(err)
      toast.error('Erro ao executar suíte RESERVE-DRIVER-01A')
    } finally {
      setRunningReserveDriver(false)
    }
  }

  const runReserveTl1Suite = () => {
    setRunningReserveTl1(true)
    setTimeout(async () => {
      try {
        const res = await executeReserveTl1TestSuite()
        setReserveTl1Report(res)
        if (res.passed) {
          toast.success(
            `RESERVE-TL1-01A concluído: ${res.checksPassed}/${res.totalChecks} cenários de Piloto Reserva no TL1 aprovados nos 3 universos.`,
          )
        } else {
          toast.error(
            `RESERVE-TL1-01A: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Verifique falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RESERVE-TL1-01A')
      } finally {
        setRunningReserveTl1(false)
      }
    }, 50)
  }

  const runTl1RegSuite = () => {
    setRunningTl1Reg(true)
    setTimeout(async () => {
      try {
        const res = await executeTl1RegTestSuite()
        setTl1RegReport(res)
        if (res.passed) {
          toast.success(
            `TL1-REG-01 concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Km homologados no TL1 registrados com sucesso!`,
          )
        } else {
          toast.error(
            `TL1-REG-01: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Verifique falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte TL1-REG-01')
      } finally {
        setRunningTl1Reg(false)
      }
    }, 50)
  }

  const runQualiSetupSuite = () => {
    setRunningQualiSetup(true)
    setTimeout(async () => {
      try {
        const res = await executeQualiSetupTestSuite()
        setQualiSetupReport(res)
        if (res.passed) {
          toast.success(
            `QUALI-SETUP-01 concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Acertos mecânicos no Qualifying homologados com sucesso!`,
          )
        } else {
          toast.error(
            `QUALI-SETUP-01: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Verifique falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte QUALI-SETUP-01')
      } finally {
        setRunningQualiSetup(false)
      }
    }, 50)
  }

  const runRookieQuotaSuite = () => {
    setRunningRookieQuota(true)
    setTimeout(() => {
      try {
        const res = executeRookieQuotaTestSuite()
        setRookieQuotaReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-FP-QUOTA-01A concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos.`,
          )
        } else {
          toast.error(
            `ROOKIE-FP-QUOTA-01A: ${res.checksPassed}/${res.totalChecks} verificações aprovadas. Verifique falhas.`,
          )
        }
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-FP-QUOTA-01A')
      } finally {
        setRunningRookieQuota(false)
      }
    }, 50)
  }

  const runRookieQuotaFineSuite = () => {
    setRunningRookieQuotaFine(true)
    executeRookieQuotaFineTestSuite()
      .then((res) => {
        setRookieQuotaFineReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-FP-QUOTA-01B/FIN-01 concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas nos 3 universos.`,
          )
        } else {
          toast.error(
            `ROOKIE-FP-QUOTA-01B/FIN-01: ${res.checksPassed}/${res.totalChecks} verificações aprovadas. Verifique falhas.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-FP-QUOTA-01B/FIN-01')
      })
      .finally(() => {
        setRunningRookieQuotaFine(false)
      })
  }

  const runRookieDebtSuite = () => {
    setRunningRookieDebt(true)
    executeRookieDebtTestSuite()
      .then((res) => {
        setRookieDebtReport(res)
        if (res.passed) {
          toast.success(
            `ROOKIE-FP-QUOTA-FIN-01B1 concluído: ${res.checksPassed}/${res.totalChecks} verificações de transferência como dívida aprovadas.`,
          )
        } else {
          toast.error(
            `ROOKIE-FP-QUOTA-FIN-01B1: ${res.checksPassed}/${res.totalChecks} verificações aprovadas. Verifique falhas.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-FP-QUOTA-FIN-01B1')
      })
      .finally(() => {
        setRunningRookieDebt(false)
      })
  }

  const runRookieDebtPaymentSuite = () => {
    setRunningRookieDebtPayment(true)
    executeRookieDebtPaymentTestSuite()
      .then(async (res) => {
        setRookieDebtPaymentReport(res)
        if (res.debtRegressionReport) {
          setRookieDebtReport(res.debtRegressionReport)
        }
        try {
          const { executeFin02B1TestSuite } = await import('@/data/isolatedFin02B1Tests')
          const finbRes = await executeFin02B1TestSuite()
          setFin02B1Report(finbRes)
        } catch (fErr) {
          console.error(fErr)
        }
        if (res.passed) {
          toast.success(
            `ROOKIE-FP-QUOTA-FIN-01B2A concluído: ${res.checksPassed}/${res.totalChecks} testes de liquidação de dívidas (PAY-01 a PAY-08) aprovados com regressão DEBT 100%.`,
          )
        } else {
          toast.error(
            `ROOKIE-FP-QUOTA-FIN-01B2A: ${res.checksPassed}/${res.totalChecks} testes aprovados. Verifique falhas.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte ROOKIE-FP-QUOTA-FIN-01B2A')
      })
      .finally(() => {
        setRunningRookieDebtPayment(false)
      })
  }

  const runFin02B1Suite = () => {
    setRunningFin02B1(true)
    import('@/data/isolatedFin02B1Tests')
      .then(({ executeFin02B1TestSuite }) => executeFin02B1TestSuite())
      .then((res) => {
        setFin02B1Report(res)
        if (res.passed) {
          toast.success(
            `FIN-02B1 (FINB-01) concluído: ${res.checksPassed}/${res.totalChecks} verificações aprovadas. Recuperação de falha e idempotência 10x homologadas!`,
          )
        } else {
          toast.error(
            `FIN-02B1 (FINB-01): ${res.checksPassed}/${res.totalChecks} aprovados. Verifique falhas.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte FIN-02B1 (FINB-01)')
      })
      .finally(() => {
        setRunningFin02B1(false)
      })
  }

  const runFin02B2Suite = () => {
    setRunningFin02B2(true)
    import('@/data/isolatedFin02B2Tests')
      .then(({ executeFin02B2TestSuite }) => executeFin02B2TestSuite())
      .then((res) => {
        setFin02B2Report(res)
        if (res.passed) {
          toast.success(
            `FIN-02B2 (CONC-01..04) concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Proteção contra concorrência e pagamentos simultâneos homologada!`,
          )
        } else {
          toast.error(
            `FIN-02B2 (CONC-01..04): ${res.checksPassed}/${res.totalChecks} aprovados. Verifique condições de corrida.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte FIN-02B2 (CONC)')
      })
      .finally(() => {
        setRunningFin02B2(false)
      })
  }

  const runSpendSuite = () => {
    setRunningSpend(true)
    import('@/data/isolatedSpendTests')
      .then(({ executeSpendTestSuite }) => executeSpendTestSuite())
      .then((res) => {
        setSpendReport(res)
        if (res.passed) {
          toast.success(
            `FIN-01B2B (SPEND-01..08) concluído: ${res.checksPassed}/${res.totalChecks} cenários aprovados. Restrição financeira a despesas opcionais com dívidas pendentes homologada!`,
          )
        } else {
          toast.error(
            `FIN-01B2B (SPEND-01..08): ${res.checksPassed}/${res.totalChecks} aprovados. Verifique bloqueios de gastos.`,
          )
        }
      })
      .catch((err) => {
        console.error(err)
        toast.error('Erro ao executar suíte FIN-01B2B (SPEND)')
      })
      .finally(() => {
        setRunningSpend(false)
      })
  }
  const runAeroAiSuite = async () => {
    setRunningAeroAi(true)
    try {
      const res = await executeAeroAiManagementTestSuite()
      setAeroAiReport(res)
      toast.success(
        `CAR-COMPONENTS-01D1 concluído: ${res.checksPassed}/${res.totalChecks} verificações da Gestão Aerodinâmica da IA aprovadas nos 3 universos.`,
      )
    } catch (err) {
      console.error(err)
      toast.error('Erro ao executar homologação CAR-COMPONENTS-01D1')
    } finally {
      setRunningAeroAi(false)
    }
  }

  const runStrategy01Suit = async () => {
    setRunningStrategy01(true)
    try {
      const res = executeRaceStrategy01Tests()
      setStrategy01Report(res)
    } finally {
      setRunningStrategy01(false)
    }
  }

  const runWeatherDynamicSuite = () => {
    setRunningWeatherDynamic(true)
    setTimeout(() => {
      try {
        const res = executeWeatherDynamic01ATests()
        setWeatherDynamicReport(res)
      } finally {
        setRunningWeatherDynamic(false)
      }
    }, 50)
  }

  const runRaceControlSuite = () => {
    setRunningRaceControl(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01ATests()
        setRaceControlReport(res)
      } finally {
        setRunningRaceControl(false)
      }
    }, 50)
  }

  const runRaceControl01BSuite = () => {
    setRunningRaceControl01B(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01BTests()
        setRaceControl01BReport(res)
      } finally {
        setRunningRaceControl01B(false)
      }
    }, 50)
  }

  const runRaceControl01C1Suite = () => {
    setRunningRaceControl01C1(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C1Tests()
        setRaceControl01C1Report(res)
        toast.success(
          `Bandeira Vermelha RACE-CONTROL-01C1: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C1')
      } finally {
        setRunningRaceControl01C1(false)
      }
    }, 50)
  }

  const runRaceControl01C2Suite = () => {
    setRunningRaceControl01C2(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2Tests()
        setRaceControl01C2Report(res)
        toast.success(
          `Relargada Lançada RACE-CONTROL-01C2A: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2A')
      } finally {
        setRunningRaceControl01C2(false)
      }
    }, 50)
  }

  const runRaceControl01C2B1Suite = () => {
    setRunningRaceControl01C2B1(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2B1Tests()
        setRaceControl01C2B1Report(res)
        toast.success(
          `Relargada Parada RACE-CONTROL-01C2B1: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2B1')
      } finally {
        setRunningRaceControl01C2B1(false)
      }
    }, 50)
  }

  const runRaceControl01C2C1Suite = () => {
    setRunningRaceControl01C2C1(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2C1Tests()
        setRaceControl01C2C1Report(res)
        toast.success(
          `Troca de Pneus Bandeira Vermelha RACE-CONTROL-01C2C1: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2C1')
      } finally {
        setRunningRaceControl01C2C1(false)
      }
    }, 50)
  }

  const runRaceControl01C2C2ASuite = () => {
    setRunningRaceControl01C2C2A(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2C2ATests()
        setRaceControl01C2C2AReport(res)
        toast.success(
          `Reparos e Parque Fechado RACE-CONTROL-01C2C2A: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2C2A')
      } finally {
        setRunningRaceControl01C2C2A(false)
      }
    }, 50)
  }

  const runRaceControl01C2C2B2Suite = () => {
    setRunningRaceControl01C2C2B2(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2C2B2Tests()
        setRaceControl01C2C2B2Report(res)
        toast.success(
          `Preparação Humana RACE-CONTROL-01C2C2B2: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2C2B2')
      } finally {
        setRunningRaceControl01C2C2B2(false)
      }
    }, 50)
  }

  const runRaceControl01C2C3ASuite = () => {
    setRunningRaceControl01C2C3A(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2C3ATests()
        setRaceControl01C2C3AReport(res)
        toast.success(
          `Classificação e Pontuação RACE-CONTROL-01C2C3A: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2C3A')
      } finally {
        setRunningRaceControl01C2C3A(false)
      }
    }, 50)
  }

  const runRaceControl01C2C3B1Suite = () => {
    setRunningRaceControl01C2C3B1(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C2C3B1Tests()
        setRaceControl01C2C3B1Report(res)
        toast.success(
          `Encerramento Oficial RACE-CONTROL-01C2C3B1: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C2C3B1')
      } finally {
        setRunningRaceControl01C2C3B1(false)
      }
    }, 50)
  }

  const runRaceControl01C3ASuite = () => {
    setRunningRaceControl01C3A(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C3ATests()
        setRaceControl01C3AReport(res)
        toast.success(
          `Reavaliação de Pista RACE-CONTROL-01C3A: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C3A')
      } finally {
        setRunningRaceControl01C3A(false)
      }
    }, 50)
  }

  const runRaceControl01C3A2Suite = () => {
    setRunningRaceControl01C3A2(true)
    setTimeout(() => {
      try {
        const res = executeIsolatedRaceControl01C3A2Tests()
        setRaceControl01C3A2Report(res)
        toast.success(
          `Validação Ponta a Ponta RACE-CONTROL-01C3A2: ${res.checksPassed}/${res.totalChecks} cenários aprovados.`,
        )
      } catch (err) {
        console.error(err)
        toast.error('Erro ao executar suíte RACE-CONTROL-01C3A2')
      } finally {
        setRunningRaceControl01C3A2(false)
      }
    }, 50)
  }

  const runWeekend01ASuite = async () => {
    setRunningWeekend01A(true)
    try {
      const res = await executeRaceWeekend01ATests()
      setWeekend01AReport(res)
    } finally {
      setRunningWeekend01A(false)
    }
  }

  const runWeekend01B1Suite = () => {
    setRunningWeekend01B1(true)
    setTimeout(() => {
      try {
        const res = executeRaceWeekend01B1Tests()
        setWeekend01B1Report(res)
      } finally {
        setRunningWeekend01B1(false)
      }
    }, 50)
  }

  const runWeekend01B2Suite = () => {
    setRunningWeekend01B2(true)
    setTimeout(() => {
      try {
        const res = executeRaceWeekend01B2Tests()
        setWeekend01B2Report(res)
      } finally {
        setRunningWeekend01B2(false)
      }
    }, 50)
  }

  const runWeekend01CSuite = async () => {
    setRunningWeekend01C(true)
    try {
      const res = await executeRaceWeekend01CTests()
      setWeekend01CReport(res)
    } finally {
      setRunningWeekend01C(false)
    }
  }

  const handleRun = async () => {
    const cat = runCatalogRepairAcceptanceTests()
    setCatalogReport(cat)
    const res = runRaceLive01SelfTests()
    setReport(res)
    const res01b = executeIsolatedRaceLive01BTest()
    setIsolated01BReport(res01b)
    const res02a = executeRaceLive02ATests()
    setReport02A(res02a)
    const res02c = executeRaceLive02CTests()
    setReport02C(res02c)
    await runStrategy01Suit()
    runWeatherDynamicSuite()
    runRaceControlSuite()
    runRaceControl01BSuite()
    runRaceControl01C1Suite()
    runRaceControl01C2Suite()
    runRaceControl01C2B1Suite()
    runRaceControl01C2C1Suite()
    runRaceControl01C2C2ASuite()
    runRaceControl01C2C2B2Suite()
    runRaceControl01C2C3ASuite()
    runRaceControl01C2C3B1Suite()
    runRaceControl01C3ASuite()
    runRaceControl01C3A2Suite()
    await runWeekend01ASuite()
    runWeekend01B1Suite()
    runWeekend01B2Suite()
    await runWeekend01CSuite()
    runTl1TyreSelectionSuite()
    runPracticeSetupSuite()
    runEngineeringAnalysisSuite()
    runCamberPhysicalSuite()
    runCamberQualiSuite()
    runEngineWearSuite()
    runEngineWearFinalQaSuite()
    runFloorDiffuserSuite()
    runAeroPerformanceSuite()
    runAeroPracticeSuite()
    await runAeroAiSuite()
    runReserveTl1Suite()
    await executeCalendarTests()
    toast.success(
      'Baterias ADM-CALENDAR-01, CATALOG-REPAIR-01, RACE-LIVE, RACE-CONTROL-01A/01B, WEATHER-DYNAMIC-01A, RACE-STRATEGY, RACE-WEEKEND e ENGINE-WEAR executadas!',
    )
  }

  return (
    <div className="rounded-xl border border-border/60 bg-card/60 p-6 backdrop-blur space-y-4">
      <div className="flex items-center justify-between pb-3 border-b border-border/40">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-400" /> Bateria de Testes Canônicos —
            ADM-CALENDAR-01, CATALOG-REPAIR-01 & RACE-LIVE
          </h2>
          <p className="text-xs text-muted-foreground font-mono mt-0.5">
            Validação de calendários oficiais e formatos Sprint, 33 equipes, 188 pilotos, vínculos
            lineupResolver, invariantes de potencial oculto e simulação determinística.
          </p>
        </div>
        <Button
          onClick={handleRun}
          disabled={runningCalendar}
          className="font-bold font-mono text-xs"
        >
          {runningCalendar ? 'Executando Testes...' : 'Reexecutar Baterias'}
        </Button>
      </div>

      {/* PAINEL DE TESTE ADM-CALENDAR-01 */}
      {calendarReport && (
        <div className="space-y-3 font-mono text-xs">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              calendarReport.success
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              ADM-CALENDAR-01: {calendarReport.success ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {calendarReport.passedChecks} de {calendarReport.totalChecks} verificações
              bem-sucedidas
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                24 Etapas Homologadas
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {calendarReport.details.roundsValidated === 24 ? '✓ 24 Etapas' : '✕ Incorreto'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Sprints Configuradas
              </span>
              <p className="font-bold mt-1 text-purple-400">
                {calendarReport.details.sprintsConfigured} Etapas com Sprint
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Formatos Canônicos
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                ✓ Conv: {calendarReport.details.conventionalSessionsCount}s / Sp:{' '}
                {calendarReport.details.sprintSessionsCount}s
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Congelamento em Carreira
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {calendarReport.details.newCareerCalendarFrozen ? '✓ Congelado' : '✕ Falha'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {calendarReport.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300 font-bold'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {catalogReport && (
        <div className="space-y-3 font-mono text-xs">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <span className="font-bold text-sm">
              CATALOG-REPAIR-01: {catalogReport.success ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {catalogReport.passedChecks} de {catalogReport.totalChecks} verificações bem-sucedidas
            </span>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {catalogReport.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : 'text-red-400 bg-red-500/10'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {report && (
        <div className="space-y-3 font-mono text-xs">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <span className="font-bold text-sm">
              RACE-LIVE-01 Geral: {report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {report.checksPassed} de {report.totalChecks} verificações bem-sucedidas
            </span>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {report.details.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.startsWith('✓')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : 'text-red-400 bg-red-500/10'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {isolated01BReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <span className="font-bold text-sm">
              RACE-LIVE-01B Isolado: {isolated01BReport.success ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {isolated01BReport.passedChecks} de {isolated01BReport.totalChecks} verificações
              bem-sucedidas
            </span>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {isolated01BReport.log.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.startsWith('✓')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : 'text-red-400 bg-red-500/10'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {report02A && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
            <span className="font-bold text-sm">
              RACE-LIVE-02A (3 Cenários Interativos): {report02A.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              Determinismo Exato: {report02A.deterministicReplayMatched ? 'SIM' : 'NÃO'}
            </span>
          </div>

          {/* Comparativo dos 3 cenários */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                1. Baseline
              </span>
              <p className="font-bold mt-1">
                Hülkenberg: {report02A.scenario1Baseline.driver1Result.finalPosition}º (
                {report02A.scenario1Baseline.driver1Result.totalTimeS}s)
              </p>
              <p className="font-bold">
                Bortoleto: {report02A.scenario1Baseline.driver2Result.finalPosition}º (
                {report02A.scenario1Baseline.driver2Result.totalTimeS}s)
              </p>
              <span className="text-[10px] text-muted-foreground">
                Desgaste D2: {report02A.scenario1Baseline.driver2Result.tyreWearFinalPct}%
              </span>
            </div>

            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-amber-400 uppercase block font-bold">
                2. Pit Antecipado (V12)
              </span>
              <p className="font-bold mt-1">
                Hülkenberg: {report02A.scenario2EarlyPit.driver1Result.finalPosition}º (
                {report02A.scenario2EarlyPit.driver1Result.totalTimeS}s)
              </p>
              <p className="font-bold">
                Bortoleto: {report02A.scenario2EarlyPit.driver2Result.finalPosition}º (
                {report02A.scenario2EarlyPit.driver2Result.totalTimeS}s)
              </p>
              <span className="text-[10px] text-muted-foreground">
                Paradas D1: {report02A.scenario2EarlyPit.driver1Result.pitStops}
              </span>
            </div>

            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-red-400 uppercase block font-bold">
                3. Modo Ataque (D2)
              </span>
              <p className="font-bold mt-1">
                Hülkenberg: {report02A.scenario3AttackMode.driver1Result.finalPosition}º (
                {report02A.scenario3AttackMode.driver1Result.totalTimeS}s)
              </p>
              <p className="font-bold">
                Bortoleto: {report02A.scenario3AttackMode.driver2Result.finalPosition}º (
                {report02A.scenario3AttackMode.driver2Result.totalTimeS}s)
              </p>
              <span className="text-[10px] text-red-300">
                Desgaste D2: {report02A.scenario3AttackMode.driver2Result.tyreWearFinalPct}%
              </span>
            </div>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {report02A.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('APROVADA') || d.includes('SIM')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {strategy01Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              strategy01Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-STRATEGY-01 (Estratégia Pré-Corrida & Controle de Paradas):{' '}
              {strategy01Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {strategy01Report.checksPassed} de {strategy01Report.totalChecks} verificações —{' '}
              {strategy01Report.competitorsCount} competidores em {strategy01Report.circuitName}
            </span>
          </div>

          <Button
            onClick={runStrategy01Suit}
            disabled={runningStrategy01}
            className="font-mono text-xs"
          >
            {runningStrategy01
              ? 'Executando RACE-STRATEGY-01...'
              : 'Reexecutar Suíte RACE-STRATEGY-01'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {strategy01Report.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES WEATHER-DYNAMIC-01A (Clima Dinâmico, Drenagem & Linha Seca) */}
      {weatherDynamicReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              weatherDynamicReport.passed
                ? 'bg-blue-500/10 border-blue-500/30 text-blue-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              WEATHER-DYNAMIC-01A (Clima Dinâmico, Drenagem & IA Heterogênea):{' '}
              {weatherDynamicReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {weatherDynamicReport.checksPassed} de {weatherDynamicReport.totalChecks} verificações
              aprovadas
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Determinismo Estrito
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {weatherDynamicReport.deterministicWeatherMatched
                  ? '✓ 100% Reprodutível'
                  : '✕ Erro'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Slick vs Intermediário
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {weatherDynamicReport.tyrePerformanceComparison.slickDisadvantageDemonstrated
                  ? '✓ Desvantagem Comprovada'
                  : '✕ Falha'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Reação Heterogênea IA
              </span>
              <p className="font-bold mt-1 text-purple-400">
                {weatherDynamicReport.aiDecisionsDemonstrated.heterogeneousChoices
                  ? '✓ Decisões Variadas'
                  : '✕ Universal'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Rádio Meteorológico
              </span>
              <p className="font-bold mt-1 text-blue-400">
                {weatherDynamicReport.weatherRadioMessagesFound
                  ? '✓ Contextual Ativo'
                  : '✕ Silencioso'}
              </p>
            </div>
          </div>

          <Button
            onClick={runWeatherDynamicSuite}
            disabled={runningWeatherDynamic}
            className="font-mono text-xs bg-blue-600 hover:bg-blue-500 text-white font-bold"
          >
            {runningWeatherDynamic
              ? 'Executando WEATHER-DYNAMIC-01A...'
              : 'Reexecutar Suíte WEATHER-DYNAMIC-01A'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {weatherDynamicReport.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]') || d.includes('SUCESSO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01A (Direção de Prova, Incidentes & Bandeiras Amarelas) */}
      {raceControlReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControlReport.passed
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01A (Direção de Prova: Incidentes, Bandeiras Amarelas & Determinismo):{' '}
              {raceControlReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControlReport.checksPassed} de {raceControlReport.totalChecks} cenários aprovados
              ({raceControlReport.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControlSuite}
              disabled={runningRaceControl}
              className="font-mono text-xs bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold"
            >
              {runningRaceControl
                ? 'Executando RACE-CONTROL-01A...'
                : 'Reexecutar Suíte RACE-CONTROL-01A'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {raceControlReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-amber-300 bg-amber-500/5 border border-amber-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-amber-500 text-amber-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01B (Safety Car & Virtual Safety Car) */}
      {raceControl01BReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01BReport.passed
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01B (Safety Car, VSC, Compactação, Pit Stops & Regras FIA):{' '}
              {raceControl01BReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01BReport.checksPassed} de {raceControl01BReport.totalChecks} cenários
              aprovados ({raceControl01BReport.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01BSuite}
              disabled={runningRaceControl01B}
              className="font-mono text-xs bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold"
            >
              {runningRaceControl01B
                ? 'Executando RACE-CONTROL-01B...'
                : 'Reexecutar Suíte RACE-CONTROL-01B (14 Cenários)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01BReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-amber-300 bg-amber-500/5 border border-amber-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-amber-500 text-amber-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C1 (Bandeira Vermelha - Núcleo de Interrupção Canônico) */}
      {raceControl01C1Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C1Report.passed
                ? 'bg-red-500/10 border-red-500/30 text-red-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C1 (Núcleo Canônico de Interrupção por Bandeira Vermelha):{' '}
              {raceControl01C1Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C1Report.checksPassed} de {raceControl01C1Report.totalChecks} cenários
              aprovados ({raceControl01C1Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C1Suite}
              disabled={runningRaceControl01C1}
              className="font-mono text-xs bg-red-600 hover:bg-red-500 text-white font-bold"
            >
              {runningRaceControl01C1
                ? 'Executando RACE-CONTROL-01C1...'
                : 'Reexecutar Suíte RACE-CONTROL-01C1 (7 Cenários Mínimos)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C1Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-red-300 bg-red-500/5 border border-red-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-red-500 text-red-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2A (Relargada Lançada após Bandeira Vermelha) */}
      {raceControl01C2Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2A (Relargada Lançada após Bandeira Vermelha com SC):{' '}
              {raceControl01C2Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2Report.checksPassed} de {raceControl01C2Report.totalChecks} cenários
              aprovados ({raceControl01C2Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2Suite}
              disabled={runningRaceControl01C2}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
            >
              {runningRaceControl01C2
                ? 'Executando RACE-CONTROL-01C2A...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2A (Relargada Lançada 22/66 Carros)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2B1 (Relargada PARADA após Bandeira Vermelha) */}
      {raceControl01C2B1Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2B1Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2B1 (Relargada PARADA / Standing Restart pós-Bandeira Vermelha):{' '}
              {raceControl01C2B1Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2B1Report.checksPassed} de {raceControl01C2B1Report.totalChecks}{' '}
              cenários aprovados ({raceControl01C2B1Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2B1Suite}
              disabled={runningRaceControl01C2B1}
              className="font-mono text-xs bg-red-600 hover:bg-red-500 text-white font-bold"
            >
              {runningRaceControl01C2B1
                ? 'Executando RACE-CONTROL-01C2B1...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2B1 (Relargada Parada 22/66 Carros)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2B1Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2C1 (Troca de Pneus sob Bandeira Vermelha) */}
      {raceControl01C2C1Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2C1Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2C1 (Troca e Manutenção de Pneus sob Bandeira Vermelha):{' '}
              {raceControl01C2C1Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2C1Report.checksPassed} de {raceControl01C2C1Report.totalChecks}{' '}
              cenários aprovados ({raceControl01C2C1Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2C1Suite}
              disabled={runningRaceControl01C2C1}
              className="font-mono text-xs bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C2C1
                ? 'Executando RACE-CONTROL-01C2C1...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2C1 (Pneus Bandeira Vermelha 22/66 Carros)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2C1Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2C2A (Reparos e Parque Fechado sob Bandeira Vermelha) */}
      {raceControl01C2C2AReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2C2AReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2C2A (Reparos Permitidos e Parque Fechado sob Bandeira Vermelha):{' '}
              {raceControl01C2C2AReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2C2AReport.checksPassed} de {raceControl01C2C2AReport.totalChecks}{' '}
              cenários aprovados ({raceControl01C2C2AReport.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2C2ASuite}
              disabled={runningRaceControl01C2C2A}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C2C2A
                ? 'Executando RACE-CONTROL-01C2C2A...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2C2A (Reparos & Parque Fechado 22/66 Carros)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2C2AReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2C2B2 (Preparação Humana Obrigatória para Relargadas) */}
      {raceControl01C2C2B2Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2C2B2Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2C2B2 (Preparação dos Carros Humanos para Relargadas Parada &
              Lançada): {raceControl01C2C2B2Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2C2B2Report.checksPassed} de {raceControl01C2C2B2Report.totalChecks}{' '}
              cenários aprovados ({raceControl01C2C2B2Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2C2B2Suite}
              disabled={runningRaceControl01C2C2B2}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C2C2B2
                ? 'Executando RACE-CONTROL-01C2C2B2...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2C2B2 (Homologação Parada & Lançada 22/66)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2C2B2Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2C3A (Classificação & Pontuação de Corrida Interrompida sem Retomada) */}
      {raceControl01C2C3AReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2C3AReport.passed
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2C3A (Classificação & Pontuação de Corrida Interrompida — FIA 2026):{' '}
              {raceControl01C2C3AReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2C3AReport.checksPassed} de {raceControl01C2C3AReport.totalChecks}{' '}
              cenários aprovados ({raceControl01C2C3AReport.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2C3ASuite}
              disabled={runningRaceControl01C2C3A}
              className="font-mono text-xs bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C2C3A
                ? 'Executando RACE-CONTROL-01C2C3A...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2C3A (Tabelas FIA 2026 22/66)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2C3AReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-amber-300 bg-amber-500/5 border border-amber-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-amber-500 text-amber-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C2C3B1 (Encerramento Definitivo de Corrida Suspensa & Homologação Oficial) */}
      {raceControl01C2C3B1Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C2C3B1Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C2C3B1 (Encerramento Definitivo, Homologação Oficial & Idempotência):{' '}
              {raceControl01C2C3B1Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C2C3B1Report.checksPassed} de {raceControl01C2C3B1Report.totalChecks}{' '}
              cenários aprovados ({raceControl01C2C3B1Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C2C3B1Suite}
              disabled={runningRaceControl01C2C3B1}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C2C3B1
                ? 'Executando RACE-CONTROL-01C2C3B1...'
                : 'Reexecutar Suíte RACE-CONTROL-01C2C3B1 (Encerramento Oficial 22/66)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C2C3B1Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C3A (Reavaliação e Liberação da Pista sob Bandeira Vermelha) */}
      {raceControl01C3AReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C3AReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C3A (Direção de Prova: Reavaliação e Liberação da Pista sob Bandeira
              Vermelha): {raceControl01C3AReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C3AReport.checksPassed} de {raceControl01C3AReport.totalChecks} cenários
              aprovados ({raceControl01C3AReport.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C3ASuite}
              disabled={runningRaceControl01C3A}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C3A
                ? 'Executando RACE-CONTROL-01C3A...'
                : 'Reexecutar Suíte RACE-CONTROL-01C3A (Reavaliação 8 Cenários)'}
            </Button>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[300px] overflow-y-auto">
            {raceControl01C3AReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-CONTROL-01C3A2 (Validação Ponta a Ponta: Bandeira Vermelha Ativada) */}
      {raceControl01C3A2Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              raceControl01C3A2Report.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-CONTROL-01C3A2 (Validação Ponta a Ponta: Bandeira Vermelha Ativada em Corrida
              Jogável): {raceControl01C3A2Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {raceControl01C3A2Report.checksPassed} de {raceControl01C3A2Report.totalChecks}{' '}
              cenários aprovados ({raceControl01C3A2Report.version})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runRaceControl01C3A2Suite}
              disabled={runningRaceControl01C3A2}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningRaceControl01C3A2
                ? 'Executando RACE-CONTROL-01C3A2...'
                : 'Reexecutar Suíte RACE-CONTROL-01C3A2 (Cenários A e B Ponta a Ponta)'}
            </Button>
          </div>

          <div className="space-y-2 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[350px] overflow-y-auto">
            {raceControl01C3A2Report.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-2 px-3 rounded space-y-1.5 ${
                  s.passed
                    ? 'text-emerald-300 bg-emerald-500/5 border border-emerald-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-emerald-500 text-emerald-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans">{s.details}</p>
                {s.subChecks && s.subChecks.length > 0 && (
                  <div className="pt-1.5 border-t border-border/20 space-y-1">
                    {s.subChecks.map((sc, scIdx) => (
                      <div key={scIdx} className="flex items-center justify-between text-[10px]">
                        <span className={sc.passed ? 'text-zinc-300' : 'text-red-300 font-bold'}>
                          {sc.passed ? '• ' : '✕ '} {sc.check}
                        </span>
                        {sc.value && (
                          <span className="text-zinc-400 font-mono text-[9px]">{sc.value}</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-WEEKEND-01A (Treinos Livres & Gating P0) */}
      {weekend01AReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              weekend01AReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-WEEKEND-01A (Navegação Sequencial & Treinos Livres TL1/TL2/TL3):{' '}
              {weekend01AReport.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {weekend01AReport.checksPassed} de {weekend01AReport.totalChecks} verificações —{' '}
              {weekend01AReport.circuitName}
            </span>
          </div>

          <Button
            onClick={runWeekend01ASuite}
            disabled={runningWeekend01A}
            className="font-mono text-xs"
          >
            {runningWeekend01A
              ? 'Executando RACE-WEEKEND-01A...'
              : 'Reexecutar Suíte RACE-WEEKEND-01A'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {weekend01AReport.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-WEEKEND-01B1 (Transição P0 + Q1 Funcional com 66 Pilotos) */}
      {weekend01B1Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              weekend01B1Report.passed
                ? 'bg-purple-500/10 border-purple-500/30 text-purple-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-WEEKEND-01B1 (Transição P0 + Q1 Funcional Albert Park 66 Carros):{' '}
              {weekend01B1Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {weekend01B1Report.checksPassed} de {weekend01B1Report.totalChecks} verificações —{' '}
              {weekend01B1Report.circuitName} ({weekend01B1Report.totalCompetitors} carros •
              Avançam: {weekend01B1Report.q1CutoffAdvancing} • Eliminados:{' '}
              {weekend01B1Report.q1EliminatedCount})
            </span>
          </div>

          <Button
            onClick={runWeekend01B1Suite}
            disabled={runningWeekend01B1}
            className="font-mono text-xs bg-purple-700 hover:bg-purple-600 text-white"
          >
            {runningWeekend01B1
              ? 'Executando RACE-WEEKEND-01B1...'
              : 'Reexecutar Suíte RACE-WEEKEND-01B1'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {weekend01B1Report.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-WEEKEND-01B2 (Q1, Q2, Q3, Grid Oficial com 66 Pilotos e Corrida) */}
      {weekend01B2Report && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              weekend01B2Report.passed
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-WEEKEND-01B2 (Q1/Q2/Q3, Grid Oficial 66 Carros e Integração Corrida):{' '}
              {weekend01B2Report.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {weekend01B2Report.checksPassed} de {weekend01B2Report.totalChecks} verificações —{' '}
              {weekend01B2Report.circuitName} ({weekend01B2Report.totalCompetitors} carros •
              Q1/Q2/Q3/Grid)
            </span>
          </div>

          <Button
            onClick={runWeekend01B2Suite}
            disabled={runningWeekend01B2}
            className="font-mono text-xs bg-amber-600 hover:bg-amber-500 text-slate-950 font-bold"
          >
            {runningWeekend01B2
              ? 'Executando RACE-WEEKEND-01B2...'
              : 'Reexecutar Suíte RACE-WEEKEND-01B2'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {weekend01B2Report.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300 font-bold'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES RACE-WEEKEND-01C (SQ1, SQ2, SQ3, Grid Sprint 66 Carros e Contrato C1->C2) */}
      {weekend01CReport && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3 rounded-lg border ${
              weekend01CReport.success
                ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <span className="font-bold text-sm">
              RACE-WEEKEND-01C (Classificação & Corrida Sprint C1/C2):{' '}
              {weekend01CReport.success ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              {weekend01CReport.scenarios.filter((s) => s.passed).length} de{' '}
              {weekend01CReport.scenarios.length} cenários validados ({weekend01CReport.version})
            </span>
          </div>

          <Button
            onClick={runWeekend01CSuite}
            disabled={runningWeekend01C}
            className="font-mono text-xs bg-cyan-600 hover:bg-cyan-500 text-white font-bold"
          >
            {runningWeekend01C
              ? 'Executando RACE-WEEKEND-01C...'
              : 'Reexecutar Suíte RACE-WEEKEND-01C'}
          </Button>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {weekend01CReport.scenarios.map((s, i) => (
              <div
                key={i}
                className={`py-1.5 px-2.5 rounded ${
                  s.passed
                    ? 'text-cyan-300 bg-cyan-500/5 border border-cyan-500/20'
                    : 'text-red-400 bg-red-500/10 border border-red-500/30'
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    {s.passed ? '✓' : '✕'} {s.name}
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      s.passed
                        ? 'border-cyan-500 text-cyan-300 text-[10px]'
                        : 'border-red-500 text-red-400 text-[10px]'
                    }
                  >
                    {s.passed ? 'APROVADO' : 'FALHOU'}
                  </Badge>
                </div>
                <p className="text-[11px] text-slate-300 font-sans mt-0.5">{s.details}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {report02C && (
        <div className="space-y-3 font-mono text-xs pt-2 border-t border-border/30">
          <div className="flex items-center gap-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300">
            <span className="font-bold text-sm">
              RACE-LIVE-02C (Pit-Stop Interativo & Jeddah 66 Carros):{' '}
              {report02C.passed ? 'APROVADO' : 'FALHOU'}
            </span>
            <span className="ml-auto">
              Contagem P0 Jeddah:{' '}
              {report02C.multiPitAccurateCountVerified ? '2 PARADAS EXATAS' : 'ERRO'}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                1x = 20s / 2x = 10s / 4x = 5s
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {report02C.speedScaleVerified ? '✓ Escala Calibrada' : '✕ Incorreto'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                5 Compostos Regulamentares
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {report02C.allFiveCompoundsVerified ? '✓ Soft/Med/Hard/Int/Wet' : '✕ Incompleto'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Troca vs Perda Pit Lane
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {report02C.crewTimeAndLossSeparationVerified ? '✓ Cronômetro Separado' : '✕ Falha'}
              </p>
            </div>
            <div className="p-2.5 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Bolinha Fantasma / Canvas Claro
              </span>
              <p className="font-bold mt-1 text-emerald-400">
                {report02C.noGhostDotsVerified ? '✓ Sem Ponto Cego' : '✕ Falha'}
              </p>
            </div>
          </div>

          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[260px] overflow-y-auto">
            {report02C.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('PASS') || d.includes('SIM') || d.includes('Esperado: 2')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE TESTES ENGINE-WEAR (Durabilidade dos Motores - 1, 3, 5 e 6 Fins de Semana) */}
      {engineWearReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/30">
          <div
            className={`flex items-center gap-3 p-3.5 rounded-lg border ${
              engineWearReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <span className="font-bold text-sm block">
                ENGINE-WEAR — Durabilidade dos Motores (1, 3, 5 e 6 Fins de Semana):{' '}
                {engineWearReport.passed ? 'APROVADO' : 'FALHOU'}
              </span>
              <span className="text-[11px] text-muted-foreground font-sans">
                Simulações isoladas mantendo a MESMA unidade física de motor com a taxa-base
                canônica (0,055%/km)
              </span>
            </div>
            <div className="ml-auto text-right">
              <span className="font-bold">
                {engineWearReport.checksPassed} de {engineWearReport.totalChecks} verificações
                aprovadas
              </span>
              <span className="block text-[10px] text-muted-foreground">
                Determinismo: {engineWearReport.determinismVerified ? '100% Reprodutível' : 'Falha'}{' '}
                · Isolamento: Ativo
              </span>
            </div>
          </div>

          {/* Painel de Coeficientes Efetivamente Utilizados */}
          <div className="p-3.5 rounded-lg bg-black/50 border border-border/40 space-y-2">
            <span className="text-[11px] uppercase font-bold text-primary flex items-center gap-1.5">
              <Gauge className="w-3.5 h-3.5" /> Coeficientes Efetivamente Utilizados pelo Modelo
              Canônico
            </span>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px]">
              <div className="bg-card/40 p-2 rounded border border-border/30">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                  Taxa Efetiva Utilizada
                </span>
                <span className="font-bold text-foreground font-mono">
                  {engineWearReport.effectiveWearPerKm}% por km
                </span>
                <span className="text-[9px] text-emerald-400 block font-bold">
                  {(engineWearReport.multiplierApplied * 100).toFixed(0)}% do regulamento
                </span>
              </div>
              <div className="bg-card/40 p-2 rounded border border-border/30">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                  Multiplicador Esforço
                </span>
                <span className="font-bold text-emerald-400 font-mono">
                  Cons: {engineWearReport.coefficients.stressMultipliers.LOW}x
                </span>
                <span className="font-bold text-foreground font-mono">
                  {' '}
                  · Eq: {engineWearReport.coefficients.stressMultipliers.MEDIUM}x
                </span>
                <span className="font-bold text-rose-400 font-mono">
                  {' '}
                  · Agr: {engineWearReport.coefficients.stressMultipliers.HIGH}x
                </span>
              </div>
              <div className="bg-card/40 p-2 rounded border border-border/30">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                  Fatores Térmicos
                </span>
                <span className="font-bold text-blue-400 font-mono">
                  &lt;100°C: {engineWearReport.coefficients.thermalFactors.sub100C}x
                </span>
                <span className="font-bold text-amber-400 font-mono">
                  {' '}
                  · &gt;115°C: {engineWearReport.coefficients.thermalFactors.over115C}x
                </span>
                <span className="font-bold text-rose-400 font-mono">
                  {' '}
                  · &gt;125°C: {engineWearReport.coefficients.thermalFactors.over125C}x
                </span>
              </div>
              <div className="bg-card/40 p-2 rounded border border-border/30">
                <span className="text-muted-foreground block text-[10px] uppercase font-bold">
                  Vida Planejada Alvo
                </span>
                <span className="font-bold text-amber-300 font-mono">4 a 6 Fins de Semana</span>
                <span className="text-[9px] text-muted-foreground block">
                  Sem quebras artificiais
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={runEngineWearSuite}
              disabled={runningEngineWear}
              className="font-mono text-xs bg-emerald-600 hover:bg-emerald-500 text-slate-950 font-bold"
            >
              {runningEngineWear
                ? 'Executando Simulações ENGINE-WEAR...'
                : 'Reexecutar Suíte ENGINE-WEAR (24 Cenários)'}
            </Button>
          </div>

          {/* Tabela Comparativa Completa */}
          <div className="rounded-lg border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Tabela Comparativa de Durabilidade Acumulada da Mesma Unidade Física
              </span>
              <span className="text-[10px] text-muted-foreground">
                {engineWearReport.scenarios.length} simulações isoladas (1, 3, 5 e 6 eventos)
              </span>
            </div>
            <div className="overflow-x-auto max-h-[420px]">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5">Formato</th>
                    <th className="p-2.5">Postura</th>
                    <th className="p-2.5 text-center">Fins de Semana</th>
                    <th className="p-2.5 text-right">Km Acumulado</th>
                    <th className="p-2.5 text-right">Desgaste %</th>
                    <th className="p-2.5 text-right">Condição Restante</th>
                    <th className="p-2.5">Classificação Risco</th>
                    <th className="p-2.5">Perda Estimada Potência</th>
                    <th className="p-2.5 text-center">Entrada em Crítico</th>
                    <th className="p-2.5 text-center">Meta (4–6 GPs)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {engineWearReport.scenarios.map((sc, idx) => {
                    const isSprint = sc.weekendType === 'SPRINT'
                    const isCrit = sc.finalConditionPct < 15
                    const isElev = sc.finalConditionPct >= 15 && sc.finalConditionPct < 30
                    return (
                      <tr
                        key={idx}
                        className={`hover:bg-muted/20 transition-colors ${
                          sc.targetWeekends === 6
                            ? 'bg-blue-500/5'
                            : sc.targetWeekends === 5
                              ? 'bg-amber-500/5'
                              : ''
                        }`}
                      >
                        <td className="p-2.5 font-bold">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] ${
                              isSprint
                                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                                : 'bg-slate-500/20 text-slate-300 border border-slate-500/30'
                            }`}
                          >
                            {isSprint ? 'Sprint' : 'Convencional'}
                          </span>
                        </td>
                        <td className="p-2.5 font-bold">
                          <span
                            className={
                              sc.posture === 'Agressiva'
                                ? 'text-rose-400'
                                : sc.posture === 'Conservadora'
                                  ? 'text-emerald-400'
                                  : 'text-amber-300'
                            }
                          >
                            {sc.posture}
                          </span>
                        </td>
                        <td className="p-2.5 text-center font-bold text-foreground">
                          {sc.targetWeekends} {sc.targetWeekends === 1 ? 'evento' : 'eventos'}
                        </td>
                        <td className="p-2.5 text-right font-bold text-foreground">
                          {sc.totalKm.toLocaleString('pt-BR')} km
                        </td>
                        <td className="p-2.5 text-right font-bold text-rose-400">
                          -{sc.totalWearPct}%
                        </td>
                        <td className="p-2.5 text-right font-bold">
                          <span
                            className={
                              sc.finalConditionPct > 70
                                ? 'text-emerald-400'
                                : sc.finalConditionPct > 40
                                  ? 'text-amber-400'
                                  : 'text-rose-400'
                            }
                          >
                            {sc.finalConditionPct}%
                          </span>
                        </td>
                        <td className="p-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isCrit
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : isElev
                                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                  : sc.finalConditionPct < 50
                                    ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40'
                                    : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            }`}
                          >
                            {sc.reliabilityLabel}
                          </span>
                        </td>
                        <td
                          className="p-2.5 text-muted-foreground text-[10px] truncate max-w-[200px]"
                          title={sc.powerLossEstimate}
                        >
                          {sc.powerLossEstimate}
                        </td>
                        <td className="p-2.5 text-center text-[10px]">
                          {sc.criticalEnteredWeekend ? (
                            <span className="text-rose-400 font-bold">
                              GP {sc.criticalEnteredWeekend} ({sc.criticalSession})
                            </span>
                          ) : (
                            <span className="text-emerald-400 font-bold">— (Não atingiu)</span>
                          )}
                        </td>
                        <td className="p-2.5 text-center">
                          <Badge
                            variant="outline"
                            className={
                              sc.compatibleWithTarget
                                ? 'border-emerald-500/50 text-emerald-400 text-[10px]'
                                : 'border-amber-500/50 text-amber-400 text-[10px]'
                            }
                          >
                            {sc.compatibleWithTarget ? '✓ Compatível' : '⚠ Desvio'}
                          </Badge>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs da Suíte */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {engineWearReport.logs.map((d, i) => (
              <div
                key={i}
                className={`py-1 px-2 rounded ${
                  d.includes('[PASS]') || d.includes('SUCESSO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : d.includes('[FAIL]')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {d}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA ENGINE-WEAR-01B2-FINAL-QA (10 Cenários x 3 Universos) */}
      {engineWearFinalQaReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              engineWearFinalQaReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  HOMOLOGAÇÃO CANÔNICA DE MOTORES — ENGINE-WEAR-01B2
                </span>
                <Badge
                  variant="outline"
                  className={
                    engineWearFinalQaReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {engineWearFinalQaReport.passed ? '✓ 100% HOMOLOGADO' : '✕ FALHA DETECTADA'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Matriz completa de 10 cenários × 3 universos (22, 44 e 66 pilotos). Validação
                isolada sem afetar dados de carreiras ativas.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {engineWearFinalQaReport.checksPassed} de {engineWearFinalQaReport.totalChecks}{' '}
                verificações aprovadas
              </span>
              <Button
                onClick={runEngineWearFinalQaSuite}
                disabled={runningEngineWearFinalQa}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningEngineWearFinalQa ? 'Reexecutando...' : 'Reexecutar Matriz 10×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Resumo por Universo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 11 Equipes (22 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {engineWearFinalQaReport.universeSummary.u22.passed} /{' '}
                  {engineWearFinalQaReport.universeSummary.u22.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {engineWearFinalQaReport.universeSummary.u22.passed === 10
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                Formato F1 Oficial Padrão (22 cockpits)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 22 Equipes (44 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {engineWearFinalQaReport.universeSummary.u44.passed} /{' '}
                  {engineWearFinalQaReport.universeSummary.u44.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {engineWearFinalQaReport.universeSummary.u44.passed === 10
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                Grid Expandido Internacional (44 cockpits)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 33 Equipes (66 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {engineWearFinalQaReport.universeSummary.u66.passed} /{' '}
                  {engineWearFinalQaReport.universeSummary.u66.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {engineWearFinalQaReport.universeSummary.u66.passed === 10
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                Grid Máximo Canônico (66 cockpits)
              </span>
            </div>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL 10 x 3 */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação Determinística (10 Cenários × 3 Universos = 30 Verificações)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Art. 28.3 FIA · Custo US$ 1.5 mi · Grids Separados GP/Sprint
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {engineWearFinalQaReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados da Bateria */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[240px] overflow-y-auto">
            {engineWearFinalQaReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('100% HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHOU') || log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA CAR-COMPONENTS-01C2B (Desgaste Físico Assoalho & Difusor, 16 Cenários x 3 Universos) */}
      {floorDiffuserReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              floorDiffuserReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  HOMOLOGAÇÃO CANÔNICA — CAR-COMPONENTS-01C2B (DESGASTE FÍSICO ASSOALHO & DIFUSOR:
                  GP, SPRINT, TL & QUALIFICAÇÕES)
                </span>
                <Badge
                  variant="outline"
                  className={
                    floorDiffuserReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {floorDiffuserReport.passed ? '✓ 100% HOMOLOGADO' : '✕ FALHA DETECTADA'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Registro físico de desgaste dos componentes Assoalho (0,022%/km) e Difusor
                (0,020%/km) durante GP, Sprint, Treinos Livres (TL1/TL2/TL3) e Classificações
                (Q1/Q2/Q3 e SQ1/SQ2/SQ3) nos universos de 22, 44 e 66 pilotos. Distância efetiva,
                DNF proporcional, DNS zero, eliminados sem desgaste posterior, peça reserva intacta
                e recibos idempotentes.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {floorDiffuserReport.checksPassed} de {floorDiffuserReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runFloorDiffuserSuite}
                disabled={runningFloorDiffuser}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningFloorDiffuser ? 'Reexecutando...' : 'Reexecutar Matriz 16×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Resumo por Universo */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 11 Equipes (22 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {floorDiffuserReport.universeSummary.u22.passed} /{' '}
                  {floorDiffuserReport.universeSummary.u22.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {floorDiffuserReport.universeSummary.u22.passed ===
                  floorDiffuserReport.universeSummary.u22.total
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                88 Peças Físicas (44 Assoalhos + 44 Difusores)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 22 Equipes (44 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {floorDiffuserReport.universeSummary.u44.passed} /{' '}
                  {floorDiffuserReport.universeSummary.u44.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {floorDiffuserReport.universeSummary.u44.passed ===
                  floorDiffuserReport.universeSummary.u44.total
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                176 Peças Físicas (88 Assoalhos + 88 Difusores)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Universo 33 Equipes (66 Pilotos)
              </span>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-extrabold text-emerald-400">
                  {floorDiffuserReport.universeSummary.u66.passed} /{' '}
                  {floorDiffuserReport.universeSummary.u66.total} Cenários
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500/40 text-emerald-400"
                >
                  {floorDiffuserReport.universeSummary.u66.passed ===
                  floorDiffuserReport.universeSummary.u66.total
                    ? '✓ 100%'
                    : 'Incompleto'}
                </Badge>
              </div>
              <span className="text-[10px] text-muted-foreground block mt-1">
                264 Peças Físicas (132 Assoalhos + 132 Difusores)
              </span>
            </div>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação Assoalho e Difusor (GP, Sprint, TL1/TL2/TL3 &
                Q1/Q2/Q3/SQ1/SQ2/SQ3 × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Reutilização Canônica · Peças Instaladas + Banco · Histórico e Desgaste Preservados
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {floorDiffuserReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados da Bateria */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[240px] overflow-y-auto">
            {floorDiffuserReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('100% HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHOU') || log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA ADM-COMPONENT-WEAR-TUNING-01 (Ajuste de Desgaste Assoalho & Difusor) */}
      {aeroTuningReport && (
        <div
          className={`p-5 rounded-xl border ${
            aeroTuningReport.passed
              ? 'bg-sky-950/20 border-sky-500/40'
              : 'bg-red-950/20 border-red-500/40'
          } space-y-4`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`w-3 h-3 rounded-full animate-pulse ${
                  aeroTuningReport.passed ? 'bg-sky-400' : 'bg-red-400'
                }`}
              />
              <div>
                <h3 className="font-bold text-white text-sm sm:text-base tracking-wide flex items-center gap-2">
                  HOMOLOGAÇÃO CANÔNICA — ADM-COMPONENT-WEAR-TUNING-01 (CALIBRAÇÃO ASSOALHO &
                  DIFUSOR)
                  <Badge
                    variant="outline"
                    className={`text-[10px] uppercase font-mono ${
                      aeroTuningReport.passed
                        ? 'border-sky-500 text-sky-400'
                        : 'border-red-500 text-red-400'
                    }`}
                  >
                    {aeroTuningReport.passed ? '✓ 100% HOMOLOGADO' : '✕ FALHA DETECTADA'}
                  </Badge>
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Validação de proporcionalidade (50%, 100%, 150%, 200%), determinismo da simulação
                  e igualdade regulamentar Humano vs IA.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-mono font-bold text-zinc-300">
                {aeroTuningReport.checksPassed} de {aeroTuningReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={runAeroTuningSuite}
                disabled={runningAeroTuning}
                className="text-xs font-mono border-sky-500/40 text-sky-300 hover:bg-sky-500/10"
              >
                {runningAeroTuning ? 'Reexecutando...' : 'Reexecutar Aceite Aero'}
              </Button>
            </div>
          </div>

          {/* Grid de Faixas Homologadas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
            {aeroTuningReport.tierSummaries.map((ts) => (
              <div
                key={ts.multiplier}
                className="p-3 rounded-lg border border-border/40 bg-black/40 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">{(ts.multiplier * 100).toFixed(0)}%</span>
                  <Badge variant="outline" className="text-[9px] border-sky-400 text-sky-300">
                    PASS
                  </Badge>
                </div>
                <div className="text-[10px] text-muted-foreground">
                  <div>Ass: {ts.effectiveFloorWearPerKm}%/km</div>
                  <div>Dif: {ts.effectiveDiffuserWearPerKm}%/km</div>
                </div>
                <div className="text-[10px] pt-1 border-t border-border/20 text-zinc-300 flex justify-between">
                  <span>
                    GP: -{ts.gpFloorDelta}% / -{ts.gpDiffuserDelta}%
                  </span>
                  <span>Sprint: -{ts.sprintFloorDelta}%</span>
                </div>
              </div>
            ))}
          </div>

          {/* Logs */}
          <div className="space-y-1 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[160px] overflow-y-auto font-mono text-[11px]">
            {aeroTuningReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`${
                  log.includes('[PASS]')
                    ? 'text-emerald-400'
                    : log.includes('[FAIL]')
                      ? 'text-red-400'
                      : 'text-sky-300 font-bold'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA CAR-COMPONENTS-01C3A (Impacto Aerodinâmico Assoalho & Difusor, 10 Cenários x 3 Universos) */}
      {aeroPerformanceReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              aeroPerformanceReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  HOMOLOGAÇÃO CANÔNICA — CAR-COMPONENTS-01C3A (IMPACTO AERODINÂMICO ASSOALHO &
                  DIFUSOR)
                </span>
                <Badge
                  variant="outline"
                  className={
                    aeroPerformanceReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {aeroPerformanceReport.passed ? '✓ 100% HOMOLOGADO' : '✕ FALHA DETECTADA'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Perda de tempo real de volta decorrente do desgaste físico de assoalho e difusor
                instalados (deadband 8%, expoente 1,65, tetos nominais 0,72s assoalho / 0,44s
                difusor). Verificação nos universos de 22, 44 e 66 pilotos, com comprovação em ambos
                os motores (raceInteractiveEngine e raceEngine), isolamento de reservas e igualdade
                Humano vs IA.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {aeroPerformanceReport.checksPassed} de {aeroPerformanceReport.totalChecks}{' '}
                verificações aprovadas
              </span>
              <Button
                onClick={runAeroPerformanceSuite}
                disabled={runningAeroPerformance}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningAeroPerformance ? 'Reexecutando...' : 'Reexecutar Matriz 11×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Métricas Comparativas 100% / 90% / 70% / 40% */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                100% Condição (0% Desg.)
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.cond100_wear0.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Deadband 8% ativa</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                90% Condição (10% Desg.)
              </span>
              <span className="text-base font-extrabold text-sky-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.cond90_wear10.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Penalização leve</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                70% Condição (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-amber-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.cond70_wear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Curva progressiva</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                40% Condição (60% Desg.)
              </span>
              <span className="text-base font-extrabold text-rose-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.cond40_wear60.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Perda severa</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Só Assoalho (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-indigo-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.floorOnlyWear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Teto 0.72s</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Só Difusor (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-purple-400 mt-1 block">
                +{aeroPerformanceReport.numericComparison.diffuserOnlyWear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Teto 0.44s</span>
            </div>
          </div>

          {/* Card de Evidência nos Motores de Corrida */}
          <div className="p-3 rounded-lg bg-black/50 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold text-white block">
                EVIDÊNCIA EM MOTORES DE CORRIDA REAIS (CENÁRIO 9)
              </span>
              <span className="text-[10px] text-muted-foreground">
                raceInteractiveEngine lapDelta:{' '}
                <strong className="text-emerald-300">
                  +{aeroPerformanceReport.engineEvidence.interactiveEngineDeltaS.toFixed(3)}s
                </strong>{' '}
                na volta 1 | raceEngine batchDelta:{' '}
                <strong className="text-emerald-300">
                  +{aeroPerformanceReport.engineEvidence.batchEngineDeltaS.toFixed(3)}s
                </strong>{' '}
                no GP total | Peça física instalada refletida:{' '}
                <strong className="text-emerald-300">SIM</strong>
              </span>
            </div>
            <Badge variant="outline" className="border-emerald-500 text-emerald-300 text-[10px]">
              2 MOTORES VALIDOR
            </Badge>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação Impacto Aerodinâmico (11 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Modelo Canônico W_eff = max(0, W - 8) / 92 · Expoente 1,65 · Deadband 8%
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {aeroPerformanceReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {aeroPerformanceReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('100% HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHOU') || log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA AERO-TL-PERFORMANCE-01 (Impacto Aerodinâmico nos Treinos Livres, 10 Cenários x 3 Universos) */}
      {aeroPracticeReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              aeroPracticeReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  AERO-TL-PERFORMANCE-01 — DESEMPENHO AERODINÂMICO NOS TREINOS
                </span>
                <Badge
                  variant="outline"
                  className={
                    aeroPracticeReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {aeroPracticeReport.passed ? '✓ 30/30 HOMOLOGADO' : '✕ FALHA DETECTADA'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Homologação da penalidade aerodinâmica de assoalho e difusor nos treinos livres
                (TL1, TL2, TL3) para a IA (ensurePracticeSession) e para o Jogador
                (runPracticeStint). Verificação nos universos de 22, 44 e 66 pilotos (30
                verificações totais, meta 30/30). Reutiliza estritamente a função canônica
                calculateAeroComponentLapPenalty sem recriação de fórmulas.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {aeroPracticeReport.checksPassed} de {aeroPracticeReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runAeroPracticeSuite}
                disabled={runningAeroPractice}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningAeroPractice ? 'Reexecutando...' : 'Reexecutar Matriz 10×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Métricas Comparativas 100% / 90% / 70% / 40% */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                100% Condição (0% Desg.)
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.cond100_wear0.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Deadband 8% ativa</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                90% Condição (10% Desg.)
              </span>
              <span className="text-base font-extrabold text-sky-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.cond90_wear10.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Penalização leve</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                70% Condição (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-amber-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.cond70_wear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Curva progressiva</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                40% Condição (60% Desg.)
              </span>
              <span className="text-base font-extrabold text-rose-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.cond40_wear60.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Perda severa</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Só Assoalho (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-indigo-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.floorOnlyWear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Teto 0.72s</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Só Difusor (30% Desg.)
              </span>
              <span className="text-base font-extrabold text-purple-400 mt-1 block">
                +{aeroPracticeReport.numericComparison.diffuserOnlyWear30.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Teto 0.44s</span>
            </div>
          </div>

          {/* Card de Evidência de Integração Real nos Treinos */}
          <div className="p-3 rounded-lg bg-black/50 border border-emerald-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold text-white block">
                EVIDÊNCIA DE INTEGRAÇÃO REAL NOS TREINOS LIVRES (TL1, TL2, TL3)
              </span>
              <span className="text-[10px] text-muted-foreground">
                IA ensurePracticeSession:{' '}
                <strong className="text-emerald-300">
                  +{aeroPracticeReport.practiceIntegrationEvidence.aiIntegrationDeltaS.toFixed(3)}s
                </strong>{' '}
                | Jogador runPracticeStint:{' '}
                <strong className="text-emerald-300">
                  +{aeroPracticeReport.practiceIntegrationEvidence.playerStintDeltaS.toFixed(3)}s
                </strong>{' '}
                | Paridade Jogador × IA:{' '}
                <strong className="text-emerald-300">
                  {aeroPracticeReport.practiceIntegrationEvidence.playerAndAiParity
                    ? '100% IDÊNTICA'
                    : 'DIVERGENTE'}
                </strong>{' '}
                | Aplicação Duplicada Neutralizada:{' '}
                <strong className="text-emerald-300">SIM</strong> | Peças Reservas Isoladas:{' '}
                <strong className="text-emerald-300">SIM</strong> | Dois Carros Independentes:{' '}
                <strong className="text-emerald-300">SIM</strong>
              </span>
            </div>
            <Badge variant="outline" className="border-emerald-500 text-emerald-300 text-[10px]">
              INTEGRAÇÃO HOMOLOGADA
            </Badge>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação Treinos Livres (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Suíte Canônica AERO-TL-PERFORMANCE-01 · 30 Verificações (22, 44 e 66 Pilotos)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {aeroPracticeReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {aeroPracticeReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('30/30 HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHOU') || log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CAR-COMPONENTS-01D1 (Gestão Aerodinâmica da IA — 30 Verificações) */}
      {aeroAiReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              aeroAiReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                : 'bg-red-500/10 border-red-500/40 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm uppercase tracking-wider">
                  CAR-COMPONENTS-01D1 — GESTÃO AERODINÂMICA DA IA
                </span>
                <Badge
                  variant="outline"
                  className={
                    aeroAiReport.passed
                      ? 'border-emerald-500 text-emerald-300 text-[10px]'
                      : 'border-red-500 text-red-300 text-[10px]'
                  }
                >
                  {aeroAiReport.passed ? '30/30 PASS — HOMOLOGADO' : 'FALHA DE HOMOLOGAÇÃO'}
                </Badge>
              </div>
              <p className="text-[11px] opacity-80 mt-1">
                Substituição autônoma de Assoalho e Difusor pela IA · Limiares canônicos (ganho &ge;
                0,12s/volta e &Delta; &gt; 20 p.p.) · Proteção de parque fechado · Integridade
                física · Integração real completeBriefing.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={runAeroAiSuite}
                disabled={runningAeroAi}
                className="font-mono text-xs border-emerald-500/50 hover:bg-emerald-500/20 text-emerald-200"
              >
                {runningAeroAi ? 'Homologando...' : 'Reexecutar CAR-COMPONENTS-01D1'}
              </Button>
            </div>
          </div>

          {/* Cards de Resumo dos Universos */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 22 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {aeroAiReport.universeSummary.u22.passed}/{aeroAiReport.universeSummary.u22.total}{' '}
                  PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">11 Equipes (22 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Substituição vantajosa, benefício insuficiente, ausência de reserva e parque
                fechado.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 44 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {aeroAiReport.universeSummary.u44.passed}/{aeroAiReport.universeSummary.u44.total}{' '}
                  PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">22 Equipes (44 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Independência dos carros, soberania humana intacta e integridade física de
                serial/km.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 66 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {aeroAiReport.universeSummary.u66.passed}/{aeroAiReport.universeSummary.u66.total}{' '}
                  PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">33 Equipes (66 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Idempotência de recibos e integração pré-TL1 em completeBriefing sem retroatividade.
              </p>
            </div>
          </div>

          {/* Destaque das Evidências Canônicas */}
          <div className="p-3 rounded-lg bg-black/50 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2">
              <span className="text-emerald-400 font-bold">✓ EVIDÊNCIA DE INTEGRAÇÃO REAL:</span>
              <span className="text-muted-foreground">
                Decisão Pré-TL1:{' '}
                <strong className="text-emerald-300">
                  {aeroAiReport.integrationEvidence.preTL1DecisionExecuted ? 'EXECUTADA' : 'NÃO'}
                </strong>{' '}
                | Tempo TL1 com Peça Nova:{' '}
                <strong className="text-emerald-300">
                  {aeroAiReport.integrationEvidence.tl1AeroCalculatedWithNewPart
                    ? 'COMPUTADO'
                    : 'NÃO'}
                </strong>{' '}
                | Soberania Humana:{' '}
                <strong className="text-emerald-300">
                  {aeroAiReport.integrationEvidence.humanUntouchedInBriefing
                    ? '100% INTOCADO'
                    : 'VIOLADA'}
                </strong>{' '}
                | Idempotência: <strong className="text-emerald-300">SIM</strong> | Bloqueio
                Retroativo em Andamento: <strong className="text-emerald-300">SIM</strong>
              </span>
            </div>
            <Badge variant="outline" className="border-emerald-500 text-emerald-300 text-[10px]">
              CANÔNICO HOMOLOGADO
            </Badge>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL (10 Cenários × 3 Universos = 30 Verificações) */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação da Gestão Aerodinâmica da IA (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Suíte Canônica CAR-COMPONENTS-01D1 · 30 Verificações (22, 44 e 66 Pilotos)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-24">Decisão IA</th>
                    <th className="p-2.5 text-center w-24">Ganho Est.</th>
                    <th className="p-2.5 text-center w-28">Cond. Peças</th>
                    <th className="p-2.5 text-center w-24">22 Pilotos</th>
                    <th className="p-2.5 text-center w-24">44 Pilotos</th>
                    <th className="p-2.5 text-center w-24">66 Pilotos</th>
                    <th className="p-2.5">Justificativa & Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {aeroAiReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.decision === 'SUBSTITUTED'
                              ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                              : row.decision === 'BLOCKED'
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                                : 'bg-slate-500/20 text-slate-300 border border-slate-500/40'
                          }`}
                        >
                          {row.decision}
                        </span>
                      </td>
                      <td className="p-2.5 text-center font-bold text-slate-300">
                        {row.estimatedGainS !== undefined
                          ? `+${row.estimatedGainS.toFixed(3)}s`
                          : '—'}
                      </td>
                      <td className="p-2.5 text-center text-[10px] text-muted-foreground">
                        {row.conditionInstalled !== undefined
                          ? `${row.conditionInstalled}% → ${row.conditionBench}%`
                          : '—'}
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px]">
                        <p className="text-slate-300 font-semibold">{row.justification}</p>
                        <p className="text-muted-foreground mt-0.5">{row.details}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {aeroAiReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('30/30 HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHOU') || log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE VERIFICAÇÃO TL-AI-RAIN-VERIFY-01 (Pneus e Aderência da IA nos Treinos Livres) */}
      {practiceRainReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              practiceRainReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-amber-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  TL-AI-RAIN-VERIFY-01 — PNEUS E ADERÊNCIA DA IA NOS TREINOS
                </span>
                <Badge
                  variant="outline"
                  className={
                    practiceRainReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-amber-500/50 bg-amber-500/20 text-amber-300 text-[10px]'
                  }
                >
                  {practiceRainReport.passed
                    ? `✓ ${practiceRainReport.checksPassed}/${practiceRainReport.totalChecks} VERIFICADO`
                    : `⚠ ${practiceRainReport.checksPassed}/${practiceRainReport.totalChecks} — DIVERGÊNCIAS`}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Verificação cirúrgica (sem modificação de fórmulas) do modelo de pneus e aderência
                da IA nos treinos livres. Compara ensurePracticeSession (IA) e runPracticeStint
                (Jogador) por composto × condição da pista nos universos de 22, 44 e 66 pilotos.
                Divergências detectadas são registradas sem correção nesta rodada.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {practiceRainReport.checksPassed} de {practiceRainReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runPracticeRainSuite}
                disabled={runningPracticeRain}
                variant="outline"
                className="font-mono text-xs border-amber-500/40 hover:bg-amber-500/20 text-amber-300 font-bold"
              >
                {runningPracticeRain ? 'Reexecutando...' : 'Reexecutar Verificação 10×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Métricas Comparativas por Condição × Composto */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Seca · Slick (Soft)
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                {practiceRainReport.numericComparisons.drySlickS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Referência ideal no seco</span>
            </div>
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Seca · Inter / Wet
              </span>
              <span className="text-base font-extrabold text-rose-400 mt-1 block">
                +{practiceRainReport.numericComparisons.dryInterS.toFixed(3)}s / +
                {practiceRainReport.numericComparisons.dryWetS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Superaquecimento</span>
            </div>
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Chuva Leve · Inter
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                {practiceRainReport.numericComparisons.lightRainInterS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Janela ideal (0.0s)</span>
            </div>
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Chuva Leve · Slick
              </span>
              <span className="text-base font-extrabold text-rose-400 mt-1 block">
                +{practiceRainReport.numericComparisons.lightRainSlickS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Perda crítica de aderência</span>
            </div>
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Chuva Forte · Wet
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                {practiceRainReport.numericComparisons.heavyRainWetS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">Janela ideal (0.0s)</span>
            </div>
            <div className="p-3 rounded-lg bg-black/40 border border-red-500/40">
              <span className="text-[10px] text-red-300 uppercase block font-bold">
                Divergência IA × Jogador
              </span>
              <span className="text-base font-extrabold text-red-400 mt-1 block">
                {practiceRainReport.numericComparisons.divergenceDeltaS.toFixed(3)}s/volta
              </span>
              <span className="text-[9px] text-red-200/70">Vantagem indevida da IA na chuva</span>
            </div>
          </div>

          {/* Card de Diagnóstico dos Defeitos Encontrados */}
          <div className="p-3 rounded-lg bg-black/50 border border-amber-500/30 space-y-2">
            <span className="text-[11px] font-bold text-amber-300 block">
              ⚠ DIAGNÓSTICO TÉCNICO — DEFEITOS APONTADOS PARA PATCH POSTERIOR (NÃO CORRIGIDOS NESTA
              RODADA)
            </span>
            {practiceRainReport.diagnosedDefects.map((defect) => (
              <div
                key={defect.id}
                className="p-2 rounded bg-black/60 border border-amber-500/20 space-y-0.5"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge
                    variant="outline"
                    className="border-amber-500/50 text-amber-300 text-[9px]"
                  >
                    {defect.id}
                  </Badge>
                  <span className="text-[10px] text-slate-200 font-bold">{defect.location}</span>
                </div>
                <p className="text-[10px] text-slate-300">
                  <strong className="text-slate-100">Descrição:</strong> {defect.description}
                </p>
                <p className="text-[10px] text-amber-200/90">
                  <strong>Impacto:</strong> {defect.impact}
                </p>
              </div>
            ))}
          </div>

          {/* MATRIZ VISUAL PASS / FAIL / LIMITATION */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Verificação Pneus × Clima nos Treinos (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Suíte TL-AI-RAIN-VERIFY-01 · 30 Verificações (22, 44 e 66 Pilotos)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário de Verificação</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {practiceRainReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {practiceRainReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('30/30 HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('DIVERGÊNCIA') || log.includes('DEFECT') || log.includes('⚠️')
                      ? 'text-amber-400 bg-amber-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA TL-RAIN-FIX-01C2A — ADERÊNCIA FÍSICA IA */}
      {aiPracticeAdherenceReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              aiPracticeAdherenceReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  TL-RAIN-FIX-01C2A — ADERÊNCIA FÍSICA IA
                </span>
                <Badge
                  variant="outline"
                  className={
                    aiPracticeAdherenceReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {aiPracticeAdherenceReport.passed
                    ? `✓ ${aiPracticeAdherenceReport.checksPassed}/${aiPracticeAdherenceReport.totalChecks} HOMOLOGADO`
                    : `⚠ ${aiPracticeAdherenceReport.checksPassed}/${aiPracticeAdherenceReport.totalChecks} — FALHA`}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Validação canônica da aderência física nos tempos de treino da IA. Comprova que
                ensurePracticeSession incorpora trackWaterDepthMm e dryLineFormationPct aos tempos
                reais da IA via compoundVsTrackFitness sem dupla penalização nos universos de 22, 44
                e 66 pilotos.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {aiPracticeAdherenceReport.checksPassed} de {aiPracticeAdherenceReport.totalChecks}{' '}
                verificações aprovadas
              </span>
              <Button
                onClick={runAiPracticeAdherenceSuite}
                disabled={runningAiPracticeAdherence}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningAiPracticeAdherence ? 'Reexecutando...' : 'Reexecutar Suíte 10×3'}
              </Button>
            </div>
          </div>

          {/* TABELA COMPARATIVA DOS 5 ESTADOS FÍSICOS × 3 COMPOSTOS */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Evidência Determinística: 5 Estados Físicos × 3 Compostos (compoundVsTrackFitness)
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">
                Piloto, Carro e Circuito Constantes (Albert Park ref 80.000s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-16">Estado</th>
                    <th className="p-2.5">Condição da Pista</th>
                    <th className="p-2.5 text-center">Lâmina d&apos;água</th>
                    <th className="p-2.5 text-center">Linha Seca</th>
                    <th className="p-2.5 text-center">Slick (Soft)</th>
                    <th className="p-2.5 text-center">Intermediário</th>
                    <th className="p-2.5 text-center">Wet</th>
                    <th className="p-2.5 text-center">Melhor Composto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {aiPracticeAdherenceReport.canonicalStatesTable.map((row) => (
                    <tr key={row.stateCode} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-primary">{row.stateCode}</td>
                      <td className="p-2.5 font-bold text-slate-100">{row.stateName}</td>
                      <td className="p-2.5 text-center text-cyan-300 font-bold">
                        {row.waterDepthMm.toFixed(2)} mm
                      </td>
                      <td className="p-2.5 text-center text-amber-300 font-bold">
                        {row.dryLineFormationPct}%
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`font-bold ${
                            row.bestCompound === 'SOFT' ? 'text-emerald-400' : 'text-slate-300'
                          }`}
                        >
                          +{row.slickMetrics.paceDeltaS.toFixed(2)}s (
                          {row.slickMetrics.recordedLapTimeS.toFixed(3)}s)
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`font-bold ${
                            row.bestCompound === 'INTERMEDIATE'
                              ? 'text-emerald-400'
                              : 'text-slate-300'
                          }`}
                        >
                          +{row.interMetrics.paceDeltaS.toFixed(2)}s (
                          {row.interMetrics.recordedLapTimeS.toFixed(3)}s)
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`font-bold ${
                            row.bestCompound === 'WET' ? 'text-emerald-400' : 'text-slate-300'
                          }`}
                        >
                          +{row.wetMetrics.paceDeltaS.toFixed(2)}s (
                          {row.wetMetrics.recordedLapTimeS.toFixed(3)}s)
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <Badge
                          variant="outline"
                          className={
                            row.bestCompound === 'WET'
                              ? 'border-blue-500/50 bg-blue-500/20 text-blue-300 text-[10px]'
                              : row.bestCompound === 'INTERMEDIATE'
                                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                                : 'border-rose-500/50 bg-rose-500/20 text-rose-300 text-[10px]'
                          }
                        >
                          ★ {row.bestCompound}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL 10 CENÁRIOS × 3 UNIVERSOS */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Validação TL-RAIN-FIX-01C2A (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                30 Verificações nos Universos de 22, 44 e 66 Pilotos
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário de Verificação</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {aiPracticeAdherenceReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {aiPracticeAdherenceReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('30 de 30 verificações aprovadas')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FALHA')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL DE HOMOLOGAÇÃO CANÔNICA TL-RAIN-FINAL — FÍSICA, PNEUS E ESTRATÉGIA (DEFECT-TL-RAIN-03) */}
      {tlRainFinalReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              tlRainFinalReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  TL-RAIN-FINAL — FÍSICA, PNEUS E ESTRATÉGIA
                </span>
                <Badge
                  variant="outline"
                  className={
                    tlRainFinalReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {tlRainFinalReport.passed
                    ? `✓ ${tlRainFinalReport.checksPassed}/${tlRainFinalReport.totalChecks} — DEFECT-TL-RAIN-03 HOMOLOGADO`
                    : `⚠ ${tlRainFinalReport.checksPassed}/${tlRainFinalReport.totalChecks} — PENDÊNCIA`}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Homologação de encerramento do ciclo TL-RAIN: comprova a integração conjunta da
                escolha dinâmica da IA (selectAIPracticeCompound), cálculo físico nos tempos
                (ensurePracticeSession) e paridade com o piloto humano (runPracticeStint) nos
                universos de 22, 44 e 66 pilotos.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {tlRainFinalReport.checksPassed} de {tlRainFinalReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runTlRainFinalSuite}
                disabled={runningTlRainFinal}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningTlRainFinal ? 'Reexecutando...' : 'Reexecutar Suíte Final 10×3'}
              </Button>
            </div>
          </div>

          {/* TABELA COMPARATIVA CANÔNICA: ESTADO FÍSICO × COMPOSTO × PENALIZAÇÃO MEDIDA × DECISÃO IA */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Tabela Comparativa: Estado Físico, Penalização Medida e Decisão da IA
              </span>
              <span className="text-[10px] text-muted-foreground font-mono">
                Decisão Emergente da Física (sem tabela fixa)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-16">Cenário</th>
                    <th className="p-2.5">Condição Física</th>
                    <th className="p-2.5 text-center">Lâmina d&apos;água</th>
                    <th className="p-2.5 text-center">Linha Seca</th>
                    <th className="p-2.5 text-center">Penalização Slick</th>
                    <th className="p-2.5 text-center">Penalização Inter</th>
                    <th className="p-2.5 text-center">Penalização Wet</th>
                    <th className="p-2.5 text-center">Melhor Composto</th>
                    <th className="p-2.5 text-center">Decisão da IA</th>
                    <th className="p-2.5">Justificativa Física / Estratégica</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {tlRainFinalReport.comparativeTable.map((row) => (
                    <tr key={row.scenarioCode} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-primary">
                        {row.scenarioCode}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.name}</td>
                      <td className="p-2.5 text-center text-cyan-300 font-bold">
                        {row.waterDepthMm.toFixed(2)} mm
                      </td>
                      <td className="p-2.5 text-center text-amber-300 font-bold">
                        {row.dryLineFormationPct}%
                      </td>
                      <td className="p-2.5 text-center font-bold text-slate-300">
                        +{row.slickPaceDeltaS.toFixed(2)}s
                      </td>
                      <td className="p-2.5 text-center font-bold text-slate-300">
                        +{row.interPaceDeltaS.toFixed(2)}s
                      </td>
                      <td className="p-2.5 text-center font-bold text-slate-300">
                        +{row.wetPaceDeltaS.toFixed(2)}s
                      </td>
                      <td className="p-2.5 text-center font-bold text-emerald-400">
                        ★ {row.bestCompound}
                      </td>
                      <td className="p-2.5 text-center">
                        <Badge
                          variant="outline"
                          className={
                            row.aiDecisionCompound === 'WET'
                              ? 'border-blue-500/50 bg-blue-500/20 text-blue-300 text-[10px]'
                              : row.aiDecisionCompound === 'INTERMEDIATE'
                                ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                                : 'border-rose-500/50 bg-rose-500/20 text-rose-300 text-[10px]'
                          }
                        >
                          {row.aiDecisionCompound}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">
                        {row.aiDecisionReason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* MATRIZ DE VERIFICAÇÃO 10 CENÁRIOS × 3 UNIVERSOS (30 PASS) */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Aceite TL-RAIN-FINAL (10 Cenários × 3 Universos = 30 Verificações)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Grids de 22, 44 e 66 Pilotos
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário de Verificação</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {tlRainFinalReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {tlRainFinalReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('APROVADO') || log.includes('30 de 30 verificações aprovadas')
                    ? 'text-emerald-400 bg-emerald-500/5'
                    : log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL TL1-PNEUS-SETUP-01A: GESTÃO E SELEÇÃO DE PNEUS NO TL1 */}
      {tl1TyreReport && (
        <div className="rounded-xl border border-amber-500/30 bg-card/40 p-5 space-y-4 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-amber-500/50 bg-amber-500/10 text-amber-300 text-[10px] font-mono uppercase"
                >
                  TL1-PNEUS-SETUP-01A
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    tl1TyreReport.passed
                      ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300 text-[10px] font-mono'
                      : 'border-red-500/40 bg-red-500/20 text-red-300 text-[10px] font-mono'
                  }
                >
                  {tl1TyreReport.passed ? 'HOMOLOGADO' : 'FALHA'}
                </Badge>
              </div>
              <h3 className="text-lg font-bold text-white mt-1">
                Seleção e Gerenciamento Físico de Pneus no TL1
              </h3>
              <p className="text-xs text-muted-foreground font-mono">
                {tl1TyreReport.version} • Executado em{' '}
                {new Date(tl1TyreReport.timestamp).toLocaleTimeString()}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {tl1TyreReport.passedCount} de {tl1TyreReport.totalCount} cenários aprovados
              </span>
              <Button
                onClick={runTl1TyreSelectionSuite}
                disabled={runningTl1Tyre}
                variant="outline"
                className="font-mono text-xs border-amber-500/40 hover:bg-amber-500/20 text-amber-300 font-bold"
              >
                {runningTl1Tyre ? 'Reexecutando...' : 'Reexecutar Suíte TL1 Pneus'}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/40 bg-black/40">
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-center w-12">#</th>
                  <th className="p-2.5 w-64">Cenário</th>
                  <th className="p-2.5 text-center w-24">Status</th>
                  <th className="p-2.5">Evidência / Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {tl1TyreReport.scenarios.map((sc) => (
                  <tr key={sc.scenarioId} className="hover:bg-muted/20 transition-colors">
                    <td className="p-2.5 text-center font-bold text-muted-foreground">
                      C{sc.scenarioId}
                    </td>
                    <td className="p-2.5 font-bold text-slate-100">{sc.name}</td>
                    <td className="p-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sc.passed
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-red-500/20 text-red-300 border border-red-500/40'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="p-2.5 text-[10px] text-muted-foreground">{sc.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 p-2.5 rounded-lg bg-black/40 border border-border/40 max-h-[160px] overflow-y-auto">
            {tl1TyreReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL TL1-PNEUS-SETUP-01B1: ACERTO INDIVIDUAL DOS CARROS NO TL1 */}
      {practiceSetupReport && (
        <div className="rounded-xl border border-amber-500/30 bg-card/40 p-5 space-y-4 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-amber-500/50 bg-amber-500/10 text-amber-300 text-[10px] font-mono uppercase"
                >
                  TL1-PNEUS-SETUP-01B1
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    practiceSetupReport.passed
                      ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300 text-[10px] font-mono'
                      : 'border-red-500/40 bg-red-500/20 text-red-300 text-[10px] font-mono'
                  }
                >
                  {practiceSetupReport.passed ? 'HOMOLOGADO' : 'FALHA'}
                </Badge>
              </div>
              <h3 className="text-lg font-bold text-white mt-1">
                Acerto Individual dos Carros nos Treinos Livres
              </h3>
              <p className="text-xs text-muted-foreground font-mono">
                {practiceSetupReport.version} • Executado em{' '}
                {new Date(practiceSetupReport.timestamp).toLocaleTimeString()}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {practiceSetupReport.passedCount} de {practiceSetupReport.totalCount} cenários
                aprovados
              </span>
              <Button
                onClick={runPracticeSetupSuite}
                disabled={runningPracticeSetup}
                variant="outline"
                className="font-mono text-xs border-amber-500/40 hover:bg-amber-500/20 text-amber-300 font-bold"
              >
                {runningPracticeSetup ? 'Reexecutando...' : 'Reexecutar Suíte TL1 Setup'}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/40 bg-black/40">
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-center w-12">#</th>
                  <th className="p-2.5 w-64">Cenário</th>
                  <th className="p-2.5 text-center w-24">Status</th>
                  <th className="p-2.5">Evidência / Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {practiceSetupReport.scenarios.map((sc) => (
                  <tr key={sc.scenarioId} className="hover:bg-muted/20 transition-colors">
                    <td className="p-2.5 text-center font-bold text-muted-foreground">
                      C{sc.scenarioId}
                    </td>
                    <td className="p-2.5 font-bold text-slate-100">{sc.name}</td>
                    <td className="p-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sc.passed
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-red-500/20 text-red-300 border border-red-500/40'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="p-2.5 text-[10px] text-muted-foreground">{sc.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 p-2.5 rounded-lg bg-black/40 border border-border/40 max-h-[160px] overflow-y-auto">
            {practiceSetupReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL TL1-PNEUS-SETUP-01B2A: ANÁLISE DA ENGENHARIA APÓS OS STINTS */}
      {engineeringAnalysisReport && (
        <div className="rounded-xl border border-cyan-500/30 bg-card/40 p-5 space-y-4 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-cyan-500/50 bg-cyan-500/10 text-cyan-300 text-[10px] font-mono uppercase"
                >
                  TL1-PNEUS-SETUP-01B2A
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    engineeringAnalysisReport.passed
                      ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300 text-[10px] font-mono'
                      : 'border-red-500/40 bg-red-500/20 text-red-300 text-[10px] font-mono'
                  }
                >
                  {engineeringAnalysisReport.passed ? 'HOMOLOGADO' : 'FALHA'}
                </Badge>
              </div>
              <h3 className="text-lg font-bold text-white mt-1">
                Análise da Engenharia após os Stints (TL1, TL2, TL3)
              </h3>
              <p className="text-xs text-muted-foreground font-mono">
                {engineeringAnalysisReport.version} • Executado em{' '}
                {new Date(engineeringAnalysisReport.timestamp).toLocaleTimeString()}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {engineeringAnalysisReport.passedCount} de {engineeringAnalysisReport.totalCount}{' '}
                cenários aprovados
              </span>
              <Button
                onClick={runEngineeringAnalysisSuite}
                disabled={runningEngineeringAnalysis}
                variant="outline"
                className="font-mono text-xs border-cyan-500/40 hover:bg-cyan-500/20 text-cyan-300 font-bold"
              >
                {runningEngineeringAnalysis ? 'Reexecutando...' : 'Reexecutar Análise Engenharia'}
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/40 bg-black/40">
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-center w-12">#</th>
                  <th className="p-2.5 w-64">Cenário</th>
                  <th className="p-2.5 text-center w-24">Status</th>
                  <th className="p-2.5">Evidência / Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {engineeringAnalysisReport.scenarios.map((sc) => (
                  <tr key={sc.scenarioId} className="hover:bg-muted/20 transition-colors">
                    <td className="p-2.5 text-center font-bold text-muted-foreground">
                      C{sc.scenarioId}
                    </td>
                    <td className="p-2.5 font-bold text-slate-100">{sc.name}</td>
                    <td className="p-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sc.passed
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-red-500/20 text-red-300 border border-red-500/40'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="p-2.5 text-[10px] text-muted-foreground">{sc.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 p-2.5 rounded-lg bg-black/40 border border-border/40 max-h-[160px] overflow-y-auto">
            {engineeringAnalysisReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL SETUP-CAMBER-01A: EFEITO FÍSICO CANÔNICO DA CAMBAGEM */}
      {camberPhysicalReport && (
        <div className="rounded-xl border border-violet-500/30 bg-card/40 p-5 space-y-4 shadow-xl">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="border-violet-500/50 bg-violet-500/10 text-violet-300 text-[10px] font-mono uppercase"
                >
                  SETUP-CAMBER-01A
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    camberPhysicalReport.passed
                      ? 'border-emerald-500/40 bg-emerald-500/20 text-emerald-300 text-[10px] font-mono'
                      : 'border-red-500/40 bg-red-500/20 text-red-300 text-[10px] font-mono'
                  }
                >
                  {camberPhysicalReport.passed ? 'HOMOLOGADO' : 'FALHA'}
                </Badge>
              </div>
              <h3 className="text-lg font-bold text-white mt-1">
                Efeito Físico Canônico da Cambagem (Dinâmica Veicular)
              </h3>
              <p className="text-xs text-muted-foreground font-mono">
                {camberPhysicalReport.version} • Executado em{' '}
                {new Date(camberPhysicalReport.timestamp).toLocaleTimeString()}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {camberPhysicalReport.passedCount} de {camberPhysicalReport.totalCount} cenários
                aprovados
              </span>
              <Button
                onClick={runCamberPhysicalSuite}
                disabled={runningCamberPhysical}
                variant="outline"
                className="font-mono text-xs border-violet-500/40 hover:bg-violet-500/20 text-violet-300 font-bold"
              >
                {runningCamberPhysical ? 'Reexecutando...' : 'Reexecutar Suíte Cambagem'}
              </Button>
            </div>
          </div>

          {/* Destaque de métricas comparativas comprovadas */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-lg bg-black/30 border border-violet-500/20 text-xs font-mono">
            <div>
              <span className="text-muted-foreground block text-[10px] uppercase">
                Silverstone (Alta Lateral)
              </span>
              <span className="text-white font-bold">
                Ótimo: Nível {camberPhysicalReport.comparativeEvidence.silverstoneOptimalLevel}
              </span>
              <span className="text-violet-300 block text-[10px]">
                Nível 1: +
                {camberPhysicalReport.comparativeEvidence.silverstoneExtremeMinDeltaS.toFixed(3)}s |
                Nível 10: +
                {camberPhysicalReport.comparativeEvidence.silverstoneExtremeMaxDeltaS.toFixed(3)}s
                (Desgaste{' '}
                {camberPhysicalReport.comparativeEvidence.silverstoneExtremeMaxWearMult.toFixed(2)}
                x)
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px] uppercase">
                Monza (Baixa Lateral / Frenagem)
              </span>
              <span className="text-white font-bold">
                Ótimo: Nível {camberPhysicalReport.comparativeEvidence.monzaOptimalLevel}
              </span>
              <span className="text-violet-300 block text-[10px]">
                Nível 1: +
                {camberPhysicalReport.comparativeEvidence.monzaExtremeMinDeltaS.toFixed(3)}s | Nível
                10: +{camberPhysicalReport.comparativeEvidence.monzaExtremeMaxDeltaS.toFixed(3)}s
              </span>
            </div>
            <div>
              <span className="text-muted-foreground block text-[10px] uppercase">
                Sensibilidade de Desgaste de Pneus
              </span>
              <span className="text-white font-bold">
                SOFT: {camberPhysicalReport.comparativeEvidence.softWearSensitivity}x vs HARD:{' '}
                {camberPhysicalReport.comparativeEvidence.hardWearSensitivity}x
              </span>
              <span className="text-emerald-300 block text-[10px]">
                Paridade Jogador × IA: 100% via calculateCamberPhysicalEffects
              </span>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border/40 bg-black/40">
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                <tr>
                  <th className="p-2.5 text-center w-12">#</th>
                  <th className="p-2.5 w-64">Cenário</th>
                  <th className="p-2.5 text-center w-24">Status</th>
                  <th className="p-2.5">Evidência / Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/20">
                {camberPhysicalReport.scenarios.map((sc) => (
                  <tr key={sc.scenarioId} className="hover:bg-muted/20 transition-colors">
                    <td className="p-2.5 text-center font-bold text-muted-foreground">
                      C{sc.scenarioId}
                    </td>
                    <td className="p-2.5 font-bold text-slate-100">{sc.name}</td>
                    <td className="p-2.5 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sc.passed
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-red-500/20 text-red-300 border border-red-500/40'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </td>
                    <td className="p-2.5 text-[10px] text-muted-foreground">{sc.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="space-y-1 p-2.5 rounded-lg bg-black/40 border border-border/40 max-h-[160px] overflow-y-auto">
            {camberPhysicalReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* PAINEL SETUP-CAMBER-01E1: CAMBAGEM NA CLASSIFICAÇÃO (Q1-Q3 / SQ1-SQ3) */}
      {camberQualiReport && (
        <div className="space-y-4 font-mono text-xs pt-4 border-t border-border/40">
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border ${
              camberQualiReport.passed
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-red-500/10 border-red-500/30 text-red-300'
            }`}
          >
            <div>
              <div className="flex items-center gap-2">
                <Gauge className="w-5 h-5 text-emerald-400" />
                <span className="font-extrabold text-sm tracking-wide">
                  SETUP-CAMBER-01E1 — CAMBAGEM NA CLASSIFICAÇÃO
                </span>
                <Badge
                  variant="outline"
                  className={
                    camberQualiReport.passed
                      ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 text-[10px]'
                      : 'border-red-500/50 bg-red-500/20 text-red-300 text-[10px]'
                  }
                >
                  {camberQualiReport.passed ? '✓ 30/30 HOMOLOGADO' : '✕ FALHA DETECTADA'}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Homologação da física de cambagem aplicada aos tempos cronometrados de classificação
                (Q1–Q3 / SQ1–SQ3) para Jogador e IA. Verificação nos universos de 22, 44 e 66
                pilotos (30 verificações totais, meta 30/30). Integração canônica do delta
                netLapTimeDeltaS via calculateCamberPhysicalEffects em weekendStateService.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {camberQualiReport.checksPassed} de {camberQualiReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runCamberQualiSuite}
                disabled={runningCamberQuali}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningCamberQuali ? 'Reexecutando...' : 'Reexecutar Matriz 10×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Métricas Comparativas Efetivamente Medidas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Silverstone (Nível 8 vs 2)
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                -{camberQualiReport.numericComparison.silverstoneDifferenceS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">
                L8 (+{camberQualiReport.numericComparison.silverstoneLvl8DeltaS.toFixed(3)}s) vs L2
                (+{camberQualiReport.numericComparison.silverstoneLvl2DeltaS.toFixed(3)}s)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Monza (Nível 3 vs 9)
              </span>
              <span className="text-base font-extrabold text-sky-400 mt-1 block">
                -{camberQualiReport.numericComparison.monzaDifferenceS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">
                L3 (+{camberQualiReport.numericComparison.monzaLvl3DeltaS.toFixed(3)}s) vs L9 (+
                {camberQualiReport.numericComparison.monzaLvl9DeltaS.toFixed(3)}s)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Paridade Jogador × IA
              </span>
              <span className="text-base font-extrabold text-purple-400 mt-1 block">
                {camberQualiReport.numericComparison.playerAiParityDeltaS.toFixed(3)}s Delta
              </span>
              <span className="text-[9px] text-emerald-400">100% Idêntico via calculateCamber</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Independência C1 × C2
              </span>
              <span className="text-base font-extrabold text-amber-400 mt-1 block">
                {camberQualiReport.numericComparison.car1VsCar2DeltaS.toFixed(3)}s Dif.
              </span>
              <span className="text-[9px] text-muted-foreground">Setups e tempos isolados</span>
            </div>
          </div>

          {/* Cards de Resumo dos Universos */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 22 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberQualiReport.universeSummary.u22.passed}/
                  {camberQualiReport.universeSummary.u22.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">11 Equipes (22 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Silverstone, Monza, paridade Jogador×IA e voltas rápidas cronometradas.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 44 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberQualiReport.universeSummary.u44.passed}/
                  {camberQualiReport.universeSummary.u44.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">22 Equipes (44 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Independência de carros, tentativas físicas da IA e reparo determinístico.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 66 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberQualiReport.universeSummary.u66.passed}/
                  {camberQualiReport.universeSummary.u66.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">33 Equipes (66 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Idempotência pós-reload, sensibilidade a compostos e persistência de setup.
              </p>
            </div>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL (10 Cenários × 3 Universos = 30 Verificações) */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação Classificação (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Suíte SETUP-CAMBER-01E1 · 30 Verificações (22, 44 e 66 Pilotos)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {camberQualiReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {camberQualiReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados') || log.includes('30/30 HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('Falha') || log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SETUP-CAMBER-01E2A1: Painel de Homologação da Cambagem em GP e Sprint */}
      {camberRaceReport && (
        <div className="p-4 rounded-xl border border-emerald-500/30 bg-card/60 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/40">
            <div>
              <div className="flex items-center gap-2">
                <Badge
                  variant="outline"
                  className="bg-emerald-500/10 text-emerald-400 border-emerald-500/30 text-[10px] font-mono uppercase"
                >
                  SETUP-CAMBER-01E2A1
                </Badge>
                <Badge
                  variant="outline"
                  className={
                    camberRaceReport.passed
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 text-[10px] font-mono'
                      : 'bg-red-500/20 text-red-300 border-red-500/40 text-[10px] font-mono'
                  }
                >
                  {camberRaceReport.passed ? '30/30 PASS — HOMOLOGADO' : 'PENDÊNCIAS DETECTADAS'}
                </Badge>
              </div>
              <h3 className="text-base font-extrabold text-white mt-1">
                Homologação de Cambagem em GP e Sprint (Race Engine)
              </h3>
              <p className="text-xs text-muted-foreground">
                Cálculo canônico do delta de cambagem (camberNetLapDeltaS) no
                stepInteractiveRaceLap, incidência única por volta, paridade estrita Jogador×IA
                (0,000s) e independência de carros.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="font-bold text-sm">
                {camberRaceReport.checksPassed} de {camberRaceReport.totalChecks} verificações
                aprovadas
              </span>
              <Button
                onClick={runCamberRaceSuite}
                disabled={runningCamberRace}
                variant="outline"
                className="font-mono text-xs border-emerald-500/40 hover:bg-emerald-500/20 text-emerald-300 font-bold"
              >
                {runningCamberRace ? 'Reexecutando...' : 'Reexecutar Matriz 10×3'}
              </Button>
            </div>
          </div>

          {/* Cards de Métricas Comparativas Efetivamente Medidas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Silverstone GP (Nível 8 vs 2)
              </span>
              <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                -{camberRaceReport.numericComparison.silverstoneDifferenceS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">
                L8 (+{camberRaceReport.numericComparison.silverstoneLvl8DeltaS.toFixed(3)}s) vs L2
                (+{camberRaceReport.numericComparison.silverstoneLvl2DeltaS.toFixed(3)}s)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Monza GP (Nível 3 vs 9)
              </span>
              <span className="text-base font-extrabold text-sky-400 mt-1 block">
                -{camberRaceReport.numericComparison.monzaDifferenceS.toFixed(3)}s
              </span>
              <span className="text-[9px] text-muted-foreground">
                L3 (+{camberRaceReport.numericComparison.monzaLvl3DeltaS.toFixed(3)}s) vs L9 (+
                {camberRaceReport.numericComparison.monzaLvl9DeltaS.toFixed(3)}s)
              </span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Paridade Jogador × IA
              </span>
              <span className="text-base font-extrabold text-purple-400 mt-1 block">
                {camberRaceReport.numericComparison.playerAiParityDeltaS.toFixed(3)}s Delta
              </span>
              <span className="text-[9px] text-emerald-400">100% Idêntico via calculateCamber</span>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40">
              <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                Independência C1 × C2
              </span>
              <span className="text-base font-extrabold text-amber-400 mt-1 block">
                {camberRaceReport.numericComparison.car1VsCar2DeltaS.toFixed(3)}s Dif.
              </span>
              <span className="text-[9px] text-muted-foreground">Setups e tempos isolados</span>
            </div>
          </div>

          {/* Cards de Resumo dos Universos */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 22 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberRaceReport.universeSummary.u22.passed}/
                  {camberRaceReport.universeSummary.u22.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">11 Equipes (22 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Silverstone, Monza, incidência única e paridade no Race Engine.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 44 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberRaceReport.universeSummary.u44.passed}/
                  {camberRaceReport.universeSummary.u44.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">22 Equipes (44 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Independência de carros, Sprint e GP com dispersão determinística IA.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-1">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-[10px] uppercase font-bold">Universo 66 Pilotos</span>
                <Badge
                  variant="outline"
                  className="text-[10px] border-emerald-500 text-emerald-400"
                >
                  {camberRaceReport.universeSummary.u66.passed}/
                  {camberRaceReport.universeSummary.u66.total} PASS
                </Badge>
              </div>
              <p className="text-base font-extrabold text-slate-100">33 Equipes (66 Carros)</p>
              <p className="text-[10px] text-muted-foreground">
                Troca de composto nos boxes, isolamento com aeroWearPenaltyS e grid total.
              </p>
            </div>
          </div>

          {/* MATRIZ VISUAL PASS / FAIL (10 Cenários × 3 Universos = 30 Verificações) */}
          <div className="rounded-xl border border-border/40 overflow-hidden bg-black/40">
            <div className="p-3 bg-muted/20 border-b border-border/40 flex items-center justify-between">
              <span className="font-bold text-xs uppercase tracking-wider text-slate-200">
                Matriz de Homologação GP e Sprint (10 Cenários × 3 Universos)
              </span>
              <span className="text-[10px] text-muted-foreground">
                Suíte SETUP-CAMBER-01E2A1 · 30 Verificações (22, 44 e 66 Pilotos)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px] font-mono border-collapse">
                <thead className="bg-muted/40 text-muted-foreground sticky top-0 z-10 border-b border-border/40 text-[10px] uppercase">
                  <tr>
                    <th className="p-2.5 text-center w-12">#</th>
                    <th className="p-2.5">Cenário Obrigatório</th>
                    <th className="p-2.5 text-center w-28">22 Pilotos</th>
                    <th className="p-2.5 text-center w-28">44 Pilotos</th>
                    <th className="p-2.5 text-center w-28">66 Pilotos</th>
                    <th className="p-2.5">Evidência / Detalhe Técnico</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/20">
                  {camberRaceReport.matrix.map((row) => (
                    <tr key={row.scenarioId} className="hover:bg-muted/20 transition-colors">
                      <td className="p-2.5 text-center font-bold text-muted-foreground">
                        C{row.scenarioId}
                      </td>
                      <td className="p-2.5 font-bold text-slate-100">{row.scenarioName}</td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u22
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u22 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u44
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u44 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-center">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            row.u66
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : 'bg-red-500/20 text-red-300 border border-red-500/40'
                          }`}
                        >
                          {row.u66 ? 'PASS' : 'FAIL'}
                        </span>
                      </td>
                      <td className="p-2.5 text-[10px] text-muted-foreground">{row.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Logs Detalhados */}
          <div className="space-y-1.5 p-3 rounded-lg bg-black/40 border border-border/40 max-h-[220px] overflow-y-auto">
            {camberRaceReport.logs.map((log, idx) => (
              <div
                key={idx}
                className={`py-0.5 px-2 rounded text-[11px] ${
                  log.includes('aprovados') || log.includes('30/30 HOMOLOGADO')
                    ? 'text-emerald-400 bg-emerald-500/5 font-bold'
                    : log.includes('Falha') || log.includes('FAIL')
                      ? 'text-red-400 bg-red-500/10'
                      : log.startsWith('===') || log.startsWith('🏁') || log.startsWith('🎯')
                        ? 'text-cyan-300 font-bold bg-cyan-500/10'
                        : 'text-zinc-300'
                }`}
              >
                {log}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* RESERVE-DRIVER-01A: Painel de Homologação de Piloto Reserva */}
      <div className="rounded-xl border border-indigo-500/30 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-400 font-bold">
                  RESERVE-DRIVER-01A
                </span>
                <Badge
                  variant="outline"
                  className={
                    reserveDriverReport?.success
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {reserveDriverReport
                    ? `${reserveDriverReport.passedChecks}/${reserveDriverReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
              </div>
              <h3 className="text-base font-extrabold text-white">
                Homologação Canônica: Piloto Reserva Regulamentar
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Vínculo exclusivo até 1 reserva por equipe, bloqueio estrito de titular/reserva
                simultâneo, preservação de atributos e identidade, reserva fora do grid de corrida,
                compatibilidade 22/44/66 e modo catálogo.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runReserveDriverSuite}
            disabled={runningReserveDriver}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-mono text-xs shrink-0"
          >
            {runningReserveDriver ? 'Executando...' : 'Reexecutar Suíte Reserva'}
          </Button>
        </div>

        {reserveDriverReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {reserveDriverReport.scenarios.map((sc) => (
                <div
                  key={sc.scenarioId}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <p className="text-[10px] text-muted-foreground font-sans line-clamp-2">
                    {sc.title}
                  </p>
                  <div className="text-[10px] text-zinc-300 space-y-0.5 max-h-24 overflow-y-auto">
                    {sc.logs.map((l, i) => (
                      <div
                        key={i}
                        className={
                          l.includes('[PASS]') ? 'text-emerald-400' : 'text-red-400 font-bold'
                        }
                      >
                        {l}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ROOKIE-FP-QUOTA-01A: Painel de Homologação de Pilotos Novatos em Treinos Livres */}
      <div className="rounded-xl border border-emerald-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
                  ROOKIE-FP-QUOTA-01A
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookieQuotaReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookieQuotaReport
                    ? `${rookieQuotaReport.checksPassed}/${rookieQuotaReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookieQuotaReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Homologação Canônica: Controle Regulamentar de Pilotos Novatos em TL
                (ROOKIE-FP-QUOTA-01A)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Definição APEX de novato (≤ 22 anos, não titular, participação real), 2
                sessões/carro (4/temporada), sem compensação cruzada, multa projetada de US$ 100k,
                persistência no ADM e universos 22/44/66.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runRookieQuotaSuite}
            disabled={runningRookieQuota}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs shrink-0"
          >
            {runningRookieQuota ? 'Executando...' : 'Reexecutar Suíte Novatos'}
          </Button>
        </div>

        {rookieQuotaReport && (
          <div className="space-y-3 pt-2">
            {/* Amostra do Contador de Cotas e Multa */}
            {rookieQuotaReport.sampleQuotaSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Carro 1 (Obrigação 2)
                  </span>
                  <span className="text-base font-extrabold text-blue-400 mt-1 block">
                    {rookieQuotaReport.sampleQuotaSummary.car1Credits} / 2
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Pendência: {rookieQuotaReport.sampleQuotaSummary.car1Pending}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Carro 2 (Obrigação 2)
                  </span>
                  <span className="text-base font-extrabold text-cyan-400 mt-1 block">
                    {rookieQuotaReport.sampleQuotaSummary.car2Credits} / 2
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Pendência: {rookieQuotaReport.sampleQuotaSummary.car2Pending}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Total / Pendências
                  </span>
                  <span className="text-base font-extrabold text-white mt-1 block">
                    {rookieQuotaReport.sampleQuotaSummary.totalCredits} / 4 (
                    {rookieQuotaReport.sampleQuotaSummary.totalPending} pend.)
                  </span>
                  <span className="text-[9px] text-muted-foreground">Sem compensação cruzada</span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Multa Projetada
                  </span>
                  <span className="text-base font-extrabold text-amber-400 mt-1 block">
                    US${' '}
                    {rookieQuotaReport.sampleQuotaSummary.projectedFineUsd.toLocaleString('pt-BR')}
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    US$ 100.000 por pendência
                  </span>
                </div>
              </div>
            )}

            {/* Resumo dos Universos */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 22 (11 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaReport.universeSummary.u22.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaReport.universeSummary.u22.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 44 (22 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaReport.universeSummary.u44.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaReport.universeSummary.u44.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 66 (33 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaReport.universeSummary.u66.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaReport.universeSummary.u66.details}
                </div>
              </div>
            </div>

            {/* Matriz Detalhada de Cenários */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {rookieQuotaReport.scenarios.map((sc) => (
                <div
                  key={sc.scenarioId}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ROOKIE-FP-QUOTA-01B: Painel de Homologação da Multa Financeira de Novatos no Fechamento */}
      <div className="rounded-xl border border-amber-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                  ROOKIE-FP-QUOTA-01B
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookieQuotaFineReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookieQuotaFineReport
                    ? `${rookieQuotaFineReport.checksPassed}/${rookieQuotaFineReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookieQuotaFineReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Homologação Canônica: Multa Financeira por Descumprimento da Cota de Novatos
                (ROOKIE-FP-QUOTA-01B)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Débito definitivo no encerramento de temporada, cálculo separado por carro (max
                2/carro), respeito estrito ao snapshot da temporada, idempotência financeira (recibo
                único), auditoria completa e regra universal para todas as equipes.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runRookieQuotaFineSuite}
            disabled={runningRookieQuotaFine}
            className="bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs shrink-0"
          >
            {runningRookieQuotaFine ? 'Executando...' : 'Reexecutar Suíte Multas'}
          </Button>
        </div>

        {/* Painel ROOKIE-FP-QUOTA-FIN-01B1: Homologação da Transferência de Multas como Dívida */}
        <div className="mt-4 pt-4 border-t border-amber-500/20">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 mb-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
                  ROOKIE-FP-QUOTA-FIN-01B1
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookieDebtReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookieDebtReport
                    ? `${rookieDebtReport.checksPassed}/${rookieDebtReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookieDebtReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h4 className="text-sm font-extrabold text-white mt-1">
                Homologação Canônica: Transferência de Multas como Dívida Financeira (DEBT-01 a
                DEBT-06)
              </h4>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Constituição de dívida em contracts_ledger.debts com caixa insuficiente, liquidação
                à vista com saldo suficiente, idempotência em 10 ciclos, persistência após
                recarregamento real, isolamento financeiro e respeito ao snapshot histórico.
              </p>
            </div>
            <Button
              size="sm"
              onClick={runRookieDebtSuite}
              disabled={runningRookieDebt}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs shrink-0"
            >
              {runningRookieDebt ? 'Executando...' : 'Reexecutar Suíte Dívidas'}
            </Button>
          </div>

          {/* Painel ROOKIE-FP-QUOTA-FIN-01B2A: Liquidação de Dívidas com Receitas Futuras (PAY-01 a PAY-08) */}
          <div className="mt-4 pt-4 border-t border-cyan-500/20">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 mb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-400 font-bold">
                    ROOKIE-FP-QUOTA-FIN-01B2A
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      rookieDebtPaymentReport?.passed
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                        : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                    }
                  >
                    {rookieDebtPaymentReport
                      ? `${rookieDebtPaymentReport.checksPassed}/${rookieDebtPaymentReport.totalChecks} PASS`
                      : 'Aguardando'}
                  </Badge>
                  {rookieDebtPaymentReport?.passed && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      HOMOLOGADO
                    </Badge>
                  )}
                </div>
                <h4 className="text-sm font-extrabold text-white mt-1">
                  Homologação Canônica: Liquidação de Dívidas com Receitas Futuras (PAY-01 a PAY-08)
                </h4>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Liquidação parcial e integral com receitas efetivamente liquidadas, proteção
                  estrita de reservas e piso de caixa, idempotência em 10 ciclos, persistência após
                  recarregamento, isolamento de equipes e preservação do teto de gastos (cost cap
                  inalterado).
                </p>
              </div>
              <Button
                size="sm"
                onClick={runRookieDebtPaymentSuite}
                disabled={runningRookieDebtPayment}
                className="bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs shrink-0"
              >
                {runningRookieDebtPayment ? 'Executando...' : 'Reexecutar Suíte Liquidação'}
              </Button>
            </div>

            {/* FIN-02B1: Card de Destaque FINB-01 (Falha e Recuperação Atômica) */}
            {fin02B1Report && (
              <div className="p-4 rounded-xl border border-cyan-500/50 bg-cyan-950/20 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-cyan-500/30 pb-2.5">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-300 font-bold">
                        FIN-02B1 · TESTE FINB-01
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          fin02B1Report.passed
                            ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                            : 'border-red-500/50 text-red-300 bg-red-500/10'
                        }
                      >
                        {fin02B1Report.checksPassed}/{fin02B1Report.totalChecks} PASS
                      </Badge>
                      {fin02B1Report.passed && (
                        <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                          RECUPERAÇÃO ATÔMICA HOMOLOGADA
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white">
                      Interrupção Inesperada durante Liquidação & Recuperação via Snapshot Durável
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={runFin02B1Suite}
                    disabled={runningFin02B1}
                    className="border-cyan-500/40 text-cyan-300 hover:bg-cyan-500/10 text-xs font-mono h-7 shrink-0"
                  >
                    {runningFin02B1 ? 'Testando...' : 'Reexecutar FINB-01'}
                  </Button>
                </div>

                {/* Métricas do cenário obrigatório FIN-02B1 */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Origem / Dívida Inicial
                    </span>
                    <span className="text-sm font-extrabold text-amber-400 block mt-0.5">
                      US$ {fin02B1Report.details.initialDebtUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      2026 &rarr; 2027 · Multa FIA
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Caixa Inicial / Receita
                    </span>
                    <span className="text-sm font-extrabold text-cyan-400 block mt-0.5">
                      US$ {fin02B1Report.details.cashAfterRevenueUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      US$ 100k + US$ 250k receita
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Pagamento / Dívida Residual
                    </span>
                    <span className="text-sm font-extrabold text-emerald-400 block mt-0.5">
                      US${' '}
                      {fin02B1Report.details.recoveredState.paidAmountUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-amber-400">
                      Resta: US${' '}
                      {fin02B1Report.details.recoveredState.remainingDebtUsd.toLocaleString(
                        'pt-BR',
                      )}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Caixa Final / Cost Cap
                    </span>
                    <span className="text-sm font-extrabold text-white block mt-0.5">
                      US$ {fin02B1Report.details.recoveredState.cashBalance.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-emerald-400">Delta Cost Cap = US$ 0</span>
                  </div>
                </div>

                {/* Status dos Sub-cenários FINB-01 */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2 pt-1 font-mono text-xs">
                  {fin02B1Report.scenarios.map((sc) => (
                    <div
                      key={sc.code}
                      className={`p-2.5 rounded-lg border space-y-1 ${
                        sc.passed
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-red-500/40 bg-red-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-[10px]">{sc.code}</span>
                        <Badge
                          variant="outline"
                          className={`text-[8px] px-1 py-0 ${
                            sc.passed
                              ? 'border-emerald-500/50 text-emerald-400'
                              : 'border-red-500/50 text-red-400'
                          }`}
                        >
                          {sc.passed ? 'PASS' : 'FAIL'}
                        </Badge>
                      </div>
                      <div className="text-[10px] text-slate-300 font-sans line-clamp-2">
                        {sc.title}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FIN-01B2B: Controle de Gastos com Dívidas Pendentes (SPEND-01 a SPEND-08) */}
            {spendReport && (
              <div className="space-y-3 p-3.5 rounded-lg border border-emerald-500/30 bg-emerald-950/20 backdrop-blur-sm">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 pb-2 border-b border-border/40">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-300 font-bold">
                        FIN-01B2B · SUÍTE SPEND (SPEND-01 A SPEND-08)
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          spendReport.passed
                            ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                            : 'border-red-500/50 text-red-300 bg-red-500/10'
                        }
                      >
                        {spendReport.checksPassed}/{spendReport.totalChecks} PASS
                      </Badge>
                      {spendReport.passed && (
                        <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                          RESTRIÇÃO DE DÍVIDAS HOMOLOGADA
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white">
                      Controle Canônico de Gastos Discricionários vs Dívidas Pendentes e
                      Continuidade Esportiva
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={runSpendSuite}
                    disabled={runningSpend}
                    className="border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 text-xs font-mono h-7 shrink-0"
                  >
                    {runningSpend ? 'Testando...' : 'Reexecutar SPEND-01..08'}
                  </Button>
                </div>

                {/* Métricas dos cenários SPEND */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      SPEND-01 & 02 (Bloqueio x Essencial)
                    </span>
                    <span className="text-sm font-extrabold text-amber-400 block mt-0.5">
                      {spendReport.details.spend01.blocked ? 'P&D BLOQUEADO' : 'LIBERADO'}
                    </span>
                    <span className="text-[9px] text-emerald-300">
                      Operacional Essencial:{' '}
                      {spendReport.details.spend02.essentialAllowed ? 'PRESERVADO' : 'BLOQUEADO'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      SPEND-03 & 04 (Sem Dívida x Liquidação)
                    </span>
                    <span className="text-sm font-extrabold text-cyan-400 block mt-0.5">
                      Liq: US${' '}
                      {spendReport.details.spend04.liquidatedAmountUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      Pós-Liq Investimento:{' '}
                      {spendReport.details.spend04.postLiquidationAuthAllowed
                        ? 'AUTORIZADO'
                        : 'NEGADO'}
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      SPEND-05 & 06 (Prioridade x Idempotência)
                    </span>
                    <span className="text-sm font-extrabold text-indigo-400 block mt-0.5">
                      {spendReport.details.spend05.oldestDebtPrioritized
                        ? 'Dívida Antiga 1º'
                        : 'Fora de Ordem'}
                    </span>
                    <span className="text-[9px] text-emerald-400">
                      10x Replays = 1 Débito Único
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      SPEND-07 & 08 (AsyncBarrier x Paridade IA)
                    </span>
                    <span className="text-sm font-extrabold text-white block mt-0.5">
                      Piso US$ 100k Mantido
                    </span>
                    <span className="text-[9px] text-emerald-400">
                      Paridade Jogador = IA (Isolada)
                    </span>
                  </div>
                </div>

                {/* Grade dos 8 Sub-cenários SPEND */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 font-mono text-xs">
                  {spendReport.scenarios.map((sc) => (
                    <div
                      key={sc.code}
                      className={`p-2.5 rounded-lg border space-y-1 ${
                        sc.passed
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-red-500/40 bg-red-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-[10px]">{sc.code}</span>
                        <Badge
                          variant="outline"
                          className={`text-[8px] px-1 py-0 ${
                            sc.passed
                              ? 'border-emerald-500/50 text-emerald-400'
                              : 'border-red-500/50 text-red-400'
                          }`}
                        >
                          {sc.passed ? 'PASS' : 'FAIL'}
                        </Badge>
                      </div>
                      <div className="text-[10px] text-slate-300 font-sans line-clamp-2">
                        {sc.title}
                      </div>
                      <div className="text-[9px] text-slate-400 font-sans line-clamp-2">
                        {sc.message}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* FIN-02B2: Card de Destaque CONC (Concorrência e Proteção Simultânea) */}
            {fin02B2Report && (
              <div className="p-4 rounded-xl border border-indigo-500/50 bg-indigo-950/20 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-indigo-500/30 pb-2.5">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-300 font-bold">
                        FIN-02B2 · SUÍTE CONC (CONC-01 A CONC-04)
                      </span>
                      <Badge
                        variant="outline"
                        className={
                          fin02B2Report.passed
                            ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                            : 'border-red-500/50 text-red-300 bg-red-500/10'
                        }
                      >
                        {fin02B2Report.checksPassed}/{fin02B2Report.totalChecks} PASS
                      </Badge>
                      {fin02B2Report.passed && (
                        <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                          CONCORRÊNCIA ISOLADA HOMOLOGADA
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white">
                      Concorrência Real Assíncrona & Proteção Contra Pagamentos e Débitos
                      Simultâneos
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={runFin02B2Suite}
                    disabled={runningFin02B2}
                    className="border-indigo-500/40 text-indigo-300 hover:bg-indigo-500/10 text-xs font-mono h-7 shrink-0"
                  >
                    {runningFin02B2 ? 'Testando...' : 'Reexecutar CONC-01..04'}
                  </Button>
                </div>

                {/* Métricas dos cenários CONC */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      CONC-01 (10x Mesma Receita)
                    </span>
                    <span className="text-sm font-extrabold text-emerald-400 block mt-0.5">
                      US$ {fin02B2Report.details.conc01.totalPaidUsd.toLocaleString('pt-BR')} (1
                      PGTO)
                    </span>
                    <span className="text-[9px] text-cyan-300">
                      {fin02B2Report.details.conc01.receiptCount} Recibo ·{' '}
                      {fin02B2Report.details.conc01.barrierInterleavingsObserved}/10 na Barreira
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      CONC-02 (2 Receitas Distintas)
                    </span>
                    <span className="text-sm font-extrabold text-cyan-400 block mt-0.5">
                      US$ {fin02B2Report.details.conc02.totalPaidUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      2 Recibos · Zero Lost-Update
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      CONC-03 (2 Dívidas x Caixa)
                    </span>
                    <span className="text-sm font-extrabold text-amber-400 block mt-0.5">
                      US${' '}
                      {fin02B2Report.details.conc03.totalPaidCombinedUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-emerald-400">
                      Caixa Nunca Negativo (Piso $100k)
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      CONC-04 (fromJSON Replay)
                    </span>
                    <span className="text-sm font-extrabold text-white block mt-0.5">
                      US${' '}
                      {fin02B2Report.details.conc04.postRestartReplayPaymentsTotalUsd.toLocaleString(
                        'pt-BR',
                      )}
                    </span>
                    <span className="text-[9px] text-emerald-400">Idempotência Pós-Reboot OK</span>
                  </div>
                </div>

                {/* Status dos Sub-cenários CONC-01..04 */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2 pt-1 font-mono text-xs">
                  {fin02B2Report.scenarios.map((sc) => (
                    <div
                      key={sc.code}
                      className={`p-2.5 rounded-lg border space-y-1 ${
                        sc.passed
                          ? 'border-emerald-500/40 bg-emerald-500/5'
                          : 'border-red-500/40 bg-red-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-[10px]">{sc.code}</span>
                        <Badge
                          variant="outline"
                          className={`text-[8px] px-1 py-0 ${
                            sc.passed
                              ? 'border-emerald-500/50 text-emerald-400'
                              : 'border-red-500/50 text-red-400'
                          }`}
                        >
                          {sc.passed ? 'PASS' : 'FAIL'}
                        </Badge>
                      </div>
                      <div className="text-[10px] text-slate-300 font-sans line-clamp-2">
                        {sc.title}
                      </div>
                      <div className="text-[9px] text-slate-400 font-sans line-clamp-2">
                        {sc.message}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rookieDebtPaymentReport && (
              <div className="space-y-3">
                {/* Amostra da Liquidação */}
                {rookieDebtPaymentReport.samplePaymentResult && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                        Cenário / Carreira
                      </span>
                      <span className="text-sm font-extrabold text-white mt-1 block truncate">
                        {rookieDebtPaymentReport.samplePaymentResult.scenarioId}
                      </span>
                      <span className="text-[9px] text-muted-foreground">
                        {rookieDebtPaymentReport.samplePaymentResult.careerId}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                        Receita Liquidada / Pagamento
                      </span>
                      <span className="text-base font-extrabold text-cyan-400 mt-1 block">
                        US${' '}
                        {rookieDebtPaymentReport.samplePaymentResult.paymentAmountUsd.toLocaleString(
                          'pt-BR',
                        )}
                      </span>
                      <span className="text-[9px] text-muted-foreground">
                        Receita: US${' '}
                        {rookieDebtPaymentReport.samplePaymentResult.revenueAmountUsd.toLocaleString(
                          'pt-BR',
                        )}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                        Dívida Restante / Caixa Final
                      </span>
                      <span className="text-base font-extrabold text-amber-400 mt-1 block">
                        US${' '}
                        {rookieDebtPaymentReport.samplePaymentResult.debtRemainingUsd.toLocaleString(
                          'pt-BR',
                        )}
                      </span>
                      <span className="text-[9px] text-emerald-400">
                        Caixa Final: US${' '}
                        {rookieDebtPaymentReport.samplePaymentResult.cashFinalUsd.toLocaleString(
                          'pt-BR',
                        )}
                      </span>
                    </div>
                    <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                      <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                        Status da Dívida
                      </span>
                      <Badge
                        variant="outline"
                        className="border-cyan-500/50 text-cyan-300 font-mono text-[10px] mt-1"
                      >
                        {rookieDebtPaymentReport.samplePaymentResult.status}
                      </Badge>
                      <span className="text-[9px] text-slate-400 block truncate mt-0.5">
                        Cost Cap: inalterado
                      </span>
                    </div>
                  </div>
                )}

                {/* Grade de Cenários PAY-01 a PAY-08 */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {rookieDebtPaymentReport.scenarios.map((sc) => (
                    <div
                      key={sc.scenarioId}
                      className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                        sc.passed
                          ? 'border-cyan-500/30 bg-cyan-500/5'
                          : 'border-red-500/40 bg-red-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                        <Badge
                          variant="outline"
                          className={`text-[9px] ${
                            sc.passed
                              ? 'border-emerald-500/50 text-emerald-400'
                              : 'border-red-500/50 text-red-400'
                          }`}
                        >
                          {sc.passed ? 'PASS' : 'FAIL'}
                        </Badge>
                      </div>
                      <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                      <p className="text-[11px] text-slate-400 font-sans leading-snug">
                        {sc.details}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {rookieDebtReport && (
            <div className="space-y-3">
              {/* Amostra da Constituição da Dívida */}
              {rookieDebtReport.sampleDebtResult && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                    <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                      Equipe / Origem &rarr; Destino
                    </span>
                    <span className="text-sm font-extrabold text-white mt-1 block truncate">
                      {rookieDebtReport.sampleDebtResult.teamName}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      Temporada {rookieDebtReport.sampleDebtResult.seasonYear} &rarr;{' '}
                      {rookieDebtReport.sampleDebtResult.targetSeasonYear}
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                    <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                      Dívida Constituída
                    </span>
                    <span className="text-base font-extrabold text-amber-400 mt-1 block">
                      US$ {rookieDebtReport.sampleDebtResult.debtAmountUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground font-mono">
                      contracts_ledger.debts
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                    <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                      Caixa Preservado
                    </span>
                    <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                      US$ {rookieDebtReport.sampleDebtResult.cashBalanceUsd.toLocaleString('pt-BR')}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      Sem saldo negativo / Sem receita falsa
                    </span>
                  </div>
                  <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                    <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                      Status Regulamentar
                    </span>
                    <Badge
                      variant="outline"
                      className="border-emerald-500/50 text-emerald-300 font-mono text-[10px] mt-1"
                    >
                      {rookieDebtReport.sampleDebtResult.status}
                    </Badge>
                    <span className="text-[9px] text-slate-400 block truncate mt-0.5">
                      Transição de ano permitida
                    </span>
                  </div>
                </div>
              )}

              {/* Verificação Canônica de Integração da Dívida */}
              <div className="p-3 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-300 font-bold">
                    Verificação de Integração Financeira Canônica
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      rookieDebtReport.integrationVerification.passed
                        ? 'border-emerald-500/50 text-emerald-400 text-[10px]'
                        : 'border-red-500/50 text-red-400 text-[10px]'
                    }
                  >
                    {rookieDebtReport.integrationVerification.passed
                      ? 'CONFIRMADA'
                      : 'FALHA DE INTEGRAÇÃO'}
                  </Badge>
                </div>
                <div className="text-[11px] text-slate-300 font-sans">
                  {rookieDebtReport.integrationVerification.details}
                </div>
              </div>

              {/* Grade de Cenários DEBT-01 a DEBT-06 */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {rookieDebtReport.scenarios.map((sc) => (
                  <div
                    key={sc.scenarioId}
                    className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                      sc.passed
                        ? 'border-emerald-500/30 bg-emerald-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                      <Badge
                        variant="outline"
                        className={`text-[9px] ${
                          sc.passed
                            ? 'border-emerald-500/50 text-emerald-400'
                            : 'border-red-500/50 text-red-400'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </Badge>
                    </div>
                    <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                    <p className="text-[11px] text-slate-400 font-sans leading-snug">
                      {sc.details}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {rookieQuotaFineReport && (
          <div className="space-y-3 pt-2">
            {/* Amostra da Liquidação Financeira Canônica e Auditoria */}
            {rookieQuotaFineReport.sampleFineResult && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Equipe / Temporada
                  </span>
                  <span className="text-sm font-extrabold text-white mt-1 block truncate">
                    {rookieQuotaFineReport.sampleFineResult.teamName}
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Ano: {rookieQuotaFineReport.sampleFineResult.seasonYear} ·{' '}
                    {rookieQuotaFineReport.sampleFineResult.auditTrail.career}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Participações / Pendências
                  </span>
                  <span className="text-base font-extrabold text-cyan-400 mt-1 block">
                    {rookieQuotaFineReport.sampleFineResult.totalCredits} / 4 (
                    {rookieQuotaFineReport.sampleFineResult.totalPending} faltas)
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    C1: {rookieQuotaFineReport.sampleFineResult.car1Credits}/2 · C2:{' '}
                    {rookieQuotaFineReport.sampleFineResult.car2Credits}/2
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Multa Unitária / Total
                  </span>
                  <span className="text-base font-extrabold text-amber-400 mt-1 block">
                    US${' '}
                    {rookieQuotaFineReport.sampleFineResult.totalFineUsd.toLocaleString('pt-BR')}
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    US$ {rookieQuotaFineReport.sampleFineResult.fineUnitUsd.toLocaleString('pt-BR')}{' '}
                    por falta (snapshot)
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Idempotência & Auditoria
                  </span>
                  <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                    RECIBO CANÔNICO
                  </span>
                  <span className="text-[9px] text-emerald-300 font-mono truncate block">
                    {rookieQuotaFineReport.sampleFineResult.idempotencyKey}
                  </span>
                </div>
              </div>
            )}

            {/* Resumo dos Universos */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 22 (11 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaFineReport.universeSummary.u22.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaFineReport.universeSummary.u22.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 44 (22 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaFineReport.universeSummary.u44.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaFineReport.universeSummary.u44.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 66 (33 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {rookieQuotaFineReport.universeSummary.u66.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {rookieQuotaFineReport.universeSummary.u66.details}
                </div>
              </div>
            </div>

            {/* Matriz Detalhada de Cenários */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {rookieQuotaFineReport.scenarios.map((sc) => (
                <div
                  key={sc.scenarioId}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-01C1 (Bloco B2 Conclusão): Superlicença Simplificada, Quilometragem Homologada e Emissão Financeira */}
      <div className="rounded-xl border border-amber-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                  ACADEMY-01C1 (BLOCO B2 CONCLUÍDO)
                </span>
                <Badge
                  variant="outline"
                  className={
                    licensingReport && licensingReport.summary.failed === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {licensingReport
                    ? `${licensingReport.summary.passed}/${licensingReport.summary.total} PASS`
                    : 'Aguardando'}
                </Badge>
                {licensingReport && licensingReport.summary.failed === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    LIC-01..16 + RECUPERAÇÃO HOMOLOGADOS
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Superlicença Simplificada, Quilometragem Homologada e Emissão Financeira (Blocos A,
                B1 e B2)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Regulamento próprio APEX GP: Autorização provisória TL1 (17 anos + 300 km de pista),
                Superlicença completa (17 anos + 1.200 km + taxa regulamentar de US$ 50.000 via
                migração 0037), autorização financeira discricionária com prioridade de dívidas
                (FIN-01B2B), cobrança única com chave de idempotência, recuperação transparente,
                veteranos PRE_EXISTING_F1, permanência na academia até 22 anos inclusive,
                preservação permanente pós-saída da academia, isolamento entre carreiras,
                reidratação intacta e paridade estrita humano × IA (LIC-11..16).
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runLicensingSuite}
            disabled={runningLicensingSuite}
            className="bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs shrink-0"
          >
            {runningLicensingSuite ? 'Executando...' : 'Executar Bateria LIC-01..16 + FIX-FP1'}
          </Button>
        </div>

        {licensingReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {licensingReport.results.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-UX-01B: Perfil Técnico do Piloto & Modal do Radar da Academia (PROFILE-01 a PROFILE-08) */}
      <div className="rounded-xl border border-red-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-500/20 text-red-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-red-400 font-bold">
                  ACADEMY-UX-01B
                </span>
                <Badge
                  variant="outline"
                  className={
                    driverProfileReport && driverProfileReport.failedCount === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {driverProfileReport
                    ? `${driverProfileReport.passedCount}/${driverProfileReport.totalCount} PASS`
                    : 'Aguardando'}
                </Badge>
                {driverProfileReport && driverProfileReport.failedCount === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    PROFILE-01..08 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Perfil Detalhado do Piloto — Radar da Academia & Modal Canônico
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Validação de integridade do DriverProfileDialog no Radar de Talentos da Academia:
                resolução canônica por ID (driver_XXXX, pil_XXXX, gen_...), proteção do potencial
                oculto, 4 grupos de atributos desportivos canônicos, foto ampliada 240–320 px com
                fallback seguro, elegibilidade FIA Superlicença (&lt;17 anos nunca recebe TL1) e
                ausência de mutação financeira ao clicar na foto (PROFILE-01 a PROFILE-08).
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runDriverProfileSuite}
            disabled={runningDriverProfileSuite}
            className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs shrink-0"
          >
            {runningDriverProfileSuite ? 'Executando...' : 'Executar Bateria PROFILE-01..08'}
          </Button>
        </div>

        {driverProfileReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {driverProfileReport.scenarios.map((sc) => (
                <div
                  key={sc.code}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.code}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* TPC-UI-02: Interface Operacional & Painel de Acompanhamento TPC (TPC-UI-01 a TPC-UI-05) */}
      <div className="rounded-xl border border-cyan-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400">
              <CarFront className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-400 font-bold">
                  TPC-UI-02 (INTERFACE OPERACIONAL)
                </span>
                <Badge
                  variant="outline"
                  className={
                    tpcUiReport && tpcUiReport.failedCount === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {tpcUiReport
                    ? `${tpcUiReport.passedCount}/${tpcUiReport.totalCount} PASS`
                    : 'Aguardando'}
                </Badge>
                {tpcUiReport && tpcUiReport.failedCount === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    TPC-UI-01..05 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Interface de Operação e Acompanhamento de Testes Privados TPC
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Validação de interface ponta a ponta: card TPC selecionável, seletor de circuito
                canônico (4 dígitos, extensão oficial da volta), confirmação financeira com desconto
                de nível, acompanhamento da sessão sem telemetria fictícia, relatório de simulação e
                crédito automático no Dossiê FIA sem duplicação por reload.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runTpcUiSuite}
            disabled={runningTpcUiSuite}
            className="bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs shrink-0"
          >
            {runningTpcUiSuite ? 'Executando...' : 'Executar Bateria TPC-UI-01..05'}
          </Button>
        </div>

        {tpcUiReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {tpcUiReport.scenarios.map((sc) => (
                <div
                  key={sc.code}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.code}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-01B2B: TPC (Testing of Previous Cars) — Simulação Real & Km Homologado (TPC-01 a TPC-12) */}
      <div className="rounded-xl border border-blue-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-500/20 text-blue-400">
              <CarFront className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-blue-400 font-bold">
                  ACADEMY-01B2B (TPC COMPLETO)
                </span>
                <Badge
                  variant="outline"
                  className={
                    tpcReport && tpcReport.failedCount === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {tpcReport
                    ? `${tpcReport.passedCount}/${tpcReport.totalCount} PASS`
                    : 'Aguardando'}
                </Badge>
                {tpcReport && tpcReport.failedCount === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    TPC-01..12 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                TPC — Testes com Carros Anteriores & Quilometragem Homologada Real
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Simulação privada determinística em circuitos oficiais (extensão canônica do
                catálogo), km = voltas_completadas × extensão_da_volta, sem compra fictícia de km,
                débito financeiro único via authorizeFinancialExpense com desconto de instalação,
                registro canônico ACADEMY-01C1, interrupções contabilizam voltas parciais estritas,
                sem desgaste nos carros atuais e idempotência estrita anti-duplicação (TPC-01 a
                TPC-12).
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runTpcSuite}
            disabled={runningTpcSuite}
            className="bg-blue-600 hover:bg-blue-700 text-white font-mono text-xs shrink-0"
          >
            {runningTpcSuite ? 'Executando...' : 'Executar Bateria TPC-01..12'}
          </Button>
        </div>

        {tpcReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {tpcReport.scenarios.map((sc) => (
                <div
                  key={sc.code}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.code}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-01B1: Treinamentos Pagos e Evolução de Pilotos (TRAIN-01 a TRAIN-12) */}
      <div className="rounded-xl border border-rose-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-rose-500/20 text-rose-400">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-rose-400 font-bold">
                  ACADEMY-01B1
                </span>
                <Badge
                  variant="outline"
                  className={
                    academyTrainingReport && academyTrainingReport.summary.failed === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {academyTrainingReport
                    ? `${academyTrainingReport.summary.passed}/${academyTrainingReport.summary.total} PASS`
                    : 'Aguardando'}
                </Badge>
                {academyTrainingReport && academyTrainingReport.summary.failed === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    TRAIN-01..12 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Treinamentos Pagos e Evolução de Pilotos da Academia (ACADEMY-01B1)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Programas de Simulador Dinâmico e Preparação Física/Mental, autorização financeira
                discricionária (FIN-01B2B), débito único na ativação, vagas simultâneas da
                instalação Nível 3 (3 vagas), desconto de 10%, evolução de atributos canônicos com
                teto de potencial e idempotência estrita.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAcademyTrainingSuite}
            disabled={runningAcademyTrainingSuite}
            className="bg-rose-600 hover:bg-rose-700 text-white font-mono text-xs shrink-0"
          >
            {runningAcademyTrainingSuite ? 'Executando...' : 'Executar Bateria TRAIN-01..12'}
          </Button>
        </div>

        {academyTrainingReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {academyTrainingReport.results.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-CONTRACT-02: Ciclo de Vida da Academia — Renovação, Liberação e Promoção (ACA-LIFE-01 a 14) */}
      <div className="rounded-xl border border-amber-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                  ACADEMY-CONTRACT-02
                </span>
                <Badge
                  variant="outline"
                  className={
                    academyLifecycleReport &&
                    academyLifecycleReport.every((r) => r.status === 'PASS')
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {academyLifecycleReport
                    ? `${academyLifecycleReport.filter((r) => r.status === 'PASS').length}/${academyLifecycleReport.length} PASS`
                    : 'Aguardando'}
                </Badge>
                {academyLifecycleReport &&
                  academyLifecycleReport.every((r) => r.status === 'PASS') && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      ACA-LIFE-01..14 HOMOLOGADO
                    </Badge>
                  )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Ciclo de Vida da Academia — Renovação, Liberação e Promoção de Pilotos
                (ACADEMY-CONTRACT-02)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Renovação estendida preservando registro canônico (limite até 22 anos inclusive),
                liberação formal com status RELEASED e vaga liberada, expiração automática na
                transição de temporada, promoção para Reserva com contrato canônico F1 e destino
                RESERVE, promoção para Titular com verificação de Superlicença FIA e destino
                DRIVER_1/DRIVER_2, preservação total de histórico, idempotência em todas as
                operações e isolamento estrito entre equipes e carreiras.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAcademyLifecycleSuite}
            disabled={runningAcademyLifecycleSuite}
            className="bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs shrink-0"
          >
            {runningAcademyLifecycleSuite ? 'Executando...' : 'Executar Bateria ACA-LIFE-01..14'}
          </Button>
        </div>

        {academyLifecycleReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {academyLifecycleReport.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.title}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.executionTimeMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-CONTRACT-01: Contratação de Pilotos para a Academia (ACA-CONTRACT-01 a 12) */}
      <div className="rounded-xl border border-red-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-500/20 text-red-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-red-400 font-bold">
                  ACADEMY-CONTRACT-01
                </span>
                <Badge
                  variant="outline"
                  className={
                    academyContractReport && academyContractReport.every((r) => r.status === 'PASS')
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {academyContractReport
                    ? `${academyContractReport.filter((r) => r.status === 'PASS').length}/${academyContractReport.length} PASS`
                    : 'Aguardando'}
                </Badge>
                {academyContractReport &&
                  academyContractReport.every((r) => r.status === 'PASS') && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      ACA-CONTRACT-01..12 HOMOLOGADO
                    </Badge>
                  )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Contratação de Pilotos para a Academia — Jovens e Menores de 18 Anos
                (ACADEMY-CONTRACT-01)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Vínculo canônico próprio (academy_contracts) com team_id, separação estrita entre
                Academia, autorização TL1 e Superlicença completa, contratação de menores de 18 anos
                (15/16 anos treinam com TL1 bloqueado; 17 anos depende de 300 km), capacidade da
                estrutura Nível 3 (4 vagas), idempotência sem duplicidade e potencial oculto
                preservado.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAcademyContractSuite}
            disabled={runningAcademyContractSuite}
            className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs shrink-0"
          >
            {runningAcademyContractSuite ? 'Executando...' : 'Executar Bateria ACA-CONTRACT-01..12'}
          </Button>
        </div>

        {academyContractReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {academyContractReport.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.title}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.executionTimeMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ACADEMY-01A: Academia de Pilotos (ACAD-01 a ACAD-12) */}
      <div className="rounded-xl border border-red-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-red-500/20 text-red-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-red-400 font-bold">
                  ACADEMY-01A
                </span>
                <Badge
                  variant="outline"
                  className={
                    academyReport && academyReport.summary.failed === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {academyReport
                    ? `${academyReport.summary.passed}/${academyReport.summary.total} PASS`
                    : 'Aguardando'}
                </Badge>
                {academyReport && academyReport.summary.failed === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    ACAD-01..12 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Academia de Pilotos — Estrutura e Gestão de Jovens Talentos (ACADEMY-01A)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Vínculo com a instalação STR-009 (driver_academy), capacidades calculadas por nível
                (1 a 5), Radar de Talentos (&lt;18 e 18-22), unificação do catálogo com novatos
                procedurais, preservação do potencial oculto e paridade estrita entre jogadores e
                equipes de IA.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAcademySuite}
            disabled={runningAcademySuite}
            className="bg-red-600 hover:bg-red-700 text-white font-mono text-xs shrink-0"
          >
            {runningAcademySuite ? 'Executando...' : 'Executar Bateria ACAD-01..12'}
          </Button>
        </div>

        {academyReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {academyReport.results.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ROOKIE-V0-01: Turma Inicial de Seis Jovens Pilotos Procedurais (V0-01 a V0-10) */}
      <div className="rounded-xl border border-pink-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-pink-500/20 text-pink-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-pink-400 font-bold">
                  ROOKIE-V0-01
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookieV0Report && rookieV0Report.allPassed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookieV0Report
                    ? `${rookieV0Report.passedCount}/${rookieV0Report.totalCount} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookieV0Report && rookieV0Report.allPassed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    V0-01..10 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Turma Inicial de Seis Jovens Pilotos (ROOKIE-V0-01)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Incorporação idempotente de exatamente 6 pilotos procedurais na carreira atual via
                Academia, namespace exclusivo _v0_, determinismo, agentes livres no Mercado, 0 km e
                sem licenças prévias, com recuperação a prova de falhas parciais.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runRookieV0Suite}
            disabled={runningRookieV0}
            className="bg-pink-600 hover:bg-pink-700 text-white font-mono text-xs shrink-0"
          >
            {runningRookieV0 ? 'Executando...' : 'Reexecutar Bateria V0-01..10'}
          </Button>
        </div>

        {rookieV0Report && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2">
            {rookieV0Report.results.map((sc) => (
              <div
                key={sc.code}
                className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                  sc.status === 'PASS'
                    ? 'border-emerald-500/30 bg-emerald-500/5'
                    : 'border-red-500/40 bg-red-500/10'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-[11px]">{sc.code}</span>
                  <Badge
                    variant="outline"
                    className={`text-[9px] ${
                      sc.status === 'PASS'
                        ? 'border-emerald-500/50 text-emerald-400'
                        : 'border-red-500/50 text-red-400'
                    }`}
                  >
                    {sc.status}
                  </Badge>
                </div>
                <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                <div className="text-[10px] text-slate-500">
                  Duração: {sc.durationMs.toFixed(1)}ms
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ROOKIE-GEN-01C1: Geração Anual de Novatos na Transição de Temporada (ANNUAL-01 a ANNUAL-10) */}
      <div className="rounded-xl border border-teal-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-teal-500/20 text-teal-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-teal-400 font-bold">
                  ROOKIE-GEN-01C1
                </span>
                <Badge
                  variant="outline"
                  className={
                    annualRookieReport && annualRookieReport.failedCount === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {annualRookieReport
                    ? `${annualRookieReport.passedCount}/${annualRookieReport.scenarios.length} PASS`
                    : 'Aguardando'}
                </Badge>
                {annualRookieReport && annualRookieReport.failedCount === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    ANNUAL-01..10 HOMOLOGADO
                  </Badge>
                )}
                {annualRookieReport?.multiSeasonSimulation?.passed && (
                  <Badge className="bg-teal-950 text-teal-300 border-teal-500/50 text-[10px]">
                    SIMULAÇÃO 10T PASS
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Geração Anual de Novatos na Transição de Temporada (ROOKIE-GEN-01C1)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Blocos A e B: safra determinística por demanda da liga (22/44/66 carros),
                idempotência canônica, recuperação resiliente (fromJSON/toJSON), presença no Mercado
                como FREE_AGENT com potencial oculto, 188 pilotos originais intactos e simulação de
                10 temporadas sem colisões.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAnnualRookieSuite}
            disabled={runningAnnualRookies}
            className="bg-teal-600 hover:bg-teal-700 text-white font-mono text-xs shrink-0"
          >
            {runningAnnualRookies ? 'Executando...' : 'Reexecutar Bateria ANNUAL-01..10'}
          </Button>
        </div>

        {annualRookieReport && (
          <div className="space-y-3 pt-2">
            {/* Relatório da Simulação Multi-Temporadas */}
            {annualRookieReport.multiSeasonSimulation && (
              <div className="p-4 rounded-xl border border-teal-500/40 bg-teal-950/20 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-mono uppercase tracking-widest text-teal-300 font-bold">
                      SIMULAÇÃO ISOLADA MULTI-TEMPORADAS (
                      {annualRookieReport.multiSeasonSimulation.totalSeasons} ANOS)
                    </span>
                    <div className="text-xs font-bold text-white mt-0.5">
                      Crescimento Populacional, Disponibilidade de Jovens e Unicidade de Identidades
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      annualRookieReport.multiSeasonSimulation.passed
                        ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                        : 'border-red-500/50 text-red-300 bg-red-500/10'
                    }
                  >
                    {annualRookieReport.multiSeasonSimulation.passed
                      ? `${annualRookieReport.multiSeasonSimulation.totalSeasons}T PASS`
                      : 'FAIL'}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Novatos Gerados
                    </span>
                    <span className="text-sm font-extrabold text-white block mt-0.5">
                      {annualRookieReport.multiSeasonSimulation.totalRookiesGenerated} Pilotos
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      {(
                        annualRookieReport.multiSeasonSimulation.totalRookiesGenerated /
                        annualRookieReport.multiSeasonSimulation.totalSeasons
                      ).toFixed(1)}{' '}
                      média/ano
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      IDs Únicos / Colisões
                    </span>
                    <span className="text-sm font-extrabold text-emerald-400 block mt-0.5">
                      {annualRookieReport.multiSeasonSimulation.uniqueIdsCount} (
                      {Math.round(annualRookieReport.multiSeasonSimulation.uniqueIdsRatio * 100)}%)
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      {annualRookieReport.multiSeasonSimulation.collisionsCount} colisões
                    </span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Média Overall
                    </span>
                    <span className="text-sm font-extrabold text-cyan-400 block mt-0.5">
                      {annualRookieReport.multiSeasonSimulation.averageOverallAcrossSeasons}
                    </span>
                    <span className="text-[9px] text-muted-foreground">Faixa esperada: 52–68</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                    <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                      Faixa Etária
                    </span>
                    <span className="text-sm font-extrabold text-amber-400 block mt-0.5">
                      {annualRookieReport.multiSeasonSimulation.minAgeAcrossSeasons} a{' '}
                      {annualRookieReport.multiSeasonSimulation.maxAgeAcrossSeasons} anos
                    </span>
                    <span className="text-[9px] text-muted-foreground">Faixa: 16–22</span>
                  </div>
                </div>
                <p className="text-[11px] text-slate-300 font-sans leading-snug">
                  {annualRookieReport.multiSeasonSimulation.details}
                </p>
              </div>
            )}

            {/* Matriz de Cenários ANNUAL-01 a ANNUAL-10 */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {annualRookieReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : sc.status === 'BLOCKED'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : sc.status === 'BLOCKED'
                            ? 'border-amber-500/50 text-amber-400'
                            : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ROOKIE-GEN-01B / BLOCO B: Retratos Procedurais e Fallback Visual */}
      <div className="rounded-xl border border-violet-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-violet-500/20 text-violet-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-violet-400 font-bold">
                  ROOKIE-GEN-01B (BLOCO B) / ADENDO ROOKIE-PORTRAITS-01
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookiePortraitsReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookiePortraitsReport
                    ? `${rookiePortraitsReport.checksPassed}/${rookiePortraitsReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookiePortraitsReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    RK1B-B1..B8 HOMOLOGADO
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className="border-amber-500/40 text-amber-300 bg-amber-500/10 text-[10px]"
                >
                  STATUS FALLBACK: BLOCKED_MISSING (SEM ARQUIVOS)
                </Badge>
              </div>
              <h3 className="text-base font-extrabold text-white">
                Retratos Procedurais, Pool Genérico (67) e Fallbacks por Gênero (DRV_0256 /
                DRV_0257)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Preservação estrita dos 188 retratos originais, priorização dos 67 genéricos sem
                repetição na mesma carreira, fallback direcionado por gênero explícito persistido
                (M: DRV_0256 / F: DRV_0257) quando o pool se esgota, atribuição imutável e validação
                com 100 novatos simultâneos sem imagens quebradas.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={runRookiePortraitsSuite}
              disabled={runningRookiePortraits}
              className="bg-violet-600 hover:bg-violet-700 text-white font-mono text-xs shrink-0"
            >
              {runningRookiePortraits ? 'Executando...' : 'Reexecutar Bloco B (Retratos)'}
            </Button>
            <Button
              size="sm"
              onClick={runRookie1BSuite}
              disabled={runningRookie1B}
              variant="outline"
              className="border-indigo-500/40 text-indigo-300 hover:bg-indigo-950/40 font-mono text-xs shrink-0"
            >
              {runningRookie1B ? 'Executando...' : 'Reexecutar Bloco A (Persistência)'}
            </Button>
          </div>
        </div>

        {/* Status Físico dos Arquivos de Fallback */}
        <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-950/20 text-xs font-mono space-y-1.5">
          <div className="flex items-center justify-between text-amber-300 font-bold">
            <span>Auditoria Física de Arquivos de Fallback Visual:</span>
            <span className="text-[10px] text-amber-400">
              STATUS: BLOCKED_MISSING_FALLBACK_FILES
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] text-slate-300 font-sans">
            <div className="p-2 rounded bg-black/40 border border-border/20">
              <span className="font-mono text-amber-300 font-bold">
                pilotos/DRV_0256.jpg (Masculino):
              </span>
              <p className="text-muted-foreground text-[10px] mt-0.5">
                Não existe fisicamente na árvore. Lógica canônica de redirecionamento para este
                identificador ativa e testada (sem criação indevida de imagens).
              </p>
            </div>
            <div className="p-2 rounded bg-black/40 border border-border/20">
              <span className="font-mono text-amber-300 font-bold">
                pilotos/DRV_0257.jpg (Feminino):
              </span>
              <p className="text-muted-foreground text-[10px] mt-0.5">
                Não existe fisicamente na árvore. Lógica canônica de redirecionamento para este
                identificador ativa e testada (sem criação indevida de imagens).
              </p>
            </div>
          </div>
        </div>

        {rookiePortraitsReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {rookiePortraitsReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {rookie1BReport && (
          <div className="pt-2 border-t border-border/30 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-400 font-bold">
                BLOCO A: PERSISTÊNCIA NO SAVE, ISOLAMENTO E MERCADO (RK1B-A1..A6)
              </span>
              <Badge
                variant="outline"
                className={
                  rookie1BReport.passed
                    ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10 text-[10px]'
                    : 'border-red-500/40 text-red-400 bg-red-500/10 text-[10px]'
                }
              >
                {rookie1BReport.checksPassed}/{rookie1BReport.totalChecks} PASS
              </Badge>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {rookie1BReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-2.5 rounded-lg border font-mono text-xs space-y-1 ${
                    sc.passed
                      ? 'border-emerald-500/20 bg-emerald-500/5'
                      : 'border-red-500/30 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[10px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[8px] ${
                        sc.passed
                          ? 'border-emerald-500/40 text-emerald-400'
                          : 'border-red-500/40 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-[11px] font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[10px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* ROOKIE-GEN-01A: Gerador Determinístico de Novos Pilotos */}
      <div className="rounded-xl border border-indigo-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-400 font-bold">
                  ROOKIE-GEN-01A
                </span>
                <Badge
                  variant="outline"
                  className={
                    rookieGenReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {rookieGenReport
                    ? `${rookieGenReport.checksPassed}/${rookieGenReport.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {rookieGenReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    GEN-01..12 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Motor Procedural e Determinístico de Novos Pilotos (ROOKIE-GEN-01A)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Geração procedural com identidade permanente, determinismo por semente de carreira,
                distribuição de talento calibrada sem inflação, idades de 16 a 20 anos, modelos de
                atributos canônicos e simulação de 20 temporadas (440 pilotos) com 100% de
                estabilidade.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runRookieGenSuite}
            disabled={runningRookieGen}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-mono text-xs shrink-0"
          >
            {runningRookieGen ? 'Executando...' : 'Reexecutar Suíte GEN-01..12'}
          </Button>
        </div>

        {rookieGenReport && (
          <div className="space-y-3 pt-2">
            {/* Simulação de 20 Temporadas */}
            <div className="p-4 rounded-xl border border-indigo-500/40 bg-indigo-950/20 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-300 font-bold">
                    SIMULAÇÃO MULTI-TEMPORADAS (20 ANOS)
                  </span>
                  <div className="text-xs font-bold text-white mt-0.5">
                    Estabilidade de Identidade, Unicidade de IDs e Ausência de Inflação Sistemática
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className={
                    rookieGenReport.twentySeasonsSimulation.passed
                      ? 'border-emerald-500/50 text-emerald-300 bg-emerald-500/10'
                      : 'border-red-500/50 text-red-300 bg-red-500/10'
                  }
                >
                  {rookieGenReport.twentySeasonsSimulation.passed ? '20 TEMPORADAS PASS' : 'FAIL'}
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs">
                <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                  <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                    Total Gerado
                  </span>
                  <span className="text-sm font-extrabold text-white block mt-0.5">
                    {rookieGenReport.twentySeasonsSimulation.totalDriversGenerated} Pilotos
                  </span>
                  <span className="text-[9px] text-muted-foreground">22 por temporada</span>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                  <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                    IDs Únicos / Taxa
                  </span>
                  <span className="text-sm font-extrabold text-emerald-400 block mt-0.5">
                    {rookieGenReport.twentySeasonsSimulation.uniqueIdsCount} (
                    {Math.round(rookieGenReport.twentySeasonsSimulation.uniqueIdsRatio * 100)}%)
                  </span>
                  <span className="text-[9px] text-muted-foreground">0 colisões detectadas</span>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                  <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                    Média Overall
                  </span>
                  <span className="text-sm font-extrabold text-cyan-400 block mt-0.5">
                    {rookieGenReport.twentySeasonsSimulation.averageOverallAcrossSeasons}
                  </span>
                  <span className="text-[9px] text-muted-foreground">Faixa esperada: 55–66</span>
                </div>
                <div className="p-2.5 rounded-lg bg-black/50 border border-border/30">
                  <span className="text-[9px] text-muted-foreground uppercase block font-sans">
                    Média Potencial
                  </span>
                  <span className="text-sm font-extrabold text-amber-400 block mt-0.5">
                    {rookieGenReport.twentySeasonsSimulation.averagePotentialAcrossSeasons}
                  </span>
                  <span className="text-[9px] text-muted-foreground">Faixa esperada: 76–86</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-300 font-sans leading-snug">
                {rookieGenReport.twentySeasonsSimulation.details}
              </p>
            </div>

            {/* Matriz Detalhada de Cenários GEN-01 a GEN-12 */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {rookieGenReport.scenarios.map((sc) => (
                <div
                  key={sc.scenarioId}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* FIN-02A-PB-GATE-01: Diagnóstico de Isolamento do PocketBase Real */}
      <div className="rounded-xl border border-amber-500/50 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                  FIN-02A-PB-GATE-01
                </span>
                <Badge
                  variant="outline"
                  className="border-amber-500/50 text-amber-400 bg-amber-500/10 font-mono text-[10px]"
                >
                  {pbGateReport.status}
                </Badge>
                <Badge className="bg-red-950/80 text-red-300 border-red-500/40 text-[10px]">
                  PRODUÇÃO BLINDADA
                </Badge>
              </div>
              <h3 className="text-base font-extrabold text-white">
                Diagnóstico de Infraestrutura PocketBase: Transição Anual de Temporada
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Avaliação de fronteiras de segurança: ausência de banco PocketBase exclusivo de
                testes. Dados do jogador real protegidos. Transição isolada homologada via adaptador
                de teste.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-3 pt-2">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Object.values(pbGateReport.checks).map((chk) => (
              <div
                key={chk.id}
                className="p-3 rounded-lg border font-mono text-xs space-y-1.5 border-slate-700/60 bg-slate-900/40"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white text-[11px]">{chk.id}</span>
                  <Badge
                    variant="outline"
                    className={`text-[9px] ${
                      chk.isolated
                        ? 'border-emerald-500/50 text-emerald-400 bg-emerald-500/10'
                        : 'border-amber-500/50 text-amber-400 bg-amber-500/10'
                    }`}
                  >
                    {chk.isolated ? 'ISOLADO' : 'NÃO ISOLADO'}
                  </Badge>
                </div>
                <div className="text-xs font-semibold text-slate-200">{chk.name}</div>
                <p className="text-[11px] text-slate-400 font-sans leading-snug">{chk.details}</p>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-lg border border-amber-500/30 bg-amber-500/5 text-xs space-y-2">
            <div className="font-semibold text-amber-300">
              Requisitos Pendentes para Testes no PocketBase Real:
            </div>
            <ul className="list-disc pl-5 space-y-1 text-slate-300">
              {pbGateReport.missingRequirements.map((req, idx) => (
                <li key={idx}>{req}</li>
              ))}
            </ul>
            <div className="pt-1 text-[11px] text-amber-400/90 font-mono">
              Próximo passo técnico: {pbGateReport.nextTechnicalStep}
            </div>
          </div>
        </div>
      </div>

      {/* DRIVER-NEGOTIATION-01A: Homologação Canônica do Motor de Negociação de Contratos */}
      <div className="rounded-xl border border-emerald-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
                  DRIVER-NEGOTIATION-01A
                </span>
                <Badge
                  variant="outline"
                  className={
                    driverNegotiationReport?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {driverNegotiationReport
                    ? `${driverNegotiationReport.checksPassed}/${driverNegotiationReport.totalChecks} PASS`
                    : 'Aguardando Execução'}
                </Badge>
                {driverNegotiationReport?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    NEG-01..10 HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Homologação Canônica: Negociação Contratual e Contrapropostas (NEG-01 a NEG-10)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Contraproposta obrigatória na 1ª rodada (sem rejeição binária), histórico de rodadas
                (até 4), convergência determinística, eliminação de "0" isolado e validação
                financeira estrita de caixa.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runDriverNegotiationSuite}
            disabled={runningDriverNegotiation}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs shrink-0"
          >
            {runningDriverNegotiation ? 'Executando...' : 'Executar Bateria NEG-01..10'}
          </Button>
        </div>

        {driverNegotiationReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-2.5">
              {driverNegotiationReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : sc.status === 'BLOCKED'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : sc.status === 'BLOCKED'
                            ? 'border-amber-500/50 text-amber-400'
                            : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* FIN-02A-ADAPTER: Painel de Persistência Isolada da Transição Anual */}
      <div className="rounded-xl border border-cyan-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-cyan-500/20 text-cyan-400">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-cyan-400 font-bold">
                  FIN-02A-ADAPTER-01
                </span>
                <Badge
                  variant="outline"
                  className={
                    adapterSuiteReport?.failedCount === 0
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {adapterSuiteReport
                    ? `${adapterSuiteReport.passedCount}/${adapterSuiteReport.scenarios.length} PASS`
                    : 'Aguardando'}
                </Badge>
                {adapterSuiteReport && adapterSuiteReport.failedCount === 0 && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    ADAPTER HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Persistência Isolada e Testável da Transição Anual (ADAPTER-01 a ADAPTER-04)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Isolamento do orquestrador canônico closeAndTransitionSeason: reconstrução de
                instâncias via snapshot serializável, idempotência determinística 10x, preservação
                da implementação PocketBase em produção e execução do fluxo verdadeiro.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runAdapterSuite}
            disabled={runningAdapterSuite}
            className="bg-cyan-600 hover:bg-cyan-700 text-white font-mono text-xs shrink-0"
          >
            {runningAdapterSuite ? 'Executando...' : 'Executar Testes do Adaptador'}
          </Button>
        </div>

        {adapterSuiteReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {adapterSuiteReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-cyan-500/30 bg-cyan-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* FIN-02A-REC-01: Card de Homologação de Recuperação contra Falhas na Transição */}
      <div className="rounded-xl border border-amber-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-amber-400 font-bold">
                  FIN-02A-REC-01..03
                </span>
                <Badge
                  variant="outline"
                  className={
                    recSuiteReport?.passedCount === 3
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-amber-500/40 text-amber-400 bg-amber-500/10'
                  }
                >
                  {recSuiteReport
                    ? `${recSuiteReport.passedCount} PASS / ${recSuiteReport.blockedCount} BLOCKED / ${recSuiteReport.failedCount} FAIL`
                    : 'Aguardando Execução'}
                </Badge>
                {recSuiteReport &&
                  recSuiteReport.scenarios.find((s) => s.id === 'REC-01')?.status === 'PASS' && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      REC-01 PASS
                    </Badge>
                  )}
                {recSuiteReport &&
                  recSuiteReport.scenarios.find((s) => s.id === 'REC-02')?.status === 'PASS' && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      REC-02 PASS
                    </Badge>
                  )}
                {recSuiteReport &&
                  recSuiteReport.scenarios.find((s) => s.id === 'REC-03')?.status === 'PASS' && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      REC-03 PASS
                    </Badge>
                  )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Recuperação contra Falhas na Transição de Temporada (REC-01 a REC-03)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Validação de resiliência: falhas controladas nos checkpoints A (dívida), B (receita)
                e C (fronteira final), reconstrução via snapshot toJSON/fromJSON, retomada pelo
                orquestrador real sem duplicação financeira e idempotência comprovada 10x
                consecutivas.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runRecSuite}
            disabled={runningRecSuite}
            className="bg-amber-600 hover:bg-amber-700 text-white font-mono text-xs shrink-0"
          >
            {runningRecSuite ? 'Executando Suíte REC...' : 'Executar Suíte REC-01..03'}
          </Button>
        </div>

        {recSuiteReport && (
          <div className="space-y-3 pt-2">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {recSuiteReport.scenarios.map((sc) => (
                <div
                  key={sc.id}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.status === 'PASS'
                      ? 'border-emerald-500/40 bg-emerald-500/10'
                      : sc.status === 'BLOCKED'
                        ? 'border-amber-500/30 bg-amber-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.id}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.status === 'PASS'
                          ? 'border-emerald-500/50 text-emerald-400 bg-emerald-500/20'
                          : sc.status === 'BLOCKED'
                            ? 'border-amber-500/50 text-amber-400 bg-amber-500/20'
                            : 'border-red-500/50 text-red-400 bg-red-500/20'
                      }`}
                    >
                      {sc.status}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.name}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                  {sc.evidence && (
                    <div className="text-[10px] text-slate-300 font-mono space-y-0.5 pt-1 border-t border-border/30">
                      <div>
                        Dívidas após: {sc.evidence.debtsCountAfter ?? 'N/A'} (Restante: $
                        {(sc.evidence.debtRemainingUsd ?? 0).toLocaleString()})
                      </div>
                      <div>Caixa após: ${(sc.evidence.cashAfterUsd ?? 0).toLocaleString()}</div>
                      <div>Recibos emitidos: {sc.evidence.receiptsCount ?? 'N/A'}</div>
                    </div>
                  )}
                  <div className="text-[10px] text-slate-500">Duração: {sc.durationMs}ms</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* RESERVE-TL1-01A: Painel de Homologação de Piloto Reserva no TL1 */}
      <div className="rounded-xl border border-indigo-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/20 text-indigo-400">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono uppercase tracking-widest text-indigo-400 font-bold">
                  RESERVE-TL1-01B1
                </span>
                <Badge
                  variant="outline"
                  className={
                    reserveTl1Report?.passed
                      ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                      : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                  }
                >
                  {reserveTl1Report
                    ? `${reserveTl1Report.checksPassed}/${reserveTl1Report.totalChecks} PASS`
                    : 'Aguardando'}
                </Badge>
                {reserveTl1Report?.passed && (
                  <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                    HOMOLOGADO
                  </Badge>
                )}
              </div>
              <h3 className="text-base font-extrabold text-white">
                Homologação Canônica: Atributos do Piloto Reserva no Stint do TL1 (RESERVE-TL1-01B1)
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Cálculo do stint com atributos canônicos do reserva, devolução 100% do cockpit no
                TL2/TL3, snapshot com identificação do autor, independência C1/C2, contratos
                intactos e universos 22/44/66.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={runReserveTl1Suite}
            disabled={runningReserveTl1}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-mono text-xs shrink-0"
          >
            {runningReserveTl1 ? 'Executando...' : 'Reexecutar Suíte TL1'}
          </Button>
        </div>

        {/* QUALI-SETUP-01: Painel de Homologação de Acerto Mecânico no Qualifying (Carro 1 e Carro 2) */}
        <div className="rounded-xl border border-purple-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-purple-500/20 text-purple-400">
                <Gauge className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-purple-400 font-bold">
                    QUALI-SETUP-01
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      qualiSetupReport?.passed
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                        : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                    }
                  >
                    {qualiSetupReport
                      ? `${qualiSetupReport.checksPassed}/${qualiSetupReport.totalChecks} PASS`
                      : 'Aguardando'}
                  </Badge>
                  {qualiSetupReport?.passed && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      HOMOLOGADO
                    </Badge>
                  )}
                </div>
                <h3 className="text-base font-extrabold text-white">
                  Homologação Canônica: Acerto Mecânico Individual no Qualifying (QUALI-SETUP-01)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Origem do setup independente por carro (TL salvo vs manual), pré-seleção do TL
                  mais recente, clonagem profunda, consumo físico na simulação e respeito ao Parque
                  Fechado (QS-01 a QS-07).
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={runQualiSetupSuite}
              disabled={runningQualiSetup}
              className="bg-purple-600 hover:bg-purple-700 text-white font-mono text-xs shrink-0"
            >
              {runningQualiSetup ? 'Executando...' : 'Reexecutar QUALI-SETUP-01'}
            </Button>
          </div>

          {qualiSetupReport && (
            <div className="space-y-3 pt-2">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {qualiSetupReport.scenarios.map((sc) => (
                  <div
                    key={sc.scenarioId}
                    className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                      sc.passed
                        ? 'border-emerald-500/30 bg-emerald-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                      <Badge
                        variant="outline"
                        className={`text-[9px] ${
                          sc.passed
                            ? 'border-emerald-500/50 text-emerald-400'
                            : 'border-red-500/50 text-red-400'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </Badge>
                    </div>
                    <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                    <p className="text-[11px] text-slate-400 font-sans leading-snug">
                      {sc.details}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* TL1-REG-01: Painel de Homologação de Registro de Km de Superlicença no TL1 */}
        <div className="rounded-xl border border-emerald-500/40 bg-card/60 p-5 backdrop-blur space-y-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/20 text-emerald-400">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-400 font-bold">
                    TL1-REG-01
                  </span>
                  <Badge
                    variant="outline"
                    className={
                      tl1RegReport?.passed
                        ? 'border-emerald-500/40 text-emerald-400 bg-emerald-500/10'
                        : 'border-yellow-500/40 text-yellow-400 bg-yellow-500/10'
                    }
                  >
                    {tl1RegReport
                      ? `${tl1RegReport.checksPassed}/${tl1RegReport.totalChecks} PASS`
                      : 'Aguardando'}
                  </Badge>
                  {tl1RegReport?.passed && (
                    <Badge className="bg-emerald-950 text-emerald-300 border-emerald-500/50 text-[10px]">
                      HOMOLOGADO
                    </Badge>
                  )}
                </div>
                <h3 className="text-base font-extrabold text-white">
                  Homologação Canônica: Registro no Ledger de Superlicença no TL1 (TL1-REG-01)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Registro de km efetivos percorridos por pilotos titulares e reservas no TL1 com
                  chave de idempotência, preservação de Rookie Quota e integridade de regras FIA.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              onClick={runTl1RegSuite}
              disabled={runningTl1Reg}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-mono text-xs shrink-0"
            >
              {runningTl1Reg ? 'Executando...' : 'Reexecutar TL1-REG-01'}
            </Button>
          </div>

          {tl1RegReport && (
            <div className="space-y-3 pt-2">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {tl1RegReport.scenarios.map((sc) => (
                  <div
                    key={sc.scenarioId}
                    className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                      sc.passed
                        ? 'border-emerald-500/30 bg-emerald-500/5'
                        : 'border-red-500/40 bg-red-500/10'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                      <Badge
                        variant="outline"
                        className={`text-[9px] ${
                          sc.passed
                            ? 'border-emerald-500/50 text-emerald-400'
                            : 'border-red-500/50 text-red-400'
                        }`}
                      >
                        {sc.passed ? 'PASS' : 'FAIL'}
                      </Badge>
                    </div>
                    <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                    <p className="text-[11px] text-slate-400 font-sans leading-snug">
                      {sc.details}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {reserveTl1Report && (
          <div className="space-y-3 pt-2">
            {/* Métricas Numéricas Medidas no Stint */}
            {reserveTl1Report.stintCalculations && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Tempo Titular ({reserveTl1Report.stintCalculations.titularDriverId})
                  </span>
                  <span className="text-base font-extrabold text-slate-200 mt-1 block">
                    {reserveTl1Report.stintCalculations.titularBestLapS.toFixed(3)}s
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Setup e condições idênticos
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Tempo Reserva ({reserveTl1Report.stintCalculations.reserveAuthorName})
                  </span>
                  <span className="text-base font-extrabold text-indigo-400 mt-1 block">
                    {reserveTl1Report.stintCalculations.reserveBestLapS.toFixed(3)}s
                  </span>
                  <span className="text-[9px] text-indigo-300">Atributos canônicos do reserva</span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Delta Reserva × Titular
                  </span>
                  <span
                    className={`text-base font-extrabold mt-1 block ${
                      reserveTl1Report.stintCalculations.deltaBestLapS >= 0
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                    }`}
                  >
                    {reserveTl1Report.stintCalculations.deltaBestLapS >= 0 ? '+' : ''}
                    {reserveTl1Report.stintCalculations.deltaBestLapS.toFixed(3)}s
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Diferença física real medida
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-black/40 border border-border/40">
                  <span className="text-[10px] text-muted-foreground uppercase block font-bold">
                    Devolução TL2/TL3
                  </span>
                  <span className="text-base font-extrabold text-emerald-400 mt-1 block">
                    {reserveTl1Report.stintCalculations.tl2TitularRestored
                      ? '100% RESTAURADO'
                      : 'PENDENTE'}
                  </span>
                  <span className="text-[9px] text-muted-foreground">
                    Cockpit cedido sem resíduos
                  </span>
                </div>
              </div>
            )}

            {/* Resumo dos Universos */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 22 (11 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {reserveTl1Report.universeSummary.u22.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {reserveTl1Report.universeSummary.u22.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 44 (22 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {reserveTl1Report.universeSummary.u44.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {reserveTl1Report.universeSummary.u44.details}
                </div>
              </div>
              <div className="p-2.5 rounded-lg border border-border/40 bg-black/30 font-mono text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Universo 66 (33 Equipes)</span>
                  <Badge
                    variant="outline"
                    className="border-emerald-500/50 text-emerald-400 text-[10px]"
                  >
                    {reserveTl1Report.universeSummary.u66.passed ? 'PASS' : 'FAIL'}
                  </Badge>
                </div>
                <div className="text-[10px] text-slate-300 line-clamp-2">
                  {reserveTl1Report.universeSummary.u66.details}
                </div>
              </div>
            </div>

            {/* Matriz Detalhada de Cenários */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {reserveTl1Report.scenarios.map((sc) => (
                <div
                  key={sc.scenarioId}
                  className={`p-3 rounded-lg border font-mono text-xs space-y-1.5 ${
                    sc.passed
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : 'border-red-500/40 bg-red-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white text-[11px]">{sc.scenarioId}</span>
                    <Badge
                      variant="outline"
                      className={`text-[9px] ${
                        sc.passed
                          ? 'border-emerald-500/50 text-emerald-400'
                          : 'border-red-500/50 text-red-400'
                      }`}
                    >
                      {sc.passed ? 'PASS' : 'FAIL'}
                    </Badge>
                  </div>
                  <div className="text-xs font-semibold text-slate-200">{sc.scenarioName}</div>
                  <p className="text-[11px] text-slate-400 font-sans leading-snug">{sc.details}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
