import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Trophy,
  Users,
  Wrench,
  Lightbulb,
  Building2,
  DollarSign,
  Calendar,
  AlertTriangle,
  Flame,
  ArrowRight,
  TrendingUp,
  RefreshCw,
} from 'lucide-react'
import { careerService, CareerRecord, CareerStateRecord } from '@/services/career'
import {
  teamManagementService,
  SeasonRecord,
  SeasonEventRecord,
  CarComponentRecord,
  RDProjectRecord,
} from '@/services/teamManagement'
import { driverMarketService, DriverContractRecord } from '@/services/driverMarketService'
import { teams, drivers, circuits, engines, findCanonicalDriver } from '@/data/game'
import { assets, getDriverPortrait, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { assetsResolver } from '@/services/assetsResolver'
import { DriverProfileDialog, TeamProfileDialog } from '@/components/career/GridLineupControls'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'
import { Shield } from 'lucide-react'

export function TeamHubPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [season, setSeason] = useState<SeasonRecord | null>(null)
  const [events, setEvents] = useState<SeasonEventRecord[]>([])
  const [components, setComponents] = useState<CarComponentRecord[]>([])
  const [rdProjects, setRdProjects] = useState<RDProjectRecord[]>([])
  const [contracts, setContracts] = useState<DriverContractRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [advancing, setAdvancing] = useState(false)
  const [profileModalDriver, setProfileModalDriver] = useState<any | null>(null)
  const [teamModalOpen, setTeamModalOpen] = useState(false)

  const loadData = async () => {
    try {
      setLoading(true)
      const activeCareer = await careerService.getActiveCareer()
      if (!activeCareer) {
        navigate('/carreiras')
        return
      }
      setCareer(activeCareer)

      const activeState = await careerService.getCareerState(activeCareer.id)
      setState(activeState)

      const { season: s, events: evs } =
        await teamManagementService.ensureSeasonInitialized(activeCareer)
      setSeason(s)
      setEvents(evs)

      const comps = await teamManagementService.getCarComponents(activeCareer.id)
      setComponents(comps)

      const projs = await teamManagementService.getRDProjects(activeCareer.id)
      setRdProjects(projs)

      try {
        const cList = await driverMarketService.listContracts(activeCareer.id)
        setContracts(cList)
      } catch (e) {
        console.warn('Erro ao carregar contratos de pilotos no hub:', e)
      }
    } catch (err: unknown) {
      console.error(err)
      toast.error('Erro ao carregar dados da equipe')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [])

  if (loading || !career || !state || !season) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <RefreshCw className="w-8 h-8 animate-spin text-primary" />
        <p className="text-muted-foreground font-mono">
          Carregando telemetria e dados canônicos da equipe...
        </p>
      </div>
    )
  }

  const managedTeam = teams.find((t) => t.id === career.managed_team_id)

  const managedTeamContracts = contracts.filter((c) => c.team_id === career.managed_team_id)
  const currentYear = career.current_year || 2026

  const activeDriver1Contract = managedTeamContracts.find(
    (c) =>
      c.role === 'PRIMARY_1' &&
      c.contract_status === 'ACTIVE' &&
      c.start_season <= currentYear &&
      c.end_season >= currentYear,
  )

  const activeDriver2Contract = managedTeamContracts.find(
    (c) =>
      c.role === 'PRIMARY_2' &&
      c.contract_status === 'ACTIVE' &&
      c.start_season <= currentYear &&
      c.end_season >= currentYear,
  )

  const managedTeamConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )

  // LINEUP-SINGLE-SOURCE-01 (GRUPO C, 29/11/2026): a ORDEM importa.
  // O contrato ACTIVE decide; o ledger é espelho derivado e só entra quando não
  // há contrato algum para a equipe (save legado sem driver_contracts). A config
  // congelada é o último recurso — é retrato da fundação, não da escalação atual.
  // Antes, o ledger vinha PRIMEIRO: resíduo de contrato encerrado virava titular
  // na tela e o cockpit vazio aparecia ocupado.
  const temContratosDaEquipe = managedTeamContracts.length > 0

  const d1RawId =
    activeDriver1Contract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver1?.driverId) ||
    managedTeamConfig?.driver1Id

  const d2RawId =
    activeDriver2Contract?.driver_id ||
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver2?.driverId) ||
    managedTeamConfig?.driver2Id

  const d1 = findCanonicalDriver(d1RawId)
  const d2 = findCanonicalDriver(d2RawId)

  // Mesma regra para o salário exibido: o contrato ACTIVE é a verdade; o ledger
  // é espelho e pode carregar o valor de um contrato já encerrado.
  const salaryD1 =
    activeDriver1Contract?.salary_annual ??
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver1?.salaryAnnual) ??
    (d1 ? Math.round(d1.overall * 160_000) : 12_000_000)

  const salaryD2 =
    activeDriver2Contract?.salary_annual ??
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver2?.salaryAnnual) ??
    (d2 ? Math.round(d2.overall * 140_000) : 8_000_000)

  const eng = engines.find((e) => e.id === state.contracts_ledger?.engineSupplier?.engineId)

  // Próximo evento: busca estritamente o evento agendado da rodada atual ou o primeiro não completado
  const currentEvent =
    events.find((ev) => ev.round === season.current_round && ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.round === season.current_round) ||
    events[0]
  const currentCircuit = circuits.find((c) => c.id === currentEvent?.circuit_id)

  // Posição no campeonato
  const teamStanding = season.constructors_standings?.find(
    (cs) => cs.teamId === career.managed_team_id,
  )
  const teamPosition =
    (season.constructors_standings?.findIndex((cs) => cs.teamId === career.managed_team_id) ?? -1) +
    1

  // Média de condição das peças
  const avgCondition =
    components.length > 0
      ? Math.round(components.reduce((acc, c) => acc + c.condition_pct, 0) / components.length)
      : 100

  // Disputar / avançar rodada (RACE-LIVE-01: abre o Painel da Corrida antes da oficialização)
  const handleAdvanceRound = async () => {
    if (!currentEvent) {
      toast.info('Temporada sem etapa pendente.')
      return
    }
    // Fluxo RACE-LIVE-01: Preparação → Painel da Corrida (/temporada/corrida-live/:eventId)
    // A oficialização ocorre somente após a chegada, no painel ao vivo.
    navigate(`/temporada/corrida-live/${currentEvent.id}`)
  }

  const isForeignCareer = !!(user && career && career.user_id !== user.id)

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Banner de Modo Administrador em Carreira de Terceiro */}
      {isForeignCareer && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 flex items-center justify-between gap-3 animate-in fade-in text-xs font-mono">
          <div className="flex items-center gap-2.5">
            <Shield className="w-4 h-4 text-rose-400" />
            <span className="p-1 rounded bg-rose-500/30 text-rose-200 font-bold uppercase text-[10px]">
              Modo Administrador
            </span>
            <span>
              Carreira pertencente ao usuário ID:{' '}
              <strong className="text-white font-mono">{career.user_id}</strong>. Ownership original
              estritamente preservado.
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/admin')}
            className="h-7 text-xs font-mono text-rose-200 border-rose-500/40 hover:bg-rose-500/20"
          >
            Painel Geral
          </Button>
        </div>
      )}

      {/* Banner Superior da Equipe */}
      <div className="relative overflow-hidden rounded-2xl border border-border/40 bg-gradient-to-r from-card/90 via-card/50 to-background p-6 md:p-8 backdrop-blur shadow-2xl">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-5">
            <img
              src={managedTeam ? assetsResolver.teamEmblem(managedTeam.id) : assets.branding.logo}
              alt=""
              className="w-16 h-16 rounded-xl border border-border/50 object-cover bg-black/40 p-1 cursor-pointer hover:ring-2 hover:ring-primary hover:scale-105 transition-all shadow-md"
              onError={(e) => {
                e.currentTarget.src = assets.branding.cover
              }}
              title="Clique para ver a ficha completa da equipe"
              onClick={() => managedTeam && setTeamModalOpen(true)}
            />
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs uppercase font-mono tracking-widest text-primary font-semibold">
                  Carreira {career.current_year} · {career.name}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono bg-primary/20 text-primary border border-primary/30">
                  {career.universe_type}
                </span>
                <Link
                  to="/carreiras"
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground hover:text-primary transition-colors underline underline-offset-2 ml-1"
                >
                  Trocar Carreira
                </Link>
              </div>
              <h1 className="text-3xl md:text-4xl font-extrabold tracking-tight mt-1 text-foreground flex items-center gap-3">
                {managedTeam?.nome || 'Minha Equipe'}
                <span className="text-sm font-mono px-2.5 py-0.5 rounded-md bg-secondary text-secondary-foreground border border-border">
                  {managedTeam?.codigo || 'GP'}
                </span>
              </h1>
              <p className="text-sm text-muted-foreground mt-1">
                Motor: {eng?.nome || 'Unidade Canônica'} · Força Regulamentar:{' '}
                {career.managed_team_power_factor}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="bg-black/40 border border-border/40 rounded-xl px-4 py-2 text-right">
              <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                Posição Mundial
              </span>
              <span className="text-2xl font-black text-amber-400">
                {teamPosition > 0 ? `${teamPosition}º` : '-'}
                <span className="text-xs font-normal text-muted-foreground ml-1">
                  ({teamStanding?.points || 0} pts)
                </span>
              </span>
            </div>
            <div className="bg-black/40 border border-border/40 rounded-xl px-4 py-2 text-right">
              <span className="text-[11px] font-mono uppercase text-muted-foreground block">
                Moral da Equipe
              </span>
              <span className="text-2xl font-black text-emerald-400 flex items-center gap-1">
                <Flame className="w-5 h-5 text-emerald-400 animate-pulse" />
                {state.team_morale}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Grid de Atalhos de Gestão (Módulo 4.x & 5.x) */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <Link
          to="/equipe/pilotos"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <Users className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">Módulo 4.2</p>
            <h3 className="font-bold text-sm text-foreground">Pilotos & Contratos</h3>
          </div>
        </Link>

        <Link
          to="/equipe/carro"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <Wrench className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">Módulo 4.3</p>
            <h3 className="font-bold text-sm text-foreground">Carro & Desgaste</h3>
          </div>
        </Link>

        <Link
          to="/equipe/projetos"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <Lightbulb className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">Módulo 4.4</p>
            <h3 className="font-bold text-sm text-foreground">P&D / Projetos</h3>
          </div>
        </Link>

        <Link
          to="/equipe/instalacoes"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <Building2 className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">9 Estruturas</p>
            <h3 className="font-bold text-sm text-foreground">Instalações QG</h3>
          </div>
        </Link>

        <Link
          to="/equipe/financas"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <DollarSign className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">INV-04</p>
            <h3 className="font-bold text-sm text-foreground">Finanças & Teto</h3>
          </div>
        </Link>

        <Link
          to="/temporada"
          className="group p-4 rounded-xl border border-border/50 bg-card/60 hover:bg-card/90 hover:border-primary/50 transition-all flex flex-col justify-between"
        >
          <div className="flex items-center justify-between text-muted-foreground group-hover:text-primary">
            <Calendar className="w-5 h-5" />
            <ArrowRight className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
          <div className="mt-4">
            <p className="text-xs font-mono text-muted-foreground uppercase">Módulo 5.x</p>
            <h3 className="font-bold text-sm text-foreground">Temporada & GP</h3>
          </div>
        </Link>
      </div>

      {/* Grid Central: Próximo GP e Status Operacional */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Painel do Próximo GP */}
        <div className="lg:col-span-2 rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-4 border-b border-border/40">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-primary" />
                <h2 className="font-bold text-lg">Próximo Desafio Oficial</h2>
              </div>
              <span className="text-xs font-mono px-2.5 py-1 rounded bg-primary/10 text-primary border border-primary/20">
                ETAPA {season.current_round} DE {season.total_rounds}
              </span>
            </div>

            <div className="mt-6 flex flex-col md:flex-row items-center gap-6">
              <div className="relative w-full md:w-48 h-32 rounded-xl overflow-hidden border border-border/50 bg-white flex items-center justify-center p-2">
                {currentCircuit?.svgPath ? (
                  <img
                    src={currentCircuit.svgPath}
                    alt={currentCircuit.nome}
                    className="max-h-full max-w-full object-contain"
                    onError={(e) => {
                      e.currentTarget.src = currentCircuit.imagem || assets.branding.cover
                    }}
                  />
                ) : (
                  <img
                    src={currentCircuit?.imagem || assets.circuit(1)}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="flex-1 space-y-2">
                <h3 className="text-2xl font-extrabold text-foreground">
                  {currentEvent?.track_name}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {currentCircuit?.pais} · {currentCircuit?.extensaoKm} km ·{' '}
                  {currentCircuit?.voltas} voltas
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted/80 text-muted-foreground border border-border">
                    Clima: {currentEvent?.weather?.condition || 'SECO'}
                  </span>
                  <span className="text-xs font-mono px-2 py-0.5 rounded bg-muted/80 text-muted-foreground border border-border">
                    Ar: {currentEvent?.weather?.airTempC || 24}°C · Pista:{' '}
                    {currentEvent?.weather?.trackTempC || 34}°C
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-border/40 flex flex-col sm:flex-row items-center justify-between gap-4">
            <p className="text-xs text-muted-foreground font-mono">
              INV-01: Simulação oficial idempotente. Um lançamento canônico por sessão.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => navigate('/temporada')}
                variant="outline"
                className="font-bold border-primary/50 text-primary hover:bg-primary/10"
              >
                Abrir Central da Temporada
              </Button>
              <Button
                onClick={handleAdvanceRound}
                disabled={advancing || season.status === 'COMPLETED'}
                className="w-full sm:w-auto font-bold px-6 shadow-lg shadow-primary/20 bg-primary hover:bg-primary/90 text-primary-foreground"
              >
                {advancing ? (
                  <>
                    <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> Processando Corrida...
                  </>
                ) : (
                  <>Disputar Sessão Oficial #{currentEvent?.round || season.current_round}</>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* Resumo Rápido da Garagem */}
        <div className="rounded-2xl border border-border/50 bg-card/40 p-6 backdrop-blur space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-border/40">
            <h3 className="font-bold text-base flex items-center gap-2">
              <Wrench className="w-4 h-4 text-primary" /> Condição do Carro
            </h3>
            <span className="text-xs font-mono font-bold text-emerald-400">{avgCondition}%</span>
          </div>

          {/* Dupla de pilotos */}
          <div className="space-y-3">
            <p className="text-xs uppercase font-mono text-muted-foreground">Dupla de Pilotos</p>
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-black/40 border border-border/30">
              <div className="flex items-center gap-3">
                <img
                  src={d1 ? assetsResolver.driver(d1.id) : assetsResolver.driver(d1RawId)}
                  alt={d1?.nome || 'Piloto 1'}
                  className="w-9 h-9 rounded-full object-cover border border-border/50 cursor-pointer hover:ring-2 hover:ring-primary transition-all"
                  onError={(e) => {
                    e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                  }}
                  title="Clique para ver características do piloto"
                  onClick={() => d1 && setProfileModalDriver(d1)}
                />
                <div>
                  <p
                    className="text-sm font-bold leading-none cursor-pointer hover:underline"
                    onClick={() => d1 && setProfileModalDriver(d1)}
                  >
                    {d1?.nome || 'Piloto 1'}
                  </p>{' '}
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Salário: ${(salaryD1 / 1_000_000).toFixed(1)}M/ano
                  </span>
                </div>
              </div>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-primary/20 text-primary font-bold">
                OV {d1?.overall ?? 80}
              </span>
            </div>

            <div className="flex items-center justify-between p-2.5 rounded-lg bg-black/40 border border-border/30">
              <div className="flex items-center gap-3">
                <img
                  src={d2 ? assetsResolver.driver(d2.id) : assetsResolver.driver(d2RawId)}
                  alt={d2?.nome || 'Piloto 2'}
                  className="w-9 h-9 rounded-full object-cover border border-border/50 cursor-pointer hover:ring-2 hover:ring-primary transition-all"
                  onError={(e) => {
                    e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                  }}
                  title="Clique para ver características do piloto"
                  onClick={() => d2 && setProfileModalDriver(d2)}
                />
                <div>
                  <p
                    className="text-sm font-bold leading-none cursor-pointer hover:underline"
                    onClick={() => d2 && setProfileModalDriver(d2)}
                  >
                    {d2?.nome || 'Piloto 2'}
                  </p>{' '}
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Salário: ${(salaryD2 / 1_000_000).toFixed(1)}M/ano
                  </span>
                </div>
              </div>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-primary/20 text-primary font-bold">
                OV {d2?.overall ?? 75}
              </span>
            </div>
          </div>

          {/* Teto de Gastos / Caixa */}
          <div className="space-y-2 pt-2 border-t border-border/30">
            <div className="flex justify-between text-xs font-mono">
              <span className="text-muted-foreground">Teto de Gastos (INV-04)</span>
              <span className="font-bold text-foreground">
                ${(state.cost_cap_spent / 1_000_000).toFixed(1)}M / $
                {(state.cost_cap_budget / 1_000_000).toFixed(0)}M
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-secondary overflow-hidden">
              <div
                className={`h-full transition-all ${
                  state.cost_cap_spent / state.cost_cap_budget > 0.9
                    ? 'bg-rose-500'
                    : state.cost_cap_spent / state.cost_cap_budget > 0.75
                      ? 'bg-amber-500'
                      : 'bg-primary'
                }`}
                style={{
                  width: `${Math.min(100, (state.cost_cap_spent / state.cost_cap_budget) * 100)}%`,
                }}
              />
            </div>
            <div className="flex justify-between text-xs font-mono pt-1">
              <span className="text-muted-foreground">Caixa Disponível</span>
              <span className="font-bold text-emerald-400">
                ${(state.cash_balance / 1_000_000).toFixed(2)}M
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Ficha do Piloto */}
      <DriverProfileDialog
        driver={profileModalDriver}
        career={career}
        careerState={state}
        open={!!profileModalDriver}
        onOpenChange={(isOpen) => {
          if (!isOpen) setProfileModalDriver(null)
        }}
      />

      {/* Ficha da Equipe */}
      {managedTeam && (
        <TeamProfileDialog
          team={managedTeam}
          career={career}
          careerState={state}
          open={teamModalOpen}
          onOpenChange={setTeamModalOpen}
          onSelectDriver={(driver) => {
            setTeamModalOpen(false)
            setProfileModalDriver(driver)
          }}
        />
      )}
    </div>
  )
}
