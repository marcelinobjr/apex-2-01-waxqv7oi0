/**
 * CareerBriefingPage — Briefing inicial de gestão (ENTREGA-03)
 *
 * Aparece UMA VEZ, logo após a criação da carreira e antes da Central da Equipe.
 * Tudo o que está na tela vem dos dados REAIS da carreira criada: snapshot
 * regulamentar, escalação congelada, finanças, instalações e arquétipo escolhido.
 * Nada é texto genérico.
 *
 * Estrutura (na ordem pedida pelo proprietário):
 *   1. Apresentação da equipe e da diretoria
 *   2. Objetivos esportivos da temporada
 *   3. Pilotos titulares e reserva
 *   4. Fornecedor de motores e situação contratual
 *   5. Orçamento, compromissos financeiros e teto de gastos
 *   6. Competitividade do carro em relação aos adversários
 *   7. Infraestrutura e capacidade de desenvolvimento
 *   8. Pontos fortes, fragilidades e desafios
 *   9. Expectativas da diretoria em relação ao novo gestor
 *   -> botão "Assumir a Equipe" -> Central da Equipe
 */
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Building2,
  Cpu,
  Gauge,
  Loader2,
  Target,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react'
import { teams, drivers, engines, managers, circuits } from '@/data/game'
import { careerService, type CareerRecord, type CareerStateRecord } from '@/services/career'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from 'sonner'

/** Lê um campo JSON que pode vir objeto ou string do PocketBase. */
function asObj<T>(v: unknown): T | null {
  if (v && typeof v === 'object') return v as T
  if (typeof v === 'string') {
    try {
      const p = JSON.parse(v)
      return p && typeof p === 'object' ? (p as T) : null
    } catch {
      return null
    }
  }
  return null
}

interface FrozenTeam {
  teamId: string
  teamName: string
  teamCode: string
  powerFactor: number
  driver1Id: string
  driver2Id: string
  engineId: string
  reserveDriverId?: string
}

interface FrozenRules {
  financialCapAmount?: number
  engineAllocationPerDriver?: number
  scoring_policy?: { gpPoints?: number[]; sprintPoints?: number[] }
  rulesetVersion?: string
}

interface FrozenCalendar {
  roundsCount?: number
  sprintsCount?: number
  rounds?: Array<{ circuit_id: string; track_name: string; round: number; has_sprint?: boolean }>
}

interface Section {
  icon: typeof Target
  title: string
  body: React.ReactNode
}

export default function CareerBriefingPage() {
  const navigate = useNavigate()
  const { careerId } = useParams<{ careerId: string }>()
  const [career, setCareer] = useState<CareerRecord | null>(null)
  const [state, setState] = useState<CareerStateRecord | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        if (!careerId) {
          setError('Carreira não informada.')
          return
        }
        const c = await careerService.getCareerById(careerId)
        const s = await careerService.getCareerState(careerId)
        if (!alive) return
        if (!c) {
          setError('Carreira não encontrada.')
          return
        }
        setCareer(c)
        setState(s)
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : 'Falha ao carregar a carreira.')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [careerId])

  /* ------------------------------------------------------------------ */
  /* DADOS REAIS — tudo derivado da carreira criada                       */
  /* ------------------------------------------------------------------ */
  const dados = useMemo(() => {
    if (!career) return null

    const configs = asObj<FrozenTeam[]>(career.teams_config_frozen) || []
    const rules = asObj<FrozenRules>(career.rules_frozen) || {}
    const cal = asObj<FrozenCalendar>(career.calendar_frozen) || {}

    const meuId = career.managed_team_id
    const meuSnap = configs.find((t) => t.teamId === meuId) || configs[0] || null
    const equipe = teams.find((t) => t.id === meuId) || null

    const d1 = drivers.find((d) => d.id === meuSnap?.driver1Id) || null
    const d2 = drivers.find((d) => d.id === meuSnap?.driver2Id) || null
    const res = drivers.find((d) => d.id === meuSnap?.reserveDriverId) || null
    const motor = engines.find((e) => e.id === meuSnap?.engineId) || null

    const arquetipo = managers.find((m) => m.id === career.manager_archetype_id) || null

    // Competitividade: posição da minha força entre as equipes do campeonato.
    const forcados = configs.map((t) => ({
      teamId: t.teamId,
      nome: t.teamName,
      powerFactor: t.powerFactor,
    }))
    const ordenado = [...forcados].sort((a, b) => b.powerFactor - a.powerFactor)
    const minhaPosicao = ordenado.findIndex((t) => t.teamId === meuId) + 1
    const totalEquipes = ordenado.length
    const meuPF = meuSnap?.powerFactor ?? 100
    const melhorPF = ordenado[0]?.powerFactor ?? 100
    const piorPF = ordenado[ordenado.length - 1]?.powerFactor ?? 100

    // Instalações: do estado da carreira (níveis 1..5).
    const fac = asObj<Record<string, number>>(
      (state as unknown as { facilities_state?: unknown })?.facilities_state,
    )

    // Finanças
    const caixa = (state as unknown as { cash_balance?: number })?.cash_balance ?? 0
    const tetoGasto = (state as unknown as { cost_cap_spent?: number })?.cost_cap_spent ?? 0
    const tetoRegulamentar = rules.financialCapAmount ?? 135_000_000
    const salarios = (() => {
      const ledger = asObj<Record<string, { salaryAnnual?: number }>>(
        (state as unknown as { contracts_ledger?: unknown })?.contracts_ledger,
      )
      const s1 = ledger?.driver1?.salaryAnnual ?? 0
      const s2 = ledger?.driver2?.salaryAnnual ?? 0
      const sr = ledger?.reserveDriver?.salaryAnnual ?? 0
      const eng = asObj<{ costAnnual?: number }>(ledger?.engineSupplier as unknown)
      const custoMotor = eng?.costAnnual ?? 0
      return { s1, s2, sr, custoMotor, total: s1 + s2 + sr + custoMotor }
    })()

    const cm = asObj(career.calendar_frozen as unknown) as FrozenCalendar | null
    const etapas = cal.roundsCount ?? cm?.roundsCount ?? 0
    const sprints = cal.sprintsCount ?? cm?.sprintsCount ?? 0

    return {
      configs,
      rules,
      cal,
      meuSnap,
      equipe,
      d1,
      d2,
      res,
      motor,
      arquetipo,
      ordenado,
      minhaPosicao,
      totalEquipes,
      meuPF,
      melhorPF,
      piorPF,
      fac,
      caixa,
      tetoGasto,
      tetoRegulamentar,
      salarios,
      etapas,
      sprints,
    }
  }, [career, state])

  /* ------------------------------------------------------------------ */
  /* TEXTO DERIVADO — cada frase sai de um número medido                 */
  /* ------------------------------------------------------------------ */
  const secoes: Section[] = useMemo(() => {
    if (!dados || !career) return []
    const {
      equipe,
      d1,
      d2,
      res,
      motor,
      arquetipo,
      minhaPosicao,
      totalEquipes,
      meuPF,
      melhorPF,
      piorPF,
      fac,
      caixa,
      tetoGasto,
      tetoRegulamentar,
      salarios,
      etapas,
      sprints,
    } = dados

    const nomeEquipe = equipe?.nome || dados.meuSnap?.teamName || 'Sua equipe'

    // Faixa de competitividade em linguagem de gestor, derivada do powerFactor.
    const faixa =
      meuPF >= melhorPF
        ? 'a referência do grid'
        : meuPF >= melhorPF - 8
          ? 'o grupo de frente'
          : meuPF >= (melhorPF + piorPF) / 2
            ? 'o pelotão intermediário'
            : 'a parte de baixo do grid'

    const folgaTeto = tetoRegulamentar - tetoGasto
    const margemCaixa = caixa - salarios.total

    const inst = fac
      ? Object.entries(fac)
          .map(([k, v]) => ({ k, v: Number(v) }))
          .sort((a, b) => b.v - a.v)
      : []
    const instFortes = inst.filter((x) => x.v >= 4)
    const instFracas = inst.filter((x) => x.v <= 2)

    const pontosFortes: string[] = []
    if (meuPF > (melhorPF + piorPF) / 2) pontosFortes.push('Pacote técnico acima da média do grid')
    if (instFortes.length > 0)
      pontosFortes.push(`${instFortes.length} instalação(ões) de nível alto (4-5)`)
    if (margemCaixa > 0) pontosFortes.push('Caixa cobre os compromissos do ano')
    if (d1 && d1.overall >= 90) pontosFortes.push(`${d1.nome} entre os mais rápidos do grid`)

    const fragilidades: string[] = []
    if (meuPF < (melhorPF + piorPF) / 2) fragilidades.push('Carro abaixo da média do grid')
    if (instFracas.length > 0)
      fragilidades.push(`${instFracas.length} instalação(ões) de nível baixo (1-2)`)
    if (margemCaixa <= 0) fragilidades.push('Compromissos do ano superam o caixa disponível')
    if (!res) fragilidades.push('Sem piloto reserva contratado')

    return [
      {
        icon: Building2,
        title: 'A equipe e a diretoria',
        body: (
          <p>
            Você assume a <strong>{nomeEquipe}</strong>
            {dados.meuSnap?.teamCode ? ` (${dados.meuSnap.teamCode})` : ''} em {career.current_year}
            , com força declarada de <strong>{meuPF}%</strong> — {minhaPosicao}ª de {totalEquipes}{' '}
            equipes do campeonato. A diretoria espera um gestor que entregue resultado sem
            comprometer a saúde financeira da operação.
          </p>
        ),
      },
      {
        icon: Target,
        title: 'Objetivos da temporada',
        body: (
          <ul className="list-disc pl-5 space-y-1">
            <li>
              Disputar <strong>{etapas} etapas</strong>
              {sprints > 0 ? `, sendo ${sprints} com Corrida Sprint` : ''}.
            </li>
            <li>
              Consolidar a equipe em {faixa} — hoje você está na {minhaPosicao}ª posição de força
              entre {totalEquipes}.
            </li>
            <li>
              Manter o gasto dentro do teto regulamentar de{' '}
              <strong>US$ {tetoRegulamentar.toLocaleString('pt-BR')}</strong>.
            </li>
          </ul>
        ),
      },
      {
        icon: UserRound,
        title: 'Pilotos',
        body: (
          <div className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { rot: 'Carro 1', d: d1 },
                { rot: 'Carro 2', d: d2 },
                { rot: 'Reserva', d: res },
              ].map(({ rot, d }) => (
                <div key={rot} className="rounded-lg border border-border/40 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {rot}
                  </div>
                  <div className="font-semibold text-sm mt-0.5">{d ? d.nome : 'Vaga aberta'}</div>
                  {d && (
                    <div className="text-[11px] text-muted-foreground font-mono mt-1">
                      geral {d.overall} · {d.pais}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        ),
      },
      {
        icon: Cpu,
        title: 'Motor e contratos',
        body: (
          <div className="space-y-1">
            <p>
              Fornecedor: <strong>{motor ? motor.nome : 'não definido'}</strong>
              {motor
                ? ` — potência ${motor.potencia}, confiabilidade ${motor.confiabilidade}, custo ${motor.custo}`
                : ''}
              .
            </p>
            <p className="text-muted-foreground">
              Cota de {dados.rules.engineAllocationPerDriver ?? 4} unidades de potência por piloto
              na temporada. Contratos iniciais já estão gravados e ativos: titulares e reserva.
            </p>
          </div>
        ),
      },
      {
        icon: Wallet,
        title: 'Orçamento e compromissos',
        body: (
          <div className="space-y-1 font-mono text-xs">
            <div className="flex justify-between">
              <span>Caixa disponível</span>
              <span>US$ {caixa.toLocaleString('pt-BR')}</span>
            </div>
            <div className="flex justify-between">
              <span>Compromissos anuais (salários + motor)</span>
              <span>US$ {salarios.total.toLocaleString('pt-BR')}</span>
            </div>
            <div className="flex justify-between">
              <span>Teto consumido</span>
              <span>
                US$ {tetoGasto.toLocaleString('pt-BR')} de US${' '}
                {tetoRegulamentar.toLocaleString('pt-BR')}
              </span>
            </div>
            <div className="flex justify-between pt-1 border-t border-border/30">
              <span>Folga no teto</span>
              <span className={folgaTeto < 0 ? 'text-destructive' : 'text-emerald-400'}>
                US$ {folgaTeto.toLocaleString('pt-BR')}
              </span>
            </div>
          </div>
        ),
      },
      {
        icon: Gauge,
        title: 'Competitividade do carro',
        body: (
          <div className="space-y-2">
            <p>
              Força de <strong>{meuPF}%</strong> contra {melhorPF}% do mais forte e {piorPF}% do
              mais fraco. Você está em {faixa}.
            </p>
            <div className="h-2 rounded bg-muted overflow-hidden">
              <div
                className="h-full bg-primary"
                style={{ width: `${Math.max(4, Math.min(100, meuPF))}%` }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Escala de 50 a 150 — quanto maior, mais potencial de desenvolvimento do carro.
            </p>
          </div>
        ),
      },
      {
        icon: TrendingUp,
        title: 'Infraestrutura e desenvolvimento',
        body: fac ? (
          <div className="space-y-1">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {inst.map(({ k, v }) => (
                <div key={k} className="rounded border border-border/30 px-2 py-1">
                  <div className="text-[10px] text-muted-foreground truncate">{k}</div>
                  <div className="font-mono text-sm">nível {v}</div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground pt-1">
              {instFortes.length} instalação(ões) em nível alto, {instFracas.length} em nível baixo.
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground">
            As instalações são inicializadas junto com a temporada; consulte a Central da Equipe.
          </p>
        ),
      },
      {
        icon: BadgeCheck,
        title: 'Pontos fortes, fragilidades e desafios',
        body: (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <div className="text-[10px] uppercase tracking-wider text-emerald-400 mb-1">
                Pontos fortes
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs">
                {pontosFortes.length > 0 ? (
                  pontosFortes.map((p) => <li key={p}>{p}</li>)
                ) : (
                  <li className="text-muted-foreground">Nenhum ponto forte evidente no momento</li>
                )}
              </ul>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-amber-400 mb-1">
                Fragilidades
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-xs">
                {fragilidades.length > 0 ? (
                  fragilidades.map((p) => <li key={p}>{p}</li>)
                ) : (
                  <li className="text-muted-foreground">
                    Nenhuma fragilidade crítica identificada
                  </li>
                )}
              </ul>
            </div>
          </div>
        ),
      },
      {
        icon: AlertTriangle,
        title: 'Expectativa da diretoria',
        body: (
          <p>
            Como <strong>{arquetipo?.displayName || 'novo gestor'}</strong>, a diretoria espera de
            você{' '}
            {arquetipo?.profileText
              ? arquetipo.profileText.toLowerCase()
              : 'resultado e disciplina financeira'}{' '}
            O primeiro objetivo é entregar a equipe pronta para a etapa 1 sem estourar o teto.
          </p>
        ),
      },
    ]
  }, [dados, career])

  /* ------------------------------------------------------------------ */
  const handleAssumir = () => {
    try {
      localStorage.setItem(`apex_briefing_seen_${careerId}`, '1')
    } catch {
      /* localStorage pode falhar; não impedir o fluxo */
    }
    // APEX_21 / R01: com a Central pronta, o briefing desemboca nela — é o
    // ponto de partida da carreira ativa. /equipe continua acessível e segue
    // sendo o destino de quem chega por link antigo.
    navigate('/central-carreira')
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh] gap-2 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin" /> Preparando o briefing...
      </div>
    )
  }

  if (error || !career || !dados) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-amber-400 mx-auto" />
        <p>{error || 'Não foi possível montar o briefing desta carreira.'}</p>
        <Button variant="outline" onClick={() => navigate('/carreiras')}>
          Voltar para carreiras
        </Button>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-8 min-w-0">
      <div className="text-center mb-8">
        <Badge variant="outline" className="mb-3 font-mono text-[10px] uppercase tracking-wider">
          Briefing inicial · {career.current_year}
        </Badge>
        <h1 className="text-3xl font-heading font-bold tracking-tight">
          Bem-vindo à{' '}
          <span className="text-primary">{dados.equipe?.nome || dados.meuSnap?.teamName}</span>
        </h1>
        <p className="text-muted-foreground mt-2 text-sm">
          {dados.arquetipo?.displayName || 'Gestor'} · {dados.minhaPosicao}ª força entre{' '}
          {dados.totalEquipes} equipes
        </p>
      </div>

      <div className="space-y-4">
        {secoes.map((s) => {
          const Icon = s.icon
          return (
            <section
              key={s.title}
              className="rounded-xl border border-border/40 bg-card/40 p-4 sm:p-5"
            >
              <h2 className="flex items-center gap-2 text-sm font-semibold mb-2">
                <Icon className="w-4 h-4 text-primary" />
                {s.title}
              </h2>
              <div className="text-sm text-muted-foreground [&_strong]:text-foreground">
                {s.body}
              </div>
            </section>
          )
        })}
      </div>

      <div className="mt-8 flex justify-center">
        <Button size="lg" onClick={handleAssumir} className="font-bold gap-2">
          Assumir a Equipe <ArrowRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  )
}
