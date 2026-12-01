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
  buildCanonicalPresetRounds,
  validateCalendarConfiguration,
  getWeekendSessions,
  type CalendarRoundConfig,
} from '@/services/calendarService'
import { FIA_2026_SCORING_POLICY, type ScoringPolicy } from '@/services/scoringPolicyService'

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

type Lineup = { driver1Id: string; driver2Id: string; reserveDriverId: string; engineId: string }

export default function CustomCareerWizard() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [careerName, setCareerName] = useState('Minha Carreira Personalizada')
  const [initialYear] = useState(2026)

  // 2. Universo — equipes participantes
  const [selectedTeams, setSelectedTeams] = useState<string[]>(teams.map((t) => t.id))

  // 3/4. Escalações e motores
  const [lineups, setLineups] = useState<Record<string, Lineup>>(() => {
    const init: Record<string, Lineup> = {}
    // Escalação inicial: usa o catálogo por identidade (primeiros pilotos livres),
    // apenas como ponto de partida editável — o jogador troca o que quiser.
    teams.forEach((t, i) => {
      const d1 = drivers[(i * 3) % drivers.length]
      const d2 = drivers[(i * 3 + 1) % drivers.length]
      const d3 = drivers[(i * 3 + 2) % drivers.length]
      init[t.id] = {
        driver1Id: d1?.id || '',
        driver2Id: d2?.id || '',
        reserveDriverId: d3?.id || '',
        engineId: engines[i % engines.length]?.id || engines[0].id,
      }
    })
    return init
  })

  // 5. Calendário
  const [roundCount, setRoundCount] = useState<number>(24)
  const [sprintCircuitIds, setSprintCircuitIds] = useState<string[]>([
    'CIR-0002',
    'CIR-0006',
    'CIR-0007',
    'CIR-0012',
    'CIR-0015',
    'CIR-0018',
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

  /** Calendário derivado: N circuitos ativos na ordem do catálogo, Sprint por ID. */
  const rounds: CalendarRoundConfig[] = useMemo(() => {
    const preset = buildCanonicalPresetRounds(sprintCircuitIds)
    return preset.slice(0, Math.max(1, Math.min(roundCount, preset.length)))
  }, [roundCount, sprintCircuitIds])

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
      for (const [rot, dId] of vagas) {
        if (!dId) continue
        const ant = seen.get(dId)
        if (ant) conflitos.push(`${dId} está em ${ant} e em ${tId} (${rot})`)
        else seen.set(dId, `${tId} (${rot})`)
      }
      if (l.driver1Id && l.driver1Id === l.driver2Id) {
        conflitos.push(`${tId}: mesmo piloto nos dois carros`)
      }
    }
    return conflitos
  }, [selectedTeams, lineups])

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
      navigate('/painel')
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
                {selectedTeams.length} de {teams.length} equipes do catálogo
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
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2 max-h-[420px] overflow-y-auto">
              {teams.map((t) => {
                const on = selectedTeams.includes(t.id)
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTeam(t.id)}
                    className={`rounded-lg border p-2 text-xs truncate transition-colors ${
                      on ? 'border-primary bg-primary/10' : 'border-border/40 text-muted-foreground'
                    }`}
                  >
                    {t.nome}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-3">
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
            <div className="max-h-[420px] overflow-y-auto divide-y divide-border/20 rounded-lg border border-border/40">
              {selectedTeams.map((tId) => {
                const t = teams.find((x) => x.id === tId)
                const l = lineups[tId]
                if (!l) return null
                const set = (campo: 'driver1Id' | 'driver2Id' | 'reserveDriverId', v: string) =>
                  setLineups((prev) => ({ ...prev, [tId]: { ...prev[tId], [campo]: v } }))
                return (
                  <div key={tId} className="p-3 grid grid-cols-1 md:grid-cols-4 gap-2 items-center">
                    <div className="text-xs font-semibold truncate">{t?.nome || tId}</div>
                    {(['driver1Id', 'driver2Id', 'reserveDriverId'] as const).map((campo) => (
                      <select
                        key={campo}
                        value={l[campo]}
                        onChange={(e) => set(campo, e.target.value)}
                        className="bg-background border border-border/40 rounded px-2 py-1 text-xs"
                      >
                        <option value="">
                          {campo === 'reserveDriverId' ? '— sem reserva —' : '— escolher —'}
                        </option>
                        {drivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.nome}
                          </option>
                        ))}
                      </select>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Fornecedor de motor por equipe. {engines.length} unidades de potência no catálogo.
            </p>
            <div className="max-h-[420px] overflow-y-auto divide-y divide-border/20 rounded-lg border border-border/40">
              {selectedTeams.map((tId) => {
                const t = teams.find((x) => x.id === tId)
                return (
                  <div key={tId} className="p-3 flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold truncate">{t?.nome || tId}</span>
                    <select
                      value={lineups[tId]?.engineId || ''}
                      onChange={(e) =>
                        setLineups((prev) => ({
                          ...prev,
                          [tId]: { ...prev[tId], engineId: e.target.value },
                        }))
                      }
                      className="bg-background border border-border/40 rounded px-2 py-1 text-xs"
                    >
                      {engines.map((en) => (
                        <option key={en.id} value={en.id}>
                          {en.nome}
                        </option>
                      ))}
                    </select>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-5">
            <div className="max-w-md space-y-2">
              <Label>Quantidade de etapas: {rounds.length}</Label>
              <Slider
                value={[roundCount]}
                min={1}
                max={activeCircuits.length}
                step={1}
                onValueChange={(v) => setRoundCount(v[0])}
              />
              <p className="text-xs text-muted-foreground">
                O calendário usa os circuitos ativos do catálogo na ordem do campeonato. 24 é a
                configuração da Carreira Rápida; aqui você escolhe.
              </p>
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
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {managers.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedManagerId(m.id)}
                  className={`text-left rounded-lg border p-3 text-xs ${
                    selectedManagerId === m.id ? 'border-primary bg-primary/10' : 'border-border/40'
                  }`}
                >
                  <div className="font-semibold mb-1">{m.displayName}</div>
                  <div className="text-muted-foreground line-clamp-2">{m.profileText}</div>
                </button>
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
          disabled={step === 1 || isSubmitting}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Voltar
        </Button>
        {step < 8 ? (
          <Button onClick={() => setStep((s) => Math.min(8, s + 1))}>
            Avançar <ArrowRight className="w-4 h-4 ml-1" />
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
