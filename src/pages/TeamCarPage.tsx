import React, { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Wrench,
  ShieldAlert,
  ArrowLeft,
  RefreshCw,
  Cpu,
  Gauge,
  CheckCircle2,
  AlertTriangle,
  History,
  PlusCircle,
  RotateCw,
  Activity,
  Layers,
  ChevronDown,
  ChevronUp,
  Search,
  Lock,
  Boxes,
} from 'lucide-react'
import { careerService, CareerRecord, CareerStateRecord } from '@/services/career'
import {
  teamManagementService,
  CarComponentRecord,
  type ComponentType,
} from '@/services/teamManagement'
import {
  PowerUnitsPanel,
  PowerUnitsPanelRef,
  checkEngineInstallationEligibility,
} from '@/components/team/PowerUnitsPanel'
import { FloorDiffuserPanel } from '@/components/team/FloorDiffuserPanel'
import { TeamCarOverview, type OverviewDriverInfo } from '@/components/team/TeamCarOverview'
import {
  teams,
  engines,
  CANONICAL_TEAM_ENGINES,
  findCanonicalDriver,
  type Driver,
} from '@/data/game'
import { driverMarketService, type DriverContractRecord } from '@/services/driverMarketService'
import {
  resolveGeneratedDriver,
  readGeneratedDriverCandidates,
} from '@/services/generatedDriverView'
import { assetsResolver } from '@/services/assetsResolver'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import pb from '@/lib/pocketbase/client'
import { SeasonEventRecord } from '@/services/teamManagement'
import { weekendStateService } from '@/services/weekendStateService'
import { rdService, type RdProjectRecord } from '@/services/rdService'
// APEX201-UX-04-B2.3: corpo redesenhado do modal de histórico de utilização
import {
  ComponentHistoryContent,
  summarizePUUsage,
} from '@/components/team/ComponentHistoryContent'
// APEX 2.01 — Etapa C1 (prancha 04.05-N): 4ª aba "Estoque da Equipe" (consulta)
import { TeamStockPanel } from '@/components/team/TeamStockPanel'
// APEX 2.01 — Etapa C2 (prancha 04.03.M02-N): ficha técnica e banco do componente
import { ComponentBankSheet, type ComponentBankSpec } from '@/components/team/ComponentBankSheet'
import {
  ComponentSubstitutionDialog,
  type SubstitutionDialogSpec,
} from '@/components/team/ComponentSubstitutionDialog'
import {
  organizePhysicalInventory,
  type PhysicalInventoryUnit,
} from '@/services/physicalComponentInventory'
// E4.3A: revisão de componentes físicos — elegibilidade pura, orçamento
// canônico (industrialPolicy) e o diálogo no padrão dos financeiros da E4.2B.
import { buildRevisionQuote, resolveUnitRecoverability } from '@/services/componentRevisionPolicy'
import { RdRevisionConfirmDialog } from '@/components/team/industrial/RdRevisionConfirmDialog'
import {
  createIndustrialOrderViaServer,
  fetchIndustrialActivation,
  listIndustrialQueue,
  type IndustrialOrderRecord,
} from '@/services/industrialPersistence'
import { INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE } from '@/services/industrialStates'
import type { ChassisComponentCostKey } from '@/config/economyComponentCosts'

/**
 * Etapa A (prancha 04.03-R): imagens técnicas canônicas e descrições dos 8
 * componentes migraram para o cartão padronizado ChassisComponentCard
 * (CHASSIS_COMPONENT_SPECS), com custos de fabricação centralizados em
 * economyComponentCosts. Caminhos confirmados na pasta estruturas/ do repo
 * oficial de assets (APEX-ASSET-CANON-01); arquivo inexistente = cartão sem
 * mídia via onError, nunca placeholder.
 */
import {
  ChassisComponentCard,
  CHASSIS_COMPONENT_SPECS,
} from '@/components/team/ChassisComponentCard'
import { CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS } from '@/config/economyComponentCosts'

// Rótulos operacionais (pt-BR) do estado persistido — sem regra nova.
function mechanicalOperationalLabel(comp: CarComponentRecord): string {
  switch (comp.status) {
    case 'ACTIVE_INSTALLED':
      return 'Operacional'
    case 'AVAILABLE_BENCH':
      return 'Em banco'
    case 'MAINTENANCE':
      return 'Em manutenção'
    case 'RETIRED':
      return 'Aposentado'
    default:
      return comp.is_installed ? 'Operacional' : 'Em banco'
  }
}

/** Verde ≥70, âmbar 40–69, vermelho <40 — mesma régua do banco de motores. */
function conditionTone(condition: number): 'green' | 'amber' | 'red' {
  if (condition >= 70) return 'green'
  if (condition >= 40) return 'amber'
  return 'red'
}

/**
 * Etapa A (prancha 04.03-R): versão do projeto (P&D) efetivamente associada ao
 * componente físico — via manufactured_component_id dos projetos de fabricação
 * (rd_projects, pipeline 04-D). Sem projeto associado = "Não disponível".
 */
function resolveChassisProjectVersionLabel(
  comp: CarComponentRecord,
  rdProjects: RdProjectRecord[],
): string | null {
  const linked = rdProjects.find(
    (p) =>
      p.manufactured_component_id === comp.id ||
      (p.installed_component_id && p.installed_component_id === comp.id),
  )
  if (!linked) return null
  const suffix = linked.component_serial || linked.name
  return suffix ? `${suffix}` : null
}

// APEX201-UX-04A: rótulos pt-BR dos componentes para a Visão Geral
const COMPONENT_LABELS_PTBR: Partial<Record<ComponentType, string>> = {
  front_wing: 'Asa dianteira',
  rear_wing: 'Asa traseira',
  floor: 'Assoalho',
  diffuser: 'Difusor',
  sidepods: 'Sidepods',
  suspension: 'Suspensão',
  brakes: 'Freios',
  gearbox: 'Câmbio',
  engine: 'Motor',
}

export function TeamCarPage() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [components, setComponents] = useState<CarComponentRecord[]>([])
  const [activeCarTab, setActiveCarTab] = useState<1 | 2>(1)
  const [activeInventoryTab, setActiveInventoryTab] = useState<
    'visao_geral' | 'power_units' | 'chassis' | 'team_stock'
  >('visao_geral')
  const [selectedYear, setSelectedYear] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [repairingId, setRepairingId] = useState<string | null>(null)
  const [allocatingExtra, setAllocatingExtra] = useState(false)
  const [selectedCompForHistory, setSelectedCompForHistory] = useState<CarComponentRecord | null>(
    null,
  )
  const [loadingHistory, setLoadingHistory] = useState(false)
  // Etapa C2: ficha técnica/banco do componente aberta (Gerenciar ou Abrir Banco)
  const [bankSheetSpec, setBankSheetSpec] = useState<ComponentBankSpec | null>(null)
  // Etapa C3: unidade de reserva selecionada para confirmação de substituição.
  const [substitutionUnit, setSubstitutionUnit] = useState<PhysicalInventoryUnit | null>(null)
  const [substitutionSpec, setSubstitutionSpec] = useState<ComponentBankSpec | null>(null)
  // Etapa C2: falha real no carregamento do inventário (distinta de "sem reservas")
  const [componentsLoadFailed, setComponentsLoadFailed] = useState(false)
  // E4.3A: revisão de componente físico. O alvo guarda a unidade + a família;
  // a ficha fecha antes (mesmo padrão da C3) para não sobrepor modais.
  const [revisionUnit, setRevisionUnit] = useState<PhysicalInventoryUnit | null>(null)
  const [revisionSpec, setRevisionSpec] = useState<ComponentBankSpec | null>(null)
  const [revisionSubmitting, setRevisionSubmitting] = useState(false)
  const [revisionError, setRevisionError] = useState<string | null>(null)
  // Gate industrial vem SEMPRE do backend (INDUSTRIAL_ORDERS_ENABLED). O
  // default é desligado: se a consulta falhar, nada é oferecido como clicável.
  const [industrialEnabled, setIndustrialEnabled] = useState(false)
  // Ordens industriais vivas: impedem oferecer uma segunda revisão na mesma peça.
  const [industrialQueue, setIndustrialQueue] = useState<IndustrialOrderRecord[]>([])
  const [isParcFerme, setIsParcFerme] = useState(false)
  const [isSessionInProgress, setIsSessionInProgress] = useState(false)
  const [rdProjects, setRdProjects] = useState<RdProjectRecord[]>([])
  const powerUnitsPanelRef = React.useRef<PowerUnitsPanelRef | null>(null)
  // RECUPERAÇÃO 04-A: contratos de pilotos (cockpits) e próximo evento do calendário
  const [driverContracts, setDriverContracts] = useState<DriverContractRecord[]>([])
  const [nextEvent, setNextEvent] = useState<SeasonEventRecord | null>(null)
  /* APEX201-UX-04C — total de etapas ("Etapa 8 de 24"). Sai da CONTAGEM dos
   * eventos já carregados com o mesmo season_id: nenhuma consulta nova,
   * nenhum número fixo. null quando não há evento ativo. */
  const [seasonTotalRounds, setSeasonTotalRounds] = useState<number | null>(null)

  // MUDANÇA 2: Estado da seção recolhível "Outras equipes — somente consulta"
  const [otherTeamsOpen, setOtherTeamsOpen] = useState(false)
  const [selectedOtherTeamId, setSelectedOtherTeamId] = useState<string>('')
  const [selectedOtherCar, setSelectedOtherCar] = useState<1 | 2>(1)
  // Estado para armazenar componentes de outras equipes carregados sob demanda
  const [otherTeamComponentsState, setOtherTeamComponentsState] = useState<CarComponentRecord[]>([])
  const [loadingOtherTeam, setLoadingOtherTeam] = useState(false)

  const handleOpenComponentHistory = async (comp: CarComponentRecord) => {
    setSelectedCompForHistory(comp)
    // Se o componente não tem usage_history populado (omitido na listagem leve) ou precisa de telemetria completa
    try {
      setLoadingHistory(true)
      const fullRecord = await pb.collection('car_components').getOne<CarComponentRecord>(comp.id)
      if (fullRecord) {
        setSelectedCompForHistory(fullRecord)
      }
    } catch {
      // Caso getOne falhe, mantém o comp já selecionado sem travar o modal
    } finally {
      setLoadingHistory(false)
    }
  }

  const loadData = async () => {
    try {
      setLoading(true)
      setComponentsLoadFailed(false)
      const activeCareer = await careerService.getActiveCareer()
      if (activeCareer) {
        const c = activeCareer
        setCareer(c)
        const s = await careerService.getCareerState(c.id)
        setState(s)
        // CAR-COMPONENTS-01A: Garantir inventário de Assoalho e Difusor caso a carreira seja preexistente
        await teamManagementService.ensureAllCompetitorsFloorAndDiffuserInventory(
          c,
          c.current_year || 2026,
        )
        // CAR-PAGE-LOAD-PERF-01: carregar apenas componentes da equipe gerenciada e omitir usage_history pesado na listagem
        const comps = await teamManagementService.getCarComponents(
          c.id,
          c.managed_team_id,
          true,
          c.current_year,
        )
        setComponents(comps)
        if (selectedYear === null) {
          setSelectedYear(c.current_year)
        }
        // RECUPERAÇÃO 04-A: contratos reais dos pilotos (fonte: driver_contracts)
        try {
          const contracts = await driverMarketService.listContracts(c.id)
          setDriverContracts(contracts)
        } catch {
          setDriverContracts([])
        }
        // Etapa A (04.03-R): projetos de P&D para versão do projeto dos cartões.
        try {
          const rd = await rdService.getState(c.id)
          setRdProjects(rd.projects ?? [])
        } catch {
          setRdProjects([])
        }
        // Avaliar estado do fim de semana / parque fechado da rodada corrente
        try {
          const events = await pb.collection('season_events').getFullList<SeasonEventRecord>({
            filter: `career_id = "${c.id}"`,
            sort: 'round',
          })
          const activeEv = events.find((ev) => ev.status !== 'COMPLETED')
          setNextEvent(activeEv ?? null)
          setSeasonTotalRounds(
            activeEv
              ? events.filter((ev) => ev.season_id === activeEv.season_id).length || null
              : null,
          )
          if (activeEv) {
            const wkState = weekendStateService.getWeekendState(activeEv, c)
            const currentStage = wkState.currentStage
            const parcFermeStages = [
              'Q1',
              'Q2',
              'Q3',
              'SQ1',
              'SQ2',
              'SQ3',
              'Grid',
              'GridSprint',
              'Sprint',
              'Corrida',
              'Strategy',
            ]
            const isPF = parcFermeStages.includes(currentStage)
            setIsParcFerme(isPF)
            setIsSessionInProgress(currentStage === 'Sprint' || currentStage === 'Corrida')
          } else {
            setIsParcFerme(false)
            setIsSessionInProgress(false)
          }
        } catch {
          setIsParcFerme(false)
          setIsSessionInProgress(false)
          setNextEvent(null)
        }
      }
    } catch {
      setComponentsLoadFailed(true)
      toast.error('Erro ao carregar dados do carro')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Lista de outras equipes participantes para consulta (excluindo a gerenciada)
  const otherTeamsList = (career?.teams_config_frozen || []).filter(
    (t) => t.teamId !== career?.managed_team_id,
  )
  const resolvedOtherTeamId =
    selectedOtherTeamId || (otherTeamsList.length > 0 ? otherTeamsList[0].teamId : '')
  const currentOtherTeamConfig = otherTeamsList.find((t) => t.teamId === resolvedOtherTeamId)

  const activeYear = selectedYear ?? career?.current_year ?? 2026

  // Ao expandir a seção ou trocar a equipe consultada, busca os componentes da equipe sob demanda
  useEffect(() => {
    if (!otherTeamsOpen || !resolvedOtherTeamId || !career) return
    let active = true
    const fetchOtherTeamComps = async () => {
      try {
        setLoadingOtherTeam(true)
        const comps = await teamManagementService.getCarComponents(
          career.id,
          resolvedOtherTeamId,
          true,
          activeYear,
        )
        if (active) {
          setOtherTeamComponentsState(comps)
        }
      } catch {
        if (active) setOtherTeamComponentsState([])
      } finally {
        if (active) setLoadingOtherTeam(false)
      }
    }
    fetchOtherTeamComps()
    return () => {
      active = false
    }
  }, [otherTeamsOpen, resolvedOtherTeamId, career?.id, activeYear])

  // E4.3A: estado do gate industrial e da fila viva. Falha aqui NÃO quebra a
  // página: o gate fica desligado (conservador) e a fila vazia.
  useEffect(() => {
    if (!career?.id || !career?.managed_team_id) return
    let ativo = true
    const carregarIndustrial = async () => {
      try {
        const activ = await fetchIndustrialActivation()
        if (ativo) setIndustrialEnabled(Boolean(activ?.enabled))
      } catch {
        if (ativo) setIndustrialEnabled(false)
      }
      try {
        const fila = await listIndustrialQueue({
          careerId: career.id,
          teamId: career.managed_team_id,
          seasonYear: activeYear,
        })
        if (ativo) setIndustrialQueue(fila)
      } catch {
        if (ativo) setIndustrialQueue([])
      }
    }
    void carregarIndustrial()
    return () => {
      ativo = false
    }
  }, [career?.id, career?.managed_team_id, activeYear])

  if (loading || !career || !state) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh]">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
      </div>
    )
  }

  // MUDANÇA 1: Filtrar a página pela equipe gerenciada usando o mesmo padrão dos painéis
  // Registros legados sem team_id permanecem visíveis
  const managedTeamComponents = components.filter((c) =>
    c.team_id ? c.team_id === career.managed_team_id : true,
  )

  // Lista de anos com inventário registrado para seleção histórica
  const recordedYears = Array.from(
    new Set(managedTeamComponents.map((c) => c.season_year || career.current_year)),
  ).sort((a, b) => b - a)
  if (recordedYears.length === 0) recordedYears.push(career.current_year)

  const isHistoricYear = activeYear !== career.current_year

  const carComponents = managedTeamComponents.filter(
    (c) => c.car_index === activeCarTab && (c.season_year || career.current_year) === activeYear,
  )
  const aeroAndChassis = carComponents.filter((c) => c.component_type !== 'engine')
  const enginesPool = carComponents.filter((c) => c.component_type === 'engine')
  const installedEngine = enginesPool.find((e) => e.is_installed)

  // Motores utilizados na temporada ativa (que já acumularam km ou histórico de pista)
  const usedEnginesCount = enginesPool.filter(
    (e) => (e.mileage_km || 0) > 0 || (e.usage_history && e.usage_history.length > 0),
  ).length
  const availableBenchCount = enginesPool.filter(
    (e) => e.status === 'AVAILABLE_BENCH' || (!e.is_installed && e.status !== 'RETIRED'),
  ).length

  // Componentes da equipe consultada para verificar se possui inventário
  const otherTeamComponents = otherTeamComponentsState.filter(
    (c) =>
      c.team_id === resolvedOtherTeamId &&
      (c.season_year || career.current_year) === activeYear &&
      c.car_index === selectedOtherCar,
  )
  const hasOtherTeamInventory = otherTeamComponents.length > 0

  // APEX201-UX-04A (recuperação): dados da Visão Geral derivados só do que a página já carrega
  /* APEX201-UX-04D — NOME DA EQUIPE NA SIDEBAR.
   * `teams` é um ARRAY (não um dicionário por id). Indexar com o id devolvia
   * `undefined` e a sidebar caía no id cru ("team_0001") em vez do nome
   * canônico. Agora busca pelo campo `id`, contrato do próprio array. */
  const managedTeam = teams.find((t) => t.id === career.managed_team_id) ?? null
  const managedTeamName = managedTeam?.nome || career.managed_team_id
  const floorComponents = aeroAndChassis.filter((c) => String(c.component_type).includes('floor'))
  const overviewFloor = floorComponents.find((c) => c.is_installed) ?? floorComponents[0] ?? null
  const overviewFloorSpare = floorComponents.find((c) => !c.is_installed) ?? null
  const overviewChassis = aeroAndChassis.filter((c) => !String(c.component_type).includes('floor'))
  const engineQuotaLimit = career.rules_frozen?.engineAllocationPerDriver ?? 4

  // RECUPERAÇÃO 04 (PDF 04.01-R): resumo REAL do banco compartilhado da
  // equipe (Carros 1+2), na temporada ativa — reservas, mistura de versões
  // e evoluções prontas (V2+). Nenhum valor ilustrativo.
  const teamReserveUnits = managedTeamComponents.filter(
    (c) =>
      !c.is_installed &&
      c.status !== 'RETIRED' &&
      c.component_type !== 'engine' &&
      (c.season_year || career.current_year) === activeYear,
  )
  const teamReserveCount = teamReserveUnits.length
  const reserveV1 = teamReserveUnits.filter(
    (c) => !resolveChassisProjectVersionLabel(c, rdProjects)?.includes('V2'),
  ).length
  const reserveV2 = teamReserveCount - reserveV1
  const teamReserveVersionSummary =
    teamReserveCount > 0
      ? reserveV2 > 0
        ? `${reserveV1} V1 + ${reserveV2} V2`
        : `${reserveV1} V1`
      : null
  const readyEvolutionUnits = teamReserveUnits.filter((c) =>
    resolveChassisProjectVersionLabel(c, rdProjects)?.includes('V2'),
  )
  const readyEvolutionCount = readyEvolutionUnits.length
  const readyEvolutionLabel = readyEvolutionUnits[0]
    ? (resolveChassisProjectVersionLabel(readyEvolutionUnits[0], rdProjects) ?? 'Evolução pronta')
    : null

  // RECUPERAÇÃO 04-A: piloto real do cockpit consultado. Fonte primária:
  // driver_contracts ACTIVE; fallback ao ledger/config congelada apenas em
  // carreiras legadas sem nenhum contrato da equipe.
  const currentYear = career.current_year || 2026
  const managedTeamConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )
  const activePrimaryContract = (role: 'PRIMARY_1' | 'PRIMARY_2') =>
    driverContracts.find(
      (ct) =>
        ct.team_id === career.managed_team_id &&
        ct.role === role &&
        ct.contract_status === 'ACTIVE' &&
        Number(ct.start_season) <= currentYear &&
        Number(ct.end_season) >= currentYear,
    )
  const hasTeamContracts = driverContracts.some(
    (ct) =>
      ct.team_id === career.managed_team_id &&
      ['ACTIVE', 'EXPIRED', 'TERMINATED'].includes(ct.contract_status) &&
      Number(ct.start_season) <= currentYear,
  )
  const resolveTeamDriver = (id?: string | null): Driver | undefined => {
    if (!id) return undefined
    if (id.startsWith('gen_')) {
      try {
        const driver = resolveGeneratedDriver(
          id,
          readGeneratedDriverCandidates(state.contracts_ledger),
        )
        return driver.nome && driver.nome !== '—' ? driver : undefined
      } catch {
        return undefined
      }
    }
    return findCanonicalDriver(id)
  }
  const cockpitContract = activePrimaryContract(activeCarTab === 1 ? 'PRIMARY_1' : 'PRIMARY_2')
  const cockpitDriverId =
    cockpitContract?.driver_id ||
    (!hasTeamContracts
      ? activeCarTab === 1
        ? state.contracts_ledger?.driver1?.driverId || managedTeamConfig?.driver1Id
        : state.contracts_ledger?.driver2?.driverId || managedTeamConfig?.driver2Id
      : undefined)
  const cockpitDriver = resolveTeamDriver(cockpitDriverId) ?? null
  const cockpitDriverPortrait = cockpitDriver
    ? assetsResolver.driver(cockpitDriver.id, cockpitDriver.imagem)
    : ''
  const managedTeamEmblemUrl = assetsResolver.teamEmblem(career.managed_team_id)
  const overviewDriverInfo: OverviewDriverInfo | null = cockpitDriver
    ? {
        driverId: cockpitDriver.id,
        primeiroNome: cockpitDriver.primeiroNome,
        sobrenome: cockpitDriver.sobrenome,
        overall: cockpitDriver.overall,
        imagem: cockpitDriver.imagem,
      }
    : null
  // Fornecedor de PU: unidade instalada, senão o fornecedor canônico da equipe
  const puSupplierLabel =
    installedEngine?.component_name ??
    engines.find((e) => e.id === CANONICAL_TEAM_ENGINES[career.managed_team_id])?.nome ??
    '—'
  /* "Etapa 8 de 24" só quando os DOIS números são conhecidos — nunca
   * "Etapa 8 de —". Sem evento ativo, a linha mostra só a etapa. */
  const nextEventLabel = nextEvent
    ? seasonTotalRounds
      ? `Etapa ${nextEvent.round} de ${seasonTotalRounds} · ${nextEvent.track_name}`
      : `Etapa ${nextEvent.round} · ${nextEvent.track_name}`
    : '—'

  // Etapa C2 (prancha 04.03.M02-N): pilotos reais dos dois cockpits (driver_contracts
  // ACTIVE) para a ficha do banco — sem fallback ilustrativo.
  const bankCarDriverNames = (() => {
    const forRole = (role: 'PRIMARY_1' | 'PRIMARY_2') => {
      const contract = activePrimaryContract(role)
      return resolveTeamDriver(contract?.driver_id)?.nome ?? null
    }
    return { 1: forRole('PRIMARY_1'), 2: forRole('PRIMARY_2') }
  })()
  // Família da ficha: registros REAIS da equipe/temporada ativa (mesma regra
  // (season_year || current_year) === activeYear das demais abas da página).
  const bankFamilyComponents = bankSheetSpec
    ? managedTeamComponents.filter(
        (c) =>
          c.component_type === bankSheetSpec.type &&
          (c.season_year || career.current_year) === activeYear,
      )
    : []

  // Etapa C3: abre a confirmação de substituição da unidade selecionada no banco.
  // A ficha FECHA antes (setBankSheetSpec(null)) — mesmo padrão ficha↔histórico,
  // sem modais sobrepostos. A ficha é reaberta no retorno (criterion 4).
  const handleRequestSubstitution = (unit: PhysicalInventoryUnit) => {
    if (!bankSheetSpec || isHistoricYear) return
    setSubstitutionSpec(bankSheetSpec)
    setSubstitutionUnit(unit)
    setBankSheetSpec(null)
  }
  const handleCloseSubstitution = () => {
    // Retorno à ficha técnica: reabre a ficha da família antes de limpar o alvo.
    const spec = substitutionSpec
    setSubstitutionUnit(null)
    setSubstitutionSpec(null)
    if (spec) setBankSheetSpec(spec)
  }

  // E4.3A: abre a confirmação de revisão (ficha fecha antes, sem sobrepor).
  const handleRequestRevision = (unit: PhysicalInventoryUnit) => {
    if (!bankSheetSpec || isHistoricYear) return
    setRevisionSpec(bankSheetSpec)
    setRevisionUnit(unit)
    setRevisionError(null)
    setBankSheetSpec(null)
  }
  const handleCloseRevision = () => {
    const spec = revisionSpec
    setRevisionUnit(null)
    setRevisionSpec(null)
    setRevisionError(null)
    if (spec) setBankSheetSpec(spec)
  }

  // E4.3A: unidades que já têm revisão viva (não cancelada) na fila industrial.
  const revisionUnitIds = new Set(
    industrialQueue
      .filter((o) => o.operation === 'REVISION' && o.state !== 'CANCELADA')
      .map((o) => o.physical_unit_id)
      .filter(Boolean),
  )

  // Orçamento da revisão: SEMPRE pelo motor canônico (industrialPolicy).
  const revisionQuoteResult =
    revisionUnit && revisionSpec
      ? buildRevisionQuote({
          componentType: revisionSpec.type as ChassisComponentCostKey,
          integrityPct: revisionUnit.conditionPct,
          mileageKm: revisionUnit.mileageKm,
          recoverability: resolveUnitRecoverability(revisionUnit),
        })
      : null
  const revisionQuote =
    revisionQuoteResult && 'quote' in revisionQuoteResult ? revisionQuoteResult.quote : null
  const revisionBlockReason =
    revisionQuoteResult && 'reason' in revisionQuoteResult ? revisionQuoteResult.reason : null

  // Confirma: a ordem nasce em AGUARDANDO_AUTORIZACAO no SERVIDOR. Nenhum
  // débito, nenhuma integridade restaurada — isso é da autorização.
  const handleConfirmRevision = async () => {
    if (!career || !revisionSpec || !revisionUnit || revisionSubmitting) return
    setRevisionSubmitting(true)
    setRevisionError(null)
    try {
      const resultado = await createIndustrialOrderViaServer({
        careerId: career.id,
        teamId: career.managed_team_id,
        seasonYear: activeYear,
        operation: 'REVISION',
        componentType: revisionSpec.type as ChassisComponentCostKey,
        physicalUnitId: revisionUnit.id,
        quantity: 1,
        integrityPct: revisionUnit.conditionPct,
      })
      if (!resultado?.ok) {
        setRevisionError(
          resultado?.noopReason ||
            'O servidor não confirmou a solicitação. Nada foi gravado — tente novamente.',
        )
        return
      }
      // Só atualiza a fila DEPOIS da confirmação persistida do servidor.
      const fila = await listIndustrialQueue({
        careerId: career.id,
        teamId: career.managed_team_id,
        seasonYear: activeYear,
      })
      setIndustrialQueue(fila)
      handleCloseRevision()
    } catch (err) {
      setRevisionError(err instanceof Error ? err.message : String(err))
    } finally {
      setRevisionSubmitting(false)
    }
  }
  // Etapa C3: unidades da família/temporada já CLASSIFICADAS pela camada B2
  // (mesmo organizer da ficha — nenhuma contagem/classificação duplicada),
  // consumidas pelo modal de confirmação para localizar a instalada do
  // cockpit de destino e a do cockpit vizinho (bloqueio simultâneo).
  // Const simples (sem hook): a página já tem early-return de carregamento
  // acima — hooks aqui violariam rules-of-hooks.
  const substitutionFamilyUnits = (() => {
    if (!substitutionSpec) return []
    const familyRecords = managedTeamComponents.filter(
      (c) =>
        c.component_type === substitutionSpec.type &&
        (c.season_year || career.current_year) === activeYear,
    )
    const inventory = organizePhysicalInventory({ records: familyRecords })
    return [
      ...inventory.installedCar1,
      ...inventory.installedCar2,
      ...inventory.available,
      ...inventory.unavailable,
      ...inventory.retired,
      ...inventory.archived,
    ]
  })()

  // Instalada do cockpit de destino (mesma família/temporada) — para o modal C3,
  // derivada das unidades já classificadas pelo organizer (dado real da B2).
  const substitutionTargetInstalled =
    substitutionUnit && substitutionSpec
      ? (substitutionFamilyUnits.find(
          (u) =>
            u.isInstalled &&
            u.carIndex === substitutionUnit.carIndex &&
            u.componentType === substitutionSpec.type,
        ) ?? null)
      : null

  // Especificação do modal C3 — família canônica + reserva selecionada + temporada.
  const substitutionDialogSpec: SubstitutionDialogSpec | null =
    substitutionSpec && substitutionUnit
      ? { family: substitutionSpec, seasonYear: activeYear, reserveUnit: substitutionUnit }
      : null

  // Estado operacional: só limiares já homologados (atenção < 60%, crítico < 30%)
  const lowestCondition = carComponents.length
    ? Math.min(...carComponents.map((c) => c.condition_pct))
    : null
  const opsStateClass =
    lowestCondition === null
      ? ''
      : lowestCondition < 30
        ? 'bloqueado'
        : lowestCondition < 60
          ? 'atencao'
          : 'ok'
  const opsStateLabel =
    lowestCondition === null
      ? 'Sem inventário'
      : lowestCondition < 30
        ? 'Crítico'
        : lowestCondition < 60
          ? 'Atenção'
          : 'Operacional'
  const opsNote =
    lowestCondition === null
      ? 'Nenhum componente físico registrado para este cockpit nesta temporada.'
      : lowestCondition < 30
        ? `Integridade mais baixa em ${lowestCondition}% — substitua ou revise os componentes afetados.`
        : lowestCondition < 60
          ? `Integridade mais baixa em ${lowestCondition}% — programe revisão na oficina.`
          : 'Todos os componentes deste cockpit acima de 60% de integridade.'

  const handleRepair = async (comp: CarComponentRecord) => {
    // Custo de revisão/manutenção proporcional ao desgaste (INV-04)
    const baseCost = comp.component_type === 'engine' ? 400_000 : 150_000
    const wearMultiplier = comp.component_type === 'engine' ? 35_000 : 15_000
    const cost = Math.round((100 - comp.condition_pct) * wearMultiplier + baseCost)

    try {
      setRepairingId(comp.id)
      await teamManagementService.repairComponent(comp.id, career.id, cost)
      toast.success(`${comp.component_name} revisado e restaurado para 100%!`)
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na manutenção da peça')
    } finally {
      setRepairingId(null)
    }
  }

  const handleAllocateExtraEngine = async () => {
    try {
      setAllocatingExtra(true)
      const cost = 1_500_000 // Custo regulamentar de aquisição de PU extra
      const newUnit = await teamManagementService.allocateExtraEngineUnit({
        careerId: career.id,
        carIndex: activeCarTab,
        cost,
      })
      toast.success(
        `Nova PU #${newUnit.engine_unit_number} alocada no banco de reservas! (Custo: $1.5M debitado do teto/caixa)`,
      )
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha ao alocar motor extra')
    } finally {
      setAllocatingExtra(false)
    }
  }

  return (
    <div className="apx2car-page space-y-6 animate-in fade-in">
      <nav className="apx2car-breadcrumb" aria-label="Trilha de navegação">
        <Link to="/equipe">Central da Equipe</Link>
        <span aria-hidden="true">/</span>
        <span className="apx2car-crumb-current" aria-current="page">
          Carro & Engenharia
        </span>
      </nav>
      <div className="apx2car-shell">
        <aside className="apx2car-sidebar">
          {/* ── BLOCO 1 · EQUIPE ───────────────────────────────────────────
              Na prancha a sidebar é uma sequência de BLOCOS ROTULADOS
              (EQUIPE · COCKPIT EM CONSULTA · UNIDADE DE POTÊNCIA · PRÓXIMO GP ·
              ESTADO OPERACIONAL), não uma lista rótulo-valor. O emblema é o
              primeiro elemento do bloco da equipe. */}
          <div className="apx2car-panel apx2car-sb">
            <div className="apx2car-sb-head">
              <span className="apx2car-emblem">
                <img
                  src={managedTeamEmblemUrl}
                  alt={`Emblema da equipe ${managedTeamName}`}
                  width={64}
                  height={64}
                />
              </span>
              <div className="apx2car-sb-head-text">
                <span className="apx2car-sb-label">Equipe</span>
                <span className="apx2car-team-name block">{managedTeamName}</span>
                <span className="apx2car-kicker block">Temporada {activeYear}</span>
              </div>
            </div>
          </div>

          {/* ── BLOCO 2 · COCKPIT EM CONSULTA ─────────────────────────────── */}
          <div className="apx2car-panel apx2car-sb">
            <span className="apx2car-sb-label">Cockpit em consulta</span>
            {cockpitDriver ? (
              <div className="apx2car-driver">
                <span className="apx2car-portrait">
                  <img
                    src={cockpitDriverPortrait}
                    alt={`Retrato de ${cockpitDriver.nome}`}
                    width={56}
                    height={56}
                  />
                </span>
                <div className="min-w-0 apx2car-sb-head-text">
                  <div className="apx2car-driver-name">{cockpitDriver.nome}</div>
                  <div className="apx2car-driver-meta">Carro #{activeCarTab}</div>
                </div>
                <div className="apx2car-ovr">
                  <div className="apx2car-ovr-num">{cockpitDriver.overall}</div>
                  <div className="apx2car-ovr-label">OVR</div>
                </div>
              </div>
            ) : (
              <div className="apx2car-empty">
                Piloto não definido para o cockpit #{activeCarTab} nesta temporada.
              </div>
            )}
          </div>

          {/* ── BLOCO 3 · UNIDADE DE POTÊNCIA ─────────────────────────────── */}
          <div className="apx2car-panel apx2car-sb">
            <span className="apx2car-sb-label">Unidade de potência</span>
            <span className="apx2car-sb-value">{puSupplierLabel}</span>
            {installedEngine ? (
              <span className="apx2car-sb-note">
                PU #{installedEngine.engine_unit_number ?? '—'} ·{' '}
                {(installedEngine.mileage_km || 0).toLocaleString('pt-BR')} km
              </span>
            ) : (
              <span className="apx2car-sb-note">Nenhuma PU instalada nesta temporada</span>
            )}
          </div>

          {/* ── BLOCO 4 · PRÓXIMO GP ──────────────────────────────────────── */}
          <div className="apx2car-panel apx2car-sb">
            <span className="apx2car-sb-label">Próximo GP</span>
            <span className="apx2car-sb-value">
              {nextEvent ? nextEvent.track_name : 'Sem etapa ativa'}
            </span>
            {nextEvent && (
              <span className="apx2car-sb-note">
                {seasonTotalRounds
                  ? `Etapa ${nextEvent.round} de ${seasonTotalRounds}`
                  : `Etapa ${nextEvent.round}`}
              </span>
            )}
          </div>

          {/* ── BLOCO 5 · ESTADO OPERACIONAL ──────────────────────────────── */}
          <div className="apx2car-panel apx2car-sb">
            <span className="apx2car-sb-label">Estado operacional</span>
            <div className={`apx2car-ops-state${opsStateClass ? ` ${opsStateClass}` : ''}`}>
              {opsStateLabel}
            </div>
            <p className="apx2car-ops-note">{opsNote}</p>
          </div>

          <Link to="/equipe" className="apx2car-back">
            <ArrowLeft className="w-4 h-4" /> Voltar à Central da Equipe
          </Link>
        </aside>

        <div className="apx2car-main">
          <div className="apx2car-title-wrap">
            <h1 className="apx2car-title">Carro & Engenharia</h1>
            <p className="apx2car-panel-sub">
              Gestão de componentes aerodinâmicos, chassi, suspensão, freios, câmbio e do pool
              regulamentar de motores físicos por piloto (Doc Mestre 13.3 / 13.4).
            </p>
          </div>

          {/* ── ABAS (prancha p.1/p.2) ────────────────────────────────────
              Na prancha a barra é UMA fileira de abas com sublinhado no item
              ativo; o seletor CARRO #1/#2 e o de TEMPORADA ficam à DIREITA do
              título, não acima das abas. Reuso as classes de navegação já
              existentes (.apx2car-projects-nav*), que têm o mesmo desenho. */}
          <div className="apx2car-tabs-row">
            <nav
              className="apx2car-projects-nav apx2car-tabs"
              aria-label="Seções de Carro e Engenharia"
            >
              <button
                type="button"
                onClick={() => setActiveInventoryTab('visao_geral')}
                className={`apx2car-projects-nav__btn${activeInventoryTab === 'visao_geral' ? ' is-active' : ''}`}
                aria-current={activeInventoryTab === 'visao_geral' ? 'page' : undefined}
              >
                <Activity className="w-3.5 h-3.5" /> Visão Geral
              </button>
              <button
                type="button"
                onClick={() => setActiveInventoryTab('power_units')}
                className={`apx2car-projects-nav__btn${activeInventoryTab === 'power_units' ? ' is-active' : ''}`}
                aria-current={activeInventoryTab === 'power_units' ? 'page' : undefined}
              >
                <Gauge className="w-3.5 h-3.5" /> Unidades de Potência
              </button>
              <button
                type="button"
                onClick={() => setActiveInventoryTab('chassis')}
                className={`apx2car-projects-nav__btn${activeInventoryTab === 'chassis' ? ' is-active' : ''}`}
                aria-current={activeInventoryTab === 'chassis' ? 'page' : undefined}
              >
                <Layers className="w-3.5 h-3.5" /> Chassi & Transmissão
              </button>
              <button
                type="button"
                onClick={() => setActiveInventoryTab('team_stock')}
                className={`apx2car-projects-nav__btn${activeInventoryTab === 'team_stock' ? ' is-active' : ''}`}
                aria-current={activeInventoryTab === 'team_stock' ? 'page' : undefined}
              >
                <Boxes className="w-3.5 h-3.5" /> Estoque da Equipe
              </button>
            </nav>

            {/* Seletores à direita: CARRO #1/#2 e TEMPORADA */}
            <div className="apx2car-tabs-side">
              <div className="apx2car-seg" role="group" aria-label="Carro em consulta">
                <button
                  type="button"
                  onClick={() => setActiveCarTab(1)}
                  className={`apx2car-seg__btn${activeCarTab === 1 ? ' is-active' : ''}`}
                  aria-pressed={activeCarTab === 1}
                >
                  Carro #1
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCarTab(2)}
                  className={`apx2car-seg__btn${activeCarTab === 2 ? ' is-active' : ''}`}
                  aria-pressed={activeCarTab === 2}
                >
                  Carro #2
                </button>
              </div>

              {recordedYears.length > 1 && (
                <div className="apx2car-seg" role="group" aria-label="Temporada em consulta">
                  {recordedYears.map((yr) => (
                    <button
                      key={yr}
                      type="button"
                      onClick={() => setSelectedYear(yr)}
                      className={`apx2car-seg__btn${activeYear === yr ? ' is-active' : ''}`}
                      aria-pressed={activeYear === yr}
                      title={yr === career.current_year ? 'Temporada atual' : 'Temporada encerrada'}
                    >
                      {yr}
                      {yr === career.current_year ? '' : ' · hist.'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* APEX201-UX-04-D: banner de modo histórico (prancha 04.04) — ano consultado
              em destaque, marcação HISTÓRICO/SOMENTE LEITURA e comando de retorno. */}
          {isHistoricYear && (
            <div className="apx2car-hist-banner" role="status">
              <div className="apx2car-hist-banner-main">
                <span className="apx2car-hist-year" aria-hidden="true">
                  {activeYear}
                </span>
                <div className="apx2car-hist-banner-text">
                  <span className="apx2car-hist-title">
                    <History className="apx2car-hist-icon" aria-hidden="true" />
                    Inventário Histórico — Temporada {activeYear}
                  </span>
                  <span className="apx2car-hist-sub">
                    Consulta de temporada encerrada. Componentes e unidades de potência preservados
                    com integridade e quilometragem finais registradas. Nenhuma aquisição,
                    instalação, substituição ou revisão é permitida neste modo.
                  </span>
                </div>
              </div>
              <div className="apx2car-hist-banner-side">
                <span className="apx2car-hist-tag">Histórico · Somente leitura</span>
                <Button
                  size="sm"
                  className="apx2car-hist-back"
                  onClick={() => setSelectedYear(career.current_year)}
                >
                  <RotateCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                  Retornar à Temporada {career.current_year} (Atual)
                </Button>
              </div>
            </div>
          )}

          {activeInventoryTab === 'visao_geral' && (
            <TeamCarOverview
              activeCarTab={activeCarTab}
              installedEngine={installedEngine ?? null}
              enginesPool={enginesPool}
              usedEnginesCount={usedEnginesCount}
              engineQuotaLimit={engineQuotaLimit}
              availableBenchCount={availableBenchCount}
              chassisComponents={overviewChassis}
              floorComponent={overviewFloor}
              floorSpare={overviewFloorSpare}
              driverInfo={overviewDriverInfo}
              teamsCatalog={teams}
              componentsCatalog={COMPONENT_LABELS_PTBR}
              driverPortraitSrc={cockpitDriverPortrait}
              onOpenTab={(tab) => setActiveInventoryTab(tab)}
              teamReserveCount={teamReserveCount}
              teamReserveVersionSummary={teamReserveVersionSummary}
              readyEvolutionCount={readyEvolutionCount}
              readyEvolutionLabel={readyEvolutionLabel}
              reserveUnits={teamReserveUnits}
            />
          )}

          {activeInventoryTab === 'power_units' && (
            <>
              {/* PAINEL CANÔNICO: UNIDADES DE POTÊNCIA (Ponto de entrada canônico de troca) */}
              <PowerUnitsPanel
                ref={powerUnitsPanelRef}
                career={career}
                state={state}
                components={components}
                seasonYear={activeYear}
                isSessionInProgress={isSessionInProgress}
                isParcFerme={isParcFerme}
                readOnly={isHistoricYear}
                carFocus={activeCarTab}
                onViewHistory={(comp) => handleOpenComponentHistory(comp)}
                onEngineSubstituted={loadData}
              />

              {/* Destaque e Operações de Manutenção & Alocação de Unidade Extra */}
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-6 backdrop-blur space-y-6">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" /> MOTOR ATIVO NO COCKPIT #
                        {activeCarTab}
                      </span>
                      {installedEngine?.engine_unit_number &&
                        installedEngine.engine_unit_number >= 5 && (
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3" /> PENALIDADE REGULAMENTAR FIA
                            APLICADA
                          </span>
                        )}
                    </div>
                    <h2 className="text-2xl font-black tracking-tight">
                      {installedEngine ? installedEngine.component_name : 'Nenhum motor montado'}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-muted-foreground pt-1">
                      <span>Serial Físico: {installedEngine?.physical_serial || '—'}</span>
                      <span>•</span>
                      <span>Quilometragem: {installedEngine?.mileage_km || 0} km</span>
                      <span>•</span>
                      <span>Temporada: {installedEngine?.season_year || 2026}</span>
                    </div>
                  </div>

                  {installedEngine && (
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <span className="text-xs font-mono text-muted-foreground block">
                          Integridade Atual
                        </span>
                        <span
                          className={`text-2xl font-black font-mono ${
                            installedEngine.condition_pct > 70
                              ? 'text-emerald-400'
                              : installedEngine.condition_pct > 40
                                ? 'text-amber-400'
                                : 'text-rose-400'
                          }`}
                        >
                          {installedEngine.condition_pct}%
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleOpenComponentHistory(installedEngine)}
                      >
                        <History className="w-4 h-4 mr-1.5" /> Telemetria & Histórico
                      </Button>
                    </div>
                  )}
                </div>

                {/* Oficina e Revisão das Unidades de Potência do Carro Ativo */}
                <div className="space-y-4 pt-4 border-t border-border/30">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold flex items-center gap-2">
                        <Wrench className="w-4 h-4 text-amber-400" /> Oficina & Revisão de Motores —
                        Cockpit #{activeCarTab}
                      </h3>
                      <p className="text-xs font-mono text-muted-foreground mt-0.5">
                        Revisão técnica de integridade e instalação das unidades de potência
                        alocadas ao cockpit #{activeCarTab}. A instalação aciona o fluxo canônico
                        com parecer regulamentar FIA.
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-3 bg-card/60 px-3 py-1.5 rounded-xl border border-border/40 text-xs font-mono">
                        <span>
                          Utilizados em Pista:{' '}
                          <strong
                            className={
                              usedEnginesCount >= 4 ? 'text-amber-400' : 'text-emerald-400'
                            }
                          >
                            {usedEnginesCount} / 4
                          </strong>
                        </span>
                        <span>•</span>
                        <span>
                          Disponíveis no Banco:{' '}
                          <strong className="text-foreground">{availableBenchCount}</strong>
                        </span>
                      </div>

                      {!isHistoricYear && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-amber-500/30 text-amber-300 hover:bg-amber-500/10"
                          disabled={allocatingExtra}
                          onClick={handleAllocateExtraEngine}
                        >
                          <PlusCircle className="w-4 h-4 mr-1.5" /> Adicionar PU Extra ($1.5M)
                        </Button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {enginesPool.map((engComp) => {
                      const isInstalled = Boolean(engComp.is_installed)
                      const isFifthOrHigher = (engComp.engine_unit_number || 1) >= 5
                      const repairCost = Math.round(
                        (100 - engComp.condition_pct) * 35_000 + 400_000,
                      )

                      // Validação canônica compartilhada de elegibilidade para instalação
                      const eligibility = checkEngineInstallationEligibility({
                        comp: engComp,
                        carNumber: activeCarTab,
                        components,
                        isParcFerme,
                        isSessionInProgress,
                      })

                      const handleInstallFromWorkshop = () => {
                        if (powerUnitsPanelRef.current) {
                          powerUnitsPanelRef.current.openInstallDialog(engComp, activeCarTab)
                        }
                      }

                      return (
                        <div
                          key={engComp.id}
                          className={`rounded-xl border p-4 backdrop-blur flex flex-col justify-between space-y-3 transition-all ${
                            isInstalled
                              ? 'border-primary/60 bg-primary/10 shadow-lg shadow-primary/10'
                              : 'border-border/50 bg-card/40 hover:border-border'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between">
                              <span
                                className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                                  isFifthOrHigher
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                                    : 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                }`}
                              >
                                PU #{engComp.engine_unit_number} {isFifthOrHigher && '(Extra)'}
                              </span>
                              <span
                                className={`text-xs font-mono font-bold ${
                                  engComp.condition_pct > 70
                                    ? 'text-emerald-400'
                                    : engComp.condition_pct > 40
                                      ? 'text-amber-400'
                                      : 'text-rose-400'
                                }`}
                              >
                                {engComp.condition_pct}%
                              </span>
                            </div>

                            <h4 className="font-bold text-sm mt-2">{engComp.component_name}</h4>
                            <div className="text-[11px] font-mono text-muted-foreground mt-1 space-y-0.5">
                              <p className="truncate">Serial: {engComp.physical_serial || '—'}</p>
                              <p>Rodagem: {engComp.mileage_km || 0} km</p>
                            </div>

                            <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden mt-2.5">
                              <div
                                className={`h-full transition-all ${
                                  engComp.condition_pct > 70
                                    ? 'bg-emerald-500'
                                    : engComp.condition_pct > 40
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                }`}
                                style={{ width: `${engComp.condition_pct}%` }}
                              />
                            </div>
                          </div>

                          <div className="pt-2.5 border-t border-border/30 space-y-2">
                            <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
                              <span>Revisão: ${(repairCost / 1_000_000).toFixed(2)}M</span>
                              <button
                                onClick={() => handleOpenComponentHistory(engComp)}
                                className="text-primary hover:underline flex items-center gap-1 text-[11px]"
                              >
                                <History className="w-3 h-3" /> Logs
                              </button>
                            </div>

                            {/* Ações da Oficina: Revisar PU e Instalar PU */}
                            <div className="flex flex-col gap-1.5">
                              {/* APEX201-UX-04-D: no modo histórico todos os comandos de
                                  escrita ficam desabilitados — revisão e instalação. */}
                              <Button
                                size="sm"
                                variant="outline"
                                className="w-full text-xs"
                                disabled={
                                  isHistoricYear ||
                                  engComp.condition_pct >= 99 ||
                                  repairingId === engComp.id
                                }
                                onClick={() => handleRepair(engComp)}
                              >
                                {repairingId === engComp.id ? 'Revisando...' : 'Revisar PU'}
                              </Button>

                              {/* Ação Instalar PU nos cartões da Oficina */}
                              {isInstalled ? (
                                <div className="w-full py-1 text-center text-[11px] font-mono font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-md flex items-center justify-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Instalado neste Cockpit
                                </div>
                              ) : isHistoricYear ? (
                                <div className="space-y-1">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled
                                    className="w-full text-xs font-mono opacity-60 cursor-not-allowed border-border/50 text-muted-foreground"
                                  >
                                    <Lock className="w-3.5 h-3.5 mr-1 text-muted-foreground" />
                                    Instalar PU
                                  </Button>
                                  <p className="text-[10px] font-mono text-amber-400/90 text-center leading-tight">
                                    Temporada arquivada — somente leitura
                                  </p>
                                </div>
                              ) : eligibility.isEligible ? (
                                <Button
                                  size="sm"
                                  className="w-full text-xs font-mono font-bold bg-primary hover:bg-primary/90 text-primary-foreground"
                                  onClick={handleInstallFromWorkshop}
                                >
                                  <Cpu className="w-3.5 h-3.5 mr-1" /> Instalar PU
                                </Button>
                              ) : (
                                <div className="space-y-1">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled
                                    className="w-full text-xs font-mono opacity-60 cursor-not-allowed border-border/50 text-muted-foreground"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5 mr-1 text-muted-foreground" />
                                    Instalar PU
                                  </Button>
                                  <p className="text-[10px] font-mono text-amber-400/90 text-center leading-tight">
                                    Bloqueio: {eligibility.ineligibleReason}
                                  </p>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Componentes Aerodinâmicos e Estruturais (Inventário Completo) */}
          {activeInventoryTab === 'chassis' && (
            <div className="space-y-6 pt-2">
              {/* CAR-COMPONENTS-01B: Painel Operacional Canônico de Substituição de Assoalho e Difusor */}
              <FloorDiffuserPanel
                career={career}
                state={state}
                components={components}
                seasonYear={activeYear}
                activeCarTab={activeCarTab}
                isSessionInProgress={isSessionInProgress}
                isParcFerme={isParcFerme}
                readOnly={isHistoricYear}
                onViewHistory={(comp) => handleOpenComponentHistory(comp)}
                onComponentSubstituted={loadData}
                onRepairComponent={handleRepair}
                repairingId={repairingId}
              />

              <div className="pt-4 border-t border-border/40">
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <Layers className="w-5 h-5 text-primary" /> Chassi & Transmissão — Padrão 04.03-R
                  (Carro #{activeCarTab})
                </h2>
                <p className="text-xs font-mono text-muted-foreground mt-0.5">
                  Os oito componentes estruturais com apresentação padronizada: imagem técnica
                  canônica, descrição e influência, integridade, quilometragem, versão do projeto,
                  reservas existentes e custo nominal de fabricação (referência da futura Etapa E).
                </p>
              </div>

              {/* Etapa A (prancha 04.03-R): grid padronizado dos 8 componentes — a partir
                  do catálogo canônico, cada cartão renderiza os registros FISICAMENTE
                  existentes do tipo (instalado + reservas). Nenhum valor ilustrativo. */}
              <div className="apx2car-r-grid">
                {CHASSIS_COMPONENT_SPECS.map((spec) => {
                  const typeComps = aeroAndChassis.filter((c) => c.component_type === spec.type)
                  const installedComp =
                    typeComps.find((c) => c.is_installed) ?? typeComps[0] ?? null
                  const spareCount = typeComps.filter((c) => !c.is_installed).length
                  const fabricationCost = CHASSIS_COMPONENT_FABRICATION_REFERENCE_COSTS[spec.type]
                  const projectVersionLabel = installedComp
                    ? resolveChassisProjectVersionLabel(installedComp, rdProjects)
                    : null

                  return installedComp ? (
                    <ChassisComponentCard
                      key={spec.type}
                      comp={installedComp}
                      spec={spec}
                      fabricationCost={fabricationCost}
                      spareCount={spareCount}
                      projectVersionLabel={projectVersionLabel}
                      activeCarTab={activeCarTab}
                      readOnly={isHistoricYear}
                      repairInFlight={repairingId === installedComp.id}
                      onManage={() => setBankSheetSpec(spec)}
                      onRepair={() => handleRepair(installedComp)}
                    />
                  ) : (
                    <article
                      key={spec.type}
                      className="apx2car-r-card empty"
                      aria-label={spec.name}
                    >
                      <h3 className="apx2car-r-title">{spec.name}</h3>
                      <p className="apx2car-r-desc">{spec.description}</p>
                      <p className="apx2car-r-influence">
                        <strong>Influência:</strong> {spec.influence}
                      </p>
                      <p className="apx2car-r-empty-note">
                        Nenhum componente físico registrado para o Carro #{activeCarTab} nesta
                        temporada.
                      </p>
                    </article>
                  )
                })}
              </div>
            </div>
          )}

          {/* APEX 2.01 — Engenharia V2, Etapa C1 (prancha 04.05-N): 4ª aba
              "Estoque da Equipe" — visão CONSOLIDADA da equipe (Carros 1 + 2),
              independente do cockpit selecionado. Somente consulta: nenhum
              comando operacional, nenhuma gravação. */}

          {activeInventoryTab === 'team_stock' && (
            <TeamStockPanel
              careerId={career.id}
              teamId={career.managed_team_id}
              seasonYear={activeYear}
              components={managedTeamComponents}
              hasAnyPhysicalRecord={managedTeamComponents.some(
                (c) => c.component_type !== 'engine',
              )}
              onOpenBank={setBankSheetSpec}
              archivedSeason={isHistoricYear}
            />
          )}

          {/* MUDANÇA 2: Seção recolhível "Outras equipes — somente consulta" */}
          <div className="rounded-2xl border border-border/60 bg-card/30 backdrop-blur overflow-hidden transition-all">
            <button
              type="button"
              onClick={() => {
                if (!otherTeamsOpen && !selectedOtherTeamId && otherTeamsList.length > 0) {
                  setSelectedOtherTeamId(otherTeamsList[0].teamId)
                }
                setOtherTeamsOpen((prev) => !prev)
              }}
              className="w-full p-4 flex items-center justify-between text-left hover:bg-card/50 transition-colors"
            >
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-primary" />
                <span className="font-extrabold text-sm sm:text-base tracking-tight text-foreground">
                  Outras equipes — somente consulta
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground border border-border/40 ml-1">
                  Somente leitura
                </span>
              </div>
              <div className="flex items-center gap-2 text-muted-foreground text-xs font-mono">
                <span>{otherTeamsOpen ? 'Recolher' : 'Expandir'}</span>
                {otherTeamsOpen ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </div>
            </button>

            {otherTeamsOpen && (
              <div className="p-5 border-t border-border/40 space-y-6 animate-in fade-in">
                {/* Controles de Consulta: Select de Equipe, Toggle Carro 1 / Carro 2 e Badge */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card/60 p-4 rounded-xl border border-border/40">
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-mono uppercase text-muted-foreground font-bold">
                        Equipe Consultada
                      </label>
                      <select
                        value={resolvedOtherTeamId}
                        onChange={(e) => setSelectedOtherTeamId(e.target.value)}
                        className="bg-background border border-border/60 rounded-lg px-3 py-1.5 text-xs font-mono font-bold text-foreground focus:outline-none focus:ring-1 focus:ring-primary min-w-[200px]"
                      >
                        {otherTeamsList.map((t) => (
                          <option key={t.teamId} value={t.teamId}>
                            {t.teamName || t.teamId}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-mono uppercase text-muted-foreground font-bold">
                        Cockpit
                      </label>
                      <div className="flex items-center gap-1.5 bg-background/80 p-1 rounded-lg border border-border/40">
                        <button
                          type="button"
                          onClick={() => setSelectedOtherCar(1)}
                          className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                            selectedOtherCar === 1
                              ? 'bg-primary text-primary-foreground shadow-sm'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Carro #1
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedOtherCar(2)}
                          className={`px-3 py-1 rounded text-xs font-mono font-bold transition-all ${
                            selectedOtherCar === 2
                              ? 'bg-primary text-primary-foreground shadow-sm'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Carro #2
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Badge indicando claramente a equipe e contexto de consulta */}
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <span className="text-[10px] font-mono uppercase text-muted-foreground block">
                        Modo de Auditoria Técnica
                      </span>
                      <span className="text-xs font-mono font-bold text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2.5 py-1 rounded-md inline-block">
                        {currentOtherTeamConfig?.teamName || resolvedOtherTeamId} · Carro #
                        {selectedOtherCar}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Renderização dos painéis em modo somente leitura ou mensagem de indisponibilidade */}
                {loadingOtherTeam ? (
                  <div className="p-8 rounded-xl border border-dashed border-border/60 bg-card/30 text-center flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground">
                    <RefreshCw className="w-4 h-4 animate-spin text-primary" />
                    Carregando inventário de{' '}
                    {currentOtherTeamConfig?.teamName || resolvedOtherTeamId}
                    ...
                  </div>
                ) : hasOtherTeamInventory ? (
                  <div className="space-y-6">
                    {/* Painel de Unidades de Potência da outra equipe */}
                    <PowerUnitsPanel
                      career={career}
                      state={state}
                      components={otherTeamComponentsState}
                      seasonYear={activeYear}
                      isSessionInProgress={isSessionInProgress}
                      isParcFerme={isParcFerme}
                      readOnly={true}
                      targetTeamId={resolvedOtherTeamId}
                      carFocus={selectedOtherCar}
                      onViewHistory={(comp) => handleOpenComponentHistory(comp)}
                    />

                    {/* Painel de Assoalho e Difusor da outra equipe */}
                    <FloorDiffuserPanel
                      career={career}
                      state={state}
                      components={otherTeamComponentsState}
                      seasonYear={activeYear}
                      activeCarTab={selectedOtherCar}
                      isSessionInProgress={isSessionInProgress}
                      isParcFerme={isParcFerme}
                      readOnly={true}
                      targetTeamId={resolvedOtherTeamId}
                      onViewHistory={(comp) => handleOpenComponentHistory(comp)}
                    />
                  </div>
                ) : (
                  <div className="p-8 rounded-xl border border-dashed border-border/60 bg-card/30 text-center space-y-2">
                    <p className="text-sm font-mono font-bold text-foreground">
                      Inventário indisponível para esta equipe.
                    </p>
                    <p className="text-xs font-mono text-muted-foreground">
                      Nenhum componente físico registrado para{' '}
                      {currentOtherTeamConfig?.teamName || resolvedOtherTeamId} no Carro #
                      {selectedOtherCar} na temporada {activeYear}.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* APEX 2.01 — Etapa C2 (prancha 04.03.M02-N): ficha técnica e banco do
              componente. Aberta pelo Gerenciar dos 8 cartões (aba Chassi &
              Transmissão) e pelo Abrir Banco da aba Estoque da Equipe. Somente
              consulta: o histórico individual reutiliza o Dialog existente —
              a ficha fecha ANTES de o histórico abrir (sem modal sobreposto). */}
          <Dialog open={!!bankSheetSpec} onOpenChange={(open) => !open && setBankSheetSpec(null)}>
            <DialogContent className="apx2car-bank-modal">
              <DialogHeader>
                <DialogTitle className="apx2car-bank-modal-title">
                  Ficha técnica — {bankSheetSpec?.name}
                </DialogTitle>
                <DialogDescription className="apx2car-bank-modal-sub">
                  Consulta técnica e operacional do componente · Temporada {activeYear}
                </DialogDescription>
              </DialogHeader>

              {bankSheetSpec && (
                <ComponentBankSheet
                  spec={bankSheetSpec}
                  familyComponents={bankFamilyComponents}
                  rdProjects={rdProjects}
                  seasonYear={activeYear}
                  activeYearIsHistoric={isHistoricYear}
                  loading={loading}
                  loadFailed={componentsLoadFailed}
                  carDriverNames={bankCarDriverNames}
                  onRequestSubstitution={handleRequestSubstitution}
                  onRequestRevision={handleRequestRevision}
                  revisionUnitIds={revisionUnitIds}
                  industrialEnabled={industrialEnabled}
                  onOpenHistory={(comp) => {
                    // Fecha a ficha antes de abrir o histórico (sem sobreposição).
                    setBankSheetSpec(null)
                    handleOpenComponentHistory(comp)
                  }}
                />
              )}

              <DialogFooter className="apx2car-bank-modal-footer">
                <button
                  type="button"
                  className="apx2car-pu-btn ghost"
                  onClick={() => setBankSheetSpec(null)}
                >
                  Fechar
                </button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* APEX 2.01 — Engenharia V2, Etapa C3 (prancha 04.03.M03-N): confirmação
              de substituição. Aberta a partir da ficha do banco (botão Substituir
              da unidade de reserva) — a ficha FECHA antes (handleRequestSubstitution)
              e é REABERTA no retorno (handleCloseSubstitution/onBackToSheet):
              nunca dois modais sobrepostos. Somente consulta operacional: o
              comando de confirmação permanece BLOQUEADO (SUBSTITUTION_LOCKED_REASON). */}
          <Dialog
            open={!!substitutionDialogSpec}
            onOpenChange={(open) => {
              if (!open) handleCloseSubstitution()
            }}
          >
            <DialogContent className="apx2car-bank-modal">
              <DialogHeader>
                <DialogTitle className="apx2car-bank-modal-title">
                  Confirmação de substituição — {substitutionSpec?.name}
                </DialogTitle>
                <DialogDescription className="apx2car-bank-modal-sub">
                  Comparação entre a unidade instalada e a reserva selecionada · Temporada{' '}
                  {activeYear}
                </DialogDescription>
              </DialogHeader>

              <ComponentSubstitutionDialog
                open={!!substitutionDialogSpec}
                spec={substitutionDialogSpec}
                familyUnits={substitutionFamilyUnits}
                carDriverNames={bankCarDriverNames}
                readOnly={isHistoricYear}
                isSessionInProgress={isSessionInProgress}
                isParcFerme={isParcFerme}
                installedInTarget={substitutionTargetInstalled}
                onOpenChange={(open) => {
                  if (!open) handleCloseSubstitution()
                }}
                onBackToSheet={handleCloseSubstitution}
              />

              <DialogFooter className="apx2car-bank-modal-footer">
                <button
                  type="button"
                  className="apx2car-pu-btn ghost"
                  onClick={handleCloseSubstitution}
                >
                  Voltar à ficha técnica
                </button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* E4.3A: confirmação da revisão. Mesmo padrão da C3 — a ficha fecha
              antes (handleRequestRevision) e reabre no retorno. A ordem nasce em
              AGUARDANDO_AUTORIZACAO: nenhum débito acontece nesta etapa. */}
          <RdRevisionConfirmDialog
            open={!!revisionUnit && !!revisionSpec}
            onOpenChange={(open) => {
              if (!open && !revisionSubmitting) handleCloseRevision()
            }}
            familyLabel={revisionSpec?.name ?? ''}
            imageUrl={revisionSpec?.imageUrl ?? null}
            serial={revisionUnit?.serial ?? ''}
            specLabel={revisionUnit?.specLevel ?? 'sem especificação'}
            quote={revisionQuote}
            blockReason={
              revisionBlockReason ??
              (industrialEnabled ? null : INDUSTRIAL_PERSISTENCE_DISABLED_MESSAGE)
            }
            forecastText={null}
            submitting={revisionSubmitting}
            errorMessage={revisionError}
            onConfirm={() => void handleConfirmRevision()}
            onBack={handleCloseRevision}
          />

          {/* APEX201-UX-04-B2.3: Modal de Histórico de Instalação e Utilizações do Componente
              (mesmo Dialog para PU e demais componentes mecânicos; identidade da prancha
              04.02.M03 via ComponentHistoryContent + classes apx2car-pu-*). */}
          <Dialog
            open={!!selectedCompForHistory}
            onOpenChange={(open) => !open && setSelectedCompForHistory(null)}
          >
            <DialogContent className="apx2car-pu-modal apx2car-pu-history-modal max-h-[85vh]">
              <DialogHeader>
                <DialogTitle className="apx2car-pu-title flex items-center gap-2">
                  <Activity className="w-4 h-4 shrink-0" aria-hidden="true" /> Rastreabilidade &
                  Histórico Físico
                </DialogTitle>
                <DialogDescription className="apx2car-pu-sub">
                  {selectedCompForHistory?.component_name} — Serial:{' '}
                  {selectedCompForHistory?.physical_serial || '—'}
                </DialogDescription>
              </DialogHeader>

              <ComponentHistoryContent
                comp={selectedCompForHistory}
                loading={loadingHistory}
                cockpitDriverName={cockpitDriver?.nome ?? null}
                managedTeamName={managedTeamName}
              />

              <DialogFooter className="apx2car-pu-footer">
                <button
                  type="button"
                  className="apx2car-pu-btn ghost"
                  onClick={() => setSelectedCompForHistory(null)}
                >
                  Fechar
                </button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>
    </div>
  )
}
