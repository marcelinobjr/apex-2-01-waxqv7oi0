/**
 * CustomCareerWizard — Carreira Personalizada (ENTREGA-02)
 *
 * FLUXO APROVADO (8 passos, condensando os 11 do briefing em etapas de tela):
 *   1. Identidade
 *   2. Universo (equipes participantes)
 *   3. Escalações (titulares e reservas)
 *   4. Fornecedores de motores
 *   5. Calendário (quantidade, seleção, ordem e Sprints por circuito)
 *   6. Regulamento (pontuação, bônus, teto, cota de PU)
 *   7. Arquétipo + Equipe gerenciada
 *   8. Revisão / Briefing  ->  cria e vai para a Central
 *
 * REAPROVEITA EXATAMENTE OS MESMOS SERVIÇOS DA CARREIRA RÁPIDA:
 *   `careerService.createCareer`, `buildCanonicalPresetRounds`,
 *   `validateCalendarConfiguration`, `ScoringPolicy`.
 * Não há motor paralelo, nem serviço duplicado.
 *
 * BRIEFING: esta entrega entrega o briefing FUNCIONAL (resumo verificável dos
 * dados que serão congelados). O aprofundamento visual/narrativo é da Entrega 3.
 */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Trash2, Plus } from 'lucide-react'
import { teams, drivers, engines, managers, activeCircuits } from '@/data/game'
import { careerService } from '@/services/career'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { toast } from 'sonner'
import {
  buildRoundsFromCircuitIds,
  validateCalendarConfiguration,
  CALENDAR_2026_ROUNDS,
  type CalendarRoundConfig,
} from '@/services/calendarService'
import {
  CHALLENGER_2026_TEAM_IDS,
  CHALLENGER_2026_LINEUP,
  CHALLENGER_GRID_F1,
} from '@/data/challengerPreset'
import { ArchetypeCard } from '@/components/career/ArchetypeCard'
import { TeamCard, forcaDaEquipe } from '@/components/career/TeamCard'
import { TeamEmblemAvatar } from '@/components/career/GridLineupControls'
import { FIA_2026_SCORING_POLICY, type ScoringPolicy } from '@/services/scoringPolicyService'

/**
 * Barra curta de nota — usada em Motores.
 * Fica em módulo (não dentro do componente) para o seletor de motor do
 * TeamCard também poder usar uma barra igual, se precisar.
 */
function MotorMiniBarra({ rotulo, valor }: { rotulo: string; valor: number }) {
  const cor =
    valor >= 88 ? '#22d3ee' : valor >= 78 ? '#7dd3fc' : valor >= 68 ? '#e2e8f0' : '#f59e0b'
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-1">
        <span className="text-[8px] text-muted-foreground truncate">{rotulo}</span>
        <span className="text-[8px] font-mono shrink-0" style={{ color: cor }}>
          {valor}
        </span>
      </div>
      <div className="h-[2px] rounded-full mt-0.5 overflow-hidden bg-white/[0.09]">
        <div className="h-full rounded-full" style={{ width: `${valor}%`, background: cor }} />
      </div>
    </div>
  )
}

const STEPS = [
  { num: 1, label: 'Identidade' },
  { num: 2, label: 'Universo' },
  { num: 3, label: 'Escalações' },
  { num: 4, label: 'Motores' },
  { num: 5, label: 'Calendário' },
  { num: 6, label: 'Regulamento' },
  { num: 7, label: 'Equipe' },
  { num: 8, label: 'Revisão' },
]

/**
 * ENTREGA-03 — PILOTOS LENDÁRIOS disponíveis para inclusão opcional.
 *
 * São IDs do catálogo do próprio jogo (188 pilotos), escolhidos por serem
 * campeões mundiais ou nomes históricos já presentes nele. NÃO invento piloto
 * nenhum: a lista é de IDs reais, e a tela confere com `drivers.find` — id que
 * não existir simplesmente não aparece.
 *
 * Entram como pilotos LIVRES no mercado da carreira. Não ocupam vaga de
 * titular automaticamente: quem escala é o jogador, como manda a regra.
 */
const LEGEND_DRIVER_IDS: readonly string[] = [
  'pil_0035', // Lewis Hamilton
  'pil_0002', // Fernando Alonso
  'pil_0078', // Max Verstappen
  'pil_0048', // Charles Leclerc
  'pil_0057', // Lando Norris
  'pil_0069', // George Russell
  'pil_0070', // Carlos Sainz
  'pil_0001', // Alex Albon
  'pil_0064', // Sergio Pérez
  'pil_0010', // Valtteri Bottas
  'pil_0074', // Yuki Tsunoda
  'pil_0038', // Nico Hülkenberg
]

type Lineup = { driver1Id: string; driver2Id: string; reserveDriverId: string; engineId: string }

export default function CustomCareerWizard() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [careerName, setCareerName] = useState('Minha Carreira Personalizada')
  const [initialYear] = useState(2026)

  // 2. Universo — equipes participantes
  //
  // DEFAULT = a distribuição aprovada: 11 equipes na F1 e 22 na Challenger.
  //
  // Antes vinha com as 33 na F1, e as da Challenger apareciam marcadas como
  // "F1" no card (cada equipe corre em UM campeonato só). Agora a F1 nasce com
  // as 11 da tabela aprovada, e a Challenger com as 22 dela.
  const [selectedTeams, setSelectedTeams] = useState<string[]>(
    CHALLENGER_GRID_F1.map((l) => l.teamId),
  )

  // 3/4. Escalações e motores
  //
  // PONTO DE PARTIDA = GRID 2026 APROVADO, não o catálogo em ordem.
  //
  // Antes o wizard pegava pilotos por índice de array (`drivers[i*3]`), o que
  // dava escalações sem sentido. Agora o default é a escalação oficial de 2026:
  // as 11 equipes da F1 (Carreira Rápida) e as 22 da Challenger, exatamente a
  // tabela aprovada pelo proprietário — 33 equipes, 99 pilotos, 0 repetição.
  //
  // O jogador continua livre para trocar tudo; isto é só o ponto de partida.
  const [lineups, setLineups] = useState<Record<string, Lineup>>(() => {
    const init: Record<string, Lineup> = {}

    // F1 — escalação aprovada
    for (const l of CHALLENGER_GRID_F1) {
      init[l.teamId] = {
        driver1Id: l.driver1Id,
        driver2Id: l.driver2Id,
        reserveDriverId: l.reserveDriverId,
        engineId: l.engineId,
      }
    }

    // Challenger — escalação aprovada
    for (const l of CHALLENGER_2026_LINEUP) {
      if (!init[l.teamId]) {
        init[l.teamId] = {
          driver1Id: l.driver1Id,
          driver2Id: l.driver2Id,
          reserveDriverId: l.reserveDriverId,
          engineId: l.engineId,
        }
      }
    }

    // Qualquer equipe do catálogo fora das duas listas: mantém comportamento
    // antigo só para ela, sem quebrar e sem deixar vaga vazia.
    teams.forEach((t, i) => {
      if (init[t.id]) return
      init[t.id] = {
        driver1Id: drivers[(i * 3) % drivers.length]?.id || '',
        driver2Id: drivers[(i * 3 + 1) % drivers.length]?.id || '',
        reserveDriverId: drivers[(i * 3 + 2) % drivers.length]?.id || '',
        engineId: engines[i % engines.length]?.id || engines[0].id,
      }
    })

    return init
  })

  // 5. Calendário — ENTREGA-03: seleção EXPLÍCITA, na ordem do jogador.
  // Começa no calendário aprovado de 2026; ele pode remover, reordenar e
  // acrescentar qualquer circuito ativo do catálogo.
  const [selectedCircuitIds, setSelectedCircuitIds] = useState<string[]>([...CALENDAR_2026_ROUNDS])
  const [sprintCircuitIds, setSprintCircuitIds] = useState<string[]>([
    'CIR-0002',
    'CIR-0006',
    'CIR-0007',
    'CIR-0012',
    'CIR-0015',
    'CIR-0018',
  ])

  // ENTREGA-03: pilotos lendários (opcional). Marcados como lendários nesta
  // carreira; entram como pilotos livres disponíveis no mercado.
  const [legendsEnabled, setLegendsEnabled] = useState(false)
  const [selectedLegendIds, setSelectedLegendIds] = useState<string[]>([])

  // ENTREGA-04 — APEX CHALLENGER na Carreira Personalizada.
  //
  // Aqui o jogador DISTRIBUI as equipes entre os campeonatos. Uma equipe está
  // sempre num campeonato só: se entra na Challenger, sai da F1 (e vice-versa).
  // Desligar a Challenger é uma configuração válida — é assim que se monta um
  // universo sem Challenger, como o proprietário pediu.
  const [challengerEnabled, setChallengerEnabled] = useState(true)
  const [selectedChallengerTeamIds, setSelectedChallengerTeamIds] = useState<string[]>([
    ...CHALLENGER_2026_TEAM_IDS,
  ])

  // 6. Regulamento
  const [gpPointsText, setGpPointsText] = useState('25-18-15-12-10-8-6-4-2-1')
  const [sprintPointsText, setSprintPointsText] = useState('8-7-6-5-4-3-2-1')
  const [poleBonus, setPoleBonus] = useState(0)
  const [fastestLapBonus, setFastestLapBonus] = useState(0)
  const [financialCap, setFinancialCap] = useState(135_000_000)
  const [engineAllocation, setEngineAllocation] = useState(4)

  // 7. Arquétipo + equipe
  const [selectedManagerId, setSelectedManagerId] = useState<string>(managers[0].id)
  const [managedTeamId, setManagedTeamId] = useState<string>(teams[0].id)
  const [powerFactor, setPowerFactor] = useState<number>(100)

  const parsePoints = (txt: string): number[] =>
    txt
      .split('-')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n) && n >= 0)

  const gpPoints = useMemo(() => parsePoints(gpPointsText), [gpPointsText])
  const sprintPoints = useMemo(() => parsePoints(sprintPointsText), [sprintPointsText])

  /**
   * ENTREGA-03: o calendário vem da SELEÇÃO EXPLÍCITA do jogador
   * (`selectedCircuitIds`), na ordem em que ele montou — não de um recorte do
   * catálogo. `buildRoundsFromCircuitIds` descarta circuito inativo e renumera
   * 1..N.
   */
  const rounds: CalendarRoundConfig[] = useMemo(
    () => buildRoundsFromCircuitIds(selectedCircuitIds, sprintCircuitIds),
    [selectedCircuitIds, sprintCircuitIds],
  )

  const calendarCheck = useMemo(() => validateCalendarConfiguration(rounds), [rounds])

  /** Conflitos de escalação: piloto em mais de uma vaga. */
  const driverConflicts = useMemo(() => {
    const seen = new Map<string, string>()
    const conflitos: string[] = []
    for (const tId of selectedTeams) {
      const l = lineups[tId]
      if (!l) continue
      const vagas: Array<[string, string]> = [
        ['titular 1', l.driver1Id],
        ['titular 2', l.driver2Id],
        ['reserva', l.reserveDriverId],
      ]
      // AJUSTE 06 (regra global): o jogador lê NOMES, nunca ids técnicos.
      const nomeEq = (id: string) => teams.find((x) => x.id === id)?.nome || 'equipe'
      const nomeP = (id: string) => drivers.find((d) => d.id === id)?.nome || 'piloto'
      for (const [rot, dId] of vagas) {
        if (!dId) continue
        const ant = seen.get(dId)
        if (ant) conflitos.push(`${nomeP(dId)} está em ${ant} e em ${nomeEq(tId)} (${rot})`)
        else seen.set(dId, `${nomeEq(tId)} (${rot})`)
      }
      if (l.driver1Id && l.driver1Id === l.driver2Id) {
        conflitos.push(`${nomeEq(tId)}: mesmo piloto nos dois carros`)
      }
    }
    return conflitos
  }, [selectedTeams, lineups])

  /**
   * Equipes do card editável, unindo F1 e Challenger.
   *
   * `selectedTeams` = equipes da F1; `selectedChallengerTeamIds` = equipes da
   * Challenger. Uma equipe está em UM campeonato só, então a lista é a união
   * das duas — e o rodapé do card diz em qual campeonato ela está.
   */
  const equipesDoUniverso = useMemo(() => {
    const f1 = selectedTeams.map((id) => ({ teamId: id, nota: 'F1' }))
    const ch = selectedChallengerTeamIds
      .filter((id) => !selectedTeams.includes(id))
      .map((id) => ({ teamId: id, nota: 'APEX Challenger' }))
    return [...f1, ...ch]
  }, [selectedTeams, selectedChallengerTeamIds])

  /** Ranking de força + posição, com a escalação ATUAL (muda quando edita). */
  const rankingEditavel = useMemo(() => {
    const comForca = equipesDoUniverso.map((e) => {
      const t = teams.find((x) => x.id === e.teamId)
      const l = lineups[e.teamId]
      return {
        ...e,
        team: t || null,
        teamName: t?.nome || 'Equipe',
        lineup: l,
        forca: forcaDaEquipe(e.teamId, l?.driver1Id, l?.driver2Id),
      }
    })
    comForca.sort((a, b) => b.forca - a.forca)
    return comForca.map((e, i) => ({ ...e, position: i + 1 }))
  }, [equipesDoUniverso, lineups])

  /**
   * Onde cada piloto está agora: `driverId -> "McLaren · CARRO 1"`.
   *
   * É o mapa que o seletor usa para oferecer a TROCA. Antes eu passava um Set
   * de "bloqueados"; agora passo o paradeiro, porque escolher um piloto ocupado
   * é uma operação válida (ele troca de lugar com quem está na vaga de destino).
   */
  const ondeEsta = useMemo(() => {
    const mapa: Record<string, string> = {}
    const rotulo: Record<'driver1Id' | 'driver2Id' | 'reserveDriverId', string> = {
      driver1Id: 'CARRO 1',
      driver2Id: 'CARRO 2',
      reserveDriverId: 'RESERVA',
    }
    for (const e of equipesDoUniverso) {
      const l = lineups[e.teamId]
      if (!l) continue
      const nomeEq = teams.find((t) => t.id === e.teamId)?.nome || 'Equipe'
      for (const campo of ['driver1Id', 'driver2Id', 'reserveDriverId'] as const) {
        const id = l[campo]
        if (id) mapa[id] = `${nomeEq} · ${rotulo[campo]}`
      }
    }
    return mapa
  }, [equipesDoUniverso, lineups])

  /**
   * TROCA DIRETA entre vagas.
   *
   * Regra (decisão do proprietário): ao escolher um piloto que JÁ está em outra
   * vaga, ele vem para a vaga de destino e o piloto que ocupava o destino vai
   * para a vaga de origem. Uma troca, dois lugares afetados, nenhum piloto
   * duplicado e nenhuma vaga vazia.
   *
   * Se o piloto escolhido estiver LIVRE, é uma simples substituição.
   * Se a vaga de destino estiver vazia, não há com quem trocar: o escolhido
   * apenas ocupa a vaga.
   *
   * A troca acontece no MESMO update de estado — nunca há um instante em que o
   * piloto esteja em duas equipes.
   */
  const trocarPiloto = (
    destinoTeamId: string,
    destinoSlot: 'driver1Id' | 'driver2Id' | 'reserveDriverId',
    escolhidoId: string,
  ) => {
    setLineups((prev) => {
      const destinoAtual = prev[destinoTeamId]?.[destinoSlot] || ''
      if (destinoAtual === escolhidoId) return prev

      // Onde o escolhido está hoje (se estiver ocupado).
      let origem: { teamId: string; slot: 'driver1Id' | 'driver2Id' | 'reserveDriverId' } | null =
        null
      for (const e of equipesDoUniverso) {
        const l = prev[e.teamId]
        if (!l) continue
        for (const campo of ['driver1Id', 'driver2Id', 'reserveDriverId'] as const) {
          if (l[campo] === escolhidoId) origem = { teamId: e.teamId, slot: campo }
        }
      }

      const proximo: Record<string, Lineup> = { ...prev }

      // 1. O escolhido assume o destino.
      proximo[destinoTeamId] = { ...proximo[destinoTeamId], [destinoSlot]: escolhidoId }

      // 2. Quem estava no destino vai para a origem do escolhido — a troca.
      if (origem && destinoAtual) {
        proximo[origem.teamId] = { ...proximo[origem.teamId], [origem.slot]: destinoAtual }
      } else if (origem && !destinoAtual) {
        // Destino vazio: não há troca, o escolhido simplesmente muda de lugar.
        proximo[origem.teamId] = { ...proximo[origem.teamId], [origem.slot]: '' }
      }

      return proximo
    })
  }

  const toggleTeam = (id: string) => {
    setSelectedTeams((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) {
          toast.warning('O grid precisa de pelo menos 2 equipes.')
          return prev
        }
        const next = prev.filter((x) => x !== id)
        if (managedTeamId === id) setManagedTeamId(next[0])
        return next
      }
      return [...prev, id]
    })
  }

  /**
   * PASSO 2 — incluir/excluir uma equipe do campeonato, olhando o catálogo todo.
   *
   * O passo mostra as 33 equipes, marcadas ou não. Clicar numa marcada a tira
   * do campeonato (de onde ela estiver); clicar numa desmarcada a coloca na F1.
   * A Challenger continua sendo configurada no passo 5, que tem a regra própria
   * de "uma equipe em um campeonato só".
   */
  const alternarEquipeDoCatalogo = (id: string) => {
    if (selectedTeams.includes(id)) {
      toggleTeam(id)
      return
    }
    if (challengerEnabled && selectedChallengerTeamIds.includes(id)) {
      setSelectedChallengerTeamIds((prev) => prev.filter((x) => x !== id))
      return
    }
    setSelectedTeams((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  /** Equipes do catálogo que estão FORA do campeonato — separadas por campeonato. */
  const excluidas = useMemo(() => {
    return teams
      .filter((t) => !selectedTeams.includes(t.id))
      .filter((t) => !(challengerEnabled && selectedChallengerTeamIds.includes(t.id)))
      .map((t) => t.id)
  }, [selectedTeams, selectedChallengerTeamIds, challengerEnabled])

  const incluirEquipe = (id: string) => {
    setSelectedTeams((prev) => (prev.includes(id) ? prev : [...prev, id]))
  }

  /**
   * Catálogo INTEIRO com força e posição — as 33 equipes, marcadas ou não.
   *
   * O passo 2 precisa mostrar o que está fora do campeonato também, senão não
   * existe como incluir uma equipe que o jogador tirou. Usa o mesmo cálculo de
   * força do ranking (`forcaDaEquipe`) para a posição ser coerente entre os
   * dois passos.
   */
  const catalogoComForca = useMemo(() => {
    const comForca = teams.map((t) => {
      const l = lineups[t.id]
      return {
        teamId: t.id,
        team: t,
        teamName: t.nome || 'Equipe',
        lineup: l,
        nota:
          selectedChallengerTeamIds.includes(t.id) && challengerEnabled ? 'APEX Challenger' : 'F1',
        forca: forcaDaEquipe(t.id, l?.driver1Id, l?.driver2Id),
      }
    })
    comForca.sort((a, b) => b.forca - a.forca)
    return comForca.map((e, i) => ({ ...e, position: i + 1 }))
  }, [lineups, selectedChallengerTeamIds, challengerEnabled])

  const toggleSprintCircuit = (circuitId: string) => {
    setSprintCircuitIds((prev) =>
      prev.includes(circuitId) ? prev.filter((c) => c !== circuitId) : [...prev, circuitId],
    )
  }

  const buildPayload = () => {
    const payloadLineups: Record<
      string,
      { driver1Id: string; driver2Id: string; engineId: string }
    > = {}
    const reserveDrivers: Record<string, string> = {}
    for (const tId of selectedTeams) {
      const l = lineups[tId]
      if (!l) continue
      payloadLineups[tId] = {
        driver1Id: l.driver1Id,
        driver2Id: l.driver2Id,
        engineId: l.engineId,
      }
      if (l.reserveDriverId) reserveDrivers[tId] = l.reserveDriverId
    }

    const policy: ScoringPolicy = {
      ...FIA_2026_SCORING_POLICY,
      id: 'CUSTOM',
      gpPoints,
      sprintPoints,
      poleBonus,
      fastestLapBonus,
    }

    return {
      name: careerName.trim(),
      initialYear,
      universeType: 'livre',
      managerArchetypeId: selectedManagerId,
      managedTeamId,
      managedTeamPowerFactor: powerFactor,
      selectedTeamIds: selectedTeams,
      lineups: payloadLineups,
      reserveDrivers,
      customRounds: rounds,
      scoringPolicy: policy,
      financialCapAmount: financialCap,
      engineAllocationPerDriver: engineAllocation,
      // ENTREGA-03: pilotos lendários escolhidos entram como livres no mercado.
      legendDriverIds: legendsEnabled ? selectedLegendIds : [],
      // ENTREGA-04: equipes que disputam a Challenger. Vazio = universo sem
      // Challenger, que é uma configuração válida e explicitamente permitida.
      challengerTeamIds: challengerEnabled ? selectedChallengerTeamIds : [],
    }
  }

  const canCreate =
    careerName.trim().length > 0 &&
    driverConflicts.length === 0 &&
    calendarCheck.valid &&
    gpPoints.length > 0 &&
    selectedTeams.includes(managedTeamId)

  const handleCreate = async () => {
    if (!canCreate) {
      toast.error('Resolva os bloqueios da revisão antes de criar.')
      return
    }
    try {
      setIsSubmitting(true)
      const result = await careerService.createCareer(buildPayload())
      toast.success(
        `Carreira "${result.career.name}" criada com regulamento e calendário próprios.`,
      )
      // ENTREGA-03: o briefing é obrigatório entre a criação e a Central.
      navigate(`/carreira/${result.career.id}/briefing`)
    } catch (err: unknown) {
      console.error('Falha ao criar carreira personalizada:', err)
      const errObj = err as { response?: { message?: string }; message?: string }
      toast.error(errObj?.response?.message || errObj?.message || getErrorMessage(err))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="career-wizard-container max-w-6xl mx-auto px-4 py-8 min-w-0">
      <div className="wizard-header text-center mb-8">
        <h1 className="text-3xl font-heading font-bold tracking-tight">
          Carreira <span className="text-primary">Personalizada</span>
        </h1>
        <p className="text-muted-foreground mt-2">
          Monte o campeonato: equipes, escalações, motores, calendário e regulamento.
        </p>
      </div>

      <div className="career-wizard-stepper flex items-center justify-center gap-2 mt-6 overflow-x-auto pb-2">
        {STEPS.map((st) => (
          <div
            key={st.num}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-[11px] font-mono whitespace-nowrap ${
              step === st.num
                ? 'border-primary bg-primary/10 text-primary'
                : step > st.num
                  ? 'border-emerald-500/40 text-emerald-400'
                  : 'border-border/40 text-muted-foreground'
            }`}
          >
            {step > st.num ? <CheckCircle2 className="w-3 h-3" /> : <span>{st.num}</span>}
            {st.label}
          </div>
        ))}
      </div>

      <div className="mt-8">
        {step === 1 && (
          <div className="max-w-xl mx-auto space-y-4">
            <div className="space-y-2">
              <Label htmlFor="custom-name">Nome da carreira</Label>
              <Input
                id="custom-name"
                value={careerName}
                onChange={(e) => setCareerName(e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Ano inicial {initialYear}. Você define equipes, pilotos, motores, calendário e
              pontuação — nada é imposto.
            </p>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                {selectedTeams.length + (challengerEnabled ? selectedChallengerTeamIds.length : 0)}{' '}
                de {teams.length} equipes no campeonato
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedTeams(teams.map((t) => t.id))}
                >
                  Todas
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSelectedTeams([])}>
                  Nenhuma
                </Button>
              </div>
            </div>
            {/*
              PASSO 2 — MONTAR O GRID, só isso.

              Este passo renderizava os MESMOS cards editáveis do passo 3: mesma
              lista, mesma grade, mesma edição de piloto. Quem avançava via a
              tela repetida e editava a escalação sem perceber onde estava.

              Agora o card aqui é somente leitura (`mode="view"`): mostra a
              equipe, a força, a posição e quem está escalado. O clique serve
              para INCLUIR ou EXCLUIR a equipe do campeonato. Editar piloto,
              reserva e motor é no passo 3 — um lugar só para cada coisa.
            */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[600px] overflow-y-auto pr-1">
              {catalogoComForca.map((tp) => {
                const marcada =
                  selectedTeams.includes(tp.teamId) ||
                  (challengerEnabled && selectedChallengerTeamIds.includes(tp.teamId))
                return (
                  <TeamCard
                    key={tp.teamId}
                    team={tp.team}
                    teamName={tp.teamName}
                    driver1Id={tp.lineup?.driver1Id || ''}
                    driver2Id={tp.lineup?.driver2Id || ''}
                    reserveDriverId={tp.lineup?.reserveDriverId}
                    engineId={tp.lineup?.engineId || tp.team?.engineId || ''}
                    position={tp.position}
                    totalEquipes={catalogoComForca.length}
                    selected={marcada}
                    onSelect={() => alternarEquipeDoCatalogo(tp.teamId)}
                    mode="view"
                    nota={tp.nota}
                  />
                )
              })}
            </div>

            {excluidas.length > 0 && (
              <div className="rounded-lg border border-border/40 p-3 space-y-2">
                <div className="text-xs font-semibold">
                  Fora do campeonato ({excluidas.length}) — clique para incluir de volta
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {excluidas.map((tId) => {
                    const t = teams.find((x) => x.id === tId)
                    return (
                      <button
                        key={tId}
                        type="button"
                        onClick={() => incluirEquipe(tId)}
                        className="rounded border border-border/40 px-2 py-1 text-[11px] hover:bg-white/5"
                      >
                        {t?.nome || tId} +
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          /*
            ESTE PASSO USA O MESMO CARD DO PASSO 2.

            Antes era uma grade de <select> cru. Era lá que o mesmo piloto podia
            ser escalado em duas equipes — o Alonso aparecia em McLaren e Aston
            Martin — porque o <select> listava os 188 pilotos sem trava nenhuma.
            O card bloqueia quem já está escalado, então a origem do conflito
            deixou de existir. A edição continua possível aqui, como antes.
          */
          <div className="space-y-3">
            {/*
              AQUI SÓ ENTRA QUEM FOI ESCOLHIDO NO PASSO 2.

              Pedido do proprietário (01/12): as equipes que já foram definidas
              em Universo não podem ser trocadas aqui. `rankingEditavel` já
              deriva de `equipesDoUniverso` (F1 marcada + Challenger marcada),
              então uma equipe desmarcada não aparece — e por consequência não
              existe caminho para escalá-la sem voltar ao passo 2 e incluí-la.

              O aviso abaixo deixa isso explícito em vez de o jogador descobrir
              procurando uma equipe que não está na lista.
            */}
            <div className="rounded-lg border border-border/40 p-2.5 text-[11px] text-muted-foreground flex items-center justify-between gap-2">
              <span>
                {rankingEditavel.length} equipe{rankingEditavel.length === 1 ? '' : 's'} definida
                {rankingEditavel.length === 1 ? '' : 's'} em Universo.
                {excluidas.length > 0 && (
                  <>
                    {' '}
                    {excluidas.length} fora do campeonato não aparece
                    {excluidas.length === 1 ? '' : 'm'} aqui.
                  </>
                )}
              </span>
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => setStep(2)}>
                Alterar equipes
              </Button>
            </div>

            {driverConflicts.length > 0 && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                <div className="font-semibold mb-1">Conflitos de escalação</div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {driverConflicts.slice(0, 6).map((c, i) => (
                    <li key={i}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[600px] overflow-y-auto pr-1">
              {rankingEditavel.map((tp) => (
                <TeamCard
                  key={tp.teamId}
                  team={tp.team}
                  teamName={tp.teamName}
                  driver1Id={tp.lineup?.driver1Id || ''}
                  driver2Id={tp.lineup?.driver2Id || ''}
                  reserveDriverId={tp.lineup?.reserveDriverId}
                  engineId={tp.lineup?.engineId || tp.team?.engineId || ''}
                  position={tp.position}
                  totalEquipes={rankingEditavel.length}
                  selected={selectedTeams.includes(tp.teamId)}
                  /*
                    SEM `onSelect` AQUI, de propósito.
                    Antes o card chamava `toggleTeam` também no passo 3: clicar
                    em qualquer lugar da equipe a REMOVIA do campeonato. Agora
                    que a lista é a definida em Universo, clique não pode
                    desfazer a escolha — só o botão "Alterar equipes" volta ao
                    passo 2. Os lápis continuam funcionando normalmente.
                  */
                  mode="edit"
                  onChangeDriver={(slot, id) => trocarPiloto(tp.teamId, slot, id)}
                  onChangeEngine={(id) =>
                    setLineups((prev) => ({
                      ...prev,
                      [tp.teamId]: { ...prev[tp.teamId], engineId: id },
                    }))
                  }
                  ondeEsta={ondeEsta}
                  nota={tp.nota}
                />
              ))}
            </div>
          </div>
        )}

        {step === 4 && (
          /*
            MOTORES — emblema + características, não só um <select> de nome.

            A tabela do catálogo (`engines`) traz 4 notas por motor: potência,
            confiabilidade, eficiência e potencial, mais a faixa de custo. Antes
            a tela mostrava só o NOME num dropdown, e toda essa informação
            ficava escondida — o jogador trocava de motor no escuro.

            Aqui cada equipe do grid carrega a ficha completa do motor que usa e
            pode trocar clicando no painel do fornecedor.
          */
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {engines.length} unidades de potência no catálogo. Cada equipe mostra a ficha do motor
              que está usando — clique para trocar.
            </p>
            <div className="max-h-[520px] overflow-y-auto space-y-2 pr-1">
              {equipesDoUniverso.map((e) => {
                const t = teams.find((x) => x.id === e.teamId)
                const enId = lineups[e.teamId]?.engineId || t?.engineId || ''
                const en = engines.find((x) => x.id === enId)
                return (
                  <div
                    key={e.teamId}
                    className="rounded-lg border border-border/40 p-3 flex items-center gap-3"
                  >
                    {/* Emblema da equipe, para saber de quem é o motor */}
                    {t && <TeamEmblemAvatar team={t} />}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold truncate">
                        {t?.nome || 'Equipe não identificada'}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 mt-0.5">
                        <span className="text-[9px] rounded px-1.5 py-0.5 bg-white/5 text-muted-foreground">
                          {e.nota}
                        </span>
                        {en ? (
                          <span className="text-[9px] text-muted-foreground">
                            {en.nome} · {en.pais}
                          </span>
                        ) : (
                          <span className="text-[9px] text-destructive">Motor não definido</span>
                        )}
                      </div>
                    </div>

                    {en && (
                      <div className="hidden sm:grid grid-cols-2 gap-x-3 gap-y-1 shrink-0 w-[190px]">
                        <MotorMiniBarra rotulo="Pot" valor={en.potencia} />
                        <MotorMiniBarra rotulo="Conf" valor={en.confiabilidade} />
                        <MotorMiniBarra rotulo="Efic" valor={en.eficiencia} />
                        <MotorMiniBarra rotulo="Potl" valor={en.potencial} />
                      </div>
                    )}

                    <select
                      value={enId}
                      onChange={(ev) =>
                        setLineups((prev) => ({
                          ...prev,
                          [e.teamId]: { ...prev[e.teamId], engineId: ev.target.value },
                        }))
                      }
                      className="bg-background border border-border/40 rounded px-2 py-1 text-xs shrink-0 max-w-[128px]"
                      aria-label={`Motor de ${t?.nome || e.teamId}`}
                    >
                      {engines.map((op) => (
                        <option key={op.id} value={op.id}>
                          {op.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              })}
            </div>

            {/* FICHA COMPLETA do fornecedor — emblema grande e as 4 notas */}
            <div className="rounded-lg border border-border/40 p-3">
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
                Fornecedores do catálogo
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {engines.map((en) => (
                  <div key={en.id} className="rounded-lg border border-border/40 p-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="shrink-0 inline-flex items-center justify-center rounded-md bg-white px-2 py-1">
                        <img
                          src={en.imagem}
                          alt={`Emblema ${en.nome}`}
                          className="h-6 object-contain"
                          loading="lazy"
                          onError={(ev) => {
                            ev.currentTarget.style.display = 'none'
                          }}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold truncate">{en.nome}</div>
                        <div className="text-[9px] text-muted-foreground truncate">{en.pais}</div>
                      </div>
                      <span
                        className="text-[8px] rounded px-1.5 py-0.5 shrink-0"
                        style={{
                          color: en.custo === 'Alto' ? '#e0b341' : '#22d3ee',
                          background:
                            en.custo === 'Alto' ? 'rgba(224,179,65,0.12)' : 'rgba(34,211,238,0.10)',
                        }}
                      >
                        {en.custo}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                      <MotorMiniBarra rotulo="Potência" valor={en.potencia} />
                      <MotorMiniBarra rotulo="Confiabilidade" valor={en.confiabilidade} />
                      <MotorMiniBarra rotulo="Eficiência" valor={en.eficiencia} />
                      <MotorMiniBarra rotulo="Potencial" valor={en.potencial} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <p className="text-sm">
                <span className="font-semibold">{rounds.length}</span> etapas selecionadas ·{' '}
                <span className="font-semibold">
                  {rounds.filter((r) => sprintCircuitIds.includes(r.circuit_id)).length}
                </span>{' '}
                com Sprint
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setSelectedCircuitIds([...CALENDAR_2026_ROUNDS])}
                >
                  Restaurar 2026
                </Button>
                <Button size="sm" variant="outline" onClick={() => setSelectedCircuitIds([])}>
                  Limpar
                </Button>
              </div>
            </div>

            {/* Calendário escolhido: ordem = ordem da lista, com reordenação. */}
            <div className="rounded-lg border border-border/40 divide-y divide-border/20 max-h-[260px] overflow-y-auto">
              {rounds.length === 0 && (
                <div className="p-3 text-xs text-muted-foreground">
                  Nenhum circuito selecionado. Escolha abaixo.
                </div>
              )}
              {rounds.map((r, idx) => (
                <div key={r.circuit_id} className="p-2 flex items-center gap-2 text-xs">
                  <span className="font-mono w-6 text-muted-foreground">R{idx + 1}</span>
                  <span className="flex-1 truncate">{r.track_name}</span>
                  {sprintCircuitIds.includes(r.circuit_id) && (
                    <Badge variant="outline" className="text-[9px]">
                      Sprint
                    </Badge>
                  )}
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() =>
                      setSelectedCircuitIds((prev) => {
                        const next = [...prev]
                        ;[next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]
                        return next
                      })
                    }
                    className="px-1.5 disabled:opacity-30"
                    title="Subir"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === rounds.length - 1}
                    onClick={() =>
                      setSelectedCircuitIds((prev) => {
                        const next = [...prev]
                        ;[next[idx + 1], next[idx]] = [next[idx], next[idx + 1]]
                        return next
                      })
                    }
                    className="px-1.5 disabled:opacity-30"
                    title="Descer"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedCircuitIds((prev) => prev.filter((x) => x !== r.circuit_id))
                    }
                    className="px-1.5 text-destructive"
                    title="Remover"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>

            {/* Catálogo disponível para adicionar */}
            <div className="space-y-2">
              <Label>Adicionar circuito do catálogo</Label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 max-h-[200px] overflow-y-auto">
                {activeCircuits
                  .filter((c) => !selectedCircuitIds.includes(c.id))
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCircuitIds((prev) => [...prev, c.id])}
                      className="rounded border border-border/40 p-2 text-[11px] text-left truncate hover:border-primary"
                    >
                      <Plus className="w-3 h-3 inline mr-1" />
                      {c.nome}
                    </button>
                  ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Sprints (por circuito, não por posição)</Label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 max-h-[260px] overflow-y-auto">
                {rounds.map((r) => {
                  const on = sprintCircuitIds.includes(r.circuit_id)
                  return (
                    <button
                      key={r.circuit_id}
                      type="button"
                      onClick={() => toggleSprintCircuit(r.circuit_id)}
                      className={`rounded border p-2 text-[11px] text-left truncate ${
                        on
                          ? 'border-primary bg-primary/10'
                          : 'border-border/40 text-muted-foreground'
                      }`}
                    >
                      R{r.round} · {r.track_name}
                    </button>
                  )
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {rounds.filter((r) => sprintCircuitIds.includes(r.circuit_id)).length} etapas com
                Sprint
              </p>
            </div>

            {!calendarCheck.valid && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                <div className="font-semibold mb-1">Calendário inválido</div>
                <ul className="list-disc pl-4">
                  {calendarCheck.errors.map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* ENTREGA-04 — DISTRIBUIÇÃO DE CAMPEONATOS.
                Cada equipe pertence a UM campeonato. Desligar a Challenger é
                permitido: é assim que se monta universo sem Challenger. */}
            <div className="rounded-lg border border-border/40 p-3 space-y-3">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={challengerEnabled}
                  onChange={(e) => {
                    setChallengerEnabled(e.target.checked)
                    if (!e.target.checked) setSelectedChallengerTeamIds([])
                    else setSelectedChallengerTeamIds([...CHALLENGER_2026_TEAM_IDS])
                  }}
                />
                Incluir a APEX Challenger nesta carreira
              </label>

              {challengerEnabled && (
                <>
                  <p className="text-xs text-muted-foreground">
                    A Challenger é um campeonato independente: grid próprio, calendário nas etapas
                    pares da F1, pontuação 10-8-6-5-4-3-2-1 e dois mundiais próprios. Uma equipe
                    fica em um campeonato só — ao entrar na Challenger, ela sai da F1.
                  </p>
                  <div className="flex items-center gap-2 text-xs">
                    <Badge variant="outline" className="text-[10px]">
                      F1: {selectedTeams.length} equipes
                    </Badge>
                    <Badge variant="outline" className="text-[10px]">
                      Challenger: {selectedChallengerTeamIds.length} equipes
                    </Badge>
                    <span className="text-muted-foreground">
                      {selectedChallengerTeamIds.length * 3} contratos na Challenger
                    </span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 max-h-[200px] overflow-y-auto">
                    {CHALLENGER_2026_LINEUP.map((l) => {
                      const on = selectedChallengerTeamIds.includes(l.teamId)
                      return (
                        <button
                          key={l.teamId}
                          type="button"
                          onClick={() => {
                            setSelectedChallengerTeamIds((prev) =>
                              prev.includes(l.teamId)
                                ? prev.filter((x) => x !== l.teamId)
                                : [...prev, l.teamId],
                            )
                            // Mesma equipe não pode estar nos dois campeonatos.
                            if (!on) {
                              setSelectedTeams((prev) => prev.filter((x) => x !== l.teamId))
                            }
                          }}
                          className={`rounded border p-2 text-[11px] text-left truncate ${
                            on ? 'border-amber-500 bg-amber-500/10' : 'border-border/40'
                          }`}
                        >
                          {l.teamName}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>

            {/* ENTREGA-03: pilotos lendários (opcional). */}
            <div className="rounded-lg border border-border/40 p-3 space-y-2">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={legendsEnabled}
                  onChange={(e) => {
                    setLegendsEnabled(e.target.checked)
                    if (!e.target.checked) setSelectedLegendIds([])
                  }}
                />
                Incluir pilotos lendários nesta carreira
              </label>
              {legendsEnabled && (
                <>
                  <p className="text-xs text-muted-foreground">
                    Lendas entram como pilotos livres no mercado — não ocupam vaga de titular
                    automaticamente e não alteram as escalações acima.
                  </p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 max-h-[180px] overflow-y-auto">
                    {LEGEND_DRIVER_IDS.map((id) => {
                      const d = drivers.find((x) => x.id === id)
                      if (!d) return null
                      const on = selectedLegendIds.includes(id)
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            setSelectedLegendIds((prev) =>
                              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                            )
                          }
                          className={`rounded border p-2 text-[11px] text-left truncate ${
                            on ? 'border-amber-500 bg-amber-500/10' : 'border-border/40'
                          }`}
                        >
                          {d.nome}
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <Label>Pontos do GP (separados por hífen)</Label>
              <Input value={gpPointsText} onChange={(e) => setGpPointsText(e.target.value)} />
              <p className="text-xs text-muted-foreground">
                {gpPoints.length} posições pontuam. Sem corte artificial em 10.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Pontos da Sprint</Label>
              <Input
                value={sprintPointsText}
                onChange={(e) => setSprintPointsText(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {sprintPoints.length} posições pontuam.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Bônus de pole: {poleBonus}</Label>
              <Slider
                value={[poleBonus]}
                min={0}
                max={5}
                step={1}
                onValueChange={(v) => setPoleBonus(v[0])}
              />
            </div>
            <div className="space-y-2">
              <Label>Bônus de volta rápida: {fastestLapBonus}</Label>
              <Slider
                value={[fastestLapBonus]}
                min={0}
                max={5}
                step={1}
                onValueChange={(v) => setFastestLapBonus(v[0])}
              />
            </div>
            <div className="space-y-2">
              <Label>Teto financeiro (US$): {financialCap.toLocaleString('pt-BR')}</Label>
              <Slider
                value={[financialCap]}
                min={50_000_000}
                max={300_000_000}
                step={5_000_000}
                onValueChange={(v) => setFinancialCap(v[0])}
              />
            </div>
            <div className="space-y-2">
              <Label>Unidades de potência por piloto: {engineAllocation}</Label>
              <Slider
                value={[engineAllocation]}
                min={1}
                max={8}
                step={1}
                onValueChange={(v) => setEngineAllocation(v[0])}
              />
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {managers.map((m) => (
                <ArchetypeCard
                  key={m.id}
                  manager={m}
                  selected={selectedManagerId === m.id}
                  onSelect={() => setSelectedManagerId(m.id)}
                />
              ))}
            </div>
            <div className="space-y-2 max-w-md">
              <Label>Equipe que você gerencia</Label>
              <select
                value={managedTeamId}
                onChange={(e) => setManagedTeamId(e.target.value)}
                className="w-full bg-background border border-border/40 rounded px-2 py-1.5 text-sm"
              >
                {selectedTeams.map((tId) => (
                  <option key={tId} value={tId}>
                    {teams.find((t) => t.id === tId)?.nome || tId}
                  </option>
                ))}
              </select>
              <Label className="pt-2">Força da equipe: {powerFactor}%</Label>
              <Slider
                value={[powerFactor]}
                min={50}
                max={150}
                step={5}
                onValueChange={(v) => setPowerFactor(v[0])}
              />
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="space-y-4">
            <div className="rounded-lg border border-border/40 p-4 space-y-2 text-sm">
              <div className="font-semibold">Briefing funcional</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                <div>
                  Carreira: <span className="font-mono">{careerName}</span>
                </div>
                <div>Gestor: {managers.find((m) => m.id === selectedManagerId)?.displayName}</div>
                <div>
                  Equipe: {teams.find((t) => t.id === managedTeamId)?.nome} · {powerFactor}%
                </div>
                <div>
                  Grid: {selectedTeams.length} equipes · {selectedTeams.length * 2} titulares ·{' '}
                  {
                    Object.keys(lineups).filter(
                      (k) => selectedTeams.includes(k) && lineups[k]?.reserveDriverId,
                    ).length
                  }{' '}
                  reservas
                </div>
                <div>Calendário: {rounds.length} etapas</div>
                <div>
                  Sprints: {rounds.filter((r) => sprintCircuitIds.includes(r.circuit_id)).length}
                </div>
                <div>GP: {gpPoints.join('/')}</div>
                <div>Sprint: {sprintPoints.join('/')}</div>
                <div>
                  Pole: +{poleBonus} · Volta rápida: +{fastestLapBonus}
                </div>
                <div>Teto: US$ {financialCap.toLocaleString('pt-BR')}</div>
                <div>PU por piloto: {engineAllocation}</div>
                <div>
                  Motores: {new Set(selectedTeams.map((t) => lineups[t]?.engineId)).size}{' '}
                  fornecedores
                </div>
              </div>
            </div>

            {driverConflicts.length > 0 && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                {driverConflicts.length} conflito(s) de escalação — corrija no passo 3.
              </div>
            )}
            {!calendarCheck.valid && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                Calendário inválido — corrija no passo 5.
              </div>
            )}
            {gpPoints.length === 0 && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs">
                Tabela de pontos do GP vazia — corrija no passo 6.
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between mt-8">
        <Button
          variant="outline"
          disabled={isSubmitting}
          onClick={() => {
            // No passo 1, "Voltar" retorna à seleção de modalidade — o jogador
            // não fica preso no wizard.
            if (step === 1) navigate('/carreira/nova')
            else setStep((s) => Math.max(1, s - 1))
          }}
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Voltar
        </Button>
        {step < 8 ? (
          <Button
            onClick={() => setStep((s) => Math.min(8, s + 1))}
            className="gap-1 font-semibold"
            style={{ background: 'linear-gradient(90deg,#0891b2,#22d3ee)', color: '#04141c' }}
          >
            Próximo <ArrowRight className="w-4 h-4" />
          </Button>
        ) : (
          <Button onClick={handleCreate} disabled={isSubmitting || !canCreate}>
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-1 animate-spin" /> Criando...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 mr-1" /> Criar carreira
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  )
}
