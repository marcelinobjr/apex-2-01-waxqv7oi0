import React, { useEffect, useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Users,
  FileSignature,
  ShieldAlert,
  Award,
  ArrowLeft,
  RefreshCw,
  CheckCircle2,
  Calendar,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  Search,
  Filter,
  Sparkles,
  ArrowRightLeft,
  XCircle,
  Clock,
  Briefcase,
  MessageSquare,
} from 'lucide-react'
import { careerService, CareerRecord, CareerStateRecord } from '@/services/career'
import pb from '@/lib/pocketbase/client'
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
import { drivers, teams, Driver, findCanonicalDriver } from '@/data/game'
import {
  resolveGeneratedDriver,
  readGeneratedDriverCandidates,
} from '@/services/generatedDriverView'
import { neutralDriverAttributes } from '@/services/driverViewSafety'
import { assets, getDriverPortrait, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { assetsResolver } from '@/services/assetsResolver'
import { DriverProfileDialog } from '@/components/career/GridLineupControls'
import { NegotiationBox } from '@/components/career/NegotiationBox'
import { CommissionerSwapDialog } from '@/components/career/CommissionerSwapDialog'
import { CommissionerSwapErrorBoundary } from '@/components/career/CommissionerSwapErrorBoundary'
import {
  listEligibleReserves,
  resolveCommissionerRole,
  type CommissionerRole,
} from '@/services/commissionerSwapService'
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
  const [activeTab, setActiveTab] = useState<'cockpits' | 'mercado' | 'historico' | 'futuros'>(
    'cockpits',
  )

  // Dados do Mercado
  const [marketItems, setMarketItems] = useState<DriverMarketViewItem[]>([])
  const [allContracts, setAllContracts] = useState<DriverContractRecord[]>([])
  // MORALE-UI-01: moral calculada dos pilotos da equipe do jogador.
  const [moraleBoard, setMoraleBoard] = useState<
    ReturnType<typeof driverMoraleService.computeMoraleBoard>
  >([])
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'FREE_AGENT' | 'EXPIRING' | 'CONTRACTED'
  >('ALL')

  // Negociação / Ficha do Piloto
  const [selectedDriver, setSelectedDriver] = useState<DriverMarketViewItem | null>(null)
  const [negotiationOpen, setNegotiationOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [driverHistory, setDriverHistory] = useState<DriverContractRecord[]>([])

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

  // COMMISSIONER-01 (FASE 1): inversão titular/reserva.
  const [swapOpen, setSwapOpen] = useState(false)
  const [commissionerRole, setCommissionerRole] = useState<CommissionerRole>('PLAYER')

  const loadData = async () => {
    try {
      setLoading(true)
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
            const seasonRec = await pb
              .collection('seasons')
              .getFirstListItem<{ drivers_standings?: unknown[] }>(
                `career_id = "${c.id}" && year = ${seasonYear}`,
              )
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
    return allContracts.filter((c) => c.contract_status === 'FUTURE')
  }, [allContracts])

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

  const temContratosDaEquipe = managedTeamContracts.length > 0

  const d1RawId =
    activeDriver1Contract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver1?.driverId) ||
    managedTeamConfig?.driver1Id

  const d2RawId =
    activeDriver2Contract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver2?.driverId) ||
    managedTeamConfig?.driver2Id

  const dResRawId =
    activeReserveDriverContract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.reserveDriver?.driverId)

  const d1 = findCanonicalDriver(d1RawId)
  const d2 = findCanonicalDriver(d2RawId)
  const dRes = dResRawId ? findCanonicalDriver(dResRawId) : null

  // INJURY-SYSTEM-01: avisos de lesão dos pilotos da equipe do jogador.
  const avisosLesao = [
    d1RawId ? lesaoDe(d1RawId) : null,
    d2RawId ? lesaoDe(d2RawId) : null,
    dResRawId ? lesaoDe(dResRawId) : null,
  ].filter(Boolean) as ReturnType<typeof listActiveInjuries>

  const c1 = {
    salaryAnnual:
      state.contracts_ledger?.driver1?.salaryAnnual ??
      activeDriver1Contract?.salary_annual ??
      (d1 ? Math.round(d1.overall * 160_000) : 12_000_000),
    durationYears:
      state.contracts_ledger?.driver1?.durationYears ??
      (activeDriver1Contract
        ? activeDriver1Contract.end_season - activeDriver1Contract.start_season + 1
        : 2),
  }

  const c2 = {
    salaryAnnual:
      state.contracts_ledger?.driver2?.salaryAnnual ??
      activeDriver2Contract?.salary_annual ??
      (d2 ? Math.round(d2.overall * 140_000) : 8_000_000),
    durationYears:
      state.contracts_ledger?.driver2?.durationYears ??
      (activeDriver2Contract
        ? activeDriver2Contract.end_season - activeDriver2Contract.start_season + 1
        : 1),
  }

  const cRes = dRes
    ? {
        salaryAnnual:
          state.contracts_ledger?.reserveDriver?.salaryAnnual ??
          activeReserveDriverContract?.salary_annual ??
          Math.round(dRes.overall * 64_000),
        durationYears:
          state.contracts_ledger?.reserveDriver?.durationYears ??
          (activeReserveDriverContract
            ? activeReserveDriverContract.end_season - activeReserveDriverContract.start_season + 1
            : 1),
      }
    : null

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
  const handleRenewContract = async (contrato: {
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
    const nome =
      driverMoraleService.intentLabel(moralDoPiloto?.intent ?? 'NEGOCIAR') &&
      (findCanonicalDriver(contrato.driver_id)?.nome || contrato.driver_id)
    if (
      !confirm(
        `Renovar com ${nome}?\n\n${cotacao.summary}\n\nO salário novo passa a valer em ${cotacao.effectiveSeason}. Nada é debitado agora.`,
      )
    ) {
      return
    }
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
  const handleReleaseContract = async (contrato: { id: string; driver_id: string }) => {
    if (!career) return
    if (
      !confirm(
        'Não renovar? O piloto sai ao fim da temporada e a equipe fica com a vaga aberta. O histórico é preservado.',
      )
    ) {
      return
    }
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

  // PILOTOS-03.01 — Cabeçalho + barra lateral da prancha "Proposta visual 03.01".
  // Dados já resolvidos acima: managedTeam (nome/emblema), career.current_year
  // (temporada) e d1/d2 (presença de escalação). Nenhum novo fetch.
  const managedTeam = teams.find((t) => t.id === career.managed_team_id) || null
  const emblemaUrl = assetsResolver.teamEmblem(career.managed_team_id)
  const temporadaAtual = career.current_year || 2026
  const cargaSemana = managedTeamContracts
    .filter((ct) => ct.contract_status === 'ACTIVE')
    .reduce((acc, ct) => acc + (Number(ct.salary_annual) || 0), 0)

  return (
    <div className="apx2pc-page">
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
            <dl className="apx2pc-side-rows">
              <div className="apx2pc-side-row">
                <dt>Folha salarial</dt>
                <dd>
                  <span className="apx2pc-payroll">US$ {cargaSemana.toLocaleString('pt-BR')}</span>
                </dd>
              </div>
              <div className="apx2pc-side-row">
                <dt>Pilotos sob contrato</dt>
                <dd>{managedTeamContracts.length}</dd>
              </div>
              <div className="apx2pc-side-row">
                <dt>Temporada em curso</dt>
                <dd>{temporadaAtual}</dd>
              </div>
            </dl>
            <p className="apx2pc-side-note">
              Valores de folha e vínculos refletem os contratos ACTIVE da temporada corrente.
            </p>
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
              <p className="apx2pc-subtitle">Escalação atual e planejamento da próxima temporada</p>
            </div>
          </div>
        </header>

        <div className="apx2pc-content space-y-6">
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
                            const ct = managedTeamContracts.find((x) => x.driver_id === m.driverId)
                            if (!ct) return null
                            const anoAtual = career.current_year || 2026
                            const ultimoAno = Number(ct.end_season) === anoAtual
                            return (
                              <div
                                className={`text-[10px] font-mono mt-0.5 ${
                                  ultimoAno ? 'text-amber-400 font-bold' : 'text-muted-foreground'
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

          {/* Header */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <Link
                to="/equipe"
                className="inline-flex items-center gap-1.5 text-xs font-mono text-muted-foreground hover:text-foreground mb-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar à Central da Equipe
              </Link>
              <div className="flex items-center gap-3">
                <h1 className="text-3xl font-extrabold tracking-tight">
                  Pilotos & Mercado de Transferências
                </h1>
                <Badge
                  variant="outline"
                  className="font-mono text-xs border-primary/40 text-primary"
                >
                  Módulo 4.2 · QA-05C4
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Gestão de cockpits, contratos vigentes e futuros, negociações persistentes e
                histórico esportivo.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={loadData}>
                <RefreshCw className="w-4 h-4 mr-1.5" /> Atualizar Mercado
              </Button>
              {/* COMMISSIONER-01 (FASE 1): Inverter titular/reserva — Cockpits Vigentes.
              A execução é EXCLUSIVAMENTE pela rota autenticada do servidor
              (POST /backend/v1/commissioner/swap); a UI só prepara a prévia e
              confirma. Sucesso só é anunciado APÓS a persistência efetiva. */}
              <Button
                variant="default"
                size="sm"
                className="font-mono text-xs"
                onClick={() => setSwapOpen(true)}
              >
                <ArrowRightLeft className="w-4 h-4 mr-1.5" /> Inverter titular/reserva
              </Button>
            </div>
          </div>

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
            <TabsList className="bg-card/70 border border-border/50">
              <TabsTrigger value="cockpits" className="gap-2">
                <Users className="w-4 h-4" /> Cockpits Vigentes
              </TabsTrigger>
              <TabsTrigger value="mercado" className="gap-2">
                <Briefcase className="w-4 h-4" /> Mercado de Pilotos ({marketItems.length})
              </TabsTrigger>
              <TabsTrigger value="futuros" className="gap-2">
                <Calendar className="w-4 h-4" /> Contratos Futuros ({futureContracts.length})
              </TabsTrigger>
              <TabsTrigger value="historico" className="gap-2">
                <Clock className="w-4 h-4" /> Registro de Contratos
              </TabsTrigger>
              <TabsTrigger value="mercado_ia" className="gap-2">
                <TrendingUp className="w-4 h-4" /> Movimentações da IA
              </TabsTrigger>
            </TabsList>

            {/* ABA 1: COCKPITS VIGENTES E PILOTO RESERVA */}
            <TabsContent value="cockpits" className="space-y-6 mt-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Cockpit 1 */}
                <div className="rounded-2xl border border-border/50 bg-card/60 p-6 backdrop-blur space-y-6 relative overflow-hidden">
                  <div className="flex items-center justify-between pb-4 border-b border-border/40">
                    <span className="text-xs font-mono uppercase px-2.5 py-1 rounded bg-primary/20 text-primary font-bold">
                      Cockpit Titular #1 · Carro 1
                    </span>
                    <span className="text-xs font-mono text-muted-foreground">
                      Temporada Atual: {career.current_year}
                    </span>
                  </div>

                  <div className="flex items-center gap-5">
                    <img
                      src={d1 ? assetsResolver.driver(d1.id) : assetsResolver.driver(d1RawId)}
                      alt={d1?.nome || 'Cockpit 1'}
                      className="w-20 h-20 rounded-xl object-cover border border-border/50 bg-black/40 cursor-pointer hover:ring-2 hover:ring-primary hover:opacity-90 transition-all shadow-md"
                      onError={(e) => {
                        e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                      }}
                      title="Clique para ver a ficha completa com características"
                      onClick={() => d1 && setProfileModalDriver(d1)}
                    />
                    <div className="space-y-1">
                      <span className="text-xs font-mono text-primary">{d1?.pais || 'FIA'}</span>
                      <h2 className="text-xl font-bold">{d1?.nome || 'Piloto Titular'}</h2>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-bold">
                          OV {d1?.overall ?? '--'}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          Ritmo: {d1?.ritmo ?? '--'} · Consistência: {d1?.consistencia ?? '--'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                      <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                        Salário Anual
                      </span>
                      <span className="text-lg font-bold text-foreground">
                        ${((c1?.salaryAnnual || 10_000_000) / 1_000_000).toFixed(1)}M
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                      <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                        Vigência Contratual
                      </span>
                      <span className="text-lg font-bold text-emerald-400">
                        {c1?.durationYears || 1} ano(s)
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setActiveTab('mercado')
                        setTargetSlot('PRIMARY_1')
                      }}
                    >
                      <ArrowRightLeft className="w-4 h-4 mr-2" /> Substituir Titular 1
                    </Button>
                    {d1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Histórico de Contratos"
                        onClick={() => openDriverHistoryModal(d1.id)}
                      >
                        <Clock className="w-4 h-4" />
                      </Button>
                    )}
                  </div>

                  {/* CONTRACT-RENEW-UI-02 (16/11/2026): o botão Renovar AQUI.
                  Antes ele só aparecia na aba Histórico, e o dono abria
                  "Cockpits Vigentes" — via "não tem botão para renovação".
                  Aparece quando o contrato está no ÚLTIMO ANO, que é a hora. */}
                  {activeDriver1Contract &&
                    Number(activeDriver1Contract.end_season) === (career.current_year || 2026) && (
                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
                          disabled={renovandoId !== null}
                          onClick={() =>
                            handleRenewContract(
                              activeDriver1Contract as unknown as {
                                id: string
                                driver_id: string
                                salary_annual?: number
                                end_season?: number
                              },
                            )
                          }
                        >
                          {renovandoId === activeDriver1Contract.id
                            ? 'Renovando...'
                            : 'Renovar Contrato'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs"
                          disabled={renovandoId !== null}
                          onClick={() => handleReleaseContract(activeDriver1Contract)}
                        >
                          Liberar
                        </Button>
                      </div>
                    )}
                </div>

                {/* Cockpit 2 */}
                <div className="rounded-2xl border border-border/50 bg-card/60 p-6 backdrop-blur space-y-6 relative overflow-hidden">
                  <div className="flex items-center justify-between pb-4 border-b border-border/40">
                    <span className="text-xs font-mono uppercase px-2.5 py-1 rounded bg-primary/20 text-primary font-bold">
                      Cockpit Titular #2 · Carro 2
                    </span>
                    <span className="text-xs font-mono text-muted-foreground">
                      Temporada Atual: {career.current_year}
                    </span>
                  </div>

                  <div className="flex items-center gap-5">
                    <img
                      src={d2 ? assetsResolver.driver(d2.id) : assetsResolver.driver(d2RawId)}
                      alt={d2?.nome || 'Cockpit 2'}
                      className="w-20 h-20 rounded-xl object-cover border border-border/50 bg-black/40 cursor-pointer hover:ring-2 hover:ring-primary hover:opacity-90 transition-all shadow-md"
                      onError={(e) => {
                        e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                      }}
                      title="Clique para ver a ficha completa com características"
                      onClick={() => d2 && setProfileModalDriver(d2)}
                    />
                    <div className="space-y-1">
                      <span className="text-xs font-mono text-primary">{d2?.pais || 'FIA'}</span>
                      <h2 className="text-xl font-bold">{d2?.nome || 'Segundo Piloto'}</h2>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-bold">
                          OV {d2?.overall ?? '--'}
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          Ritmo: {d2?.ritmo ?? '--'} · Consistência: {d2?.consistencia ?? '--'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-2">
                    <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                      <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                        Salário Anual
                      </span>
                      <span className="text-lg font-bold text-foreground">
                        ${((c2?.salaryAnnual || 8_000_000) / 1_000_000).toFixed(1)}M
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                      <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                        Vigência Contratual
                      </span>
                      <span className="text-lg font-bold text-emerald-400">
                        {c2?.durationYears || 1} ano(s)
                      </span>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        setActiveTab('mercado')
                        setTargetSlot('PRIMARY_2')
                      }}
                    >
                      <ArrowRightLeft className="w-4 h-4 mr-2" /> Substituir Titular 2
                    </Button>
                    {d2 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Histórico de Contratos"
                        onClick={() => openDriverHistoryModal(d2.id)}
                      >
                        <Clock className="w-4 h-4" />
                      </Button>
                    )}
                  </div>

                  {/* CONTRACT-RENEW-UI-02: renovação do Titular 2, no lugar visível. */}
                  {activeDriver2Contract &&
                    Number(activeDriver2Contract.end_season) === (career.current_year || 2026) && (
                      <div className="flex gap-2 pt-1">
                        <Button
                          size="sm"
                          className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
                          disabled={renovandoId !== null}
                          onClick={() =>
                            handleRenewContract(
                              activeDriver2Contract as unknown as {
                                id: string
                                driver_id: string
                                salary_annual?: number
                                end_season?: number
                              },
                            )
                          }
                        >
                          {renovandoId === activeDriver2Contract.id
                            ? 'Renovando...'
                            : 'Renovar Contrato'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs"
                          disabled={renovandoId !== null}
                          onClick={() => handleReleaseContract(activeDriver2Contract)}
                        >
                          Liberar
                        </Button>
                      </div>
                    )}
                </div>

                {/* Cockpit Reserva */}
                <div className="rounded-2xl border border-amber-500/40 bg-card/60 p-6 backdrop-blur space-y-6 relative overflow-hidden flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between pb-4 border-b border-border/40">
                      <span className="text-xs font-mono uppercase px-2.5 py-1 rounded bg-amber-500/20 text-amber-400 font-bold">
                        Piloto Reserva Canônico
                      </span>
                      <span className="text-xs font-mono text-muted-foreground">
                        Vínculo Regulamentar
                      </span>
                    </div>

                    {dRes ? (
                      <div className="flex items-center gap-5 mt-6">
                        <img
                          src={assetsResolver.driver(dRes.id)}
                          alt={dRes.nome}
                          className="w-20 h-20 rounded-xl object-cover border border-amber-500/40 bg-black/40 cursor-pointer hover:ring-2 hover:ring-amber-400 hover:opacity-90 transition-all shadow-md"
                          onError={(e) => {
                            e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                          }}
                          title="Clique para ver a ficha completa com características"
                          onClick={() => setProfileModalDriver(dRes)}
                        />
                        <div className="space-y-1">
                          <span className="text-xs font-mono text-amber-400">{dRes.pais}</span>
                          <h2 className="text-xl font-bold">{dRes.nome}</h2>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-mono px-2 py-0.5 rounded bg-secondary text-secondary-foreground font-bold">
                              OV {dRes.overall}
                            </span>
                            <span className="text-xs font-mono text-muted-foreground">
                              Ritmo: {dRes.ritmo} · Consistência: {dRes.consistencia}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="py-8 text-center space-y-2 mt-4">
                        <Users className="w-10 h-10 text-muted-foreground/50 mx-auto" />
                        <p className="font-semibold text-sm text-foreground">Sem Piloto Reserva</p>
                        <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                          Sua equipe não possui um piloto reserva vinculado. Você pode contratar um
                          piloto livre no mercado.
                        </p>
                      </div>
                    )}

                    {dRes && cRes && (
                      <div className="grid grid-cols-2 gap-3 pt-4">
                        <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                          <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                            Salário Anual
                          </span>
                          <span className="text-lg font-bold text-foreground">
                            ${(cRes.salaryAnnual / 1_000_000).toFixed(1)}M
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-black/40 border border-border/30">
                          <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                            Vigência Contratual
                          </span>
                          <span className="text-lg font-bold text-emerald-400">
                            {cRes.durationYears} ano(s)
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2 pt-2">
                    <Button
                      variant={dRes ? 'outline' : 'default'}
                      className="flex-1"
                      onClick={() => {
                        setActiveTab('mercado')
                        setTargetSlot('RESERVE')
                      }}
                    >
                      <ArrowRightLeft className="w-4 h-4 mr-2" />
                      {dRes ? 'Substituir Reserva' : 'Escolher Piloto Reserva'}
                    </Button>
                    {dRes && (
                      <Button
                        variant="destructive"
                        size="sm"
                        title="Desvincular Piloto Reserva"
                        onClick={handleReleaseReserve}
                      >
                        Desvincular
                      </Button>
                    )}
                  </div>
                </div>
              </div>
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
                        <img
                          src={assetsResolver.driver(item.driver.id)}
                          alt={item.driver.nome}
                          className="w-14 h-14 rounded-lg object-cover border border-border/60 bg-black/40 shrink-0 cursor-pointer hover:ring-2 hover:ring-primary transition-all"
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
                          onClick={() => openNegotiationModal(item)}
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
                            className="w-12 h-12 rounded-lg object-cover border border-border cursor-pointer hover:ring-2 hover:ring-primary transition-all"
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
                              className="w-6 h-6 rounded-full object-cover cursor-pointer hover:ring-2 hover:ring-primary transition-all"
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
                                  className="w-6 h-6 rounded-full object-cover"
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
                      className="w-14 h-14 rounded-lg object-cover border border-border"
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
        </div>
      </div>
    </div>
  )
}
