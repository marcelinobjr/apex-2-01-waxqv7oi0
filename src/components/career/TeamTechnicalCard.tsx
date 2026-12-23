/**
 * src/components/career/TeamTechnicalCard.tsx
 * APEX GP Manager 2.0 — CATALOG-REPAIR-01
 * Ficha Técnica Completa das Equipes com 5 seções canônicas:
 *
 * 1. IDENTIDADE: nome completo, emblema canônico (AST-EMB-*), fotografia do carro (AST-CAR-*),
 *    código FIA, país e bandeira, cor oficial primária/secundária, fornecedor de motores.
 * 2. PILOTOS E ESCALAÇÃO: pilotos vinculados na carreira/temporada selecionada (via lineupResolver).
 *    Regras obrigatórias:
 *    - sem carreira: "Exibição de catálogo — Escalação vinculada ao iniciar uma carreira"
 *    - sem pilotos: "Sem pilotos contratados"
 *    - só um piloto: vaga disponível no cockpit restante
 *    - equipe fora da carreira: "Fora do grid desta carreira" (não confundir com falta de pilotos).
 *    - Nunca preencher vagas com pilotos históricos nem inventar escalações.
 * 3. CARACTERÍSTICAS TÉCNICAS: os 8 atributos canônicos do carro com valores reais do catálogo:
 *    Carga aerodinâmica, Eficiência aerodinâmica, Aderência mecânica, Equilíbrio do chassi,
 *    Frenagem, Preservação dos pneus, Gestão térmica, Confiabilidade do chassi.
 *    Distingue atributos-base do catálogo de atributos efetivos da carreira (se houver P&D).
 * 4. INSTALAÇÕES: as 9 instalações com níveis 1–5 dos dados efetivos:
 *    Centro de Design, Cluster CFD, Túnel de Vento, Estrutura Industrial, Fábrica,
 *    Centro de Operações, Centro de Pit-Stop, Simulador, Academia de Pilotos.
 * 5. INFORMAÇÕES ESPORTIVAS E FINANCEIRAS: apenas quando houver carreira selecionada:
 *    posição no campeonato de construtores, pontos, vitórias/pódios, moral, caixa/situação
 *    financeira (apenas quando o usuário tiver autorização, isto é, equipe gerenciada).
 *    Sem carreira/dados → não fabricar.
 */

import { useState, useMemo, useEffect } from 'react'
import {
  CarFront,
  Flag,
  Wrench,
  Building2,
  Users,
  Trophy,
  DollarSign,
  Shield,
  Gauge,
  Sparkles,
} from 'lucide-react'
import { Team, Driver, engines, structures } from '@/data/game'
import { assetsResolver } from '@/services/assetsResolver'
import { resolveTeamLineup, TeamLineupStatus } from '@/services/lineupResolver'
import { CareerRecord, CareerStateRecord, careerService } from '@/services/career'
import { driverMarketService, type DriverContractRecord } from '@/services/driverMarketService'
import { ConstructorStanding } from '@/services/teamManagement'
import pb from '@/lib/pocketbase/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DRIVER_PORTRAIT_PLACEHOLDER } from '@/data/driverResolver'
import { cn } from '@/lib/utils'

export interface TeamTechnicalCardProps {
  team: Team
  career?: CareerRecord | null
  contracts?: DriverContractRecord[] | null
  careerState?: CareerStateRecord | null
  standing?: ConstructorStanding | null
  engineLabel?: string
  lineupOverride?: TeamLineupStatus
  lineupStatusLabel?: string
  /** UX-UNI-01B.1: catálogo do Universo — ficha sem autocarga (nunca grava/inicializa). */
  disableAutoLoad?: boolean
  seatLabels?: { driver1?: string; driver2?: string; reserve?: string }
  onClose?: () => void
  onSelectDriver?: (driver: Driver) => void
}

// 8 atributos canônicos do carro
export const CAR_BASELINE_SPECS = [
  { key: 'aeroDownforce', label: 'Carga Aerodinâmica (Downforce)', icon: '💨' },
  { key: 'aeroEfficiency', label: 'Eficiência Aerodinâmica', icon: '⚡' },
  { key: 'mechanicalGrip', label: 'Aderência Mecânica', icon: '🏎️' },
  { key: 'chassisBalance', label: 'Equilíbrio do Chassi', icon: '⚖️' },
  { key: 'brakingPerformance', label: 'Desempenho de Frenagem', icon: '🛑' },
  { key: 'tyrePreservation', label: 'Preservação dos Pneus', icon: '🛞' },
  { key: 'thermalManagement', label: 'Gestão Térmica do Chassi', icon: '🌡️' },
  { key: 'chassisReliability', label: 'Confiabilidade do Chassi', icon: '🛡️' },
] as const

// 9 instalações canônicas
export const FACILITY_SPECS = [
  { key: 'designCenter', label: 'Centro de Design', facilityCode: 'STR_001' },
  { key: 'cfdCluster', label: 'Cluster CFD', facilityCode: 'STR_002' },
  { key: 'windTunnel', label: 'Túnel de Vento', facilityCode: 'STR_003' },
  { key: 'industrialStructure', label: 'Estrutura Industrial', facilityCode: 'STR_004' },
  { key: 'factory', label: 'Fábrica', facilityCode: 'STR_005' },
  { key: 'operationsCenter', label: 'Centro de Operações', facilityCode: 'STR_006' },
  { key: 'pitStopCenter', label: 'Centro de Pit-Stop', facilityCode: 'STR_007' },
  { key: 'simulator', label: 'Simulador', facilityCode: 'STR_008' },
  { key: 'driverAcademy', label: 'Academia de Pilotos', facilityCode: 'STR_009' },
] as const

export function TeamTechnicalCard({
  team,
  career,
  contracts,
  careerState,
  standing: standingProp,
  engineLabel: engineProp,
  lineupOverride,
  lineupStatusLabel,
  disableAutoLoad,
  seatLabels,
  onClose,
  onSelectDriver,
}: TeamTechnicalCardProps) {
  const [activeTab, setActiveTab] = useState<
    'identity' | 'lineup' | 'car' | 'facilities' | 'sports'
  >('identity')
  const [liveStanding, setLiveStanding] = useState<ConstructorStanding | null>(standingProp || null)

  // CATALOG-LINEUP-LIVE-01 (11/11/2026)
  //
  // BUG: quando esta ficha é aberta pelo Catálogo (CatalogPage), nenhum dos
  // props `career`, `contracts` ou `careerState` é passado. Sem eles o
  // resolveTeamLineup cai em CATALOG_BASELINE e a aba Escalação mostra
  // "Inicie uma carreira para vincular e gerenciar", mesmo havendo carreira
  // ativa com contratos. Quem abre a ficha DEMONSTRATIVA já vê os titulares
  // porque a lista usa outra fonte.
  //
  // CORREÇÃO: quando os props não vêm, a própria ficha busca a carreira ativa,
  // o estado e os contratos. Continua funcionando igual quando os props vêm.
  const [autoCareer, setAutoCareer] = useState<CareerRecord | null>(null)
  const [autoState, setAutoState] = useState<CareerStateRecord | null>(null)
  const [autoContracts, setAutoContracts] = useState<DriverContractRecord[] | null>(null)

  useEffect(() => {
    if ((career && contracts) || disableAutoLoad) return // props vieram ou autocarga desativada
    let cancelado = false
    async function carregar() {
      try {
        const ativa = career || (await careerService.getActiveCareer())
        if (!ativa || cancelado) return
        const [estado, lista] = await Promise.all([
          careerState || careerService.getCareerState(ativa.id),
          contracts || driverMarketService.listContracts(ativa.id),
        ])
        if (cancelado) return
        if (!career) setAutoCareer(ativa)
        if (!careerState) setAutoState(estado)
        if (!contracts) setAutoContracts(lista)
      } catch {
        // silencioso: sem carreira, a ficha continua no modo catálogo
      }
    }
    carregar()
    return () => {
      cancelado = true
    }
  }, [career, careerState, contracts, disableAutoLoad, team.id])

  const carreiraEfetiva = career ?? autoCareer
  const estadoEfetivo = careerState ?? autoState
  const contratosEfetivos = contracts ?? autoContracts

  // Resolução canônica da escalação
  const lineupStatus: TeamLineupStatus = useMemo(() => {
    return (
      lineupOverride ??
      resolveTeamLineup(team.id, carreiraEfetiva, contratosEfetivos, estadoEfetivo)
    )
  }, [lineupOverride, team.id, carreiraEfetiva, contratosEfetivos, estadoEfetivo])

  function getLineupPortrait(driver: Driver): string {
    // A projeção de uma carreira já resolve seus gerados pelo ledger local.
    // O cache global por gen_* não distingue carreiras.
    if (lineupOverride && driver.id.startsWith('gen_')) {
      return driver.imagem && !driver.imagem.includes('equipes/')
        ? driver.imagem
        : DRIVER_PORTRAIT_PLACEHOLDER
    }
    return assetsResolver.driver(driver.id)
  }

  // Se houver carreira mas standing não foi passado, tenta carregar da season ativa
  useEffect(() => {
    if (standingProp) {
      setLiveStanding(standingProp)
      return
    }
    const carreiraParaStanding = carreiraEfetiva
    if (!carreiraParaStanding) return

    let cancelled = false
    async function fetchStanding() {
      try {
        const seasons = await pb.collection('seasons').getList<{
          constructors_standings: ConstructorStanding[]
        }>(1, 1, {
          filter: `career_id = "${carreiraParaStanding.id}" && year = ${carreiraParaStanding.current_year || 2026}`,
        })
        if (!cancelled && seasons.items.length > 0) {
          const list = seasons.items[0].constructors_standings || []
          const found = list.find((s) => s.teamId === team.id)
          if (found) setLiveStanding(found)
        }
      } catch {
        // Silencioso se não houver seasons criadas ainda
      }
    }
    fetchStanding()
    return () => {
      cancelled = true
    }
  }, [carreiraEfetiva, standingProp, team.id])

  // Fornecedor de motor configurado
  const resolvedEngineLabel = useMemo(() => {
    if (engineProp) return engineProp
    if (carreiraEfetiva?.teams_config_frozen) {
      const tc = carreiraEfetiva.teams_config_frozen.find((c) => c.teamId === team.id)
      if (tc?.engineId) {
        const eng = engines.find((e) => e.id === tc.engineId)
        if (eng) return `${eng.nome} (${eng.pais})`
      }
    }
    if (team.engineId) {
      const eng = engines.find((e) => e.id === team.engineId)
      if (eng) return `${eng.nome} (${eng.pais})`
    }
    return 'Não disponível'
  }, [carreiraEfetiva, engineProp, team.engineId, team.id])

  // Histórico de evolução técnica anual da equipe (AI-TEAM-ANNUAL-DEV-01)
  const lastAnnualDev = useMemo(() => {
    const list = (estadoEfetivo?.contracts_ledger as any)?.aiTeamDevelopments?.[team.id]
    if (Array.isArray(list) && list.length > 0) {
      return list[list.length - 1]
    }
    return null
  }, [careerState, team.id])

  // Baseline efetivo (considera overrides anuais se existirem)
  const effectiveBaseline = useMemo(() => {
    const overrides = (careerState?.contracts_ledger as any)?.teamBaselinesOverride?.[team.id]
    if (overrides) {
      return {
        ...team.carBaseline,
        ...overrides,
      }
    }
    return team.carBaseline
  }, [careerState, team.carBaseline, team.id])

  // Níveis de instalações efetivos (se for equipe gerenciada com facilities_state atualizado)
  const effectiveFacilities = useMemo(() => {
    if (
      carreiraEfetiva &&
      team.id === carreiraEfetiva.managed_team_id &&
      estadoEfetivo?.facilities_state
    ) {
      const s = estadoEfetivo.facilities_state as Record<string, number>
      return {
        designCenter: s.design_center ?? team.facilities.designCenter,
        cfdCluster: s.cfd_cluster ?? team.facilities.cfdCluster,
        windTunnel: s.wind_tunnel ?? team.facilities.windTunnel,
        industrialStructure: s.industrial_structure ?? team.facilities.industrialStructure,
        factory: s.factory ?? team.facilities.factory,
        operationsCenter: s.operations_center ?? team.facilities.operationsCenter,
        pitStopCenter: s.pit_stop_center ?? team.facilities.pitStopCenter,
        simulator: s.simulator ?? team.facilities.simulator,
        driverAcademy: s.driver_academy ?? team.facilities.driverAcademy,
      }
    }
    return team.facilities
  }, [carreiraEfetiva, estadoEfetivo, team.facilities, team.id])

  const carPhotoUrl = assetsResolver.teamCar(team.id)
  const emblemUrl = assetsResolver.teamEmblem(team.id)
  const smallLogoUrl = assetsResolver.teamSmallLogo(team.id)

  const isUserTeam = Boolean(carreiraEfetiva && carreiraEfetiva.managed_team_id === team.id)

  return (
    <div className="space-y-5 text-white">
      {/* CABEÇALHO / HERO DA EQUIPE */}
      <div className="rounded-2xl border border-red-500/20 bg-gradient-to-br from-neutral-900/90 via-black/85 to-neutral-950 p-5 shadow-2xl relative overflow-hidden">
        {/* Glow com cor oficial da equipe */}
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full blur-3xl opacity-25 pointer-events-none"
          style={{ backgroundColor: team.corPrimaria || '#E10600' }}
        />

        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 relative z-10">
          {/* Emblema Canônico da Equipe (AST-EMB-*) */}
          <div className="relative shrink-0">
            <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border-2 border-red-500/30 bg-neutral-950/90 p-2 flex items-center justify-center shadow-lg">
              <img
                src={emblemUrl}
                alt={`Emblema ${team.nome}`}
                className="w-full h-full object-contain"
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                }}
              />
            </div>
            <span
              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-md border border-white/20 flex items-center justify-center font-mono font-black text-[10px] text-white shadow"
              style={{ backgroundColor: team.corPrimaria }}
              title={`Cor primária ${team.corPrimaria}`}
            >
              {team.codigo}
            </span>
          </div>

          {/* Identificação Principal */}
          <div className="flex-1 text-center sm:text-left min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
              <Badge
                variant="outline"
                className="font-mono text-[11px] border-red-500/40 text-red-400 bg-red-950/30"
              >
                {team.codigo}
              </Badge>
              <Badge
                variant="secondary"
                className="text-[11px] bg-neutral-800 text-neutral-200 border border-neutral-700"
              >
                <Flag className="w-3 h-3 mr-1 inline" />
                {team.codigoPais} · {team.pais}
              </Badge>
              {isUserTeam && (
                <Badge className="bg-emerald-600 text-white font-bold text-[10px]">
                  Sua Equipe Gerenciada
                </Badge>
              )}
            </div>

            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-tight">
              {team.nome}
            </h2>

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 text-xs text-neutral-400 font-mono">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-3 rounded-full border border-neutral-700"
                  style={{ backgroundColor: team.corPrimaria }}
                />
                <span
                  className="w-3 h-3 rounded-full border border-neutral-700"
                  style={{ backgroundColor: team.corSecundaria }}
                />
                Cores: {team.corPrimaria} / {team.corSecundaria}
              </span>
              <span>·</span>
              <span>ID: {team.id}</span>
            </div>

            <p className="text-xs text-neutral-400 pt-1">
              Unidade de Potência:{' '}
              <strong className="text-white font-semibold">{resolvedEngineLabel}</strong>
            </p>
          </div>

          {/* Carro miniatura de perfil rápido no hero */}
          <div className="hidden lg:flex shrink-0 w-48 h-24 rounded-xl overflow-hidden border border-neutral-800 bg-neutral-950/70 items-center justify-center p-1">
            <img
              src={carPhotoUrl}
              alt={`Carro ${team.nome}`}
              className="w-full h-full object-contain"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
            />
          </div>
        </div>
      </div>

      {/* TABS DE NAVEGAÇÃO DA FICHA */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as typeof activeTab)}>
        <div className="w-full overflow-x-auto pb-1 scrollbar-thin">
          <TabsList className="bg-neutral-900/90 border border-neutral-800 p-1 rounded-xl flex w-max min-w-full sm:grid sm:grid-cols-5 h-auto">
            <TabsTrigger
              value="identity"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <CarFront className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Identidade
            </TabsTrigger>
            <TabsTrigger
              value="lineup"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <Users className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Escalação
            </TabsTrigger>
            <TabsTrigger
              value="car"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <Gauge className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Carro
            </TabsTrigger>
            <TabsTrigger
              value="facilities"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <Building2 className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Instalações
            </TabsTrigger>
            <TabsTrigger
              value="sports"
              className="text-xs font-bold whitespace-nowrap px-3 py-2 data-[state=active]:bg-red-600 data-[state=active]:text-white flex-1"
            >
              <Trophy className="w-3.5 h-3.5 mr-1.5 shrink-0" /> Esportivo & Caixa
            </TabsTrigger>
          </TabsList>
        </div>

        {/* 1. SEÇÃO DE IDENTIDADE COMPLETA */}
        <TabsContent value="identity" className="space-y-4 pt-2">
          {/* Fotografia canônica do carro (AST-CAR-*) */}
          <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/70 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-red-400">
                Fotografia Oficial do Carro
              </h4>
              <Badge variant="outline" className="font-mono text-[10px] text-neutral-400">
                AST-CAR / {team.codigo}
              </Badge>
            </div>

            <div className="w-full aspect-[16/9] sm:aspect-[21/9] rounded-xl overflow-hidden border border-neutral-800/80 bg-neutral-950 flex items-center justify-center p-2 relative group">
              <img
                src={carPhotoUrl}
                alt={`Carro de corrida ${team.nome}`}
                className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            <p className="text-[11px] text-neutral-400 text-center font-mono">
              Monoposto oficial correspondente à identidade visual e técnica da equipe no
              regulamento 2026.
            </p>
          </div>

          {/* Grid cadastral da equipe */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
            <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-1">
              <span className="text-neutral-400 text-[10px] block">Código Oficial FIA</span>
              <strong className="text-white text-base">{team.codigo}</strong>
              <p className="text-[11px] text-neutral-500 font-sans">
                Sigla internacional de telemetria
              </p>
            </div>
            <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-1">
              <span className="text-neutral-400 text-[10px] block">País de Origem</span>
              <strong className="text-white text-base">
                {team.pais} ({team.codigoPais})
              </strong>
              <p className="text-[11px] text-neutral-500 font-sans">
                Licença desportiva de construtor
              </p>
            </div>
            <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-1">
              <span className="text-neutral-400 text-[10px] block">Unidade de Potência</span>
              <strong className="text-white text-base">
                {resolvedEngineLabel.split('(')[0].trim()}
              </strong>
              <p className="text-[11px] text-neutral-500 font-sans">
                Fornecedor oficial homologado
              </p>
            </div>
          </div>
        </TabsContent>

        {/* 2. PILOTOS E ESCALAÇÃO */}
        <TabsContent value="lineup" className="space-y-4 pt-2">
          <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 flex items-center justify-between">
            <div className="text-xs">
              <span className="text-neutral-400">Status da Escalação:</span>{' '}
              <strong className="text-white font-bold">{lineupStatus.lineupDescription}</strong>
            </div>
            <Badge
              variant="outline"
              className={cn(
                'text-[10px]',
                lineupStatus.lineupState === 'FULL'
                  ? 'border-emerald-500/40 text-emerald-400'
                  : lineupStatus.lineupState === 'ONE_SEAT_OPEN'
                    ? 'border-amber-500/40 text-amber-400'
                    : 'border-neutral-700 text-neutral-400',
              )}
            >
              {lineupStatusLabel ?? lineupStatus.lineupState}
            </Badge>
          </div>

          {/* Grid dos dois cockpits e piloto reserva */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Cockpit 1 */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-3 relative">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-800">
                <span className="text-[11px] font-mono uppercase text-red-400 font-bold">
                  Cockpit #1 · Carro 1
                </span>
                <span className="text-[10px] font-mono text-neutral-400">Titular Principal</span>
              </div>

              {lineupStatus.driver1 ? (
                <div className="flex items-center gap-3">
                  <div className="w-16 h-20 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-950 shrink-0">
                    <img
                      src={getLineupPortrait(lineupStatus.driver1)}
                      alt={lineupStatus.driver1.nome}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h5 className="font-bold text-sm text-white truncate">
                      {lineupStatus.driver1.nome}
                    </h5>
                    <div className="flex items-center gap-2 text-xs font-mono text-neutral-400">
                      <Badge variant="outline" className="text-[10px] py-0 px-1">
                        {lineupStatus.driver1.sigla}
                      </Badge>
                      <span>{lineupStatus.driver1.pais}</span>
                      <strong className="text-red-400 font-bold">
                        OVR {lineupStatus.driver1.overall}
                      </strong>
                    </div>
                    {onSelectDriver && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-2 text-red-400 hover:text-red-300"
                        onClick={() => onSelectDriver(lineupStatus.driver1!)}
                      >
                        Ver Ficha do Piloto →
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-neutral-400 space-y-1">
                  <p className="font-semibold text-neutral-300">
                    {seatLabels?.driver1 ??
                      (lineupStatus.lineupState === 'OFF_GRID'
                        ? 'Fora do grid desta carreira'
                        : 'Vaga em aberto no cockpit 1')}
                  </p>
                  {!seatLabels?.driver1 && (
                    <p className="text-[11px] text-neutral-500">
                      {lineupStatus.lineupState === 'CATALOG_BASELINE'
                        ? 'Inicie uma carreira para vincular e gerenciar pilotos.'
                        : 'Nenhum piloto contratado para este assento.'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Cockpit 2 */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-3 relative">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-800">
                <span className="text-[11px] font-mono uppercase text-red-400 font-bold">
                  Cockpit #2 · Carro 2
                </span>
                <span className="text-[10px] font-mono text-neutral-400">Segundo Titular</span>
              </div>

              {lineupStatus.driver2 ? (
                <div className="flex items-center gap-3">
                  <div className="w-16 h-20 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-950 shrink-0">
                    <img
                      src={getLineupPortrait(lineupStatus.driver2)}
                      alt={lineupStatus.driver2.nome}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h5 className="font-bold text-sm text-white truncate">
                      {lineupStatus.driver2.nome}
                    </h5>
                    <div className="flex items-center gap-2 text-xs font-mono text-neutral-400">
                      <Badge variant="outline" className="text-[10px] py-0 px-1">
                        {lineupStatus.driver2.sigla}
                      </Badge>
                      <span>{lineupStatus.driver2.pais}</span>
                      <strong className="text-red-400 font-bold">
                        OVR {lineupStatus.driver2.overall}
                      </strong>
                    </div>
                    {onSelectDriver && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-2 text-red-400 hover:text-red-300"
                        onClick={() => onSelectDriver(lineupStatus.driver2!)}
                      >
                        Ver Ficha do Piloto →
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-neutral-400 space-y-1">
                  <p className="font-semibold text-neutral-300">
                    {seatLabels?.driver2 ??
                      (lineupStatus.lineupState === 'OFF_GRID'
                        ? 'Fora do grid desta carreira'
                        : 'Vaga em aberto no cockpit 2')}
                  </p>
                  {!seatLabels?.driver2 && (
                    <p className="text-[11px] text-neutral-500">
                      {lineupStatus.lineupState === 'CATALOG_BASELINE'
                        ? 'Inicie uma carreira para vincular e gerenciar pilotos.'
                        : 'Nenhum piloto contratado para este assento.'}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Cockpit Piloto Reserva */}
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-3 relative">
              <div className="flex items-center justify-between pb-2 border-b border-neutral-800">
                <span className="text-[11px] font-mono uppercase text-amber-400 font-bold">
                  Reserva · Vínculo Canônico
                </span>
                <span className="text-[10px] font-mono text-neutral-400">Piloto de Testes</span>
              </div>

              {lineupStatus.reserveDriver ? (
                <div className="flex items-center gap-3">
                  <div className="w-16 h-20 rounded-lg overflow-hidden border border-neutral-800 bg-neutral-950 shrink-0">
                    <img
                      src={getLineupPortrait(lineupStatus.reserveDriver)}
                      alt={lineupStatus.reserveDriver.nome}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h5 className="font-bold text-sm text-white truncate">
                      {lineupStatus.reserveDriver.nome}
                    </h5>
                    <div className="flex items-center gap-2 text-xs font-mono text-neutral-400">
                      <Badge
                        variant="outline"
                        className="text-[10px] py-0 px-1 border-amber-500/40 text-amber-300"
                      >
                        {lineupStatus.reserveDriver.sigla}
                      </Badge>
                      <span>{lineupStatus.reserveDriver.pais}</span>
                      <strong className="text-amber-400 font-bold">
                        OVR {lineupStatus.reserveDriver.overall}
                      </strong>
                    </div>
                    {onSelectDriver && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] px-2 text-amber-400 hover:text-amber-300"
                        onClick={() => onSelectDriver(lineupStatus.reserveDriver!)}
                      >
                        Ver Ficha do Piloto →
                      </Button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-neutral-400 space-y-1">
                  <p className="font-semibold text-neutral-300">
                    {seatLabels?.reserve ?? 'Sem piloto reserva vinculado'}
                  </p>
                  {!seatLabels?.reserve && (
                    <p className="text-[11px] text-neutral-500">
                      {lineupStatus.lineupState === 'CATALOG_BASELINE'
                        ? 'Inicie uma carreira para vincular pilotos.'
                        : 'Equipe sem piloto reserva contratado no momento.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* 3. CARACTERÍSTICAS TÉCNICAS (8 ATRIBUTOS CANÔNICOS) */}
        <TabsContent value="car" className="space-y-4 pt-2">
          <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 flex items-center justify-between text-xs">
            <span className="text-neutral-400">Referência do Monoposto:</span>
            <span className="font-mono text-white">
              {carreiraEfetiva ? 'Atributos Base do Regulamento 2026' : 'Catálogo Canônico Base'}
            </span>
          </div>

          {/* Seção AI-TEAM-ANNUAL-DEV-01: Evolução da última temporada para equipes IA */}
          {lastAnnualDev && !isUserTeam && (
            <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/60 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-300">
                  Evolução da Última Temporada ({lastAnnualDev.seasonYear})
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    'font-mono text-[10px]',
                    lastAnnualDev.averageDelta > 0
                      ? 'text-emerald-400 border-emerald-500/40 bg-emerald-950/20'
                      : lastAnnualDev.averageDelta < 0
                        ? 'text-rose-400 border-rose-500/40 bg-rose-950/20'
                        : 'text-neutral-400 border-neutral-700',
                  )}
                >
                  Delta Médio:{' '}
                  {lastAnnualDev.averageDelta > 0
                    ? `+${lastAnnualDev.averageDelta}`
                    : lastAnnualDev.averageDelta}{' '}
                  pts
                </Badge>
              </div>

              <p className="text-xs text-neutral-400 font-sans italic">
                "
                {lastAnnualDev.reasonSummary ||
                  'Ajustes no monoposto executados durante a entressafra.'}
                "
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                {CAR_BASELINE_SPECS.map(({ key, label }) => {
                  const delta = lastAnnualDev.deltas?.[key] ?? 0
                  return (
                    <div
                      key={key}
                      className="p-2 rounded-lg bg-neutral-950/80 border border-neutral-800/80 text-[11px] flex items-center justify-between"
                    >
                      <span className="text-neutral-400 truncate pr-1">{label}</span>
                      <span
                        className={cn(
                          'font-mono font-bold shrink-0',
                          delta > 0
                            ? 'text-emerald-400'
                            : delta < 0
                              ? 'text-rose-400'
                              : 'text-neutral-500',
                        )}
                      >
                        {delta > 0 ? `+${delta}` : delta === 0 ? '0' : delta}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {CAR_BASELINE_SPECS.map(({ key, label, icon }) => {
              const baseValue = (effectiveBaseline as unknown as Record<string, number>)[key] ?? 70
              return (
                <div
                  key={key}
                  className="p-3.5 rounded-xl border border-neutral-800 bg-neutral-950/70 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-neutral-300 inline-flex items-center gap-1.5">
                      <span>{icon}</span> {label}
                    </span>
                    <span className="font-mono font-bold text-red-400 text-sm">{baseValue}</span>
                  </div>
                  <Progress value={baseValue} className="h-1.5 bg-neutral-800" />
                </div>
              )
            })}
          </div>

          <p className="text-[11px] text-neutral-500 font-mono text-center pt-1">
            * Valores de 0 a 100 extraídos da telemetria oficial do construtor. Durante a temporada,
            projetos de P&D aumentam os atributos efetivos sem sobregravar o baseline original.
          </p>
        </TabsContent>

        {/* 4. INSTALAÇÕES (9 NÍVEIS 1–5) */}
        <TabsContent value="facilities" className="space-y-4 pt-2">
          <div className="p-3 rounded-xl border border-neutral-800 bg-neutral-950/60 flex items-center justify-between text-xs">
            <span className="text-neutral-400">Infraestrutura Operacional:</span>
            <span className="font-mono text-emerald-400">
              {isUserTeam ? 'Níveis Efetivos da Carreira' : 'Estrutura Canônica de Fábrica'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {FACILITY_SPECS.map(({ key, label, facilityCode }) => {
              const level = (effectiveFacilities as unknown as Record<string, number>)[key] ?? 3
              const photo = assetsResolver.facility(facilityCode)
              return (
                <div
                  key={key}
                  className="rounded-xl border border-neutral-800 bg-neutral-950/80 overflow-hidden flex flex-col justify-between"
                >
                  <div className="h-20 w-full overflow-hidden bg-neutral-900 relative">
                    <img
                      src={photo}
                      alt={label}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                    <div className="absolute top-2 right-2 bg-black/80 px-2 py-0.5 rounded text-[11px] font-mono font-bold text-white border border-neutral-700">
                      Nv. {level}/5
                    </div>
                  </div>
                  <div className="p-3 space-y-1">
                    <h5 className="font-bold text-xs text-white truncate">{label}</h5>
                    <div className="flex gap-1">
                      {[1, 2, 3, 4, 5].map((dot) => (
                        <span
                          key={dot}
                          className={cn(
                            'h-1.5 flex-1 rounded-full',
                            dot <= level ? 'bg-red-500' : 'bg-neutral-800',
                          )}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </TabsContent>

        {/* 5. INFORMAÇÕES ESPORTIVAS E FINANCEIRAS */}
        <TabsContent value="sports" className="space-y-4 pt-2">
          {carreiraEfetiva ? (
            <div className="space-y-4">
              {/* Painel Esportivo na Temporada */}
              <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-red-400">
                    Desempenho no Campeonato de Construtores ({carreiraEfetiva.current_year || 2026}
                    )
                  </h4>
                  {liveStanding && (
                    <Badge
                      variant="outline"
                      className="font-mono text-[10px] text-amber-400 border-amber-500/40"
                    >
                      {liveStanding.points} Pontos
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 text-center font-mono">
                  <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800">
                    <span className="text-[10px] text-neutral-400 block">Pontos</span>
                    <strong className="text-xl font-bold text-white">
                      {liveStanding ? liveStanding.points : 0}
                    </strong>
                  </div>
                  <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800">
                    <span className="text-[10px] text-neutral-400 block">Vitórias</span>
                    <strong className="text-xl font-bold text-emerald-400">
                      {liveStanding ? liveStanding.wins : 0}
                    </strong>
                  </div>
                  <div className="p-3 rounded-lg bg-neutral-900 border border-neutral-800">
                    <span className="text-[10px] text-neutral-400 block">Pódios</span>
                    <strong className="text-xl font-bold text-blue-400">
                      {liveStanding ? liveStanding.podiums : 0}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Informações Financeiras (APENAS COM AUTORIZAÇÃO / EQUIPE DO USUÁRIO) */}
              {isUserTeam && careerState ? (
                <div className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      Situação Financeira Autorizada (Equipe do Usuário)
                    </h4>
                    <Badge className="bg-emerald-600 text-white text-[10px]">
                      Acesso Autorizado
                    </Badge>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs font-mono">
                    <div className="p-3 rounded-lg bg-neutral-950 border border-neutral-800">
                      <span className="text-neutral-400 block text-[10px]">Saldo em Caixa</span>
                      <strong className="text-emerald-400 text-base">
                        ${(careerState.cash_balance / 1_000_000).toFixed(2)}M
                      </strong>
                    </div>
                    <div className="p-3 rounded-lg bg-neutral-950 border border-neutral-800">
                      <span className="text-neutral-400 block text-[10px]">Teto Gasto</span>
                      <strong className="text-white text-base">
                        ${((careerState.cost_cap_spent || 0) / 1_000_000).toFixed(2)}M
                      </strong>
                    </div>
                    <div className="p-3 rounded-lg bg-neutral-950 border border-neutral-800">
                      <span className="text-neutral-400 block text-[10px]">Moral da Equipe</span>
                      <strong className="text-blue-400 text-base">
                        {careerState.team_morale || 75}%
                      </strong>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-4 rounded-xl border border-neutral-800 bg-neutral-950/80 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                        Situação Financeira Regulamentar (FIA)
                      </h4>
                      {(() => {
                        const aiWallet = careerState?.contracts_ledger?.aiWallets?.[team.id]
                        const status = aiWallet?.financialStatus || 'HEALTHY'
                        if (status === 'HEALTHY') {
                          return (
                            <Badge className="bg-emerald-600 text-white text-[10px]">
                              Saudável
                            </Badge>
                          )
                        } else if (status === 'WATCH') {
                          return (
                            <Badge className="bg-yellow-600 text-white text-[10px]">Atenção</Badge>
                          )
                        } else if (status === 'DISTRESSED') {
                          return (
                            <Badge className="bg-orange-600 text-white text-[10px]">
                              Pressionada
                            </Badge>
                          )
                        } else if (status === 'INSOLVENT') {
                          return (
                            <Badge className="bg-red-600 text-white text-[10px]">Insolvente</Badge>
                          )
                        } else if (status === 'RECOVERY') {
                          return (
                            <Badge className="bg-purple-600 text-white text-[10px]">
                              Recuperação
                            </Badge>
                          )
                        } else if (status === 'FAILED') {
                          return (
                            <Badge className="bg-rose-950 text-rose-300 border border-rose-800 text-[10px]">
                              Administração Judicial
                            </Badge>
                          )
                        }
                        return (
                          <Badge variant="outline" className="text-[10px]">
                            Estável
                          </Badge>
                        )
                      })()}
                    </div>
                    <div className="p-3 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-400 flex items-start gap-2.5">
                      <Shield className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
                      <div>
                        <strong className="text-white font-semibold">
                          Classificação Pública de Solvência FIA:
                        </strong>{' '}
                        {(() => {
                          const aiWallet = careerState?.contracts_ledger?.aiWallets?.[team.id]
                          const status = aiWallet?.financialStatus || 'HEALTHY'
                          if (status === 'HEALTHY') {
                            return 'A equipe opera com solvência adequada, fluxo de caixa regular e sem restrições regulamentares de gastos.'
                          } else if (status === 'WATCH') {
                            return 'A FIA monitora a liquidez da construtora. Medidas de contenção de despesas discricionárias foram iniciadas preventivamente.'
                          } else if (status === 'DISTRESSED') {
                            return 'Pressão de caixa relevante: novos investimentos discricionários e programas opcionais estão congelados.'
                          } else if (status === 'INSOLVENT' || status === 'RECOVERY') {
                            return 'Equipe em plano de recuperação e refinanciamento de crédito para garantir continuidade nas etapas.'
                          } else if (status === 'FAILED') {
                            return 'Regime especial de administração técnica: investimentos congelados e operação focada exclusivamente em cumprir a temporada.'
                          }
                          return 'Equipe com indicadores operacionais em conformidade com as diretrizes financeiras.'
                        })()}
                        <p className="text-[11px] text-neutral-500 pt-1.5 font-sans">
                          * Dados fiscais analíticos, saldos exatos de caixa e contratos privados
                          permanecem restritos sob sigilo regulamentar FIA.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="p-8 text-center rounded-xl border border-neutral-800 bg-neutral-950/60 space-y-2">
              <Trophy className="w-8 h-8 text-neutral-500 mx-auto" />
              <p className="text-xs font-bold text-neutral-300">
                Ficha no Modo Catálogo Independente
              </p>
              <p className="text-[11px] text-neutral-500 max-w-md mx-auto">
                Pontuações, vitórias e finanças dependem do contexto de uma carreira em andamento.
                Nenhum dado desportivo fictício é inserido no catálogo público.
              </p>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {onClose && (
        <div className="flex justify-end pt-2">
          <Button variant="outline" size="sm" onClick={onClose}>
            Fechar Ficha
          </Button>
        </div>
      )}
    </div>
  )
}
