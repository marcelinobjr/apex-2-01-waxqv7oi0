import React, { useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  FileSignature,
  ShieldAlert,
  ArrowLeft,
  RefreshCw,
  CheckCircle2,
  Calendar,
  TrendingUp,
  AlertTriangle,
  Search,
  Filter,
  Clock,
  Briefcase,
  MessageSquare,
  ChevronRight,
  Settings2,
} from 'lucide-react'
import { careerService, CareerRecord, CareerStateRecord } from '@/services/career'
import pb from '@/lib/pocketbase/client'
// REL-01: painel de relacionamentos entre pilotos.
import { RelationsPanel } from '@/components/team/RelationsPanel'
import { listActiveInjuries } from '@/services/injuryService'
import {
  listSubstituteOptions,
  savePlayerSubstituteChoice,
  type SubstituteOption,
} from '@/services/injuryLineupService'
import { driverMoraleService } from '@/services/driverMoraleService'
import { contractRenewalService } from '@/services/contractRenewalService'
import {
  driverMarketService,
  DriverMarketViewItem,
  DriverContractRecord,
  ContractRole,
  NegotiationStatus,
  NegotiationRoundHistory,
} from '@/services/driverMarketService'
// DRIVERS-REFERENCE-FIX-01 (27/12/2026): a aba RELACIONAMENTOS usava
// `drivers.find(...)` para resolver o nome do piloto, mas `drivers` NUNCA foi
// importado aqui. O render lançava `ReferenceError: drivers is not defined` e o
// PageErrorBoundary da página mostrava "Algo deu errado nesta tela" — a tela
// inteira caía por UMA referência faltando, não por dado corrompido.
// A correção usa `findCanonicalDriver`, já importado, que é o resolvedor do jogo
// (trata `pil_XXXX` e o mapeamento `driver_XXXX` <-> `pil_XXXX`).
import { teams, Driver, findCanonicalDriver } from '@/data/game'
import {
  resolveGeneratedDriver,
  readGeneratedDriverCandidates,
} from '@/services/generatedDriverView'
import { neutralDriverAttributes } from '@/services/driverViewSafety'
import { getDriverPortrait, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { assetsResolver } from '@/services/assetsResolver'
import { DriverProfileDialog } from '@/components/career/GridLineupControls'
import { TeamDriversOverview, type TeamDriverSeat } from '@/components/career/TeamDriversOverview'
import { ConfirmationDialog } from '@/components/ds/ConfirmationDialog'
import { NegotiationBox } from '@/components/career/NegotiationBox'
import { CommissionerSwapDialog } from '@/components/career/CommissionerSwapDialog'
import { CommissionerSwapErrorBoundary } from '@/components/career/CommissionerSwapErrorBoundary'
import { resolveCommissionerRole, type CommissionerRole } from '@/services/commissionerSwapService'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { toast } from 'sonner'

export function TeamDriversPage() {
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<
    'cockpits' | 'mercado' | 'historico' | 'futuros' | 'mercado_ia'
  >('cockpits')

  // Dados do Mercado
  const [marketItems, setMarketItems] = useState<DriverMarketViewItem[]>([])
  const [allContracts, setAllContracts] = useState<DriverContractRecord[]>([])
  // MORALE-UI-01: moral calculada dos pilotos da equipe do jogador.
  const [moraleBoard, setMoraleBoard] = useState<
    ReturnType<typeof driverMoraleService.computeMoraleBoard>
  >([])
  const [searchQuery, setSearchQuery] = useState('')
  const [futureScope, setFutureScope] = useState<'team' | 'all'>('team')
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'FREE_AGENT' | 'EXPIRING' | 'CONTRACTED'
  >('ALL')

  // Negociação / Ficha do Piloto
  const [selectedDriver, setSelectedDriver] = useState<DriverMarketViewItem | null>(null)
  const [negotiationOpen, setNegotiationOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [driverHistory, setDriverHistory] = useState<DriverContractRecord[]>([])
  // CONTRACT-CONFIRM-UI-01 (27/12/2026) — o dono reprovou o layout do
  // `window.confirm()` do navegador: janela cinza do sistema, texto corrido e
  // SEM O PERÍODO da renovação. Agora a confirmação é um diálogo do próprio
  // design system (ConfirmationDialog), com os números em campos separados —
  // salário atual, salário novo, de quando até quando o contrato passa a valer.
  // `null` = fechado. Não usa `confirm()` em lugar nenhum desta página.
  const [confirmacao, setConfirmacao] = useState<null | {
    tipo: 'RENOVAR' | 'LIBERAR'
    contrato: { id: string; driver_id: string; salary_annual?: number; end_season?: number }
    nome: string
    salarioAtual: number
    salarioNovo: number
    inicioVigencia: number
    fimVigencia: number
    percentual: number
  }>(null)

  // Parâmetros da Proposta
  const [targetSlot, setTargetSlot] = useState<ContractRole>('PRIMARY_1')
  const [startSeason, setStartSeason] = useState<number>(2026)
  const [durationYears, setDurationYears] = useState<number>(2)
  const [offeredSalary, setOfferedSalary] = useState<number>(10_000_000)
  const [offeredBonus, setOfferedBonus] = useState<number>(1_000_000)
  const [actionLoading, setActionLoading] = useState(false)

  // Resposta e histórico de rodadas da negociação (DRIVER-NEGOTIATION-01A)
  const [negotiationRound, setNegotiationRound] = useState<number>(1)
  const [negotiationRoundsHistory, setNegotiationRoundsHistory] = useState<
    NegotiationRoundHistory[]
  >([])
  const [negotiationResult, setNegotiationResult] = useState<{
    status: NegotiationStatus
    responseMessage: string
    counterSalary?: number
    counterBonus?: number
    counterDurationYears?: number
    counterRole?: ContractRole
    roundNumber?: number
  } | null>(null)

  // Dialog da Ficha Completa do Piloto (DriverProfileDialog)
  const [profileModalDriver, setProfileModalDriver] = useState<Driver | null>(null)

  const [manageSeat, setManageSeat] = useState<TeamDriverSeat | null>(null)
  const [moraleOpen, setMoraleOpen] = useState(false)
  const [comparisonOpen, setComparisonOpen] = useState(false)
  const [seasonProgress, setSeasonProgress] = useState<{
    round: number
    total: number
    completed: boolean
  } | null>(null)

  // COMMISSIONER-01 (FASE 1): inversão titular/reserva.
  const [swapOpen, setSwapOpen] = useState(false)
  const [_commissionerRole, setCommissionerRole] = useState<CommissionerRole>('PLAYER')

  const loadData = async () => {
    try {
      setLoading(true)
      setSeasonProgress(null)
      const activeCareer = await careerService.getActiveCareer()
      if (activeCareer) {
        const c = activeCareer
        setCareer(c)
        const s = await careerService.getCareerState(c.id)
        setState(s)

        // Inicializar contratos canônicos se necessário
        await driverMarketService.ensureCareerContractsInitialized(c)

        // Carregar visão do mercado
        const currentYear = c.current_year || 2026
        setStartSeason(currentYear)
        const market = await driverMarketService.getMarketOverview(c.id, currentYear)
        setMarketItems(market)

        // Carregar lista completa de contratos
        const contracts = await driverMarketService.listContracts(c.id)
        setAllContracts(contracts)

        // MORALE-UI-01 (15/11/2026) — A MORAL PRECISA APARECER.
        //
        // O serviço `driverMoraleService` (DRIVER-MORALE-01) existia desde 15/11 mas
        // NENHUMA TELA o chamava: o dono pediu "onde vejo a moral de cada piloto?" e a
        // resposta era "em lugar nenhum". Aqui ele passa a ser calculado na página de
        // pilotos, com os dados que a tela já carrega (contratos + standings + moral
        // da equipe), e alimenta o painel de moral da equipe.
        try {
          const state = await careerService.getCareerState(c.id)
          const seasonYear = Number(c.current_year) || 2026

          // Standings da temporada: lidos direto da coleção `seasons` pelo ano corrente.
          let standings: Array<{
            driverId: string
            driverName?: string
            points?: number
            teamId?: string
          }> = []
          try {
            const seasonRec = await pb.collection('seasons').getFirstListItem<{
              drivers_standings?: unknown[]
              current_round?: number
              total_rounds?: number
              status?: string
            }>(`career_id = "${c.id}" && year = ${seasonYear}`)
            const round = Number(seasonRec.current_round)
            const total = Number(seasonRec.total_rounds) || c.calendar_frozen?.rounds?.length || 0
            if (round > 0 && total > 0)
              setSeasonProgress({ round, total, completed: seasonRec.status === 'COMPLETED' })
            standings = (
              (seasonRec?.drivers_standings || []) as Array<{
                driverId?: string
                driverName?: string
                points?: number
                teamId?: string
              }>
            ).map((d) => ({
              driverId: String(d.driverId || ''),
              driverName: d.driverName,
              points: Number(d.points) || 0,
              teamId: String(d.teamId || ''),
            }))
          } catch {
            standings = []
          }

          const meuTime = String(c.managed_team_id || '')
          // TIME-DUPLICATE-01B (16/11/2026) — A CORREÇÃO ANTERIOR ERROU O ALVO.
          //
          // Eu filtrei `managedTeamContracts` (usado na aba Histórico), mas o
          // painel "Moral dos Pilotos" é alimentado AQUI, por esta lista, que
          // filtrava só por `team_id`. Era por isso que o dono continuava vendo
          // o Nico (EXPIRED) e Pietro (TERMINATED), e a Emma duas vezes.
          // Mesma regra da fonte única: ACTIVE vigente no ano, um por piloto.
          const vigentesDoTime = contracts.filter(
            (ct) =>
              ct.team_id === meuTime &&
              ct.contract_status === 'ACTIVE' &&
              Number(ct.start_season) <= seasonYear &&
              Number(ct.end_season) >= seasonYear,
          )
          const porPiloto = new Map<string, (typeof vigentesDoTime)[number]>()
          for (const ct of vigentesDoTime) {
            const atual = porPiloto.get(ct.driver_id)
            if (!atual || Number(ct.end_season) > Number(atual.end_season)) {
              porPiloto.set(ct.driver_id, ct)
            }
          }
          const doMeuTime = Array.from(porPiloto.values())
          if (doMeuTime.length > 0) {
            const board = driverMoraleService.computeMoraleBoard({
              career: c,
              seasonYear,
              teamMorale: Number((state as { team_morale?: number } | null)?.team_morale) || 0,
              contracts: doMeuTime.map((ct) => ({
                driver_id: ct.driver_id,
                team_id: ct.team_id,
                role: ct.role,
                salary_annual: ct.salary_annual,
                end_season: ct.end_season,
                start_season: ct.start_season,
              })),
              standings,
              teamId: meuTime,
            })
            setMoraleBoard(board)
          } else {
            setMoraleBoard([])
          }
        } catch (moraleErr) {
          console.warn('[MORALE-UI-01] não foi possível calcular a moral:', moraleErr)
          setMoraleBoard([])
        }
      }
    } catch {
      toast.error('Erro ao carregar dados do mercado de pilotos.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  // Filtragem dos pilotos do mercado
  const filteredMarket = useMemo(() => {
    return marketItems.filter((item) => {
      const matchSearch =
        item.driver.nome.toLowerCase().includes(searchQuery.toLowerCase()) ||
        item.driver.pais.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (item.currentTeam &&
          item.currentTeam.name.toLowerCase().includes(searchQuery.toLowerCase()))

      const matchStatus = statusFilter === 'ALL' || item.marketStatus === statusFilter

      return matchSearch && matchStatus
    })
  }, [marketItems, searchQuery, statusFilter])

  // Contratos da equipe gerenciada
  // INJURY-SYSTEM-01: lesões vigentes da carreira. O Hook fica AQUI, antes de
  // qualquer return condicional (regra dos Hooks) — o early return de loading
  // vem logo abaixo, e um useMemo depois dele quebra a ordem dos Hooks.
  const injuriasAtivas = useMemo(() => listActiveInjuries(state), [state])

  // INJURY-LINEUP-01: opções de substituto por titular lesionado, com custo.
  // Fica AQUI, junto dos outros Hooks e ANTES do early return de loading —
  // a regra dos Hooks exige a mesma ordem em todo render.
  const opcoesSubstituto = useMemo(() => {
    const out: Record<string, SubstituteOption[]> = {}
    if (!career || !state) return out
    const year = career.current_year || 2026
    const round = Number((state as unknown as { current_round?: number })?.current_round) || 1
    const cfg = career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)
    const ids = [
      state.contracts_ledger?.reserveDriver?.driverId,
      cfg?.driver1Id,
      cfg?.driver2Id,
    ].filter(Boolean) as string[]
    for (const lesionado of injuriasAtivas) {
      out[lesionado.driverId] = listSubstituteOptions({
        career,
        careerState: state,
        teamId: career.managed_team_id,
        seasonYear: year,
        round,
        replacedDriverId: lesionado.driverId,
        occupiedDriverIds: ids,
      })
    }
    return out
  }, [career, state, injuriasAtivas])

  const lesaoDe = (driverId: string | null | undefined) =>
    driverId ? injuriasAtivas.find((i) => i.driverId === driverId) || null : null

  /**
   * TIME-DUPLICATE-01 (16/11/2026)
   *
   * O dono reportou: "revisa 'meus pilotos' tem informação de moral de expirados
   * como o nico e aparece duas vezes a emma".
   *
   * MEDIDO no banco: o time do jogador tinha 6 contratos — pil_0026 (Emma)
   * aparecia TRÊS vezes (2 TERMINATED + 1 ACTIVE), pil_0038 (Nico) estava
   * EXPIRED (2026-2026) e pil_0028 (Fittipaldi) TERMINATED. Esta lista pegava
   * TODOS eles, sem filtrar status nem temporada — e cada linha gerava um
   * cartão de moral, daí a duplicata e a moral de quem já saiu.
   *
   * Regra agora: um contrato por piloto, o VIGENTE (ACTIVE cobrindo o ano
   * corrente); se não houver, o mais recente. Expirado e terminado não entram.
   */
  const managedTeamContracts = useMemo(() => {
    if (!career) return []
    const anoAtual = career.current_year || 2026
    const doTime = allContracts.filter((c) => c.team_id === career.managed_team_id)

    const vigente = doTime.filter(
      (c) =>
        c.contract_status === 'ACTIVE' &&
        Number(c.start_season) <= anoAtual &&
        Number(c.end_season) >= anoAtual,
    )
    // Um por piloto: se houver dois ACTIVE vigentes para o mesmo piloto,
    // fica o que cobre o ano mais adiante.
    const porPiloto = new Map<string, (typeof vigente)[number]>()
    for (const c of vigente) {
      const atual = porPiloto.get(c.driver_id)
      if (!atual || Number(c.end_season) > Number(atual.end_season)) {
        porPiloto.set(c.driver_id, c)
      }
    }
    return Array.from(porPiloto.values())
  }, [allContracts, career])

  const futureContracts = useMemo(() => {
    return allContracts.filter(
      (c) =>
        c.contract_status === 'FUTURE' &&
        (futureScope === 'all' || c.team_id === career?.managed_team_id),
    )
  }, [allContracts, futureScope, career?.managed_team_id])

  // LINEUP-REPAIR-01: Detecção de anomalia de escalação na equipe do usuário
  // INJURY-LINEUP-01: qual substituto está sendo gravado (evita duplo clique).
  const [salvandoSubstituto, setSalvandoSubstituto] = useState<string | null>(null)

  // CONTRACT-RENEW-01: id do contrato em renovação (trava o botão).
  const [renovandoId, setRenovandoId] = useState<string | null>(null)

  // CONTRACT-WINDOW-01 / DRIVER-MORALE-01: moral de cada piloto da equipe e a
  // situação do contrato. É a leitura que o dono pediu: "tenho que poder ver a
  // moral dos meus pilotos pra saber se querem continuar ou não".
  const quadroMoral = useMemo(() => {
    if (!career || !state) return []
    try {
      const ano = career.current_year || 2026
      return driverMoraleService.computeMoraleBoard({
        career,
        seasonYear: ano,
        teamMorale: Number((state as unknown as { team_morale?: number }).team_morale) || undefined,
        contracts: (managedTeamContracts || []).map((c) => ({
          driver_id: c.driver_id,
          team_id: c.team_id,
          role: c.role,
          salary_annual: c.salary_annual,
          end_season: c.end_season,
          start_season: c.start_season,
        })),
        standings: [],
        teamId: career.managed_team_id,
      })
    } catch {
      return []
    }
  }, [career, state, managedTeamContracts])

  const [repairModalOpen, setRepairModalOpen] = useState(false)
  const [repairing, setRepairing] = useState(false)

  // COMMISSIONER-01: papel efetivo do usuário logado (PLAYER/CAREER_COMMISSIONER/
  // SUPERADMIN). Resolve quando a carreira carrega — decide se o botão aparece.
  useEffect(() => {
    if (!career) return
    let alive = true
    resolveCommissionerRole(career)
      .then((r) => {
        if (alive) setCommissionerRole(r)
      })
      .catch(() => {
        if (alive) setCommissionerRole('PLAYER')
      })
    return () => {
      alive = false
    }
  }, [career])

  const lineupAnomaly = useMemo(() => {
    if (!career) return null
    const currentYear = career.current_year || 2026
    const activeContracts = managedTeamContracts.filter(
      (c) =>
        c.contract_status === 'ACTIVE' &&
        c.start_season <= currentYear &&
        c.end_season >= currentYear,
    )

    const primary1Contracts = activeContracts.filter((c) => c.role === 'PRIMARY_1')
    const reserveContracts = activeContracts.filter((c) => c.role === 'RESERVE')

    const hasDuplicatePrimary1 = primary1Contracts.length > 1
    const hasExcessReserve = reserveContracts.length > 1

    // Caso específico relatado pelo usuário ou genérico de colisão de titulares/reservas
    const hasEmmaPrimary1 = primary1Contracts.some(
      (c) => c.driver_id === 'pil_0026' || c.driver_id === 'driver_0026',
    )
    const hasBortoletoPrimary1 = primary1Contracts.some(
      (c) => c.driver_id === 'pil_0009' || c.driver_id === 'driver_0009',
    )

    if (hasDuplicatePrimary1 || hasExcessReserve || (hasEmmaPrimary1 && hasBortoletoPrimary1)) {
      return {
        hasDuplicatePrimary1,
        hasExcessReserve,
        primary1Drivers: primary1Contracts.map((c) => c.driver_id),
        reserveDrivers: reserveContracts.map((c) => c.driver_id),
      }
    }
    return null
  }, [career, managedTeamContracts])

  const handleExecuteLineupRepair = async () => {
    if (!career) return
    try {
      setRepairing(true)
      const res = await driverMarketService.repairDriverLineup(career.id, career.managed_team_id)
      toast.success(res.message || 'Escalação da Audi reparada com sucesso!')
      setRepairModalOpen(false)
      await loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha ao executar reparo da escalação.')
    } finally {
      setRepairing(false)
    }
  }

  if (loading || !career || !state) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-mono text-muted-foreground">
          Sincronizando contratos da carreira...
        </p>
      </div>
    )
  }

  // Resolução canônica dos dois pilotos titulares da equipe gerenciada
  //
  // LINEUP-SINGLE-SOURCE-01 (GRUPO C, 29/11/2026): a ORDEM mudou.
  // ANTES: 1. contracts_ledger (espelho) 2. driver_contracts 3. config congelada
  //   -> um contrato TERMINATED que sobrava no ledger aparecia como titular e o
  //      cockpit vazio continuava ocupado (o dono não conseguia contratar).
  // AGORA: 1. driver_contracts ACTIVE (fonte única) 2. contracts_ledger apenas
  //   quando a equipe não tem NENHUM contrato (save legado) 3. config congelada.
  const managedTeamConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )

  const activeDriver1Contract = managedTeamContracts.find(
    (c) =>
      c.role === 'PRIMARY_1' &&
      c.contract_status === 'ACTIVE' &&
      c.start_season <= (career.current_year || 2026) &&
      c.end_season >= (career.current_year || 2026),
  )

  const activeDriver2Contract = managedTeamContracts.find(
    (c) =>
      c.role === 'PRIMARY_2' &&
      c.contract_status === 'ACTIVE' &&
      c.start_season <= (career.current_year || 2026) &&
      c.end_season >= (career.current_year || 2026),
  )

  const activeReserveDriverContract = managedTeamContracts.find(
    (c) =>
      c.role === 'RESERVE' &&
      c.contract_status === 'ACTIVE' &&
      c.start_season <= (career.current_year || 2026) &&
      c.end_season >= (career.current_year || 2026),
  )

  // A signed/current or ended canonical lineup supersedes legacy mirrors.
  // Unaccepted proposals and future-only signings do not erase a legacy current lineup.
  const temContratosDaEquipe = allContracts.some(
    (ct) =>
      ct.team_id === career.managed_team_id &&
      ['ACTIVE', 'EXPIRED', 'TERMINATED'].includes(ct.contract_status) &&
      Number(ct.start_season) <= (career.current_year || 2026),
  )

  const d1RawId =
    activeDriver1Contract?.driver_id ||
    (temContratosDaEquipe
      ? undefined
      : state.contracts_ledger?.driver1?.driverId || managedTeamConfig?.driver1Id)

  const d2RawId =
    activeDriver2Contract?.driver_id ||
    (temContratosDaEquipe
      ? undefined
      : state.contracts_ledger?.driver2?.driverId || managedTeamConfig?.driver2Id)

  const dResRawId =
    activeReserveDriverContract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.reserveDriver?.driverId)

  const resolveTeamDriver = (id?: string): Driver | undefined => {
    if (!id) return undefined
    if (id.startsWith('gen_')) {
      const driver =
        marketItems.find((item) => item.driver.id === id)?.driver ||
        resolveGeneratedDriver(id, readGeneratedDriverCandidates(state.contracts_ledger))
      return driver.nome && driver.nome !== '—' ? driver : undefined
    }
    return findCanonicalDriver(id)
  }
  const d1 = resolveTeamDriver(d1RawId)
  const d2 = resolveTeamDriver(d2RawId)
  const dRes = resolveTeamDriver(dResRawId)

  // INJURY-SYSTEM-01: avisos de lesão dos pilotos da equipe do jogador.
  const avisosLesao = [
    d1RawId ? lesaoDe(d1RawId) : null,
    d2RawId ? lesaoDe(d2RawId) : null,
    dResRawId ? lesaoDe(dResRawId) : null,
  ].filter(Boolean) as ReturnType<typeof listActiveInjuries>

  const openNegotiationModal = (item: DriverMarketViewItem, slotOverride?: ContractRole) => {
    // GEN-MARKET-01 (GRUPO A, 29/11/2026): pilotos gerados (gen_*) podem não ter
    // ficha canônica (findCanonicalDriver → undefined). Nunca deixamos o `driver`
    // ficar undefined: resolve uma ficha sintética a partir do registro em
    // memória, do ledger da carreira ou do próprio contrato.
    //
    // Toda a resolução é TOLERANTE: se qualquer passo falhar, usa a ficha do item
    // ou o fallback mínimo; o clique SEMPRE abre a negociação (nunca morre em
    // silêncio antes do setState).
    let fallbackCandidates: ReturnType<typeof readGeneratedDriverCandidates> = []
    try {
      fallbackCandidates = readGeneratedDriverCandidates(state?.contracts_ledger)
    } catch (err) {
      console.warn('[GEN-MARKET-01] ledger malformado ao abrir negociação:', err)
      fallbackCandidates = []
    }
    let resolvedDriver: Driver
    try {
      resolvedDriver =
        item.driver || resolveGeneratedDriver(item.driver?.id || '', fallbackCandidates)
    } catch (err) {
      console.warn('[GEN-MARKET-01] falha ao resolver ficha do piloto:', err)
      resolvedDriver = item.driver as Driver
    }
    // MARKET-PROFILE-FIX-01: ficha sintética SEM atributos não pode entrar no
    // NegotiationBox — o box lê atributos direto do driver e qualquer ausência
    // derruba o render (tela preta). Injeta atributos neutros a partir do overall.
    const snap = resolvedDriver as unknown as { atributos?: unknown; overall?: unknown }
    if (resolvedDriver && !snap.atributos) {
      resolvedDriver = {
        ...resolvedDriver,
        atributos: neutralDriverAttributes(Number(snap.overall) || 50),
      }
    }
    setSelectedDriver({ ...item, driver: resolvedDriver })
    setTargetSlot(slotOverride || 'PRIMARY_1')
    setOfferedSalary(item.expectedSalary)
    setOfferedBonus(0)
    setDurationYears(2)
    setStartSeason(career.current_year || 2026)
    setNegotiationRound(1)
    setNegotiationRoundsHistory([])
    setNegotiationResult(null)
    setNegotiationOpen(true)
  }

  const openDriverHistoryModal = async (driverId: string) => {
    try {
      const hist = await driverMarketService.getDriverContractHistory(career.id, driverId)
      setDriverHistory(hist)
      setHistoryOpen(true)
    } catch {
      toast.error('Erro ao buscar histórico')
    }
  }

  const handleSubmitProposal = async () => {
    if (!selectedDriver) return
    try {
      setActionLoading(true)
      const currentRoundNum = negotiationRound
      const res = await driverMarketService.submitProposal({
        careerId: career.id,
        driverId: selectedDriver.driver.id,
        teamId: career.managed_team_id,
        targetRole: targetSlot,
        targetStartSeason: startSeason,
        targetDurationYears: durationYears,
        offeredSalary,
        offeredBonus,
        roundNumber: currentRoundNum,
        previousRounds: negotiationRoundsHistory,
      })
      setNegotiationResult(res)

      // Atualizar histórico de rodadas para a conversa contínua
      const newHistoryItem: NegotiationRoundHistory = res.historyItem || {
        round: currentRoundNum,
        offeredSalary,
        offeredBonus,
        targetDurationYears: durationYears,
        targetRole: targetSlot,
        counterSalary: res.counterSalary,
        counterBonus: res.counterBonus,
        counterDurationYears: res.counterDurationYears,
        counterRole: res.counterRole,
        status:
          res.status === 'ACCEPTED'
            ? 'ACCEPTED'
            : res.status === 'COUNTER_OFFER'
              ? 'COUNTERED'
              : 'REJECTED',
        message: res.responseMessage,
        timestamp: new Date().toISOString(),
      }

      setNegotiationRoundsHistory((prev) => [...prev, newHistoryItem])

      if (res.status === 'ACCEPTED') {
        toast.success(`Proposta aceita por ${selectedDriver.driver.nome}! Pronto para assinatura.`)
      } else if (res.status === 'COUNTER_OFFER') {
        toast.info(`Contraproposta recebida de ${selectedDriver.driver.nome}.`)
        setNegotiationRound((r) => r + 1)
      } else {
        toast.error(`Negociação encerrada por ${selectedDriver.driver.nome}.`)
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na negociação')
    } finally {
      setActionLoading(false)
    }
  }

  const handleAcceptCounterOffer = () => {
    if (!negotiationResult?.counterSalary) return
    setOfferedSalary(negotiationResult.counterSalary)
    if (typeof negotiationResult.counterBonus === 'number') {
      setOfferedBonus(negotiationResult.counterBonus)
    }
    if (typeof negotiationResult.counterDurationYears === 'number') {
      setDurationYears(negotiationResult.counterDurationYears)
    }
    if (negotiationResult.counterRole) {
      setTargetSlot(negotiationResult.counterRole)
    }
    toast.success(
      'Termos da contraproposta acolhidos. Clique em "Confirmar e Assinar" ou envie como proposta final.',
    )
  }

  const handleSignAcceptedContract = async () => {
    if (!selectedDriver) return
    try {
      setActionLoading(true)
      const finalSalary =
        negotiationResult?.counterSalary && negotiationResult.status === 'COUNTER_OFFER'
          ? negotiationResult.counterSalary
          : offeredSalary
      const finalBonus =
        negotiationResult?.counterBonus && negotiationResult.status === 'COUNTER_OFFER'
          ? negotiationResult.counterBonus
          : offeredBonus

      await driverMarketService.signContract({
        careerId: career.id,
        driverId: selectedDriver.driver.id,
        teamId: career.managed_team_id,
        role: targetSlot,
        startSeason,
        durationYears,
        salaryAnnual: finalSalary,
        signingBonus: finalBonus,
      })

      toast.success(
        startSeason > (career.current_year || 2026)
          ? `Contrato futuro firmado com ${selectedDriver.driver.nome} para a Temporada ${startSeason}!`
          : `Contrato firmado com ${selectedDriver.driver.nome} com sucesso!`,
      )
      setNegotiationOpen(false)
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Falha na assinatura do contrato.')
    } finally {
      setActionLoading(false)
    }
  }

  const handleWithdrawNegotiation = () => {
    setNegotiationOpen(false)
    setNegotiationResult(null)
    setNegotiationRoundsHistory([])
    setNegotiationRound(1)
    toast.info('Negociação encerrada sem compromisso financeiro.')
  }

  const handleTerminateContract = async (contractId: string) => {
    if (!confirm('Deseja rescindir o contrato? A multa rescisória será debitada do caixa.')) return
    try {
      setActionLoading(true)
      await driverMarketService.terminateContract(contractId, 'RESCISAO_UNILATERAL_EQUIPE')
      toast.success('Contrato rescindido. Piloto agora é agente livre.')
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Erro na rescisão')
    } finally {
      setActionLoading(false)
    }
  }

  /**
   * CONTRACT-RENEW-01: RENOVAR com o pedido do piloto.
   *
   * Mostra o valor que ele pede (calculado pela moral, a mesma fórmula da
   * janela) e só então grava. Não debita caixa agora — decisão do dono: o
   * salário novo vale a partir da temporada seguinte.
   */
  /**
   * Pede a renovação: QUEM, por QUANTO e POR QUANTO TEMPO.
   *
   * CONTRACT-RENEW-PERIOD-01 (27/12/2026) — o dono perguntou "qual o período de
   * renovação?": a resposta precisa estar NA TELA, não só no efeito. O diálogo
   * mostra o salário atual, o novo, o percentual e a vigência resultante
   * (de `inicioVigencia` até `fimVigencia`), que é o que o serviço realmente
   * grava: `end_season = max(fimAtual, ano) + 1`.
   */
  const handleRenewContract = (contrato: {
    id: string
    driver_id: string
    salary_annual?: number
    end_season?: number
  }) => {
    if (!career) return
    const ano = career.current_year || 2026
    const moralDoPiloto = quadroMoral.find((m) => m.driverId === contrato.driver_id)
    const cotacao = contractRenewalService.quoteRenewal({
      currentSalary: Number(contrato.salary_annual) || 0,
      morale: moralDoPiloto?.morale ?? 60,
      intent: moralDoPiloto?.intent ?? 'NEGOCIAR',
      seasonYear: ano,
    })
    const nome = findCanonicalDriver(contrato.driver_id)?.nome || contrato.driver_id
    const salarioAtual = Number(contrato.salary_annual) || 0
    const fimAtual = Number(contrato.end_season) || ano
    setConfirmacao({
      tipo: 'RENOVAR',
      contrato,
      nome,
      salarioAtual,
      salarioNovo: cotacao.requestedSalary,
      // O contrato renovado começa a valer na temporada seguinte e estende
      // até um ano depois do fim atual (nunca encurta).
      inicioVigencia: cotacao.effectiveSeason,
      fimVigencia: Math.max(fimAtual, ano) + 1,
      percentual:
        salarioAtual > 0
          ? Math.round(((cotacao.requestedSalary - salarioAtual) / salarioAtual) * 100)
          : 0,
    })
  }

  /** Executa a renovação confirmada no diálogo. */
  const executarRenovacao = async (contrato: {
    id: string
    driver_id: string
    salary_annual?: number
    end_season?: number
  }) => {
    if (!career) return
    const ano = career.current_year || 2026
    const moralDoPiloto = quadroMoral.find((m) => m.driverId === contrato.driver_id)
    const cotacao = contractRenewalService.quoteRenewal({
      currentSalary: Number(contrato.salary_annual) || 0,
      morale: moralDoPiloto?.morale ?? 60,
      intent: moralDoPiloto?.intent ?? 'NEGOCIAR',
      seasonYear: ano,
    })
    try {
      setRenovandoId(contrato.id)
      const r = await contractRenewalService.renewDriverContract({
        careerId: career.id,
        managedTeamId: career.managed_team_id,
        contractId: contrato.id,
        driverId: contrato.driver_id,
        requestedSalary: cotacao.requestedSalary,
        currentEndSeason: Number(contrato.end_season) || ano,
        seasonYear: ano,
        morale: moralDoPiloto?.morale,
        intent: moralDoPiloto?.intent,
      })
      if (r.ok) {
        toast.success(r.message)
        await loadData()
      } else {
        toast.error(r.message)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao renovar')
    } finally {
      setRenovandoId(null)
    }
  }

  /** CONTRACT-RENEW-01: não renovar — libera o piloto ao fim da temporada. */
  /** Pede a liberação do piloto (mesmo diálogo, tom de alerta). */
  const handleReleaseContract = (contrato: {
    id: string
    driver_id: string
    salary_annual?: number
    end_season?: number
  }) => {
    if (!career) return
    const ano = career.current_year || 2026
    setConfirmacao({
      tipo: 'LIBERAR',
      contrato,
      nome: findCanonicalDriver(contrato.driver_id)?.nome || contrato.driver_id,
      salarioAtual: Number(contrato.salary_annual) || 0,
      salarioNovo: 0,
      inicioVigencia: ano,
      fimVigencia: Number(contrato.end_season) || ano,
      percentual: 0,
    })
  }

  /** Executa a liberação confirmada no diálogo. */
  const executarLiberacao = async (contrato: { id: string; driver_id: string }) => {
    if (!career) return
    try {
      setRenovandoId(contrato.id)
      const r = await contractRenewalService.releaseDriverContract({
        careerId: career.id,
        managedTeamId: career.managed_team_id,
        contractId: contrato.id,
        driverId: contrato.driver_id,
        seasonYear: career.current_year || 2026,
      })
      if (r.ok) {
        toast.success(r.message)
        await loadData()
      } else {
        toast.error(r.message)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Erro ao liberar')
    } finally {
      setRenovandoId(null)
    }
  }

  const handleReleaseReserve = async () => {
    if (!confirm('Deseja desvincular o piloto reserva da equipe?')) return
    try {
      setActionLoading(true)
      await driverMarketService.releaseReserveDriver(career.id, 'DESVINCULACAO_RESERVA')
      toast.success('Piloto reserva desvinculado com sucesso.')
      loadData()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Erro ao desvincular piloto reserva')
    } finally {
      setActionLoading(false)
    }
  }

  const managedTeam = teams.find((t) => t.id === career.managed_team_id) || null
  const emblemaUrl = assetsResolver.teamEmblem(career.managed_team_id)
  const temporadaAtual = career.current_year || 2026
  const seats: TeamDriverSeat[] = [
    {
      role: 'PRIMARY_1',
      driver: d1 || null,
      driverId: d1RawId,
      contract: activeDriver1Contract,
      salaryAnnual:
        activeDriver1Contract?.salary_annual ??
        (!temContratosDaEquipe && d1RawId ? state.contracts_ledger?.driver1?.salaryAnnual : null) ??
        null,
      morale: moraleBoard.find((m) => m?.driverId === d1RawId),
      injured: !!lesaoDe(d1RawId),
    },
    {
      role: 'PRIMARY_2',
      driver: d2 || null,
      driverId: d2RawId,
      contract: activeDriver2Contract,
      salaryAnnual:
        activeDriver2Contract?.salary_annual ??
        (!temContratosDaEquipe && d2RawId ? state.contracts_ledger?.driver2?.salaryAnnual : null) ??
        null,
      morale: moraleBoard.find((m) => m?.driverId === d2RawId),
      injured: !!lesaoDe(d2RawId),
    },
    {
      role: 'RESERVE',
      driver: dRes || null,
      driverId: dResRawId,
      contract: activeReserveDriverContract,
      salaryAnnual:
        activeReserveDriverContract?.salary_annual ??
        (!temContratosDaEquipe && dResRawId
          ? state.contracts_ledger?.reserveDriver?.salaryAnnual
          : null) ??
        null,
      morale: moraleBoard.find((m) => m?.driverId === dResRawId),
      injured: !!lesaoDe(dResRawId),
    },
  ]
  const teamTimelineContracts = allContracts.filter(
    (ct) =>
      ct.team_id === career.managed_team_id &&
      (ct.contract_status === 'ACTIVE' || ct.contract_status === 'FUTURE'),
  )
  const annualPayroll = temContratosDaEquipe
    ? managedTeamContracts.reduce((sum, ct) => sum + Number(ct.salary_annual || 0), 0)
    : seats.reduce((sum, seat) => sum + Number(seat.salaryAnnual || 0), 0)
  const currentRound =
    career.calendar_frozen?.year === temporadaAtual
      ? career.calendar_frozen.rounds?.find((round) => round.round === seasonProgress?.round)
      : undefined
  const fmtAnnual = (value: number | null) =>
    value === null
      ? 'Não informado'
      : `US$ ${(value / 1_000_000).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} M`
  const openMarketFor = (role: ContractRole) => {
    setTargetSlot(role)
    setActiveTab('mercado')
    setManageSeat(null)
  }

  return (
    <div
      className="apx2pc-page"
      style={
        { '--apx2pc-team-accent': managedTeam?.corPrimaria || '#ff1739' } as React.CSSProperties
      }
    >
      <div className="apx2pc-shell">
        <aside className="apx2pc-sidebar" aria-label="Equipe da carreira ativa">
          <div className="apx2pc-sidebar-card">
            <div className="apx2pc-teamline">
              {emblemaUrl ? (
                <img
                  src={emblemaUrl}
                  alt={`Emblema da equipe ${managedTeam?.nome || 'da carreira'}`}
                  width={52}
                  height={52}
                  className="apx2pc-emblem"
                />
              ) : (
                <div className="apx2pc-emblem-fallback" aria-hidden="true">
                  {(managedTeam?.nome || '?').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="apx2pc-team-name">{managedTeam?.nome || 'Equipe não definida'}</p>
                <p className="apx2pc-team-season">Temporada {temporadaAtual}</p>
              </div>
            </div>
            {seasonProgress && (
              <section className="apx2pc-side-section" aria-label="Calendário da temporada">
                <h2 className="apx2pc-side-heading">
                  {seasonProgress.completed ? 'TEMPORADA CONCLUÍDA' : 'ETAPA ATUAL'}
                </h2>
                <p className="text-xl font-bold mt-2">
                  {currentRound?.track_name || `Temporada ${temporadaAtual}`}
                </p>
                <p className="text-sm mt-2">
                  Etapa {Math.min(seasonProgress.round, seasonProgress.total)} de{' '}
                  {seasonProgress.total}
                </p>
                <progress
                  className="apx2pc-side-progress"
                  value={Math.min(seasonProgress.round, seasonProgress.total)}
                  max={seasonProgress.total}
                  aria-label="Progresso da temporada"
                />
              </section>
            )}
            <section className="apx2pc-side-section">
              <h2 className="apx2pc-side-heading">RESUMO DA ESCALAÇÃO</h2>
              <dl className="apx2pc-side-rows">
                <div className="apx2pc-side-row">
                  <dt>Titulares</dt>
                  <dd>
                    {seats.filter((seat) => seat.role !== 'RESERVE' && seat.driverId).length} / 2
                  </dd>
                </div>
                <div className="apx2pc-side-row">
                  <dt>Reserva</dt>
                  <dd>{dResRawId ? 'Contratado' : 'Não contratado'}</dd>
                </div>
              </dl>
              <p className="text-sm mt-4">Folha anual</p>
              <p className="apx2pc-payroll" title={`US$ ${annualPayroll.toLocaleString('pt-BR')}`}>
                {fmtAnnual(annualPayroll)}
              </p>
            </section>
            <Button variant="ghost" className="apx2pc-btn-ghost w-full justify-center" asChild>
              <Link to="/equipe">
                <ArrowLeft className="w-4 h-4 mr-2" aria-hidden="true" />
                Voltar à Central
              </Link>
            </Button>
          </div>
        </aside>

        <header className="apx2pc-header">
          <div className="apx2pc-head-row">
            <div className="apx2pc-title-block">
              <nav className="apx2pc-breadcrumb" aria-label="Trilha de navegação">
                <Link to="/equipe">Central da Equipe</Link>
                <span aria-hidden="true">›</span>
                <span className="apx2pc-bc-current" aria-current="page">
                  Pilotos e Contratos
                </span>
              </nav>
              <h1 className="apx2pc-title">PILOTOS E CONTRATOS</h1>
              <p className="apx2pc-subtitle">
                Escalação atual e planejamento da próxima temporada.
              </p>
            </div>
            <div className="apx2pc-head-actions">
              <Button className="apx2pc-btn-cyan" onClick={() => setActiveTab('mercado')}>
                MERCADO DE PILOTOS <ChevronRight className="w-4 h-4 ml-2" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </header>

        <div className="apx2pc-content space-y-6">
          {/* INJURY-SYSTEM-01: pilotos lesionados da sua equipe, com previsão de retorno */}
          {avisosLesao.length > 0 && (
            <div className="rounded-xl border border-rose-500/50 bg-rose-500/10 p-4 backdrop-blur space-y-2 animate-in fade-in">
              <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
                <ShieldAlert className="w-4 h-4" />
                <span>{avisosLesao.length} piloto(s) da sua equipe fora por lesão</span>
              </div>
              {avisosLesao.map((inj) => (
                <div
                  key={inj.driverId}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-rose-200/90"
                >
                  <span>
                    <strong className="text-white">{inj.driverName}</strong> · lesão{' '}
                    {inj.severity === 'GRAVE'
                      ? 'grave'
                      : inj.severity === 'MODERADA'
                        ? 'moderada'
                        : 'leve'}
                  </span>
                  <span className="text-rose-300">
                    retorna na etapa {inj.returnsAtRound} de {inj.returnsAtSeason}
                  </span>
                </div>
              ))}
              {avisosLesao.map((inj) => {
                const opts = opcoesSubstituto[inj.driverId] || []
                if (opts.length === 0) return null
                return (
                  <div
                    key={'opt-' + inj.driverId}
                    className="mt-2 rounded-lg border border-rose-500/30 bg-black/30 p-2.5 space-y-1.5"
                  >
                    <p className="text-[11px] text-rose-200/80 font-semibold">
                      Escolha o substituto de {inj.driverName}:
                    </p>
                    {opts.map((o) => (
                      <div
                        key={o.driverId}
                        className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono"
                      >
                        <span className={o.eligible ? 'text-white' : 'text-slate-500 line-through'}>
                          {o.driverName}
                          <span className="text-slate-400"> · {o.source.toLowerCase()}</span>
                          {o.penaltyS > 0 && (
                            <span className="text-amber-300">
                              {' '}
                              · +{o.penaltyS.toFixed(2)}s/volta
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-2">
                          <span
                            className={
                              o.feeUsd > 0
                                ? 'text-amber-300 font-bold'
                                : 'text-emerald-300 font-bold'
                            }
                          >
                            {o.feeUsd > 0 ? `US$ ${o.feeUsd.toLocaleString('pt-BR')}` : 'sem custo'}
                          </span>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!o.eligible || salvandoSubstituto !== null}
                            className="h-6 px-2 text-[10px]"
                            onClick={async () => {
                              setSalvandoSubstituto(o.driverId)
                              try {
                                await savePlayerSubstituteChoice({
                                  careerStateId: state.id,
                                  contractsLedger: state.contracts_ledger as unknown as Record<
                                    string,
                                    unknown
                                  >,
                                  replacedDriverId: inj.driverId,
                                  substituteDriverId: o.driverId,
                                })
                                toast.success(
                                  `${o.driverName} escalado no lugar de ${inj.driverName}`,
                                )
                                await loadData()
                              } catch (err) {
                                toast.error(
                                  err instanceof Error ? err.message : 'Falha ao salvar a escolha',
                                )
                              } finally {
                                setSalvandoSubstituto(null)
                              }
                            }}
                          >
                            Escolher
                          </Button>
                        </span>
                      </div>
                    ))}
                    {opts.every((o) => !o.eligible) && (
                      <p className="text-[10px] text-rose-300/80">
                        Nenhum substituto apto: o cockpit não corre nesta etapa.
                      </p>
                    )}
                    <p className="text-[10px] text-slate-400 leading-snug">
                      Sem escolha, o titular lesionado não corre. A escolha é feita no briefing do
                      fim de semana.
                    </p>
                  </div>
                )
              })}
              <p className="text-[11px] text-rose-200/70 leading-snug">
                O reserva contratado assume sem custo. Academia e mercado livre têm taxa de
                contratação de emergência e penalidade de ritmo.
              </p>
            </div>
          )}

          {/* LINEUP-REPAIR-01: Banner discreto de escalação inconsistente */}
          {lineupAnomaly && (
            <div className="rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 backdrop-blur flex flex-col md:flex-row items-start md:items-center justify-between gap-4 animate-in fade-in">
              <div className="flex items-start gap-3">
                <div className="p-2 rounded-lg bg-amber-500/20 text-amber-400 shrink-0 mt-0.5">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-amber-300">
                    Escalação inconsistente detectada
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Há múltiplos vínculos ou colisão no cockpit 1 da equipe. O reparo restaura o
                    titular original Gabriel Bortoleto no Carro 1, move Emma Felbermayr para pilota
                    reserva e libera Pietro Fittipaldi.
                  </p>
                </div>
              </div>
              <Button
                variant="default"
                size="sm"
                onClick={() => setRepairModalOpen(true)}
                className="bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs shrink-0 self-end md:self-center"
              >
                <ShieldAlert className="w-3.5 h-3.5 mr-1.5" />
                Corrigir escalação
              </Button>
            </div>
          )}

          {/* Tabs */}
          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
            <div className="apx2pc-tabsbar">
              <TabsList aria-label="Gestão de pilotos">
                <TabsTrigger value="cockpits">Visão geral</TabsTrigger>
                <TabsTrigger value="historico">Contratos</TabsTrigger>
                <TabsTrigger value="futuros">Contratos futuros</TabsTrigger>
                <TabsTrigger value="mercado">Mercado</TabsTrigger>
                <TabsTrigger value="mercado_ia">Movimentações</TabsTrigger>
                {/* REL-01: convivência entre os pilotos e rivalidades externas. */}
                <TabsTrigger value="relacionamentos">Relacionamentos</TabsTrigger>
              </TabsList>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Atualizar dados dos pilotos"
                  title="Atualizar dados"
                  onClick={loadData}
                >
                  <RefreshCw className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  className="apx2pc-btn-ghost"
                  onClick={() => setSwapOpen(true)}
                >
                  <Settings2 className="w-4 h-4 mr-2" aria-hidden="true" />
                  Commissioner
                </Button>
              </div>
            </div>

            {/* ABA 1: COCKPITS VIGENTES E PILOTO RESERVA */}
            <TabsContent value="cockpits" className="space-y-4 mt-4">
              <TeamDriversOverview
                seats={seats}
                currentYear={temporadaAtual}
                contracts={teamTimelineContracts}
                resolveDriver={resolveTeamDriver}
                onProfile={setProfileModalDriver}
                onManage={setManageSeat}
                onReplace={openMarketFor}
                onHistory={openDriverHistoryModal}
                onViewContracts={() => setActiveTab('historico')}
                onViewMorale={() => setMoraleOpen(true)}
                onCompare={() => setComparisonOpen(true)}
              />
            </TabsContent>

            {/* ABA 1 (extra): COMMISSIONER-01 — diálogo de inversão titular/reserva.
            Montado com os DADOS REAIS carregados: contratos vigentes do time
            (um por piloto), ledger de career_state e temporada corrente. */}
            {/* v0.0.790: boundary de render — exceção no diálogo NUNCA derruba a
            página (tela preta): mensagem dentro do diálogo, fechável/reaberta. */}
            <CommissionerSwapErrorBoundary onReset={() => setSwapOpen(false)}>
              <CommissionerSwapDialog
                open={swapOpen}
                onOpenChange={setSwapOpen}
                career={career}
                careerStateId={state.id}
                contracts={managedTeamContracts}
                contractsLedger={state.contracts_ledger}
                seasonYear={career.current_year || 2026}
                onSwapped={loadData}
              />
            </CommissionerSwapErrorBoundary>

            {/* ABA 2: MERCADO DE PILOTOS */}
            <TabsContent value="mercado" className="space-y-4 mt-4">
              {/* Barra de Filtros e Busca */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-4 rounded-xl border border-border/50 bg-card/40">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    placeholder="Buscar por piloto, país ou equipe atual..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9 bg-black/30 border-border/60"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-muted-foreground" />
                  <Button
                    variant={statusFilter === 'ALL' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('ALL')}
                  >
                    Todos
                  </Button>
                  <Button
                    variant={statusFilter === 'FREE_AGENT' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('FREE_AGENT')}
                  >
                    Livres
                  </Button>
                  <Button
                    variant={statusFilter === 'EXPIRING' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('EXPIRING')}
                  >
                    Expirando
                  </Button>
                  <Button
                    variant={statusFilter === 'CONTRACTED' ? 'default' : 'outline'}
                    size="sm"
                    onClick={() => setStatusFilter('CONTRACTED')}
                  >
                    Sob Contrato
                  </Button>
                </div>
              </div>

              {/* Grid de Pilotos
              MARKET-NO-CAP-01 (GRUPO D, 29/11/2026): o dono pediu "tenho que
              conseguir contratar QUALQUER piloto livre do mercado". A lista
              mostrava so `filteredMarket.slice(0, 36)` — com 220+ pilotos no pool
              (188 do catálogo + novatos + gen_*), os demais eram INALCANCAVEIS por
              navegacao: existiam na busca mas nao apareciam. Agora renderiza a
              lista inteira do filtro. A busca e local e o card e leve, entao nao
              ha custo de rede por item. */}
              {/* NEGOCIACAO-INLINE-01 (GRUPO D): a negociacao vive AQUI — mesmo box,
              acima da lista, sem modal e sem recarregar os dados. */}
              {negotiationOpen &&
                selectedDriver &&
                (() => {
                  // Guarda defensiva: ficha vazia/sintetica nao pode derrubar o render.
                  const drv = selectedDriver.driver as unknown as {
                    id?: string
                    nome?: unknown
                    overall?: unknown
                  } | null
                  const fichaOk =
                    !!drv &&
                    typeof drv.nome === 'string' &&
                    drv.nome.trim().length > 0 &&
                    typeof drv.overall === 'number' &&
                    Number.isFinite(drv.overall)
                  if (!fichaOk) {
                    return (
                      <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 space-y-2 mb-4">
                        <p className="text-sm font-bold text-amber-300">
                          Nao foi possivel abrir a negociacao deste piloto.
                        </p>
                        <p className="text-xs text-muted-foreground">
                          A ficha do piloto (id: {drv?.id || 'desconhecido'}) veio incompleta.
                        </p>
                        <Button size="sm" variant="outline" onClick={handleWithdrawNegotiation}>
                          Fechar negociacao
                        </Button>
                      </div>
                    )
                  }
                  return (
                    <div className="mb-4">
                      <NegotiationBox
                        driverName={String(selectedDriver.driver.nome)}
                        nationality={String(selectedDriver.driver.pais || '')}
                        overall={Number(selectedDriver.driver.overall)}
                        currentTeamName={selectedDriver.currentTeam?.name}
                        expectedSalary={Number(selectedDriver.expectedSalary) || 0}
                        careerCurrentYear={career.current_year || 2026}
                        targetSlot={targetSlot}
                        startSeason={startSeason}
                        durationYears={durationYears}
                        offeredSalary={offeredSalary}
                        offeredBonus={offeredBonus}
                        onTargetSlotChange={setTargetSlot}
                        onStartSeasonChange={setStartSeason}
                        onDurationYearsChange={setDurationYears}
                        onOfferedSalaryChange={setOfferedSalary}
                        onOfferedBonusChange={setOfferedBonus}
                        round={negotiationRound}
                        history={negotiationRoundsHistory as never}
                        result={negotiationResult as never}
                        busy={actionLoading}
                        onSubmit={handleSubmitProposal}
                        onAcceptCounter={handleAcceptCounterOffer}
                        onSign={handleSignAcceptedContract}
                        onClose={handleWithdrawNegotiation}
                      />
                    </div>
                  )
                })()}

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredMarket.map((item) => {
                  const statusBadgeColor =
                    item.marketStatus === 'FREE_AGENT'
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                      : item.marketStatus === 'EXPIRING'
                        ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                        : item.marketStatus === 'FUTURE_COMMITTED'
                          ? 'bg-blue-500/20 text-blue-400 border-blue-500/30'
                          : 'bg-muted/40 text-muted-foreground border-border/40'

                  const statusLabel =
                    item.marketStatus === 'FREE_AGENT'
                      ? 'Agente Livre'
                      : item.marketStatus === 'EXPIRING'
                        ? 'Contrato Expirando'
                        : item.marketStatus === 'FUTURE_COMMITTED'
                          ? 'Vínculo Futuro Assinado'
                          : 'Sob Contrato'

                  return (
                    <div
                      key={item.driver.id}
                      className="p-4 rounded-xl border border-border/60 bg-card/50 hover:bg-card/80 transition-all flex flex-col justify-between gap-4 group"
                    >
                      <div className="flex items-start gap-3">
                        {/* MARKET-PORTRAIT-FIX-01 (27/12/2026) — DEFEITO: todo card
                          do mercado mostrava a foto do MESMO piloto.
                          Causa medida: aqui se usava `d1`/`d1RawId`, que são o
                          piloto do CARRO 1 da equipe do jogador (George Russell)
                          — não o piloto do card. O catálogo sempre esteve certo:
                          pil_0001→DRV_0041 (Albon, Williams), pil_0002→DRV_0054
                          (Alonso, Aston Martin). Era só a tela apontando para a
                          variável errada. Agora usa o piloto DESTE item. */}
                        <img
                          src={assetsResolver.driver(item.driver.id, item.driver.imagem)}
                          alt={item.driver.nome || 'Piloto'}
                          /* PORTRAIT-ALIGN-TOP-01 (27/12/2026) — pedido do dono:
                             "vamos sempre alinhar as fotos dos pilotos superior na
                             vertical e centralizado na horizontal".
                             As fotos são de CORPO INTEIRO (1024×1536), e o card é
                             quadrado. Com `object-cover` puro o corte é no CENTRO e
                             a cabeça sai fora — era o Christopher Bell decapitado no
                             print. `object-top` ancora no topo (rosto inteiro) e o
                             `left-1/2` do enquadramento horizontal é o que o
                             `object-position: top center` faz: centraliza na
                             horizontal e cola no topo na vertical. */
                          className="w-20 h-20 rounded-xl object-cover object-top border border-border/50 bg-black/40 cursor-pointer hover:ring-2 hover:ring-primary hover:opacity-90 transition-all shadow-md"
                          onError={(e) => {
                            e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                          }}
                          title="Clique para ver a ficha completa com características"
                          onClick={() => setProfileModalDriver(item.driver)}
                        />
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-[11px] font-mono text-muted-foreground">
                              {item.driver.pais}
                            </span>
                            <Badge
                              variant="outline"
                              className={`text-[10px] py-0 px-1.5 ${statusBadgeColor}`}
                            >
                              {statusLabel}
                            </Badge>
                          </div>
                          <h4
                            className="font-bold text-sm truncate text-white group-hover:text-primary transition-colors cursor-pointer"
                            onClick={() => setProfileModalDriver(item.driver)}
                          >
                            {item.driver.nome}
                          </h4>
                          <p className="text-xs font-mono text-muted-foreground truncate">
                            {item.currentTeam ? item.currentTeam.name : 'Sem Equipe'}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 py-2 px-3 rounded-lg bg-black/30 border border-border/30 text-center font-mono">
                        <div>
                          <span className="text-[10px] text-muted-foreground block">Overall</span>
                          <span className="text-sm font-bold text-foreground">
                            {item.driver.overall}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block">
                            Expectativa
                          </span>
                          <span className="text-xs font-bold text-foreground">
                            ${(item.expectedSalary / 1_000_000).toFixed(1)}M
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground block">Vigência</span>
                          <span className="text-xs font-bold text-foreground">
                            {item.contractRemainingYears > 0
                              ? `${item.contractRemainingYears}a`
                              : '0'}
                          </span>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 text-xs"
                          onClick={() => openNegotiationModal(item, targetSlot)}
                        >
                          <FileSignature className="w-3.5 h-3.5 mr-1" /> Negociar
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-xs"
                          onClick={() => openDriverHistoryModal(item.driver.id)}
                        >
                          Histórico
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </TabsContent>

            {/* ABA 3: CONTRATOS FUTUROS */}
            <TabsContent value="futuros" className="space-y-4 mt-4">
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Equipe dos contratos futuros"
              >
                <Button
                  size="sm"
                  variant={futureScope === 'team' ? 'default' : 'outline'}
                  aria-pressed={futureScope === 'team'}
                  onClick={() => setFutureScope('team')}
                >
                  Minha equipe
                </Button>
                <Button
                  size="sm"
                  variant={futureScope === 'all' ? 'default' : 'outline'}
                  aria-pressed={futureScope === 'all'}
                  onClick={() => setFutureScope('all')}
                >
                  Todas as equipes
                </Button>
              </div>
              <div className="p-4 rounded-xl border border-blue-500/30 bg-blue-500/10 flex items-start gap-3">
                <Calendar className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                <div className="text-xs text-muted-foreground space-y-1">
                  <p className="font-semibold text-white">
                    Transições e Contratos Futuros (Regra FIA 2026.1):
                  </p>
                  <p>
                    Pilotos com contratos futuros continuam defendendo suas equipes atuais até o
                    encerramento do ano corrente. Na virada anual de temporada, o vínculo
                    transfere-se de forma atômica e o histórico esportivo permanece intacto.
                  </p>
                </div>
              </div>

              {futureContracts.length === 0 ? (
                <div className="p-12 text-center rounded-xl border border-border/40 bg-card/30">
                  <Calendar className="w-8 h-8 mx-auto text-muted-foreground mb-2" />
                  <p className="text-sm font-bold">Nenhum contrato futuro registrado no momento.</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Ao negociar com um piloto, defina a temporada de início para o próximo ano para
                    assinar um contrato futuro.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {futureContracts.map((fc) => {
                    const drv = findCanonicalDriver(fc.driver_id)
                    const team = teams.find((t) => t.id === fc.team_id)
                    return (
                      <div
                        key={fc.id}
                        className="p-5 rounded-xl border border-blue-500/40 bg-card/60 backdrop-blur space-y-3"
                      >
                        <div className="flex items-center justify-between">
                          <Badge variant="outline" className="text-blue-400 border-blue-400/40">
                            Início: Temporada {fc.start_season}
                          </Badge>
                          <span className="text-xs font-mono text-muted-foreground">
                            Duração: {fc.end_season - fc.start_season + 1} ano(s)
                          </span>
                        </div>

                        <div className="flex items-center gap-3">
                          <img
                            src={assetsResolver.driver(fc.driver_id)}
                            alt={drv?.nome || fc.driver_id}
                            className="w-12 h-12 rounded-lg object-cover object-top border border-border cursor-pointer hover:ring-2 hover:ring-primary transition-all"
                            title="Clique para ver ficha completa"
                            onClick={() => drv && setProfileModalDriver(drv)}
                          />
                          <div>
                            <h4
                              className="font-bold text-white cursor-pointer hover:text-primary transition-colors"
                              onClick={() => drv && setProfileModalDriver(drv)}
                            >
                              {drv?.nome || fc.driver_id}
                            </h4>
                            <p className="text-xs font-mono text-muted-foreground">
                              Nova Equipe:{' '}
                              <strong className="text-foreground">
                                {team?.nome || fc.team_id}
                              </strong>
                            </p>
                          </div>
                        </div>

                        <div className="pt-2 border-t border-border/30 flex items-center justify-between text-xs font-mono">
                          <span>Salário Acordado:</span>
                          <strong className="text-emerald-400">
                            ${(fc.salary_annual / 1_000_000).toFixed(1)}M/ano
                          </strong>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </TabsContent>

            {/* ABA 4: HISTÓRICO DE CONTRATOS DA EQUIPE */}
            <TabsContent value="historico" className="space-y-4 mt-4">
              <div className="rounded-xl border border-border/60 bg-card/50 overflow-hidden">
                <table className="w-full text-xs font-mono text-left">
                  <thead className="bg-black/40 text-muted-foreground border-b border-border/40">
                    <tr>
                      <th className="p-3">Piloto</th>
                      <th className="p-3">Papel</th>
                      <th className="p-3">Período</th>
                      <th className="p-3">Salário Anual</th>
                      <th className="p-3">Status</th>
                      <th className="p-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/30">
                    {managedTeamContracts.map((c) => {
                      const drv = findCanonicalDriver(c.driver_id)
                      return (
                        <tr key={c.id} className="hover:bg-card/70 transition-colors">
                          <td className="p-3 font-bold text-white flex items-center gap-2">
                            <img
                              src={assetsResolver.driver(c.driver_id)}
                              alt=""
                              className="w-6 h-6 rounded-full object-cover object-top cursor-pointer hover:ring-2 hover:ring-primary transition-all"
                              title="Clique para ver ficha completa"
                              onClick={() => drv && setProfileModalDriver(drv)}
                            />
                            <button
                              type="button"
                              className="hover:underline text-left"
                              onClick={() => drv && setProfileModalDriver(drv)}
                            >
                              {drv?.nome || c.driver_id}
                            </button>
                          </td>
                          <td className="p-3">{c.role}</td>
                          <td className="p-3">
                            {c.start_season} – {c.end_season}
                          </td>
                          <td className="p-3">${(c.salary_annual / 1_000_000).toFixed(1)}M</td>
                          <td className="p-3">
                            <Badge variant="outline" className="text-[10px]">
                              {c.contract_status}
                            </Badge>
                          </td>
                          <td className="p-3 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* CONTRACT-RENEW-01 (16/11/2026): o botão que o dono pediu.
                              Aparece para contrato ACTIVE em ÚLTIMO ANO — é o caso em
                              que a janela da segunda metade oferece a renovação. */}
                              {c.contract_status === 'ACTIVE' &&
                                Number(c.end_season) === (career.current_year || 2026) && (
                                  <>
                                    <Button
                                      size="sm"
                                      className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-500"
                                      disabled={renovandoId !== null}
                                      onClick={() => handleRenewContract(c)}
                                    >
                                      {renovandoId === c.id ? 'Renovando...' : 'Renovar'}
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="h-7 text-[11px]"
                                      disabled={renovandoId !== null}
                                      onClick={() => handleReleaseContract(c)}
                                    >
                                      Liberar
                                    </Button>
                                  </>
                                )}
                              {c.contract_status === 'ACTIVE' && (
                                <Button
                                  variant="destructive"
                                  size="sm"
                                  className="h-7 text-[11px]"
                                  onClick={() => handleTerminateContract(c.id)}
                                >
                                  Rescindir
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            {/* ABA 5: MOVIMENTAÇÕES DO MERCADO DE PILOTOS DA IA (AI-DRIVER-MARKET-01) */}
            <TabsContent value="mercado_ia" className="space-y-4 mt-4">
              <div className="p-4 rounded-xl border border-border/40 bg-card/40 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-primary" /> Histórico de Decisões e
                    Movimentações da IA
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Decisões autônomas tomadas pelas equipes da IA na virada de temporada
                    (renovações, dispensas e preenchimento de vagas).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Link to="/transfers">
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs font-mono border-primary/40 text-primary hover:bg-primary/10"
                    >
                      Ver Central de Transferências →
                    </Button>
                  </Link>
                  <Badge variant="outline" className="text-xs font-mono">
                    Temporada {career.current_year}
                  </Badge>
                </div>
              </div>

              {(() => {
                const history = (state?.contracts_ledger?.aiMarketHistory || []) as Array<{
                  id: string
                  seasonYear: number
                  teamId: string
                  driverId: string
                  newRole: string
                  salaryAnnual: number
                  durationYears: number
                  reason?: string
                  reasonCode?: string
                  timestamp?: string
                }>

                if (history.length === 0) {
                  return (
                    <div className="p-12 text-center rounded-xl border border-border/40 bg-card/30 space-y-2">
                      <TrendingUp className="w-8 h-8 mx-auto text-muted-foreground mb-1" />
                      <p className="text-sm font-bold">Nenhuma transação da IA registrada ainda.</p>
                      <p className="text-xs text-muted-foreground">
                        As movimentações do mercado das equipes da IA são processadas
                        automaticamente no encerramento de cada temporada.
                      </p>
                    </div>
                  )
                }

                return (
                  <div className="rounded-xl border border-border/60 bg-card/50 overflow-hidden">
                    <table className="w-full text-xs font-mono text-left">
                      <thead className="bg-black/40 text-muted-foreground border-b border-border/40">
                        <tr>
                          <th className="p-3">Temporada</th>
                          <th className="p-3">Equipe</th>
                          <th className="p-3">Piloto</th>
                          <th className="p-3">Movimentação / Motivo</th>
                          <th className="p-3">Papel</th>
                          <th className="p-3">Salário</th>
                          <th className="p-3">Duração</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/30">
                        {[...history].reverse().map((h) => {
                          const drv = findCanonicalDriver(h.driverId)
                          const team = teams.find((t) => t.id === h.teamId)
                          const rCode = h.reasonCode || h.reason || 'RENEW_STABLE'

                          let label = 'Renovou'
                          let badgeColor =
                            'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                          if (rCode === 'PROMOTE_RESERVE' || rCode === 'RESERVE_PROMOTION') {
                            label = 'Promoveu reserva'
                            badgeColor = 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                          } else if (rCode === 'PROMOTE_ACADEMY' || rCode === 'ACADEMY_PROMOTION') {
                            label = 'Promoveu Academy'
                            badgeColor = 'bg-purple-500/10 text-purple-400 border-purple-500/30'
                          } else if (rCode === 'ROOKIE_VALUE' || rCode === 'ROOKIE_SIGNING') {
                            label = 'Contratou rookie'
                            badgeColor = 'bg-blue-500/10 text-blue-400 border-blue-500/30'
                          } else if (
                            rCode === 'BETTER_CANDIDATE' ||
                            rCode === 'FREE_AGENT_SIGNING'
                          ) {
                            label = 'Contratou agente livre'
                            badgeColor = 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30'
                          } else if (
                            rCode === 'PERFORMANCE' ||
                            rCode === 'SALARY_TOO_HIGH' ||
                            rCode === 'FINANCIAL_PRESSURE'
                          ) {
                            label = 'Dispensou titular anterior'
                            badgeColor = 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                          }

                          return (
                            <tr
                              key={h.id || `${h.teamId}_${h.driverId}_${h.seasonYear}`}
                              className="hover:bg-card/70 transition-colors"
                            >
                              <td className="p-3 font-bold text-muted-foreground">
                                {h.seasonYear}
                              </td>
                              <td className="p-3 font-bold text-white">{team?.nome || h.teamId}</td>
                              <td className="p-3 font-bold flex items-center gap-2">
                                <img
                                  src={assetsResolver.driver(h.driverId)}
                                  alt=""
                                  className="w-6 h-6 rounded-full object-cover object-top"
                                />
                                <span>{drv?.nome || h.driverId}</span>
                              </td>
                              <td className="p-3">
                                <Badge variant="outline" className={`text-[10px] ${badgeColor}`}>
                                  {label} ({rCode})
                                </Badge>
                              </td>
                              <td className="p-3">
                                {h.newRole === 'PRIMARY_1' ? 'Carro 1' : 'Carro 2'}
                              </td>
                              <td className="p-3">
                                ${((h.salaryAnnual || 0) / 1_000_000).toFixed(1)}M/ano
                              </td>
                              <td className="p-3">{h.durationYears || 1} ano(s)</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )
              })()}
            </TabsContent>

            {/* ABA 6: RELACIONAMENTOS (REL-01) */}
            <TabsContent value="relacionamentos" className="space-y-4 mt-4">
              <RelationsPanel
                careerId={career.id}
                teamName={
                  career.teams_config_frozen?.find((tc) => tc.teamId === career.managed_team_id)
                    ?.teamName
                }
                request={async (path, method, body) =>
                  pb.send(path, { method, body: body as Record<string, unknown> | undefined })
                }
                drivers={(() => {
                  const cfg = career.teams_config_frozen?.find(
                    (tc) => tc.teamId === career.managed_team_id,
                  )
                  const ids = [cfg?.driver1Id, cfg?.driver2Id].filter(Boolean) as string[]
                  return ids.map((id, idx) => {
                    // DRIVERS-REFERENCE-FIX-01 (27/12/2026): era
                    // `drivers.find((d: any) => (d.id || d.driverId) === id)` e
                    // `drivers` não estava importado — o render inteiro quebrava.
                    // Aqui usamos o resolvedor canônico do jogo, que é o MESMO
                    // que Minha Equipe e a Central usam: ele trata também o
                    // mapeamento `driver_XXXX` <-> `pil_XXXX`, que a busca
                    // direta não cobria.
                    const doCatalogo = findCanonicalDriver(id)
                    const contrato = (allContracts || []).find(
                      (c: any) => c.driver_id === id && c.contract_status === 'ACTIVE',
                    )
                    return {
                      driverId: id,
                      driverName: doCatalogo?.nome || id,
                      driverShort: doCatalogo?.sigla || undefined,
                      role: contrato?.role || (idx === 0 ? 'PRIMARY_1' : 'PRIMARY_2'),
                    }
                  })
                })()}
              />
            </TabsContent>
          </Tabs>

          {/* NEGOCIACAO-INLINE-01 (GRUPO D, 29/11/2026): o Dialog abaixo ficou
          desligado (open={false}). A negociacao virou BLOCO DE PAGINA logo abaixo
          da lista — o modal crescia com a contraproposta, o topo saia do viewport
          e o dono via so o overlay escuro ("ficou preta"). O markup do dialog e
          mantido apenas para nao reescrever a pagina inteira; ele nao renderiza. */}
          <Dialog open={false} onOpenChange={setNegotiationOpen}>
            <DialogContent className="max-w-xl technical-panel">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Briefcase className="w-5 h-5 text-primary" /> Negociação com{' '}
                  {selectedDriver?.driver.nome}
                </DialogTitle>
                <DialogDescription>
                  Ajuste as condições financeiras e desportivas para submeter à aprovação do piloto.
                </DialogDescription>
              </DialogHeader>

              {selectedDriver && (
                <div className="space-y-4 pt-2">
                  {/* Card Resumo do Piloto */}
                  <div className="p-3 rounded-xl bg-black/40 border border-border/50 flex items-center gap-4">
                    <img
                      src={
                        selectedDriver.driver.imagem || getDriverPortrait(selectedDriver.driver.id)
                      }
                      alt={selectedDriver.driver.nome}
                      className="w-14 h-14 rounded-lg object-cover object-top border border-border"
                    />
                    <div className="space-y-0.5">
                      <h4 className="font-bold text-white">{selectedDriver.driver.nome}</h4>
                      <p className="text-xs font-mono text-muted-foreground">
                        Overall {selectedDriver.driver.overall} · Equipe Atual:{' '}
                        {selectedDriver.currentTeam?.name || 'Livre'}
                      </p>
                      <p className="text-[11px] font-mono text-emerald-400">
                        Expectativa Salarial de Mercado: $
                        {(selectedDriver.expectedSalary / 1_000_000).toFixed(1)}M/ano
                      </p>
                    </div>
                  </div>

                  {/* Formulário da Proposta */}
                  <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                    <div>
                      <label className="text-muted-foreground block mb-1">Vaga Proposta:</label>
                      <select
                        value={targetSlot}
                        onChange={(e) => setTargetSlot(e.target.value as ContractRole)}
                        className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
                      >
                        <option value="PRIMARY_1">Titular (Cockpit #1)</option>
                        <option value="PRIMARY_2">Titular (Cockpit #2)</option>
                        <option value="RESERVE">Piloto de Reserva</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-muted-foreground block mb-1">
                        Início da Vigência:
                      </label>
                      <select
                        value={startSeason}
                        onChange={(e) => setStartSeason(Number(e.target.value))}
                        className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
                      >
                        <option value={career.current_year}>
                          Temporada Atual ({career.current_year}) — Contrato Imediato
                        </option>
                        <option value={(career.current_year || 2026) + 1}>
                          Próxima Temporada ({(career.current_year || 2026) + 1}) — Contrato Futuro
                        </option>
                      </select>
                    </div>

                    <div>
                      <label className="text-muted-foreground block mb-1">
                        Duração do Vínculo:
                      </label>
                      <select
                        value={durationYears}
                        onChange={(e) => setDurationYears(Number(e.target.value))}
                        className="w-full bg-black/50 border border-border/70 rounded-lg p-2 text-white"
                      >
                        <option value={1}>1 Ano</option>
                        <option value={2}>2 Anos</option>
                        <option value={3}>3 Anos</option>
                      </select>
                    </div>

                    <div>
                      <label className="text-muted-foreground block mb-1">
                        Salário Anual Proposto ($):
                      </label>
                      <Input
                        type="number"
                        step="500000"
                        value={offeredSalary}
                        onChange={(e) => setOfferedSalary(Number(e.target.value))}
                        className="bg-black/50 border-border/70"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="text-muted-foreground block mb-1">
                        Bônus de Assinatura ($ - debitado do caixa):
                      </label>
                      <Input
                        type="number"
                        step="250000"
                        value={offeredBonus}
                        onChange={(e) => setOfferedBonus(Number(e.target.value))}
                        className="bg-black/50 border-border/70"
                      />
                    </div>
                  </div>

                  {/* Rodada de Negociação e Histórico */}
                  <div className="flex items-center justify-between text-xs font-mono text-muted-foreground px-1">
                    <span>
                      Rodada Atual:{' '}
                      <strong className="text-white">{Math.min(negotiationRound, 4)} / 4</strong>
                    </span>
                    <span>
                      {negotiationRoundsHistory.length === 0
                        ? 'Aguardando 1ª proposta'
                        : `${negotiationRoundsHistory.length} rodada(s) concluída(s)`}
                    </span>
                  </div>

                  {/* Feedback da Resposta do Piloto */}
                  {negotiationResult && (
                    <div
                      className={`p-3.5 rounded-xl border text-xs font-mono space-y-2 ${
                        negotiationResult.status === 'ACCEPTED'
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                          : negotiationResult.status === 'COUNTER_OFFER'
                            ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                            : 'bg-destructive/10 border-destructive/40 text-destructive'
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold">
                        <div className="flex items-center gap-2">
                          {negotiationResult.status === 'ACCEPTED' ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          ) : negotiationResult.status === 'COUNTER_OFFER' ? (
                            <MessageSquare className="w-4 h-4 text-amber-400" />
                          ) : (
                            <AlertTriangle className="w-4 h-4 text-destructive" />
                          )}
                          <span>
                            {negotiationResult.status === 'ACCEPTED'
                              ? 'Proposta Aceita pelo Piloto'
                              : negotiationResult.status === 'COUNTER_OFFER'
                                ? 'Contraproposta Oficial do Piloto'
                                : 'Negociação Encerrada'}
                          </span>
                        </div>
                        <Badge variant="outline" className="text-[10px] font-mono border-current">
                          {negotiationResult.status}
                        </Badge>
                      </div>

                      <p className="leading-relaxed whitespace-pre-wrap">
                        {negotiationResult.responseMessage}
                      </p>

                      {negotiationResult.status === 'COUNTER_OFFER' && (
                        <div className="mt-2 pt-2 border-t border-amber-500/30 grid grid-cols-2 gap-2 text-[11px] font-bold">
                          {negotiationResult.counterSalary && (
                            <div>
                              <span className="text-muted-foreground block text-[10px]">
                                Salário Solicitado:
                              </span>
                              <span className="text-amber-200">
                                ${(negotiationResult.counterSalary / 1_000_000).toFixed(2)}M/ano
                              </span>
                            </div>
                          )}
                          {negotiationResult.counterBonus !== undefined &&
                            negotiationResult.counterBonus > 0 && (
                              <div>
                                <span className="text-muted-foreground block text-[10px]">
                                  Bônus Solicitado:
                                </span>
                                <span className="text-amber-200">
                                  ${(negotiationResult.counterBonus / 1_000_000).toFixed(2)}M
                                </span>
                              </div>
                            )}
                          {negotiationResult.counterDurationYears && (
                            <div>
                              <span className="text-muted-foreground block text-[10px]">
                                Duração Sugerida:
                              </span>
                              <span className="text-amber-200">
                                {negotiationResult.counterDurationYears} ano(s)
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Botões de Ação */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/40">
                    <Button variant="ghost" size="sm" onClick={handleWithdrawNegotiation}>
                      Desistir da Negociação
                    </Button>

                    <div className="flex items-center gap-2">
                      {negotiationResult?.status === 'COUNTER_OFFER' && (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={actionLoading}
                            onClick={handleAcceptCounterOffer}
                            className="font-mono text-xs"
                          >
                            Acolher Condições
                          </Button>
                          <Button
                            size="sm"
                            disabled={actionLoading || negotiationRound > 4}
                            onClick={handleSubmitProposal}
                            className="bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs"
                          >
                            {actionLoading
                              ? 'Enviando...'
                              : `Nova Oferta (R${Math.min(negotiationRound, 4)})`}
                          </Button>
                          <Button
                            size="sm"
                            disabled={actionLoading}
                            onClick={handleSignAcceptedContract}
                            className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                            Fechar com Contraproposta
                          </Button>
                        </>
                      )}

                      {negotiationResult?.status === 'ACCEPTED' && (
                        <Button
                          size="sm"
                          disabled={actionLoading}
                          onClick={handleSignAcceptedContract}
                          className="bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1" />
                          {actionLoading ? 'Processando...' : 'Formalizar e Assinar Contrato'}
                        </Button>
                      )}

                      {(!negotiationResult || negotiationResult.status === 'REJECTED') && (
                        <Button
                          size="sm"
                          disabled={actionLoading || negotiationResult?.status === 'REJECTED'}
                          onClick={handleSubmitProposal}
                        >
                          {actionLoading ? 'Avaliando Proposta...' : 'Enviar Proposta ao Piloto'}
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>

          {/* MODAL DE HISTÓRICO DO PILOTO */}
          <Dialog open={historyOpen} onOpenChange={setHistoryOpen}>
            <DialogContent className="max-w-lg technical-panel">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-primary" /> Histórico Contratual
                </DialogTitle>
                <DialogDescription>
                  Registro auditável e imutável de todos os contratos e vínculos do piloto na
                  carreira.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 pt-2 max-h-[60vh] overflow-y-auto">
                {driverHistory.length === 0 ? (
                  <p className="text-xs font-mono text-muted-foreground text-center py-6">
                    Nenhum histórico registrado até o momento.
                  </p>
                ) : (
                  driverHistory.map((h) => {
                    const team = teams.find((t) => t.id === h.team_id)
                    return (
                      <div
                        key={h.id}
                        className="p-3 rounded-lg border border-border/40 bg-black/40 text-xs font-mono space-y-1"
                      >
                        <div className="flex items-center justify-between font-bold">
                          <span className="text-white">{team?.nome || h.team_id}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {h.contract_status}
                          </Badge>
                        </div>
                        <div className="text-muted-foreground flex justify-between">
                          <span>
                            Período: {h.start_season} – {h.end_season}
                          </span>
                          <span>Salário: ${(h.salary_annual / 1_000_000).toFixed(1)}M/ano</span>
                        </div>
                        {h.termination_reason && (
                          <p className="text-amber-400 text-[11px] pt-1 border-t border-border/20">
                            Motivo do término: {h.termination_reason}
                          </p>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </DialogContent>
          </Dialog>

          {/* LINEUP-REPAIR-01: MODAL DE CONFIRMAÇÃO DE REPARO DE ESCALAÇÃO */}
          <Dialog open={repairModalOpen} onOpenChange={setRepairModalOpen}>
            <DialogContent className="max-w-md technical-panel">
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-amber-400">
                  <ShieldAlert className="w-5 h-5" /> Confirmar Reparo de Escalação
                </DialogTitle>
                <DialogDescription>
                  Ajuste auditável e idempotente da formação da Audi (team_0006).
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 py-2 text-xs font-mono">
                <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-2">
                  <p className="text-foreground font-semibold">Efeitos que serão aplicados:</p>
                  <ul className="list-disc pl-4 space-y-1 text-muted-foreground">
                    <li>
                      <strong className="text-foreground">Carro 1:</strong> Gabriel Bortoleto
                      confirmado como titular único (vínculo ACTIVE mantido).
                    </li>
                    <li>
                      <strong className="text-foreground">Carro 2:</strong> Nico Hülkenberg
                      permanece inalterado.
                    </li>
                    <li>
                      <strong className="text-foreground">Piloto Reserva:</strong> Emma Felbermayr
                      reatribuída para RESERVA com termos regulamentares (sem cobrança adicional de
                      bônus).
                    </li>
                    <li>
                      <strong className="text-foreground">Pietro Fittipaldi:</strong> Vínculo de
                      reserva encerrado e piloto liberado como Agente Livre.
                    </li>
                    <li>
                      <strong className="text-foreground">Auditoria:</strong> Contratos duplicados
                      recebem motivo <span className="text-amber-400">CORRECAO_ESCALACAO</span>;
                      nenhum registro é apagado da base.
                    </li>
                  </ul>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Esta operação é segura, idempotente e não afeta o teto de gastos nem finanças de
                  outras equipes.
                </p>
              </div>

              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={repairing}
                  onClick={() => setRepairModalOpen(false)}
                >
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  disabled={repairing}
                  onClick={handleExecuteLineupRepair}
                  className="bg-amber-600 hover:bg-amber-500 text-white font-mono text-xs"
                >
                  {repairing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                      Corrigindo...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                      Executar Reparo
                    </>
                  )}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={moraleOpen} onOpenChange={setMoraleOpen}>
            <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>Moral dos pilotos</DialogTitle>
                <DialogDescription>
                  Entenda os fatores que influenciam cada piloto da equipe.
                </DialogDescription>
              </DialogHeader>
              {/* MORALE-UI-01: painel da moral dos pilotos da equipe.
          O dono perguntou "onde vejo a moral de cada piloto?" — antes, em lugar
          nenhum: o serviço existia desde 15/11 sem nenhuma tela usando. */}
              {moraleBoard.length > 0 && (
                <div className="rounded-xl border border-border/70 bg-card/60 p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <h2 className="text-sm font-bold tracking-wide">Moral dos Pilotos</h2>
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {moraleBoard.length} na equipe
                    </Badge>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {moraleBoard.map((m) => {
                      // Defensivo: item undefined/incompleto no board não pode derrubar a
                      // página (mesma família do crash 'reading morale' já corrigido no
                      // serviço — aqui o item é pulado em vez de quebrar o render).
                      if (!m || typeof m.morale !== 'number') return null
                      const cor =
                        m.morale >= 70
                          ? 'text-emerald-400 border-emerald-500/40'
                          : m.morale >= 50
                            ? 'text-amber-400 border-amber-500/40'
                            : m.morale >= 30
                              ? 'text-orange-400 border-orange-500/40'
                              : 'text-rose-400 border-rose-500/40'
                      return (
                        <div key={m.driverId} className={`rounded-lg border p-3 ${cor}`}>
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-foreground truncate">
                                {findCanonicalDriver(m.driverId)?.nome || m.driverName}
                              </div>
                              <div className="text-[11px] text-muted-foreground">{m.headline}</div>
                              {/* CONTRACT-EXPIRY-UI-01: mostra o último ano do contrato.
                          Sem isso o dono não sabia distinguir "quer sair" de
                          "contrato acabando". */}
                              {(() => {
                                const ct = managedTeamContracts.find(
                                  (x) => x.driver_id === m.driverId,
                                )
                                if (!ct) return null
                                const anoAtual = career.current_year || 2026
                                const ultimoAno = Number(ct.end_season) === anoAtual
                                return (
                                  <div
                                    className={`text-[10px] font-mono mt-0.5 ${
                                      ultimoAno
                                        ? 'text-amber-400 font-bold'
                                        : 'text-muted-foreground'
                                    }`}
                                  >
                                    Contrato até {ct.end_season}
                                    {ultimoAno ? ' · ÚLTIMO ANO' : ''}
                                  </div>
                                )
                              })()}
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-2xl font-black">{m.morale}</div>
                              <div className="text-[10px] text-muted-foreground">de 100</div>
                            </div>
                          </div>
                          {/* Decomposição: o dono precisa saber POR QUE, não só quanto. */}
                          <div className="mt-2 space-y-0.5">
                            {(m.factors || [])
                              .filter((f) => f.delta !== 0)
                              .map((f) => (
                                <div
                                  key={f.key + f.label}
                                  className="flex items-start justify-between gap-2 text-[10px]"
                                >
                                  <span className="text-muted-foreground truncate" title={f.detail}>
                                    {f.label}
                                  </span>
                                  <span
                                    className={`font-mono font-bold shrink-0 ${
                                      f.delta > 0 ? 'text-emerald-400' : 'text-rose-400'
                                    }`}
                                  >
                                    {f.delta > 0 ? '+' : ''}
                                    {f.delta}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {moraleBoard.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  Moral ainda não disponível para esta escalação.
                </p>
              )}
            </DialogContent>
          </Dialog>

          <Dialog
            open={!!manageSeat}
            onOpenChange={(open) => {
              if (!open) setManageSeat(null)
            }}
          >
            <DialogContent className="max-w-lg">
              <DialogHeader>
                <DialogTitle>
                  Contrato · {manageSeat?.driver?.nome || 'Piloto da equipe'}
                </DialogTitle>
                <DialogDescription>
                  Consulte o vínculo e escolha uma ação para este piloto.
                </DialogDescription>
              </DialogHeader>
              {manageSeat && (
                <>
                  <dl className="grid grid-cols-2 gap-4 py-4 text-sm">
                    <div>
                      <dt className="text-muted-foreground">Salário anual</dt>
                      <dd className="text-xl font-bold text-yellow-400">
                        {fmtAnnual(manageSeat.salaryAnnual)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Vigência</dt>
                      <dd className="font-bold">
                        {manageSeat.contract
                          ? `${manageSeat.contract.start_season} – ${manageSeat.contract.end_season}`
                          : 'Período não informado'}
                      </dd>
                    </div>
                  </dl>
                  {manageSeat.contract &&
                  Number(manageSeat.contract.end_season) === temporadaAtual ? (
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        disabled={renovandoId !== null}
                        onClick={() => {
                          const contract = manageSeat.contract!
                          setManageSeat(null)
                          void handleRenewContract(contract)
                        }}
                      >
                        Renovar contrato
                      </Button>
                      <Button
                        variant="outline"
                        disabled={renovandoId !== null}
                        onClick={() => {
                          const contract = manageSeat.contract!
                          setManageSeat(null)
                          void handleReleaseContract(contract)
                        }}
                      >
                        Liberar piloto
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      A renovação fica disponível no último ano do contrato.
                    </p>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" onClick={() => openMarketFor(manageSeat.role)}>
                      Buscar substituto
                    </Button>
                    <Button
                      variant="outline"
                      disabled={!manageSeat.driverId}
                      onClick={() => {
                        const id = manageSeat.driverId!
                        setManageSeat(null)
                        void openDriverHistoryModal(id)
                      }}
                    >
                      Histórico
                    </Button>
                  </div>
                  {manageSeat.role === 'RESERVE' ? (
                    <Button
                      variant="destructive"
                      disabled={actionLoading}
                      onClick={() => {
                        setManageSeat(null)
                        void handleReleaseReserve()
                      }}
                    >
                      Desvincular reserva
                    </Button>
                  ) : (
                    manageSeat.contract && (
                      <Button
                        variant="destructive"
                        disabled={actionLoading}
                        onClick={() => {
                          const id = manageSeat.contract!.id
                          setManageSeat(null)
                          void handleTerminateContract(id)
                        }}
                      >
                        Rescindir contrato
                      </Button>
                    )
                  )}
                </>
              )}
            </DialogContent>
          </Dialog>

          <Dialog open={comparisonOpen} onOpenChange={setComparisonOpen}>
            <DialogContent className="max-w-3xl">
              <DialogHeader>
                <DialogTitle>Comparar pilotos</DialogTitle>
                <DialogDescription>
                  Indicadores dos pilotos da sua escalação atual.
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="p-3">Indicador</th>
                      {seats
                        .filter((seat) => seat.driverId)
                        .map((seat) => (
                          <th className="p-3" key={seat.role}>
                            {seat.driver?.nome || 'Ficha indisponível'}
                          </th>
                        ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      ['OVR', (seat: TeamDriverSeat) => seat.driver?.overall ?? '—'],
                      ['Ritmo', (seat: TeamDriverSeat) => seat.driver?.ritmo ?? '—'],
                      ['Consistência', (seat: TeamDriverSeat) => seat.driver?.consistencia ?? '—'],
                      [
                        'Ultrapassagem',
                        (seat: TeamDriverSeat) => seat.driver?.ultrapassagem ?? '—',
                      ],
                      [
                        'Moral',
                        (seat: TeamDriverSeat) => (seat.morale ? `${seat.morale.morale}/100` : '—'),
                      ],
                      ['Condição', (seat: TeamDriverSeat) => (seat.injured ? 'Lesionado' : 'Apto')],
                      ['Salário anual', (seat: TeamDriverSeat) => fmtAnnual(seat.salaryAnnual)],
                    ].map(([label, value]) => (
                      <tr key={String(label)} className="border-b border-border/40">
                        <th className="p-3 font-medium">{String(label)}</th>
                        {seats
                          .filter((seat) => seat.driverId)
                          .map((seat) => (
                            <td key={seat.role} className="p-3">
                              {(value as (seat: TeamDriverSeat) => React.ReactNode)(seat)}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </DialogContent>
          </Dialog>

          {/* DIALOG DA FICHA COMPLETA COM CARACTERÍSTICAS (PEDIDO DO USUÁRIO) */}
          <DriverProfileDialog
            driver={profileModalDriver}
            career={career}
            contracts={allContracts}
            careerState={state}
            open={!!profileModalDriver}
            onOpenChange={(isOpen) => {
              if (!isOpen) setProfileModalDriver(null)
            }}
          />

          {/* CONTRACT-CONFIRM-UI-01 (27/12/2026) — A CONFIRMAÇÃO DA RENOVAÇÃO.
           * Antes era `window.confirm()`: janela do sistema, sem estilo e SEM O
           * PERÍODO. Aqui o mesmo diálogo do design system mostra quem, por
           * quanto e por quanto TEMPO — que é a pergunta do dono. */}
          <ConfirmationDialog
            open={confirmacao !== null}
            onOpenChange={(aberto) => {
              if (!aberto) setConfirmacao(null)
            }}
            tone={confirmacao?.tipo === 'LIBERAR' ? 'danger' : 'primary'}
            title={
              confirmacao?.tipo === 'LIBERAR'
                ? `Liberar ${confirmacao?.nome}?`
                : `Renovar com ${confirmacao?.nome}?`
            }
            confirmLabel={
              confirmacao?.tipo === 'LIBERAR'
                ? 'Liberar piloto'
                : `Renovar até ${confirmacao?.fimVigencia}`
            }
            cancelLabel={confirmacao?.tipo === 'LIBERAR' ? 'Manter piloto' : 'Cancelar'}
            loading={renovandoId !== null}
            onConfirm={() => {
              if (!confirmacao) return
              const alvo = confirmacao.contrato
              setConfirmacao(null)
              if (confirmacao.tipo === 'RENOVAR') void executarRenovacao(alvo)
              else void executarLiberacao(alvo)
            }}
            description={
              confirmacao ? (
                <div className="space-y-3">
                  {confirmacao.tipo === 'RENOVAR' ? (
                    <>
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-text-secondary">
                            Salário atual
                          </dt>
                          <dd className="font-semibold">{fmtAnnual(confirmacao.salarioAtual)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-text-secondary">
                            Salário novo
                          </dt>
                          <dd className="font-semibold text-yellow-400">
                            {fmtAnnual(confirmacao.salarioNovo)}
                            {confirmacao.percentual > 0 ? (
                              <span className="ml-1 text-xs font-normal text-text-secondary">
                                (+{confirmacao.percentual}%)
                              </span>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-text-secondary">
                            Período de renovação
                          </dt>
                          <dd className="font-semibold">
                            {confirmacao.inicioVigencia === confirmacao.fimVigencia
                              ? `Temporada ${confirmacao.fimVigencia}`
                              : `${confirmacao.inicioVigencia} – ${confirmacao.fimVigencia}`}
                            <span className="ml-1 text-xs font-normal text-text-secondary">
                              (
                              {confirmacao.fimVigencia - confirmacao.inicioVigencia + 1 === 1
                                ? '1 temporada'
                                : `${confirmacao.fimVigencia - confirmacao.inicioVigencia + 1} temporadas`}
                              )
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-xs uppercase tracking-wide text-text-secondary">
                            Contrato atual até
                          </dt>
                          <dd className="font-semibold">
                            {Number(confirmacao.contrato.end_season) || '—'}
                          </dd>
                        </div>
                      </dl>
                      <p className="text-sm text-text-secondary">
                        O salário novo passa a valer em {confirmacao.inicioVigencia}. Nada é
                        debitado agora.
                      </p>
                    </>
                  ) : (
                    <p className="text-sm text-text-secondary">
                      Ele sai ao fim da temporada {confirmacao.fimVigencia} e a equipe fica com a
                      vaga aberta. O histórico é preservado.
                    </p>
                  )}
                </div>
              ) : null
            }
          />
        </div>
      </div>
    </div>
  )
}
