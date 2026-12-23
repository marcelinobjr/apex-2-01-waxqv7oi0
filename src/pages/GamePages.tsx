import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Building2, CarFront, CircuitBoard, Gauge, Trophy, Users } from 'lucide-react'
import {
  circuits,
  activeCircuits,
  drivers,
  engines,
  structures,
  teams,
  findCanonicalDriver,
} from '@/data/game'
import { useAuth } from '@/contexts/AuthContext'
import { assetsResolver } from '@/services/assetsResolver'
import { careerService, CareerRecord, CareerStateRecord } from '@/services/career'
import { driverMarketService, DriverContractRecord } from '@/services/driverMarketService'
import {
  buildGeneratedDriverCatalogEntries,
  readGeneratedDriverCandidates,
} from '@/services/generatedDriverView'
import { resolveDriverTeamStatus, resolveTeamLineup } from '@/services/lineupResolver'
import CatalogPage from '@/components/CatalogPage'
import type { CatalogEntry } from '@/components/CatalogPage'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
// UX-UNI-01A-R1.1: subnav do Universo APEX montada nos quatro catálogos
// (Estruturas não a recebe — usa CatalogPage para outro fim).
import { UniverseApexSubnav } from '@/features/universo-apex/UniverseApexSubnav'

export function Dashboard() {
  const { user } = useAuth()
  const tiles = [
    ['Circuitos', circuits.length, circuits[20].imagem, '/circuitos', CircuitBoard],
    ['Equipes', teams.length, teams[2].imagem, '/equipes', CarFront],
    ['Pilotos', drivers.length, drivers[0].imagem, '/pilotos', Users],
    ['Motores', engines.length, engines[1].imagem, '/motores', Gauge],
    ['Estruturas', structures.length, structures[0].imagem, '/estruturas', Building2],
  ] as const
  return (
    <section className="dashboard">
      <div className="dash-welcome flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <p className="eyebrow">CENTRAL DA EQUIPE</p>
          <h1>
            Bem-vindo, <span>{user?.name}</span>
          </h1>
          <p>
            O grid está pronto. Escolha seu próximo movimento ou inicie uma nova carreira canônica.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <Link
            to="/equipe"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-sm shadow-lg shadow-primary/20 transition-all"
          >
            <CarFront className="w-4 h-4" /> Minha Equipe
          </Link>
          <Link
            to="/carreiras"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-primary/50 bg-primary/10 hover:bg-primary/20 text-primary font-bold text-sm transition-all"
          >
            <Trophy className="w-4 h-4" /> Gerenciar Carreiras
          </Link>
          <Link
            to="/carreira/nova"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-border bg-card/60 hover:bg-card text-foreground font-bold text-sm transition-all"
          >
            <Trophy className="w-4 h-4" /> Nova Carreira
          </Link>
          <Avatar className="dash-avatar">
            <AvatarFallback>{user?.name.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
        </div>
      </div>
      <div className="starting-lights dashboard-lights">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ animationDelay: `${i * 140}ms` }} />
        ))}
      </div>
      <div className="summary-grid">
        {tiles.map(([title, count, image, href, Icon], index) => {
          const isCircuits = title === 'Circuitos'
          return (
            <Link
              to={href}
              className={`summary-card ${isCircuits ? 'circuit-summary-card' : ''}`}
              style={{ animationDelay: `${index * 60}ms` }}
              key={title}
            >
              {isCircuits ? (
                <div className="circuit-summary-media">
                  <img
                    src={image}
                    alt="Circuito de Interlagos"
                    onError={(e) => {
                      e.currentTarget.src =
                        'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                    }}
                  />
                </div>
              ) : (
                <img
                  src={image}
                  alt=""
                  onError={(e) => {
                    e.currentTarget.src =
                      'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                  }}
                />
              )}
              <div />
              <Icon />
              <p>
                <strong>{count}</strong>
                <span>{title}</span>
              </p>
              <ArrowRight />
            </Link>
          )
        })}
      </div>
      <div className="highlight-heading">
        <div>
          <p className="eyebrow">DESTAQUES DO CALENDÁRIO</p>
          <h2>Próximos desafios</h2>
        </div>
        <Trophy />
      </div>
      <div className="circuit-highlights">
        {[circuits[20], circuits[12], circuits[15]].map((circuit, index) => (
          <Link to="/circuitos" key={circuit.id}>
            <div className="circuit-highlight-media">
              <img
                src={circuit.imagem}
                alt={circuit.nome}
                onError={(e) => {
                  e.currentTarget.src =
                    'https://raw.githubusercontent.com/marcelinobjr/apex-gp-manager-2-0-skuogw348/main/logo_base_programa/Capa.jpg'
                }}
              />
            </div>
            <span>ETAPA {String(index + 1).padStart(2, '0')}</span>
            <h3>{circuit.nome}</h3>
            <p>
              {circuit.pais} · {circuit.voltas} voltas
            </p>
          </Link>
        ))}
      </div>
    </section>
  )
}

const circuitEntries: CatalogEntry[] = circuits.map((c) => ({
  id: c.id,
  title: c.nome,
  subtitle: c.pais + (!c.active ? ' (Histórico / Inativo)' : ''),
  image: c.imagem,
  badge: c.active ? c.codigoPais : 'INATIVO',
  accent: c.active ? undefined : '#ef4444',
  entityType: 'circuit' as const,
  stats: [
    { label: 'Extensão', value: `${c.extensaoKm} km` },
    { label: 'Voltas', value: c.voltas },
    { label: 'Status', value: c.active ? 'Ativo no Calendário' : 'Inativo (Histórico)' },
  ],
}))
const teamEntries: CatalogEntry[] = teams.map((t) => ({
  id: t.id,
  title: t.nome,
  subtitle: t.pais,
  image: assetsResolver.teamCar(t.id),
  badge: t.codigo,
  accent: t.corSecundaria,
  entityType: 'team' as const,
  stats: [
    { label: 'Código FIA', value: t.codigo },
    { label: 'País', value: t.pais },
    { label: 'Cor oficial', value: t.corPrimaria },
    { label: 'Carro', value: `AST-CAR (${t.codigo})` },
  ],
}))

const engineEntries: CatalogEntry[] = engines.map((e) => ({
  id: e.id,
  title: e.nome,
  subtitle: e.pais,
  image: e.imagem,
  badge: e.custo,
  stats: [
    { label: 'Potência', value: e.potencia },
    { label: 'Confiabilidade', value: e.confiabilidade },
    { label: 'Eficiência', value: e.eficiencia },
    { label: 'Potencial', value: e.potencial },
    { label: 'Custo', value: e.custo },
  ],
}))
const structureEntries: CatalogEntry[] = structures.map((s) => {
  const isAcademy = s.code === 'driver_academy' || s.id === 'STR-009'
  return {
    id: s.id,
    title: s.nome,
    subtitle: `Nível ${s.nivel}`,
    image: assetsResolver.facility(s.id),
    badge: `NV ${s.nivel}`,
    actionUrl: isAcademy ? '/academia' : undefined,
    actionLabel: isAcademy ? 'Acessar Academia de Pilotos' : undefined,
    stats: [
      { label: 'Nível atual', value: s.nivel },
      { label: 'Efeito', value: s.efeito },
      { label: 'Status', value: 'Operacional' },
      ...(isAcademy
        ? [
            { label: 'Vagas de Treino', value: `${s.nivel} vagas` },
            { label: 'Capacidade Base', value: `${s.nivel + 1} pilotos` },
          ]
        : []),
    ],
  }
})

// UX-UNI-01A-R1.1: subnav do Universo APEX nos quatro catálogos (apenas
// navegação — os carregadores, buscas e filtros existentes ficam intactos
// abaixo dela). Estruturas, que também usa CatalogPage, NÃO recebe a barra.
export const CircuitsPage = () => (
  <>
    <UniverseApexSubnav section="circuits" />
    <CatalogPage
      eyebrow="CALENDÁRIO MUNDIAL"
      title="Circuitos"
      description={`Catálogo histórico oficial com 43 traçados (${activeCircuits.length} ativos para campeonatos e 2 históricos preservados).`}
      entries={circuitEntries}
      filters={[...new Set(circuits.map((c) => c.pais))]}
    />
  </>
)
export const TeamsPage = () => {
  const [activeCareer, setActiveCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [contracts, setContracts] = useState<DriverContractRecord[]>([])

  useEffect(() => {
    let isMounted = true
    async function loadData() {
      try {
        const career = await careerService.getActiveCareer()
        if (!isMounted) return
        setActiveCareer(career)

        if (career?.id) {
          const [loadedContracts, state] = await Promise.all([
            driverMarketService.listContracts(career.id),
            careerService.getCareerState(career.id),
          ])
          if (!isMounted) return
          setContracts(loadedContracts || [])
          setCareerState(state || null)
        } else {
          setContracts([])
          setCareerState(null)
        }
      } catch (err) {
        console.warn('Erro ao carregar dados da carreira em TeamsPage:', err)
      }
    }
    loadData()
    return () => {
      isMounted = false
    }
  }, [])

  const dynamicTeamEntries: CatalogEntry[] = useMemo(() => {
    return teams.map((t) => {
      const lineup = resolveTeamLineup(t.id, activeCareer, contracts, careerState)

      const d1Name = lineup.driver1?.nome
      const d2Name = lineup.driver2?.nome
      const driversLabel =
        lineup.isParticipatingInCareer && (d1Name || d2Name)
          ? [d1Name, d2Name].filter(Boolean).join(' • ')
          : activeCareer && !lineup.isParticipatingInCareer
            ? 'Fora da grade atual'
            : activeCareer
              ? 'Sem pilotos definidos'
              : 'Catálogo de equipes'

      const statusValue =
        activeCareer && !lineup.isParticipatingInCareer
          ? 'Fora da grade atual'
          : activeCareer
            ? 'Ativa na temporada'
            : 'Fórmula 1 Oficial'

      const stats: CatalogEntry['stats'] = [
        { label: 'Pilotos', value: driversLabel },
        { label: 'Código FIA', value: t.codigo },
        { label: 'Status', value: statusValue },
        { label: 'País', value: t.pais },
      ]

      return {
        id: t.id,
        title: t.nome,
        subtitle: driversLabel,
        image: assetsResolver.teamCar(t.id),
        badge: t.codigo,
        accent: t.corSecundaria,
        entityType: 'team' as const,
        stats,
      }
    })
  }, [activeCareer, contracts, careerState])

  return (
    <>
      <UniverseApexSubnav section="teams" />
      <CatalogPage
        eyebrow="CONSTRUTORES"
        title="Equipes"
        description="Tradição, tecnologia e ambição em cada garagem."
        entries={dynamicTeamEntries}
        filters={[...new Set(teams.map((t) => t.pais))]}
      />
    </>
  )
}
export const DriversPage = () => {
  const [activeCareer, setActiveCareer] = useState<CareerRecord | null>(null)
  const [careerState, setCareerState] = useState<CareerStateRecord | null>(null)
  const [contracts, setContracts] = useState<DriverContractRecord[]>([])

  useEffect(() => {
    let isMounted = true
    async function loadData() {
      try {
        const career = await careerService.getActiveCareer()
        if (!isMounted) return
        setActiveCareer(career)

        if (career?.id) {
          const [loadedContracts, state] = await Promise.all([
            driverMarketService.listContracts(career.id),
            careerService.getCareerState(career.id),
          ])
          if (!isMounted) return
          setContracts(loadedContracts || [])
          setCareerState(state || null)
        } else {
          setContracts([])
          setCareerState(null)
        }
      } catch (err) {
        console.warn('Erro ao carregar dados da carreira em DriversPage:', err)
      }
    }
    loadData()
    return () => {
      isMounted = false
    }
  }, [])

  const driverEntries: CatalogEntry[] = useMemo(() => {
    const baseEntries = drivers
      .map((d) => {
        const canonical = findCanonicalDriver(d.id) || d
        const status = resolveDriverTeamStatus(canonical.id, activeCareer, contracts, careerState)
        const teamSubtitle =
          status.isContracted && status.currentTeamName ? status.currentTeamName : 'SEM EQUIPE'

        return {
          id: canonical.id,
          title: canonical.nome,
          subtitle: teamSubtitle,
          image: assetsResolver.driver(canonical.id),
          badge: String(canonical.overall),
          entityType: 'driver' as const,
          stats: [
            { label: 'Overall', value: canonical.overall },
            { label: 'Ritmo', value: canonical.ritmo },
            { label: 'Consistência', value: canonical.consistencia },
            { label: 'Ultrapassagem', value: canonical.ultrapassagem },
            { label: 'País', value: canonical.pais },
          ],
        }
      })
      .sort((a, b) => Number(b.badge) - Number(a.badge))

    // GEN-MARKET-02 (GRUPO A, 29/11/2026): pilotos gerados (gen_*) vivem apenas em
    // driver_contracts / ledger da carreira — não estão no array estático `drivers`.
    // Anexa uma entrada de catálogo para cada um, com nome identificável.
    const genEntries = buildGeneratedDriverCatalogEntries(
      contracts || [],
      readGeneratedDriverCandidates(careerState?.contracts_ledger),
      activeCareer?.current_year || 2026,
    )
    return [...genEntries, ...baseEntries]
  }, [activeCareer, contracts, careerState])

  const dynamicFilters = useMemo(() => {
    return [...new Set(driverEntries.map((e) => e.subtitle))].sort()
  }, [driverEntries])

  return (
    <>
      <UniverseApexSubnav section="drivers" />
      <CatalogPage
        eyebrow="MERCADO DE TALENTOS"
        title="Pilotos"
        description="Compare atributos e encontre a dupla ideal."
        entries={driverEntries}
        filters={dynamicFilters}
      />
    </>
  )
}
export const EnginesPage = () => (
  <>
    <UniverseApexSubnav section="engines" />
    <CatalogPage
      eyebrow="UNIDADES DE POTÊNCIA"
      title="Motores"
      description="Potência e confiabilidade para cada filosofia de projeto."
      entries={engineEntries}
      filters={[...new Set(engines.map((e) => e.pais))]}
    />
  </>
)
export const StructuresPage = () => (
  <CatalogPage
    eyebrow="QG DA EQUIPE"
    title="Estruturas"
    description="Desenvolva a infraestrutura que sustenta suas vitórias."
    entries={structureEntries}
  />
)
