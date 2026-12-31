import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Trophy,
  Users,
  Wrench,
  Lightbulb,
  CircleDot,
  Building2,
  DollarSign,
  RefreshCw,
  UserRound,
  Shield,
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
import { driverMoraleService, intentLabel } from '@/services/driverMoraleService'
import type { DriverMorale } from '@/services/driverMoraleService'
import { detectRecoverableSession } from '@/services/seasonEventResultsService'
import { canonicalDriversRawData } from '@/data/driversData'
import pb from '@/lib/pocketbase/client'
import { teams, engines, circuits, findCanonicalDriver, type Driver } from '@/data/game'
import { assets, DRIVER_PORTRAIT_PLACEHOLDER } from '@/lib/assets'
import { assetsResolver, TEAM_PLACEHOLDER } from '@/services/assetsResolver'
import { circuitPhotoUrl } from '@/data/circuitCalendarData'
import TeamDossier from '@/components/team/TeamDossier'
// APEX201-FICHA-PILOTO-01 (WIRE-UP): a Central da Equipe abre a ficha
// consolidada (DriverProfileDialog) em vez do DriverDossier antigo — o
// componente antigo permanece no código, apenas deixa de ser aberto aqui.
import { DriverProfileDialog } from '@/components/team/DriverProfileDialog'
import type {
  DossierTeamData,
  DossierDriverData,
  DossierDriverLine,
  DossierContribution,
} from '@/components/team/dossierTypes'
import { Button } from '@/components/ui/button'
import { toast } from 'sonner'
import { useAuth } from '@/contexts/AuthContext'

/**
 * APEX201-UX-02 — PRANCHA 02.01: Central da Equipe.
 * Redesign de apresentação: toda a lógica (carreira ativa, escalação
 * LINEUP-SINGLE-SOURCE-01, fluxo RACE-LIVE-01) é preservada; o que muda
 * é o layout (painel de identidade + monoposto + indicadores 2×2, faixa
 * de departamentos, Próximo Desafio, Cockpits, Campeonatos e Alertas) e
 * as fichas (TeamDossier/DriverDossier no lugar dos diálogos antigos).
 */

type CanonicalDriver = ReturnType<typeof findCanonicalDriver>

interface DriverStandingRow {
  driverId?: string
  driver_id?: string
  teamId?: string
  team_id?: string
  points?: number
}

function fmtMoney(valor: number): string {
  return `$${(valor / 1_000_000).toFixed(1)}M`
}

function siglaDe(nome: string): string {
  const partes = nome.trim().split(/\s+/)
  if (partes.length === 1) return partes[0].slice(0, 3).toUpperCase()
  const iniciais =
    (partes[0][0] ?? '') +
    partes
      .slice(1)
      .map((p) => p[0] ?? '')
      .join('')
  return iniciais.slice(0, 3).toUpperCase()
}

/** Foto panorâmica oficial do circuito (repo canônico da 2.01). Falha → "Foto indisponível". */
function FotoCircuito({ circuitoId, nome }: { circuitoId?: string; nome?: string }) {
  const [falhou, setFalhou] = useState(false)
  const url = circuitoId ? circuitPhotoUrl(certId(circuitoId)) : null
  if (!url || falhou) {
    return <span className="apx2ce-gp-foto-vazio">Foto indisponível</span>
  }
  return (
    <img
      src={url}
      alt={`Foto panorâmica do circuito ${nome ?? ''}`}
      loading="lazy"
      onError={() => setFalhou(true)}
    />
  )
}

function certId(id: string): string {
  return id
}

interface AlertaItem {
  severidade: 'critical' | 'warning' | 'info'
  titulo: string
  detalhe: string
  irPara: string
}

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
  const [moraleBoard, setMoraleBoard] = useState<DriverMorale[]>([])
  const [condicaoPorCarro, setCondicaoPorCarro] = useState<Map<string, number>>(new Map())
  const [loading, setLoading] = useState(true)
  const [dossierEquipeAberta, setDossierEquipeAberta] = useState(false)
  const [dossierPilotoId, setDossierPilotoId] = useState<string | null>(null)
  const [fichaPiloto, setFichaPiloto] = useState<Driver | null>(null)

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

      // ESCOPO-ALERTA-01: só os componentes da equipe gerenciada pela carreira —
      // sem o filtro, os alertas de desgaste contavam peças do grid inteiro.
      const comps = await teamManagementService.getCarComponents(
        activeCareer.id,
        activeCareer.managed_team_id,
        { omitHistory: false },
      )
      setComponents(comps)

      // Condição média dos componentes instalados, por carro (car_index 1/2) —
      // mesma fonte usada pela página Carro; falha é não bloqueante.
      try {
        const mapa = new Map<string, number>()
        for (const idx of [1, 2]) {
          const doCarro = comps.filter(
            (c) => c.is_installed && Number(c.car_index) === idx && c.condition_pct != null,
          )
          if (doCarro.length > 0) {
            const media =
              doCarro.reduce((acc, c) => acc + (Number(c.condition_pct) || 0), 0) / doCarro.length
            mapa.set(String(idx), media)
          }
        }
        setCondicaoPorCarro(mapa)
      } catch (condErr) {
        console.warn('[APEX201-UX-02] não foi possível calcular a condição por carro:', condErr)
      }

      const projs = await teamManagementService.getRDProjects(activeCareer.id)
      setRdProjects(projs)

      // DRIVER-MORALE-UI: painel de moral dos pilotos — é calculado pela mesma
      // via que a página /equipe/pilotos (computeMoraleBoard com standings
      // oficiais); a falha é não bloqueante e o painel fica "Indisponível".
      try {
        const seasonRec = await pb
          .collection('seasons')
          .getFirstListItem<{ drivers_standings?: unknown[] }>(
            `career_id = "${activeCareer.id}" && year = ${activeCareer.current_year}`,
          )
        const standings = (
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
        const ano = Number(activeCareer.current_year) || 2026
        const vigentes = (await driverMarketService.listContracts(activeCareer.id)).filter(
          (ct) =>
            ct.team_id === activeCareer.managed_team_id &&
            ct.contract_status === 'ACTIVE' &&
            Number(ct.start_season) <= ano &&
            Number(ct.end_season) >= ano,
        )
        const board = driverMoraleService.computeMoraleBoard({
          career: activeCareer,
          seasonYear: ano,
          teamMorale: Number((activeState as { team_morale?: number }).team_morale) || 0,
          contracts: vigentes.map((ct) => ({
            driver_id: ct.driver_id,
            team_id: ct.team_id,
            role: ct.role,
            salary_annual: ct.salary_annual,
            end_season: ct.end_season,
            start_season: ct.start_season,
          })),
          standings,
          teamId: activeCareer.managed_team_id,
        })
        setMoraleBoard(board)
      } catch (moraleErr) {
        console.warn('[APEX201-UX-02] não foi possível calcular a moral dos pilotos:', moraleErr)
        setMoraleBoard([])
      }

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Fichas fecham com Escape
  useEffect(() => {
    if (!dossierEquipeAberta && !dossierPilotoId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDossierEquipeAberta(false)
        setDossierPilotoId(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dossierEquipeAberta, dossierPilotoId])

  if (loading || !career || !state || !season) {
    return (
      <div className="apx2ce-page">
        <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
          <RefreshCw className="w-8 h-8 animate-spin text-primary" />
          <p className="text-muted-foreground">Carregando dados da equipe...</p>
        </div>
      </div>
    )
  }

  const managedTeam = teams.find((t) => t.id === career.managed_team_id)
  const currentYear = career.current_year || 2026

  const managedTeamContracts = contracts.filter((c) => c.team_id === career.managed_team_id)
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
  // Reserva: contrato ativo vigente que não é titular (mesma fonte: driver_contracts).
  const reservaContract = managedTeamContracts.find(
    (c) =>
      c.contract_status === 'ACTIVE' &&
      c.role !== 'PRIMARY_1' &&
      c.role !== 'PRIMARY_2' &&
      c.start_season <= currentYear &&
      c.end_season >= currentYear,
  )

  const managedTeamConfig = career.teams_config_frozen?.find(
    (tc) => tc.teamId === career.managed_team_id,
  )

  // LINEUP-SINGLE-SOURCE-01 (GRUPO C): a ORDEM importa. O contrato ACTIVE decide;
  // o ledger é espelho derivado e só entra quando não há contrato algum para a
  // equipe; a config congelada é o último recurso (retrato da fundação).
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
  const reservaDriver = findCanonicalDriver(reservaContract?.driver_id)

  // OVR DA EQUIPE = média do overall dos dois titulares. `null` quando não há
  // titular identificável — a tela então mostra "— Sem titulares", nunca 0.
  const ovrEquipe = (() => {
    const notas: number[] = []
    for (const d of [d1, d2]) {
      const ovr = Number((d as { overall?: number } | undefined)?.overall)
      if (Number.isFinite(ovr) && ovr > 0) notas.push(ovr)
    }
    if (notas.length === 0) return null
    return Math.round(notas.reduce((a, b) => a + b, 0) / notas.length)
  })()

  const salaryD1 =
    activeDriver1Contract?.salary_annual ??
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver1?.salaryAnnual) ??
    (d1 ? Math.round(d1.overall * 160_000) : 12_000_000)
  const salaryD2 =
    activeDriver2Contract?.salary_annual ??
    (temContratosDaEquipe ? undefined : state.contracts_ledger?.driver2?.salaryAnnual) ??
    (d2 ? Math.round(d2.overall * 140_000) : 8_000_000)

  const eng = engines.find((e) => e.id === state.contracts_ledger?.engineSupplier?.engineId)

  // Próximo evento: rodada atual ou primeiro não completado (mantido do hub original).
  const currentEvent =
    events.find((ev) => ev.round === season.current_round && ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.status !== 'COMPLETED') ||
    events.find((ev) => ev.round === season.current_round) ||
    events[0]
  const currentCircuit = circuits.find((c) => c.id === currentEvent?.circuit_id)

  // Classificações OFICIAIS — exibidas como estão, nunca recalculadas.
  const teamStanding = season.constructors_standings?.find(
    (cs) => cs.teamId === career.managed_team_id,
  )
  const teamPosition =
    (season.constructors_standings?.findIndex((cs) => cs.teamId === career.managed_team_id) ?? -1) +
    1
  const winsEquipe = teamStanding ? ((teamStanding as unknown as { wins?: number }).wins ?? 0) : 0
  const driversStandings: DriverStandingRow[] =
    (season as unknown as { drivers_standings?: DriverStandingRow[] }).drivers_standings ?? []
  const temporadaIniciada =
    (season.constructors_standings?.length ?? 0) > 0 || driversStandings.length > 0

  // Homologação de resultados: um evento conta como corrido apenas quando o
  // payload `results` traz `homologatedResult`/`raceResults` (mesmo critério do
  // seasonEventResultsService) — pontos zerados NÃO significam ausência de
  // resultado oficial.
  const temporadaComResultados = events.some((ev) => {
    const r = (ev.results || {}) as Record<string, unknown>
    return Boolean(r.homologatedResult || r.raceResults)
  })

  const classificacaoPiloto = (driverId: string) => {
    const idx = driversStandings.findIndex((s) => (s.driverId ?? s.driver_id) === driverId)
    if (idx < 0) return undefined
    return { posicao: idx + 1, pontos: driversStandings[idx].points ?? 0 }
  }

  const avgCondition =
    components.length > 0
      ? Math.round(components.reduce((acc, c) => acc + c.condition_pct, 0) / components.length)
      : 100

  // RACE-LIVE-01: Preparação → Painel da Corrida (/temporada/corrida-live/:eventId).
  // A oficialização ocorre somente após a chegada, no painel ao vivo.
  const handleAdvanceRound = async () => {
    if (!currentEvent) {
      toast.info('Temporada sem etapa pendente.')
      return
    }
    navigate(`/temporada/corrida-live/${currentEvent.id}`)
  }

  const isForeignCareer = !!(user && career && career.user_id !== user.id)
  const corEquipe =
    (managedTeam as unknown as { corPrimaria?: string } | undefined)?.corPrimaria ?? '#FF183B'
  const baseEquipe = (managedTeam as unknown as { base?: string } | undefined)?.base
  const statusCarreiraRaw = (career as unknown as { status?: string } | undefined)?.status
  const statusCarreira = statusCarreiraRaw
    ? statusCarreiraRaw === 'ACTIVE'
      ? 'Ativa'
      : statusCarreiraRaw
    : undefined
  const plano = (user as unknown as { plan?: string } | undefined)?.plan
  const planoPremium = !!plano && plano.toLowerCase() === 'premium'

  // Rótulo real: o modelo de evento só conhece SCHEDULED | COMPLETED | RECOVERABLE.
  // "Continuar" existe quando há sessão EM ANDAMENTO detectável — checkpoint de
  // corrida/sprint válido (WE-STATE-PERSIST-01) ou fim de semana já iniciado
  // (weekendProgress além do briefing). Mesma leitura que o Hub do Fim de
  // Semana usa; nenhuma mudança de navegação ou fluxo — só o rótulo.
  const fimDeSemanaEmAndamento = (() => {
    if (!currentEvent || currentEvent.status === 'COMPLETED') return false
    if (detectRecoverableSession(currentEvent, career)) return true
    const progresso = (
      (currentEvent.results || {}) as { weekendProgress?: { currentStage?: string } }
    ).weekendProgress
    if (!progresso?.currentStage) return false
    return progresso.currentStage !== 'BRIEFING'
  })()
  const rotuloAcao = fimDeSemanaEmAndamento ? 'Continuar Fim de Semana' : 'Iniciar Fim de Semana'
  const formatoFds =
    (currentEvent as unknown as { format?: string; weekend_format?: string } | undefined)?.format ??
    (currentEvent as unknown as { weekend_format?: string } | undefined)?.weekend_format
  const etiquetaFormato = formatoFds
    ? formatoFds.toUpperCase().includes('SPRINT')
      ? 'Fim de semana com Sprint'
      : formatoFds
    : null
  const progressoPct =
    season.total_rounds > 0
      ? Math.max(0, Math.min(100, (season.current_round / season.total_rounds) * 100))
      : 0

  // ---------- Dados das fichas (02.02 / 02.03) ----------
  const linhaPiloto = (drv: CanonicalDriver, funcao: string): DossierDriverLine | null => {
    if (!drv) return null
    return {
      id: drv.id,
      nome: drv.nome,
      sigla: siglaDe(drv.nome),
      pais: drv.pais ?? '—',
      retrato: assetsResolver.driver(drv.id),
      funcao,
      ovr: drv.overall,
      campeonato: classificacaoPiloto(drv.id),
      campeonatoIndisponivel: temporadaIniciada ? undefined : 'Temporada ainda não iniciada',
    }
  }

  const pilotosCatalogo: {
    drv: CanonicalDriver
    funcao: string
    contrato?: DriverContractRecord
  }[] = [
    { drv: d1, funcao: 'Titular — Carro 1', contrato: activeDriver1Contract },
    { drv: d2, funcao: 'Titular — Carro 2', contrato: activeDriver2Contract },
    { drv: reservaDriver, funcao: 'Reserva', contrato: reservaContract },
  ]

  const contribuicaoEquipe: DossierContribution[] = (() => {
    if (!temporadaIniciada) return []
    const linhas = pilotosCatalogo.filter((p) => p.drv)
    const pontosPorPiloto = linhas.map((p) => {
      const standing = driversStandings.find((s) => (s.driverId ?? s.driver_id) === p.drv!.id)
      // Se a classificação oficial informa a equipe da pontuação, só conta o
      // que foi marcado POR esta equipe (trocas não inflam a contribuição).
      const equipeDoStanding = standing?.teamId ?? standing?.team_id
      const pontos =
        equipeDoStanding && equipeDoStanding !== career.managed_team_id
          ? 0
          : (standing?.points ?? 0)
      return { pilotoId: p.drv!.id, pilotoNome: p.drv!.nome, pontos }
    })
    const maior = Math.max(1, ...pontosPorPiloto.map((p) => p.pontos))
    return pontosPorPiloto.map((p) => ({ ...p, maxPontos: maior }))
  })()

  const teamDossierDados: DossierTeamData | null = managedTeam
    ? {
        id: managedTeam.id,
        nome: managedTeam.nome,
        sigla: managedTeam.codigo || siglaDe(managedTeam.nome),
        nacionalidade: managedTeam.pais ?? '—',
        emblema: assetsResolver.teamEmblem(managedTeam.id),
        corPrimaria: corEquipe,
        gerenciada: true,
        vitorias: winsEquipe,
        temporada: {
          ano: currentYear,
          etapaAtual: season.current_round,
          etapasTotal: season.total_rounds,
        },
        construtores:
          teamPosition > 0
            ? { posicao: teamPosition, pontos: teamStanding?.points ?? 0 }
            : { naoIniciada: 'Temporada ainda não iniciada' },
        escalacao: [
          linhaPiloto(d1, 'Titular — Carro 1'),
          linhaPiloto(d2, 'Titular — Carro 2'),
        ].filter((l): l is DossierDriverLine => l !== null),
        reserva: linhaPiloto(reservaDriver, 'Reserva'),
        contribuicao: contribuicaoEquipe,
        onAbrirPiloto: (id) => setDossierPilotoId(id),
      }
    : null

  // WIRE-UP FICHA-PILOTO-01: o driverDossierDados antigo (alimentava o
  // DriverDossier) foi removido — a ficha consolidada resolve atributos,
  // moral e contratos a partir de driver + career + careerState + contracts.
  // O driver da ficha é resolvido do MESMO catálogo canônico que alimentava
  // o DriverDossier (findCanonicalDriver), por todos os pontos que
  // setDossierPilotoId (cockpits 942, TeamDossier 482).
  const fichaPilotoDados: Driver | null = (() => {
    if (!dossierPilotoId) return null
    return findCanonicalDriver(dossierPilotoId)
  })()

  // ---------- Alertas reais (sem situações fictícias) ----------
  const alertas: AlertaItem[] = []
  if (state.cash_balance < 0) {
    alertas.push({
      severidade: 'critical',
      titulo: 'Caixa negativo',
      detalhe: `Saldo atual: ${fmtMoney(state.cash_balance)}`,
      irPara: '/equipe/financas',
    })
  }
  const capRatio = state.cost_cap_budget > 0 ? state.cost_cap_spent / state.cost_cap_budget : 0
  if (capRatio > 0.9) {
    alertas.push({
      severidade: 'critical',
      titulo: 'Teto orçamentário em risco',
      detalhe: `${Math.round(capRatio * 100)}% do teto já consumido`,
      irPara: '/equipe/financas',
    })
  } else if (capRatio > 0.75) {
    alertas.push({
      severidade: 'warning',
      titulo: 'Teto orçamentário em atenção',
      detalhe: `${Math.round(capRatio * 100)}% do teto já consumido`,
      irPara: '/equipe/financas',
    })
  }
  const pecasDesgastadas = components.filter((c) => c.condition_pct < 40)
  if (pecasDesgastadas.length > 0) {
    alertas.push({
      severidade: 'warning',
      titulo: 'Componente com desgaste elevado',
      detalhe: `${pecasDesgastadas.length} peça(s) abaixo de 40% de condição`,
      irPara: '/equipe/carro',
    })
  }
  const contratosVencendo = managedTeamContracts.filter(
    (c) => c.contract_status === 'ACTIVE' && c.end_season === currentYear,
  )
  for (const c of contratosVencendo.slice(0, 2)) {
    const nome = findCanonicalDriver(c.driver_id)?.nome ?? 'Piloto'
    alertas.push({
      severidade: 'warning',
      titulo: 'Contrato próximo do vencimento',
      detalhe: `${nome} — vigência até ${c.end_season}`,
      irPara: '/equipe/pilotos',
    })
  }
  // PU a revisar: unidades instaladas por carro com condição abaixo do corte
  // usado na página Carro (40%).
  const pusCriticas = components.filter(
    (c) => c.component_type === 'engine' && c.is_installed && c.condition_pct < 40,
  )
  if (pusCriticas.length > 0) {
    alertas.push({
      severidade: 'critical',
      titulo: 'Unidade de Potência a revisar',
      detalhe: `${pusCriticas.length} PU(s) instalada(s) abaixo de 40% de condição`,
      irPara: '/equipe/carro',
    })
  }
  // P&D: projeto(s) concluído(s) aguardando leitura do resultado.
  const projetosConcluidos = rdProjects.filter((p) => p.status === 'COMPLETED')
  if (projetosConcluidos.length > 0) {
    alertas.push({
      severidade: 'info',
      titulo: 'Projeto de P&D concluído',
      detalhe:
        projetosConcluidos.length === 1
          ? `${projetosConcluidos[0].name} está pronto para avaliação`
          : `${projetosConcluidos.length} projetos concluídos aguardam avaliação`,
      irPara: '/equipe/projetos',
    })
  }
  // Pendência financeira: dívidas do ledger ainda não liquidadas.
  const dividasAbertas = (state.contracts_ledger?.debts ?? []).filter(
    (d) => d.status !== 'PAID' && d.status !== 'SETTLED' && d.remainingDebtUsd > 0,
  )
  if (dividasAbertas.length > 0) {
    const totalDividas = dividasAbertas.reduce((acc, d) => acc + d.remainingDebtUsd, 0)
    alertas.push({
      severidade: 'warning',
      titulo: 'Pendência financeira em aberto',
      detalhe: `${dividasAbertas.length} obrigação(ões) — saldo devedor de ${fmtMoney(totalDividas)}`,
      irPara: '/equipe/financas',
    })
  }

  const departamentos = [
    {
      to: '/equipe/pilotos',
      icone: Users,
      titulo: 'Pilotos & Contratos',
      desc: 'Escalação, negociações e contratos',
      indicador: `${managedTeamContracts.filter((c) => c.contract_status === 'ACTIVE').length} contrato(s) ativo(s)`,
    },
    {
      to: '/equipe/carro',
      icone: Wrench,
      titulo: 'Carro & Desgaste',
      desc: 'Componentes, aero e confiabilidade',
      indicador: `Condição média: ${avgCondition}%`,
    },
    {
      to: '/equipe/pneus',
      icone: CircleDot,
      titulo: 'Engenharia de Pneus',
      desc: 'Compostos, estoque, testes e estratégia',
      indicador: 'Pista, jogos, testes e comparador',
    },
    {
      to: '/equipe/projetos',
      icone: Lightbulb,
      titulo: 'P&D / Projetos',
      desc: 'Pesquisa e desenvolvimento',
      indicador: `${rdProjects.length} projeto(s) em carteira`,
    },
    {
      to: '/equipe/instalacoes',
      icone: Building2,
      titulo: 'Instalações QG',
      desc: 'Estruturas da fábrica',
      indicador: '9 estruturas mapeadas',
    },
    {
      to: '/equipe/financas',
      icone: DollarSign,
      titulo: 'Finanças & Teto',
      desc: 'Caixa, patrocínios e teto orçamentário',
      indicador: `Caixa: ${fmtMoney(state.cash_balance)}`,
    },
  ]

  const tetoRestante = state.cost_cap_budget - state.cost_cap_spent
  const corTeto =
    capRatio > 0.9 ? 'apx2ce-v-red' : capRatio > 0.75 ? 'apx2ce-v-amber' : 'apx2ce-v-green'
  const corMoral =
    state.team_morale >= 70
      ? 'apx2ce-v-green'
      : state.team_morale >= 45
        ? 'apx2ce-v-yellow'
        : 'apx2ce-v-red'

  return (
    <div className="apx2ce-page">
      <div className="apx2ce-shell">
        {isForeignCareer && (
          <div className="apx2ce-admin-note p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 flex items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Shield className="w-4 h-4 text-rose-400" />
              <span className="p-1 rounded bg-rose-500/30 text-rose-200 font-bold uppercase text-[10px]">
                Modo Administrador
              </span>
              <span>
                Carreira pertencente ao usuário <strong>{career.user_id}</strong>. Ownership
                original preservado.
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/admin')}>
              Painel Geral
            </Button>
          </div>
        )}

        {/* ============ Cabeçalho ============ */}
        <header className="apx2ce-header">
          <div className="apx2ce-header-brand">
            <img className="apx2ce-logo" src={assets.branding.logo} alt="APEX GP Manager" />
            <span className="apx2ce-header-title">Central da Equipe</span>
          </div>
          <div className="apx2ce-header-actions">
            {planoPremium && <span className="apx2ce-plan">Premium</span>}
            <Link className="apx2ce-header-link" to="/minha-conta/plano">
              <UserRound size={14} aria-hidden="true" /> Meu Plano
            </Link>
            <span className="apx2ce-user">{user?.email ?? ''}</span>
          </div>
        </header>

        {/* ============ Painel principal: identidade + monoposto + indicadores ============ */}
        <section
          className="apx2ce-main"
          style={{ '--apx2ce-team': corEquipe } as CSSProperties}
          aria-label="Identidade e indicadores da equipe"
        >
          <div className="apx2ce-identity">
            <button
              type="button"
              className="apx2ce-emblem-btn"
              onClick={() => setDossierEquipeAberta(true)}
              aria-label={`Abrir ficha técnica da equipe ${managedTeam?.nome ?? ''}`}
            >
              <img
                src={assetsResolver.teamEmblem(managedTeam?.id ?? '')}
                alt={`Emblema da equipe ${managedTeam?.nome ?? ''}`}
                width={92}
                height={92}
                onError={(e) => {
                  e.currentTarget.src = TEAM_PLACEHOLDER
                }}
              />
            </button>
            <span className="apx2ce-kicker">Carreira {currentYear}</span>
            <button
              type="button"
              className="apx2ce-team-name"
              onClick={() => setDossierEquipeAberta(true)}
            >
              {managedTeam?.nome || 'Minha Equipe'}
            </button>
            <dl>
              <div className="apx2ce-row">
                <dt>Carreira ativa</dt>
                <dd>{career.name}</dd>
              </div>
              <div className="apx2ce-row">
                <dt>Etapa</dt>
                <dd>
                  {season.current_round} de {season.total_rounds}
                </dd>
              </div>
              <div className="apx2ce-row">
                <dt>Motor</dt>
                <dd>{eng?.nome || 'Unidade canônica'}</dd>
              </div>
              <div className="apx2ce-row">
                <dt>Base</dt>
                <dd>{baseEquipe || '—'}</dd>
              </div>
              <div className="apx2ce-row">
                <dt>Força regulamentar</dt>
                <dd>{career.managed_team_power_factor}%</dd>
              </div>
              {statusCarreira && (
                <div className="apx2ce-row">
                  <dt>Status</dt>
                  <dd>{statusCarreira}</dd>
                </div>
              )}
            </dl>
            <Link to="/carreiras" className="apx2ce-identity-link">
              Trocar de carreira
            </Link>
          </div>

          <div className="apx2ce-stage">
            <img
              className="apx2ce-car"
              src={assetsResolver.teamCar(managedTeam?.id ?? '')}
              alt={`Monoposto da equipe ${managedTeam?.nome ?? ''}`}
              width={520}
              height={228}
              onError={(e) => {
                e.currentTarget.src = TEAM_PLACEHOLDER
              }}
            />
            <span className="apx2ce-stage-caption">Carro da Temporada</span>
          </div>

          <div className="apx2ce-indicators">
            <div className="apx2ce-indicator">
              <dt>Caixa disponível</dt>
              <dd className={state.cash_balance < 0 ? 'apx2ce-v-red' : 'apx2ce-v-green'}>
                {fmtMoney(state.cash_balance)}
              </dd>
            </div>
            <div className="apx2ce-indicator">
              <dt>Teto orçamentário</dt>
              <dd className={corTeto}>
                {fmtMoney(tetoRestante)} <small>de {fmtMoney(state.cost_cap_budget)}</small>
              </dd>
            </div>
            <div className="apx2ce-indicator">
              <dt>Moral da equipe</dt>
              <dd className={corMoral}>{state.team_morale}%</dd>
            </div>
            {/* REL/OVR-EQUIPE (26/12/2026) — A TELA MOSTRAVA "— Indisponível".
                O dono pediu o número: "na pagina minha equipe o ovetall da equipe
                esta zerado". O dado SEMPRE existiu — `d1.overall` e `d2.overall`
                vêm do catálogo. Aqui é a média dos dois titulares, arredondada,
                que é o que "OVR da equipe" significa. Sem titular identificado,
                continua "—": nunca inventamos nota. */}
            <div className="apx2ce-indicator">
              <dt>OVR da equipe</dt>
              <dd>
                {ovrEquipe != null ? (
                  <>
                    {ovrEquipe}
                    <small>média dos titulares</small>
                  </>
                ) : (
                  <>
                    — <small>Sem titulares</small>
                  </>
                )}
              </dd>
            </div>
          </div>
        </section>

        {/* ============ Faixa de departamentos ============ */}
        <nav className="apx2ce-depts" aria-label="Departamentos da equipe">
          {departamentos.map((d) => {
            const Icone = d.icone
            return (
              <Link key={d.to} to={d.to} className="apx2ce-dept">
                <span className="apx2ce-dept-media apx2ce-dept-media--neutral">
                  <Icone aria-hidden="true" />
                </span>
                <span className="apx2ce-dept-body">
                  <span className="apx2ce-dept-title">{d.titulo}</span>
                  <span className="apx2ce-dept-desc">{d.desc}</span>
                  <span className="apx2ce-dept-indicator">{d.indicador}</span>
                </span>
              </Link>
            )
          })}
        </nav>

        {/* ============ (A) Próximo Desafio Oficial ============ */}
        <section className="apx2ce-panel apx2ce-next" aria-labelledby="apx2ce-next-title">
          <div className="apx2ce-panel-head">
            <h2 id="apx2ce-next-title" className="apx2ce-panel-title">
              <Trophy size={14} aria-hidden="true" /> Próximo Desafio Oficial
            </h2>
            <span className="apx2ce-tag">
              Etapa {season.current_round} de {season.total_rounds}
            </span>
          </div>
          <div className="apx2ce-gp">
            <figure className="apx2ce-gp-photo" key={currentCircuit?.id ?? 'sem-circuito'}>
              <FotoCircuito circuitoId={currentCircuit?.id} nome={currentEvent?.track_name} />
              <figcaption>Foto oficial do calendário</figcaption>
            </figure>
            <div>
              <h3 className="apx2ce-gp-name">{currentEvent?.track_name ?? 'Etapa a definir'}</h3>
              <p className="apx2ce-gp-meta">
                <span className="apx2ce-tag">{currentCircuit?.pais ?? '—'}</span>
                <span className="apx2ce-tag">{currentCircuit?.extensaoKm ?? '—'} km</span>
                <span className="apx2ce-tag">{currentCircuit?.voltas ?? '—'} voltas</span>
                <span className="apx2ce-tag">
                  Clima: {currentEvent?.weather?.condition || 'seco'}
                </span>
                <span className="apx2ce-tag">
                  Ar {currentEvent?.weather?.airTempC ?? 24}°C · Pista{' '}
                  {currentEvent?.weather?.trackTempC ?? 34}°C
                </span>
                {etiquetaFormato && (
                  <span
                    className={`apx2ce-tag${etiquetaFormato.includes('Sprint') ? ' apx2ce-tag--sprint' : ''}`}
                  >
                    {etiquetaFormato}
                  </span>
                )}
              </p>
              <div
                className="apx2ce-progress"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={season.total_rounds}
                aria-valuenow={season.current_round}
                aria-label="Progresso da temporada"
              >
                <div className="apx2ce-progress-track">
                  <div className="apx2ce-progress-fill" style={{ width: `${progressoPct}%` }} />
                </div>
                <p className="apx2ce-progress-label">
                  {season.current_round} de {season.total_rounds} etapas
                </p>
              </div>
              <div className="apx2ce-actions">
                <button
                  type="button"
                  className="apx2ce-btn apx2ce-btn--ghost"
                  onClick={() => navigate('/temporada')}
                >
                  Abrir Central da Temporada
                </button>
                <button
                  type="button"
                  className="apx2ce-btn"
                  disabled={season.status === 'COMPLETED'}
                  onClick={handleAdvanceRound}
                >
                  {season.status === 'COMPLETED' ? 'Temporada concluída' : rotuloAcao}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* ============ (B) Cockpits Titulares ============ */}
        <section className="apx2ce-panel apx2ce-cockpits" aria-labelledby="apx2ce-cockpits-title">
          <h2 id="apx2ce-cockpits-title" className="apx2ce-panel-title">
            Cockpits Titulares
          </h2>
          {[
            { rotulo: 'Carro 1', drv: d1, rawId: d1RawId, salario: salaryD1 },
            { rotulo: 'Carro 2', drv: d2, rawId: d2RawId, salario: salaryD2 },
          ].map((cockpit) => {
            const moral = cockpit.drv
              ? moraleBoard.find((m) => m.driverId === cockpit.drv!.id)
              : undefined
            const condCarro = cockpit.rawId
              ? condicaoPorCarro.get(String(cockpit.rawId))
              : undefined
            return (
              <button
                key={cockpit.rotulo}
                type="button"
                className="apx2ce-cockpit"
                onClick={() => cockpit.drv && setDossierPilotoId(cockpit.drv.id)}
                disabled={!cockpit.drv}
              >
                <img
                  className="apx2ce-portrait"
                  src={assetsResolver.driver(cockpit.drv?.id ?? cockpit.rawId)}
                  alt={cockpit.drv ? `Retrato do piloto ${cockpit.drv.nome}` : 'Cockpit sem piloto'}
                  width={56}
                  height={56}
                  onError={(e) => {
                    e.currentTarget.src = DRIVER_PORTRAIT_PLACEHOLDER
                  }}
                />
                <span className="apx2ce-cockpit-info">
                  <span className="apx2ce-cockpit-role">{cockpit.rotulo}</span>
                  <span className="apx2ce-cockpit-name">
                    {cockpit.drv?.nome ?? 'Cockpit vazio'}
                  </span>
                  <span className="apx2ce-cockpit-nat">{cockpit.drv?.pais ?? '—'}</span>
                </span>
                <span className="apx2ce-cockpit-ovr">
                  {cockpit.drv?.overall ?? '—'}
                  <small className="apx2ce-cockpit-salary">
                    <span className="apx2ce-cockpit-salary-label">salário</span>{' '}
                    {fmtMoney(cockpit.salario)}
                  </small>
                </span>
                {(moral || condCarro !== undefined) && (
                  <span className="apx2ce-cockpit-state">
                    {moral && (
                      <span
                        className={`apx2ce-cockpit-state--item apx2ce-moral-${moral.intent.toLowerCase()}`}
                        title={`Moral: ${moral.morale}/100 — ${moral.headline} (intenção: ${intentLabel(moral.intent)})`}
                      >
                        Moral: {moral.morale}/100 — {moral.headline}
                      </span>
                    )}
                    {condCarro !== undefined && (
                      <span
                        className={`apx2ce-cockpit-state--item apx2ce-cond-${condCarro < 40 ? 'critica' : condCarro < 70 ? 'baixa' : 'ok'}`}
                        title="Condição do monoposto deste carro"
                      >
                        Carro {Math.round(condCarro)}%
                      </span>
                    )}
                  </span>
                )}
              </button>
            )
          })}
        </section>

        {/* ============ (C) Campeonatos ============ */}
        <div className="apx2ce-champs-stack">
          <section className="apx2ce-panel apx2ce-champs" aria-labelledby="apx2ce-champs-title">
            <div className="apx2ce-panel-head">
              <h2 id="apx2ce-champs-title" className="apx2ce-panel-title">
                Campeonatos
              </h2>
              <Link className="apx2ce-btn apx2ce-btn--ghost" to="/temporada">
                Ver classificação completa
              </Link>
            </div>

            {/* Resumo — nunca a tabela integral: classificação completa fica na
             * Central da Temporada (/temporada). Leitura direta das standings
             * oficiais da temporada, sem recálculo. */}
            {!temporadaComResultados ? (
              <p className="apx2ce-empty">
                Temporada ainda sem resultados homologados — a classificação oficial aparece após a
                primeira corrida oficializada.
              </p>
            ) : (
              <>
                {/* Equipe gerenciada — posição oficial e pontos lidos direto da
                 * classificação de construtores da temporada (sem recálculo). */}
                <div className="apx2ce-champ-block">
                  <dl className="apx2ce-champ-summary">
                    <div className="apx2ce-champ-destaque">
                      <dt>Equipe</dt>
                      <dd>{managedTeam?.nome || 'Minha Equipe'}</dd>
                    </div>
                    <div>
                      <dt>Construtores</dt>
                      <dd>
                        {teamPosition > 0
                          ? `${teamPosition}º · ${teamStanding?.points ?? 0} pts`
                          : '—'}
                      </dd>
                    </div>
                  </dl>
                </div>

                <h3 className="apx2ce-champ-heading">Pilotos da equipe</h3>
                <div className="apx2ce-champ-block">
                  <dl className="apx2ce-champ-summary">
                    {[d1, d2].map((drv, idx) => {
                      if (!drv) return null
                      const cls = classificacaoPiloto(drv.id)
                      return (
                        <div className="apx2ce-champ-destaque" key={drv.id}>
                          <dt>{`Carro ${idx + 1} — ${drv.nome}`}</dt>
                          <dd>{cls ? `${cls.posicao}º · ${cls.pontos} pts` : '—'}</dd>
                        </div>
                      )
                    })}
                  </dl>
                </div>
              </>
            )}
          </section>

          <Link className="apx2ce-btn apx2ce-btn--ghost apx2ce-academy-link" to="/equipe/academia">
            Minha Academia de Pilotos
            <span aria-hidden="true">→</span>
          </Link>
        </div>

        {/* ============ (D) Alertas da Equipe ============ */}
        <section className="apx2ce-panel apx2ce-alerts" aria-labelledby="apx2ce-alerts-title">
          <h2 id="apx2ce-alerts-title" className="apx2ce-panel-title">
            Alertas da Equipe
          </h2>
          {/* DRIVER-MORALE-UI: painel de moral (mesmo cálculo de /equipe/pilotos). */}
          {moraleBoard.length > 0 && (
            <div className="apx2ce-morale-list">
              {moraleBoard.map((m) => {
                const nome =
                  findCanonicalDriver(m.driverId)?.nome ??
                  canonicalDriversRawData.find((d) => d.id === m.driverId)?.name ??
                  'Piloto'
                return (
                  <div
                    key={m.driverId}
                    className={`apx2ce-morale apx2ce-moral-${m.intent.toLowerCase()}`}
                    title={`Moral: ${m.morale}/100 — intenção: ${intentLabel(m.intent)}`}
                  >
                    <span className="apx2ce-morale-nome">{nome}</span>
                    <span className="apx2ce-morale-estado">{m.headline}</span>
                    <span className="apx2ce-morale-score">Moral: {m.morale}/100</span>
                  </div>
                )
              })}
            </div>
          )}
          {alertas.length === 0 ? (
            <p className="apx2ce-empty">Nenhum alerta operacional no momento.</p>
          ) : (
            <div className="apx2ce-alert-list">
              {alertas.map((a, i) => (
                <button
                  key={`${a.titulo}-${i}`}
                  type="button"
                  className={`apx2ce-alert apx2ce-alert--${a.severidade}`}
                  onClick={() => navigate(a.irPara)}
                >
                  <span>
                    <strong>{a.titulo}</strong>
                    <span>{a.detalhe}</span>
                  </span>
                  <span className="apx2ce-alert-go">Abrir →</span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ============ Fichas técnicas (02.02 / 02.03) ============ */}
      {dossierEquipeAberta && teamDossierDados && (
        <TeamDossier dados={teamDossierDados} onClose={() => setDossierEquipeAberta(false)} />
      )}
      {/* WIRE-UP FICHA-PILOTO-01: ficha consolidada no lugar do DriverDossier.
          Esc fecha (stopPropagation evita que feche também o TeamDossier
          por baixo, quando aberto), X/overlay/Fechar fecham normalmente. */}
      {fichaPilotoDados && (
        <DriverProfileDialog
          open
          driver={fichaPilotoDados}
          career={career}
          careerState={state}
          contracts={contracts}
          standings={driversStandings.map((s) => ({
            driverId: String(s.driverId ?? s.driver_id ?? ''),
            driverName: (s as unknown as { driverName?: string }).driverName,
            teamId: String(s.teamId ?? s.team_id ?? ''),
            points: Number(s.points ?? 0),
          }))}
          onClose={() => setDossierPilotoId(null)}
        />
      )}
    </div>
  )
}
