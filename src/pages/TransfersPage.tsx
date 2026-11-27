/**
 * APEX GP MANAGER 2.0 — TransfersPage.tsx
 *
 * Página Central de Transferências e Movimentações do Mercado (TRANSFERS-PAGE-01).
 *
 * Princípios:
 * 1. Linha do tempo visual de cards (não tabela larga).
 * 2. Visualização esportiva, premium, clara e histórica no estilo APEX.
 * 3. Filtros: Temporada, Equipe, Tipo, Busca de piloto, Minha Equipe.
 * 4. Fichas de piloto e equipe acessíveis por clique sem edição direta nesta tela.
 * 5. Mobile-first: cards empilháveis, sem overflow horizontal.
 * 6. Dados internos ocultos rigorosamente preservados.
 */

import React, { useState, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpDown,
  Calendar,
  Filter,
  Search,
  Users,
  Award,
  Shield,
  Briefcase,
  UserCheck,
  UserMinus,
  Sparkles,
  TrendingUp,
  RefreshCw,
  Building2,
  ChevronRight,
  Info,
} from 'lucide-react'

import pb from '@/lib/pocketbase/client'
import { careerService } from '@/services/career'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import { teams, findCanonicalDriver, Driver, Team } from '@/data/game'
import { resolveCanonicalDriverName } from '@/services/canonicalNameResolver'
import { CareerRecord, CareerStateRecord } from '@/services/career'
import { DriverContractRecord } from '@/services/driverMarketService'
import { assetsResolver } from '@/services/assetsResolver'
import {
  transfersHistoryService,
  TransferEventDTO,
  TransferEventType,
  TransferHistoryFilter,
} from '@/services/transfersHistoryService'
import { DriverTechnicalCard } from '@/components/career/DriverTechnicalCard'
import { TeamTechnicalCard } from '@/components/career/TeamTechnicalCard'

export function TransfersPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const careerIdParam = searchParams.get('careerId')

  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [contracts, setContracts] = useState<DriverContractRecord[]>([])
  const [loading, setLoading] = useState(true)

  // Filtros
  const [selectedSeason, setSelectedSeason] = useState<string>('ALL')
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL')
  const [selectedType, setSelectedType] = useState<string>('ALL')
  const [driverQuery, setDriverQuery] = useState('')
  const [myTeamOnly, setMyTeamOnly] = useState(false)
  const [currentPage, setCurrentPage] = useState(1)

  // Dados agregados
  const [events, setEvents] = useState<TransferEventDTO[]>([])
  const [totalEvents, setTotalEvents] = useState(0)
  const [availableSeasons, setAvailableSeasons] = useState<number[]>([])
  const [availableTeams, setAvailableTeams] = useState<Array<{ id: string; name: string }>>([])

  // Modais de Ficha Técnica
  const [selectedDriverForCard, setSelectedDriverForCard] = useState<Driver | null>(null)
  const [selectedTeamForCard, setSelectedTeamForCard] = useState<Team | null>(null)

  // 1. Carregar Carreira Ativa
  useEffect(() => {
    let cancelled = false
    async function loadInitialData() {
      try {
        setLoading(true)
        let activeCareer: CareerRecord | null = null

        if (careerIdParam) {
          // Acesso direto por ?careerId= (mesma validação de posse do careerService)
          activeCareer = await careerService.getCareerById(careerIdParam)
        } else {
          // TRANSFERS-CAREER-QUERY-01: a coleção careers não possui campo "status";
          // o filtro manual 'status = "ACTIVE"' nunca casava. Usar o padrão das
          // demais páginas (careerService.getActiveCareer) respeitando a carreira
          // ativa salva do usuário.
          activeCareer = await careerService.getActiveCareer()
        }

        if (!activeCareer) {
          if (!cancelled) setLoading(false)
          return
        }

        if (cancelled) return
        setCareer(activeCareer)

        // TRANSFERS-CAREER-QUERY-01: carregar estado e contratos pelo padrão do
        // careerService (coleção correta career_state + ownership) em vez da
        // consulta manual à coleção inexistente career_states.
        const [cState, cList] = await Promise.all([
          careerService.getCareerState(activeCareer.id).catch(() => null),
          pb
            .collection('driver_contracts')
            .getFullList<DriverContractRecord>({
              filter: `career_id = "${activeCareer.id}"`,
            })
            .catch(() => []),
        ])

        if (!cancelled) {
          setCareerState(cState)
          setContracts(cList)
        }
      } catch (err) {
        console.warn('Erro ao inicializar TransfersPage:', err)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    loadInitialData()
    return () => {
      cancelled = true
    }
  }, [careerIdParam])

  // 2. Buscar Transferências filtradas
  useEffect(() => {
    if (!career) return
    let cancelled = false

    async function fetchTransfers() {
      try {
        const filters: TransferHistoryFilter = {
          season: selectedSeason === 'ALL' ? 'ALL' : Number(selectedSeason),
          teamId: selectedTeam,
          eventType: selectedType as TransferEventType | 'ALL',
          driverQuery,
          myTeamOnly,
          page: currentPage,
          pageSize: 50,
        }

        const res = await transfersHistoryService.getTransferHistory(career.id, filters)
        if (!cancelled) {
          setEvents(res.events)
          setTotalEvents(res.total)
          setAvailableSeasons(res.availableSeasons)
          setAvailableTeams(res.availableTeams)
        }
      } catch (err) {
        console.warn('Erro ao carregar histórico de transferências:', err)
      }
    }

    fetchTransfers()
    return () => {
      cancelled = true
    }
  }, [career, selectedSeason, selectedTeam, selectedType, driverQuery, myTeamOnly, currentPage])

  // Abertura de ficha do piloto
  const handleOpenDriverCard = (driverId: string | null) => {
    if (!driverId) return
    // SEASON-2027-NAMES-REPAIR-01: ficha abre pelo ID canônico resolvido
    // (catálogo estático → coleção drivers display_name → fallback ID).
    const canonical = resolveCanonicalDriverName(driverId)
    const drv = findCanonicalDriver(canonical && canonical !== driverId ? canonical : driverId)
    if (drv) setSelectedDriverForCard(drv)
  }

  // Abertura de ficha da equipe
  const handleOpenTeamCard = (teamId: string | null) => {
    if (!teamId) return
    const tm = teams.find((t) => t.id === teamId)
    if (tm) setSelectedTeamForCard(tm)
  }

  // Agrupamento por temporada dos eventos atuais
  const groupedBySeason = useMemo(() => {
    const groups = new Map<number, TransferEventDTO[]>()
    events.forEach((ev) => {
      const list = groups.get(ev.season) || []
      list.push(ev)
      groups.set(ev.season, list)
    })
    return Array.from(groups.entries()).sort(([a], [b]) => b - a)
  }, [events])

  if (loading) {
    return (
      <div className="p-8 text-center space-y-4">
        <RefreshCw className="w-8 h-8 animate-spin mx-auto text-primary" />
        <p className="text-sm font-mono text-muted-foreground">
          Carregando histórico do mercado e transferências...
        </p>
      </div>
    )
  }

  if (!career) {
    return (
      <div className="p-8 text-center space-y-4 max-w-md mx-auto">
        <Users className="w-12 h-12 mx-auto text-muted-foreground" />
        <h2 className="text-lg font-bold text-white">Nenhuma Carreira Ativa Encontrada</h2>
        <p className="text-xs text-muted-foreground">
          Inicie ou selecione uma carreira para visualizar o histórico de transferências e
          movimentações.
        </p>
        <Button onClick={() => navigate('/carreiras')} className="font-mono text-xs">
          Ir para Carreiras
        </Button>
      </div>
    )
  }

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-7xl mx-auto">
      {/* CABEÇALHO APEX */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/40 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
            <span className="text-[11px] font-mono tracking-widest text-primary uppercase font-bold">
              APEX GP Transfer Center
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white mt-1">
            Central de Transferências & Mercado
          </h1>
          <p className="text-xs text-muted-foreground mt-1 max-w-2xl">
            Histórico consolidado de contratações, renovações, promoções, dispensas, novatos e
            aposentadorias por temporada.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className="text-xs font-mono bg-card/60 border-primary/40 text-primary"
          >
            Carreira: {career.name || 'APEX GP'} ({career.current_year})
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              transfersHistoryService.clearCache(career.id)
              setCurrentPage(1)
            }}
            className="text-xs font-mono border-border/60 hover:bg-card/80"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" /> Atualizar
          </Button>
        </div>
      </div>

      {/* BARRA DE FILTROS & BUSCA */}
      <div className="p-4 rounded-xl border border-border/60 bg-card/40 backdrop-blur-md space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-muted-foreground uppercase tracking-wider">
          <Filter className="w-3.5 h-3.5 text-primary" /> Filtros e Pesquisa
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Busca textual */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar piloto..."
              value={driverQuery}
              onChange={(e) => {
                setDriverQuery(e.target.value)
                setCurrentPage(1)
              }}
              className="pl-9 text-xs font-mono bg-black/40 border-border/60 h-9"
            />
          </div>

          {/* Filtro por Temporada */}
          <div>
            <Select
              value={selectedSeason}
              onValueChange={(val) => {
                setSelectedSeason(val)
                setCurrentPage(1)
              }}
            >
              <SelectTrigger className="text-xs font-mono bg-black/40 border-border/60 h-9">
                <SelectValue placeholder="Todas as Temporadas" />
              </SelectTrigger>
              <SelectContent className="bg-popover text-popover-foreground">
                <SelectItem value="ALL">Todas as Temporadas</SelectItem>
                {availableSeasons.map((yr) => (
                  <SelectItem key={yr} value={String(yr)}>
                    Temporada {yr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Filtro por Equipe */}
          <div>
            <Select
              value={selectedTeam}
              onValueChange={(val) => {
                setSelectedTeam(val)
                setCurrentPage(1)
              }}
            >
              <SelectTrigger className="text-xs font-mono bg-black/40 border-border/60 h-9">
                <SelectValue placeholder="Todas as Equipes" />
              </SelectTrigger>
              <SelectContent className="bg-popover text-popover-foreground">
                <SelectItem value="ALL">Todas as Equipes</SelectItem>
                {availableTeams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Filtro por Tipo */}
          <div>
            <Select
              value={selectedType}
              onValueChange={(val) => {
                setSelectedType(val)
                setCurrentPage(1)
              }}
            >
              <SelectTrigger className="text-xs font-mono bg-black/40 border-border/60 h-9">
                <SelectValue placeholder="Todos os Tipos" />
              </SelectTrigger>
              <SelectContent className="bg-popover text-popover-foreground">
                <SelectItem value="ALL">Todos os Tipos</SelectItem>
                <SelectItem value="TRANSFER">Transferências (A → B)</SelectItem>
                <SelectItem value="SIGNING">Contratações</SelectItem>
                <SelectItem value="RENEWAL">Renovações</SelectItem>
                <SelectItem value="RELEASE">Dispensas / Fim de Contrato</SelectItem>
                <SelectItem value="PROMOTION_RESERVE">Promoções de Reserva</SelectItem>
                <SelectItem value="PROMOTION_ACADEMY">Promoções da Academia</SelectItem>
                <SelectItem value="ROOKIE_ENTRY">Estreias de Novatos</SelectItem>
                <SelectItem value="RETIREMENT">Aposentadorias</SelectItem>
                <SelectItem value="TEAM_REPLACEMENT">Mudança de Construtor</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Toggle Rápido Minha Equipe */}
          <div className="flex items-center">
            <Button
              variant={myTeamOnly ? 'default' : 'outline'}
              size="sm"
              onClick={() => {
                setMyTeamOnly(!myTeamOnly)
                setCurrentPage(1)
              }}
              className={`w-full h-9 text-xs font-mono ${
                myTeamOnly
                  ? 'bg-primary text-primary-foreground'
                  : 'border-border/60 bg-black/40 hover:bg-card/70'
              }`}
            >
              <Shield className="w-3.5 h-3.5 mr-1.5" />
              Minha Equipe
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/20">
          <span>{totalEvents} movimentações encontradas</span>
          {(selectedSeason !== 'ALL' ||
            selectedTeam !== 'ALL' ||
            selectedType !== 'ALL' ||
            driverQuery ||
            myTeamOnly) && (
            <button
              onClick={() => {
                setSelectedSeason('ALL')
                setSelectedTeam('ALL')
                setSelectedType('ALL')
                setDriverQuery('')
                setMyTeamOnly(false)
                setCurrentPage(1)
              }}
              className="text-primary hover:underline"
            >
              Limpar filtros
            </button>
          )}
        </div>
      </div>

      {/* TIMELINE DE CARDS / LISTA POR TEMPORADA */}
      {events.length === 0 ? (
        <div className="p-16 text-center rounded-2xl border border-border/40 bg-card/20 space-y-3">
          <Users className="w-10 h-10 mx-auto text-muted-foreground opacity-60" />
          <h3 className="text-base font-bold text-white">Nenhuma movimentação encontrada</h3>
          <p className="text-xs text-muted-foreground max-w-md mx-auto">
            Não foram registrados eventos de mercado para os filtros selecionados ou ainda não houve
            transição de temporada nesta carreira.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {groupedBySeason.map(([seasonYear, seasonEvents]) => (
            <div key={seasonYear} className="space-y-3">
              <div className="flex items-center gap-3">
                <Badge className="bg-primary/20 text-primary border border-primary/40 font-mono text-xs px-2.5 py-0.5">
                  Temporada {seasonYear}
                </Badge>
                <div className="h-[1px] flex-1 bg-border/40" />
                <span className="text-xs font-mono text-muted-foreground">
                  {seasonEvents.length} movimentação(ões)
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {seasonEvents.map((ev) => (
                  <TransferEventCard
                    key={ev.id}
                    event={ev}
                    onOpenDriver={handleOpenDriverCard}
                    onOpenTeam={handleOpenTeamCard}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* Paginação */}
          {totalEvents > 50 && (
            <div className="flex items-center justify-center gap-2 pt-4">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="text-xs font-mono"
              >
                Página Anterior
              </Button>
              <span className="text-xs font-mono text-muted-foreground px-2">
                Página {currentPage} de {Math.ceil(totalEvents / 50)}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage >= Math.ceil(totalEvents / 50)}
                onClick={() => setCurrentPage((p) => p + 1)}
                className="text-xs font-mono"
              >
                Próxima Página
              </Button>
            </div>
          )}
        </div>
      )}

      {/* MODAL DE FICHA TÉCNICA DO PILOTO */}
      {selectedDriverForCard && (
        <Dialog open={true} onOpenChange={() => setSelectedDriverForCard(null)}>
          <DialogContent className="max-w-4xl p-0 overflow-hidden bg-background border-border">
            <DriverTechnicalCard
              driver={selectedDriverForCard}
              career={career}
              contracts={contracts}
              careerState={careerState}
              onClose={() => setSelectedDriverForCard(null)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* MODAL DE FICHA TÉCNICA DA EQUIPE */}
      {selectedTeamForCard && (
        <Dialog open={true} onOpenChange={() => setSelectedTeamForCard(null)}>
          <DialogContent className="max-w-4xl p-0 overflow-hidden bg-background border-border">
            <TeamTechnicalCard
              team={selectedTeamForCard}
              career={career}
              contracts={contracts}
              careerState={careerState}
              onClose={() => setSelectedTeamForCard(null)}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/**
 * Card individual de evento de transferência com identidade visual esportiva APEX.
 */
function TransferEventCard({
  event,
  onOpenDriver,
  onOpenTeam,
}: {
  event: TransferEventDTO
  onOpenDriver: (driverId: string | null) => void
  onOpenTeam: (teamId: string | null) => void
}) {
  const { eventType } = event

  // Configuração visual por tipo de evento
  const typeConfig: Record<
    TransferEventType,
    { label: string; badgeClass: string; icon: React.ReactNode }
  > = {
    TRANSFER: {
      label: 'Transferência',
      badgeClass: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
      icon: <ArrowRight className="w-3.5 h-3.5" />,
    },
    SIGNING: {
      label: 'Contratação',
      badgeClass: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
      icon: <UserCheck className="w-3.5 h-3.5" />,
    },
    RENEWAL: {
      label: 'Renovação',
      badgeClass: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
      icon: <RefreshCw className="w-3.5 h-3.5" />,
    },
    RELEASE: {
      label: 'Dispensado / Fim de Contrato',
      badgeClass: 'bg-rose-500/10 text-rose-400 border-rose-500/30',
      icon: <UserMinus className="w-3.5 h-3.5" />,
    },
    PROMOTION_RESERVE: {
      label: 'Reserva → Titular',
      badgeClass: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
      icon: <TrendingUp className="w-3.5 h-3.5" />,
    },
    PROMOTION_ACADEMY: {
      label: 'Promoção da Academia',
      badgeClass: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
      icon: <Sparkles className="w-3.5 h-3.5" />,
    },
    ROOKIE_ENTRY: {
      label: 'Rookie / Estreante',
      badgeClass: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30',
      icon: <Award className="w-3.5 h-3.5" />,
    },
    ROLE_CHANGE: {
      label: 'Mudança de Função',
      badgeClass: 'bg-slate-500/10 text-slate-400 border-slate-500/30',
      icon: <ArrowUpDown className="w-3.5 h-3.5" />,
    },
    RETIREMENT: {
      label: 'Aposentadoria',
      badgeClass: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/30',
      icon: <Award className="w-3.5 h-3.5" />,
    },
    TEAM_REPLACEMENT: {
      label: 'Substituição de Construtor',
      badgeClass: 'bg-fuchsia-500/10 text-fuchsia-400 border-fuchsia-500/30',
      icon: <Building2 className="w-3.5 h-3.5" />,
    },
  }

  const currentCfg = typeConfig[eventType] || {
    label: eventType,
    badgeClass: 'bg-card text-foreground border-border',
    icon: <Info className="w-3.5 h-3.5" />,
  }

  // Caso especial: TEAM_REPLACEMENT
  if (eventType === 'TEAM_REPLACEMENT') {
    return (
      <Card className="border-border/60 bg-card/40 hover:border-primary/40 transition-colors">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Badge variant="outline" className={`text-[10px] font-mono ${currentCfg.badgeClass}`}>
              <span className="mr-1">{currentCfg.icon}</span>
              {currentCfg.label}
            </Badge>
            <span className="text-[11px] font-mono text-muted-foreground">
              Temporada {event.season}
            </span>
          </div>

          <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-black/40 border border-border/30">
            <button
              onClick={() => onOpenTeam(event.fromTeamId)}
              className="text-xs font-bold text-white hover:text-primary transition-colors flex items-center gap-2"
            >
              <Building2 className="w-4 h-4 text-muted-foreground" />
              <span>{event.fromTeamName}</span>
            </button>
            <ArrowRight className="w-4 h-4 text-primary shrink-0" />
            <button
              onClick={() => onOpenTeam(event.toTeamId)}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-2"
            >
              <Building2 className="w-4 h-4 text-primary" />
              <span>{event.toTeamName}</span>
            </button>
          </div>

          <p className="text-xs text-muted-foreground font-mono">
            {event.details?.message ||
              `${event.fromTeamName} encerrou suas operações e foi substituída por ${event.toTeamName}.`}
          </p>
        </CardContent>
      </Card>
    )
  }

  // Caso especial: RETIREMENT
  if (eventType === 'RETIREMENT') {
    return (
      <Card className="border-border/60 bg-card/40 hover:border-zinc-500/40 transition-colors">
        <CardContent className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <Badge variant="outline" className={`text-[10px] font-mono ${currentCfg.badgeClass}`}>
              <span className="mr-1">{currentCfg.icon}</span>
              {currentCfg.label}
            </Badge>
            <span className="text-[11px] font-mono text-muted-foreground">
              Temporada {event.season}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {event.driverId && (
              <img
                src={assetsResolver.driver(event.driverId)}
                alt=""
                className="w-10 h-10 rounded-full object-cover border border-border/60"
              />
            )}
            <div>
              <button
                onClick={() => onOpenDriver(event.driverId)}
                className="text-sm font-bold text-white hover:text-primary transition-colors text-left"
              >
                {event.driverName}
              </button>
              <p className="text-xs font-mono text-muted-foreground">
                Última equipe: {event.fromTeamName || 'Independente'}
              </p>
            </div>
          </div>

          <div className="text-xs font-mono text-muted-foreground/90 p-2 rounded bg-black/30 border border-border/20 flex items-center justify-between">
            <span>
              {event.details?.age ? `${event.details.age} anos` : 'Carreira encerrada'}
              {event.details?.seasonsCompleted
                ? ` · ${event.details.seasonsCompleted} temporadas`
                : ''}
            </span>
            <span className="text-zinc-400">{event.reasonCode || 'Aposentadoria formal'}</span>
          </div>
        </CardContent>
      </Card>
    )
  }

  // Cards de Mercado: TRANSFER, SIGNING, RENEWAL, RELEASE, PROMOTION_*, ROOKIE_ENTRY
  return (
    <Card className="border-border/60 bg-card/40 hover:border-primary/40 transition-colors">
      <CardContent className="p-4 space-y-3">
        {/* Topo: Tipo + Temporada */}
        <div className="flex items-center justify-between gap-2">
          <Badge variant="outline" className={`text-[10px] font-mono ${currentCfg.badgeClass}`}>
            <span className="mr-1">{currentCfg.icon}</span>
            {currentCfg.label}
          </Badge>
          <span className="text-[11px] font-mono text-muted-foreground">
            Temporada {event.season}
          </span>
        </div>

        {/* Piloto */}
        <div className="flex items-center gap-3">
          {event.driverId && (
            <img
              src={assetsResolver.driver(event.driverId)}
              alt=""
              className="w-10 h-10 rounded-full object-cover border border-border/60"
            />
          )}
          <div className="min-w-0 flex-1">
            <button
              onClick={() => onOpenDriver(event.driverId)}
              className="text-sm font-bold text-white hover:text-primary transition-colors truncate block text-left"
            >
              {event.driverName || 'Piloto'}
            </button>
            <p className="text-xs font-mono text-muted-foreground truncate">
              {event.newRole
                ? event.newRole === 'PRIMARY_1'
                  ? 'Titular (Carro 1)'
                  : event.newRole === 'PRIMARY_2'
                    ? 'Titular (Carro 2)'
                    : event.newRole === 'RESERVE'
                      ? 'Piloto de Reserva'
                      : event.newRole
                : 'Titular'}
            </p>
          </div>
        </div>

        {/* Trajetória de Equipes: Origem -> Destino */}
        <div className="p-2.5 rounded-lg bg-black/40 border border-border/30 flex items-center justify-between text-xs font-mono">
          {eventType === 'RENEWAL' ? (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Permanece em:</span>
              <button
                onClick={() => onOpenTeam(event.toTeamId)}
                className="font-bold text-white hover:text-primary transition-colors"
              >
                {event.toTeamName}
              </button>
            </div>
          ) : eventType === 'RELEASE' ? (
            <div className="flex items-center gap-2">
              <button
                onClick={() => onOpenTeam(event.fromTeamId)}
                className="font-bold text-white hover:text-primary transition-colors"
              >
                {event.fromTeamName}
              </button>
              <ArrowRight className="w-3.5 h-3.5 text-rose-400" />
              <span className="text-rose-400 font-bold">Livre no Mercado</span>
            </div>
          ) : eventType === 'SIGNING' || eventType === 'ROOKIE_ENTRY' ? (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">
                {eventType === 'ROOKIE_ENTRY' ? 'Categorias de Base' : 'Agente Livre'}
              </span>
              <ArrowRight className="w-3.5 h-3.5 text-primary" />
              <button
                onClick={() => onOpenTeam(event.toTeamId)}
                className="font-bold text-primary hover:underline"
              >
                {event.toTeamName}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between w-full">
              <button
                onClick={() => onOpenTeam(event.fromTeamId)}
                className="font-bold text-muted-foreground hover:text-white transition-colors truncate max-w-[45%]"
              >
                {event.fromTeamName || 'Anterior'}
              </button>
              <ArrowRight className="w-3.5 h-3.5 text-primary shrink-0 mx-2" />
              <button
                onClick={() => onOpenTeam(event.toTeamId)}
                className="font-bold text-primary hover:underline truncate max-w-[45%]"
              >
                {event.toTeamName || 'Destino'}
              </button>
            </div>
          )}
        </div>

        {/* Detalhes contratuais seguros (sem atributos ocultos) */}
        {(event.salaryAnnual || event.durationYears || event.reasonCode) && (
          <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground pt-1 border-t border-border/20">
            <span>
              {event.salaryAnnual
                ? `$${((event.salaryAnnual || 0) / 1_000_000).toFixed(1)}M/ano`
                : ''}
              {event.durationYears ? ` · ${event.durationYears} ano(s)` : ''}
            </span>
            <span className="truncate max-w-[140px] text-right">
              {event.reasonCode || 'Acordo de Mercado'}
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
