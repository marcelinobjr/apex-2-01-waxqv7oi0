/**
 * RapidCareerWizard — Carreira Rápida 2026 (ENTREGA-02)
 *
 * FLUXO APROVADO (4 passos na tela, com o briefing como etapa de revisão):
 *   1. Identidade
 *   2. Arquétipo
 *   3. Equipe gerenciada
 *   4. Revisão + Briefing inicial  ->  cria e vai para a Central da Equipe
 *
 * DIFERENÇA CENTRAL EM RELAÇÃO AO WIZARD GENÉRICO:
 * aqui o jogador NÃO escala nada. A escalação, os motores, o regulamento e o
 * calendário de 2026 são os aprovados e vêm de `rapidCareerPreset`. O jogador
 * escolhe nome, arquétipo e a equipe que gerencia. É "rápida" exatamente por isso.
 *
 * Reaproveita: `careerService.createCareer`, `managers`/`teams` do catálogo, e os
 * componentes de UI existentes (Button, Input, Card, Slider, TeamEmblemAvatar).
 * NÃO redesenha nada: usa o mesmo vocabulário visual do wizard antigo.
 */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Trophy, UserCheck } from 'lucide-react'
import { teams, managers } from '@/data/game'
import { careerService } from '@/services/career'
import { getDefaultRuleset, formatCurrencyFull } from '@/data/ruleset'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { TeamEmblemAvatar } from '@/components/career/GridLineupControls'
import { ArchetypeCard } from '@/components/career/ArchetypeCard'
import { TeamCard, forcaDaEquipe } from '@/components/career/TeamCard'
import { PilotoAvatar, nomePiloto, nomeMotor } from '@/components/career/TeamSelectionCard'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Slider } from '@/components/ui/slider'
import { toast } from 'sonner'
import {
  RAPID_CAREER_2026_CONFIG,
  RAPID_CAREER_2026_LINEUP,
  RAPID_CAREER_2026_SPRINT_CIRCUITS,
} from '@/data/rapidCareerPreset'
import { buildCanonicalPresetRounds } from '@/services/calendarService'
import { RAPID_CAREER_2026_SCORING_POLICY } from '@/services/scoringPolicyService'

const STEPS = [
  { num: 1, label: 'Identidade' },
  { num: 2, label: 'Arquétipo' },
  { num: 3, label: 'Equipe' },
  { num: 4, label: 'Revisão' },
]

export default function RapidCareerWizard() {
  const navigate = useNavigate()
  const [step, setStep] = useState(1)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const [careerName, setCareerName] = useState('Carreira Rápida 2026')
  const [initialYear] = useState(2026)
  const [selectedManagerId, setSelectedManagerId] = useState<string>(managers[0].id)
  const [managedTeamId, setManagedTeamId] = useState<string>(
    RAPID_CAREER_2026_LINEUP[0]?.teamId || teams[0].id,
  )
  const [powerFactor, setPowerFactor] = useState<number>(100)

  /** Equipes participantes = exatamente as 11 da escalação aprovada. */
  const teamsParticipantes = useMemo(
    () =>
      RAPID_CAREER_2026_LINEUP.map((l) => ({
        ...l,
        team: teams.find((t) => t.id === l.teamId) || null,
      })),
    [],
  )

  /**
   * Ranking de força das 11 equipes. A posição mostrada no card ("1ª força")
   * é a posição nesta lista — calculada com a mesma composição que o motor de
   * corrida usa (baseline do carro + média dos titulares).
   */
  const ranking = useMemo(() => {
    const comForca = teamsParticipantes.map((tp) => ({
      ...tp,
      forca: forcaDaEquipe(tp.teamId, tp.driver1Id, tp.driver2Id),
    }))
    comForca.sort((a, b) => b.forca - a.forca)
    return comForca.map((tp, i) => ({ ...tp, position: i + 1 }))
  }, [teamsParticipantes])

  /** Equipe gerenciada, para o resumo da revisão. */
  const equipeGerenciada = useMemo(
    () => teamsParticipantes.find((t) => t.teamId === managedTeamId) || teamsParticipantes[0],
    [managedTeamId, teamsParticipantes],
  )

  const currentManager = managers.find((m) => m.id === selectedManagerId) || managers[0]
  const currentRuleset = getDefaultRuleset()

  /**
   * Monta o payload de criação.
   *
   * A escalação e os motores vêm do preset fixo — o jogador não os edita nesta
   * modalidade. `reserveDrivers` leva as 11 reservas aprovadas.
   */
  const buildPayload = () => {
    const lineups: Record<string, { driver1Id: string; driver2Id: string; engineId: string }> = {}
    const reserveDrivers: Record<string, string> = {}

    for (const l of RAPID_CAREER_2026_LINEUP) {
      lineups[l.teamId] = {
        driver1Id: l.driver1Id,
        driver2Id: l.driver2Id,
        engineId: l.engineId,
      }
      reserveDrivers[l.teamId] = l.reserveDriverId
    }

    return {
      name: careerName.trim(),
      initialYear,
      universeType: 'f1_oficial',
      managerArchetypeId: selectedManagerId,
      managedTeamId,
      managedTeamPowerFactor: powerFactor,
      selectedTeamIds: RAPID_CAREER_2026_LINEUP.map((l) => l.teamId),
      lineups,
      reserveDrivers,
      // Calendário de 2026 com as Sprints amarradas ao CIRCUITO aprovado.
      customRounds: buildCanonicalPresetRounds(RAPID_CAREER_2026_SPRINT_CIRCUITS),
      // Regulamento aprovado: GP 25..1, Sprint 8..1, sem pole, sem volta rápida.
      scoringPolicy: RAPID_CAREER_2026_SCORING_POLICY,
      financialCapAmount: RAPID_CAREER_2026_CONFIG.financialCapAmount,
      engineAllocationPerDriver: RAPID_CAREER_2026_CONFIG.engineAllocationPerDriver,
    }
  }

  const handleCreate = async () => {
    if (!careerName.trim()) {
      toast.error('Dê um nome à carreira.')
      return
    }
    try {
      setIsSubmitting(true)
      const result = await careerService.createCareer(buildPayload())
      toast.success(
        `Carreira Rápida "${result.career.name}" criada. Regulamento, escalação e calendário congelados.`,
      )
      // ENTREGA-03: o briefing é obrigatório entre a criação e a Central.
      navigate(`/carreira/${result.career.id}/briefing`)
    } catch (err: unknown) {
      console.error('Falha ao criar Carreira Rápida:', err)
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
          Carreira Rápida <span className="text-primary">2026</span>
        </h1>
        <p className="text-muted-foreground mt-2">
          Escalação, motores e regulamento de 2026 já definidos. Você escolhe o nome, o perfil de
          gestor e a equipe que vai comandar.
        </p>
      </div>

      <div className="career-wizard-stepper flex items-center justify-center gap-2 mt-6 overflow-x-auto pb-2">
        {STEPS.map((st) => (
          <div
            key={st.num}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-mono transition-colors ${
              step === st.num
                ? 'border-primary bg-primary/10 text-primary'
                : step > st.num
                  ? 'border-emerald-500/40 text-emerald-400'
                  : 'border-border/40 text-muted-foreground'
            }`}
          >
            {step > st.num ? <CheckCircle2 className="w-3.5 h-3.5" /> : <span>{st.num}</span>}
            {st.label}
          </div>
        ))}
      </div>

      <div className="mt-8">
        {/* PASSO 1 — IDENTIDADE */}
        {step === 1 && (
          <div className="max-w-xl mx-auto space-y-6">
            <div className="space-y-2">
              <Label htmlFor="rapid-name">Nome da carreira</Label>
              <Input
                id="rapid-name"
                value={careerName}
                onChange={(e) => setCareerName(e.target.value)}
                placeholder="Carreira Rápida 2026"
              />
              <p className="text-xs text-muted-foreground">
                Temporada {initialYear} · {RAPID_CAREER_2026_CONFIG.rounds} etapas ·{' '}
                {RAPID_CAREER_2026_CONFIG.sprints} Sprints
              </p>
            </div>

            <div className="rounded-lg border border-border/40 p-4 space-y-2 bg-card/40">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <Trophy className="w-4 h-4 text-primary" /> Regulamento desta modalidade
              </h3>
              <ul className="text-xs text-muted-foreground space-y-1 font-mono">
                <li>GP: {RAPID_CAREER_2026_CONFIG.gpPoints.join(', ')}</li>
                <li>Sprint: {RAPID_CAREER_2026_CONFIG.sprintPoints.join(', ')}</li>
                <li>Bônus de pole: não · Bônus de volta rápida: não</li>
                <li>
                  Unidades de potência por piloto:{' '}
                  {RAPID_CAREER_2026_CONFIG.engineAllocationPerDriver}
                </li>
                <li>
                  Teto financeiro: {formatCurrencyFull(RAPID_CAREER_2026_CONFIG.financialCapAmount)}
                </li>
              </ul>
            </div>
          </div>
        )}

        {/* PASSO 2 — ARQUÉTIPO */}
        {step === 2 && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {managers.map((m) => (
              <ArchetypeCard
                key={m.id}
                manager={m}
                selected={selectedManagerId === m.id}
                onSelect={() => setSelectedManagerId(m.id)}
              />
            ))}
          </div>
        )}

        {/* PASSO 3 — EQUIPE GERENCIADA */}
        {step === 3 && (
          <div className="space-y-6">
            {/* Ranking de força entre as 11 equipes — a posição exibida no card
                vem daqui, então a ordem da tela é a ordem da pista. */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {ranking.map((tp) => (
                <TeamCard
                  key={tp.teamId}
                  team={tp.team}
                  teamName={tp.teamName}
                  driver1Id={tp.driver1Id}
                  driver2Id={tp.driver2Id}
                  reserveDriverId={tp.reserveDriverId}
                  engineId={tp.engineId}
                  position={tp.position}
                  totalEquipes={ranking.length}
                  selected={managedTeamId === tp.teamId}
                  onSelect={() => setManagedTeamId(tp.teamId)}
                  mode="view"
                />
              ))}
            </div>

            <div className="max-w-md space-y-2">
              <Label>Força da equipe: {powerFactor}%</Label>
              <Slider
                value={[powerFactor]}
                min={50}
                max={150}
                step={5}
                onValueChange={(v) => setPowerFactor(v[0])}
              />
              <p className="text-xs text-muted-foreground">
                Define o potencial inicial de desenvolvimento do seu carro.
              </p>
            </div>
          </div>
        )}

        {/* PASSO 4 — REVISÃO / BRIEFING */}
        {step === 4 && (
          <div className="space-y-6">
            <div className="rounded-lg border border-border/40 p-4 bg-card/40">
              <h3 className="font-semibold mb-3">Briefing inicial</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">
                    Carreira
                  </div>
                  <div className="font-mono">{careerName}</div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">
                    Gestor
                  </div>
                  <div>{currentManager?.displayName}</div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">
                    Equipe gerenciada
                  </div>
                  <div>
                    {equipeGerenciada?.teamName} · {powerFactor}%
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground uppercase tracking-wider">Grid</div>
                  <div>
                    {RAPID_CAREER_2026_LINEUP.length} equipes ·{' '}
                    {RAPID_CAREER_2026_LINEUP.length * 2} titulares ·{' '}
                    {RAPID_CAREER_2026_LINEUP.length} reservas
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-border/40 overflow-hidden">
              <div className="px-4 py-2 border-b border-border/40 bg-card/60 text-xs font-semibold uppercase tracking-wider">
                Escalação congelada
              </div>
              <div className="max-h-[320px] overflow-y-auto divide-y divide-border/20">
                {teamsParticipantes.map((tp) => (
                  <div
                    key={tp.teamId}
                    className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {tp.team && <TeamEmblemAvatar team={tp.team} />}
                      <span className="font-semibold truncate">{tp.teamName}</span>
                      {tp.teamId === managedTeamId && (
                        <Badge variant="outline" className="text-[9px]">
                          sua equipe
                        </Badge>
                      )}
                    </div>
                    {/* AJUSTE 06: nomes e foto, nunca id técnico. */}
                    <div className="flex items-center gap-2 shrink-0">
                      <PilotoAvatar driverId={tp.driver1Id} size={22} />
                      <span className="text-muted-foreground truncate max-w-[110px]">
                        {nomePiloto(tp.driver1Id)}
                      </span>
                      <span className="text-muted-foreground/40">·</span>
                      <PilotoAvatar driverId={tp.driver2Id} size={22} />
                      <span className="text-muted-foreground truncate max-w-[110px]">
                        {nomePiloto(tp.driver2Id)}
                      </span>
                      <span className="hidden sm:inline text-muted-foreground/40">·</span>
                      <span className="hidden sm:inline text-[10px] text-amber-400/80">
                        R: {nomePiloto(tp.reserveDriverId)}
                      </span>
                      <span className="hidden md:inline text-muted-foreground/60">
                        {nomeMotor(tp.engineId)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-border/40 p-4 text-xs text-muted-foreground space-y-1">
              <div>
                Calendário: {buildCanonicalPresetRounds(RAPID_CAREER_2026_SPRINT_CIRCUITS).length}{' '}
                etapas · {RAPID_CAREER_2026_SPRINT_CIRCUITS.length} Sprints
              </div>
              <div>
                Política: GP {RAPID_CAREER_2026_SCORING_POLICY.gpPoints.join('/')} · Sprint{' '}
                {RAPID_CAREER_2026_SCORING_POLICY.sprintPoints.join('/')} · sem bônus
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between mt-8">
        <Button
          variant="outline"
          disabled={isSubmitting}
          onClick={() => {
            // No primeiro passo, "Voltar" sai do wizard e retorna à seleção de
            // modalidade. Antes ficava desabilitado e o jogador ficava preso.
            if (step === 1) navigate('/carreira/nova')
            else setStep((s) => Math.max(1, s - 1))
          }}
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Voltar
        </Button>

        {step < 4 ? (
          <Button
            onClick={() => setStep((s) => Math.min(4, s + 1))}
            className="gap-1 font-semibold"
            style={{ background: 'linear-gradient(90deg,#0891b2,#22d3ee)', color: '#04141c' }}
          >
            Próximo <ArrowRight className="w-4 h-4" />
          </Button>
        ) : (
          <Button onClick={handleCreate} disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-1 animate-spin" /> Criando...
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4 mr-1" /> Criar carreira e ir para a Central
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  )
}
