/**
 * APEX-ROSTER-2028-01 — ETAPA 4B: painel de execução da regularização 2028.
 *
 * Usado dentro de /roster-2028 (abaixo do preview read-only da 4A).
 *
 * Regras:
 *  - O PLANO exibido aqui vem do motor puro planRosterRegularization()
 *    (mesma ordem por signed_at do backend) sobre os contratos ASSINADOS da
 *    carreira real — apenas CONSULTIVO, nada é gravado pela montagem do plano.
 *  - EXECUÇÃO só existe em modo isolation (fixtures sintéticas QA4B no backend);
 *    a execução na carreira real dz6x70tw5ce3vbr aparece SEMPRE desabilitada —
 *    a trava server-side 403 REAL_CAREER_EXECUTION_DISABLED é a autoridade.
 *  - Audi (team_0006 — Palou/Antonelli/Câmara): NUNCA recebe proposta
 *    automática — exibida como "decisão do jogador" (humanPending).
 *  - Custos: movimentação = 5% do salário anual; rescisão = 30% do restante.
 *  - Confirmação INDIVIDUAL por operação antes de liberar o botão de execução.
 */

import { useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { findCanonicalDriver } from '@/data/game'
import {
  planRosterRegularization,
  moveCostFor,
  terminationCostFor,
  type RegContractInput,
  type RegPlan,
  type RegTeamPlan,
} from '@/services/rosterRegularization2028Execution'
import {
  buildRoster2028AuditReport,
  HUMAN_CONTROLLED_TEAM_ID,
  type Roster2028AuditReport,
} from '@/services/roster2028AuditService'
import {
  runRoster2028Regularization,
  cleanupQaFixtures,
  RosterRegError,
  type RosterRegRunResult,
} from '@/services/roster2028ExecutionClient'
import { cn } from '@/lib/utils'
import { Play, ShieldAlert, CheckCircle2, XCircle, Hourglass, Ban } from 'lucide-react'

const ROLE_PT: Record<string, string> = {
  PRIMARY_1: 'Titular 1',
  PRIMARY_2: 'Titular 2',
  RESERVE: 'Reserva',
}

function teamNameOf(report: Roster2028AuditReport, teamId: string): string {
  return report.teams.find((t) => t.teamId === teamId)?.teamName ?? teamId
}

function driverNameOf(driverId: string): string {
  return findCanonicalDriver(driverId)?.nome ?? driverId
}

export function Roster2028ExecutionPanel() {
  const [report, setReport] = useState<Roster2028AuditReport | null>(null)
  const [plan, setPlan] = useState<RegPlan | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** Contratos individually confirmados pelo jogador (contractId). */
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set())
  const [executing, setExecuting] = useState(false)
  const [execResult, setExecResult] = useState<RosterRegRunResult | null>(null)
  const [execError, setExecError] = useState<string | null>(null)
  const [cleanupNote, setCleanupNote] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const r = await buildRoster2028AuditReport()
        if (cancelled) return
        setReport(r)
        // Plano consultivo: apenas contratos ASSINADOS (não proposta, não dev.).
        const signed: RegContractInput[] = r.teams
          .flatMap((t) => t.contracts)
          .filter((c) => !c.isProposal && !c.isDevelopment)
          .map((c) => ({
            id: c.id,
            driver_id: c.driverId,
            team_id: c.teamId,
            role: c.role || 'RESERVE',
            start_season: c.startSeason,
            end_season: c.endSeason,
            contract_status: c.contractStatus || 'ACTIVE',
            signed_at: c.signedAt ?? '',
            salary_annual: c.salary,
            source: c.source,
            penalty: c.exitClause,
          }))
        const teamIds = Array.from(new Set(signed.map((c) => c.team_id)))
        setPlan(
          planRosterRegularization({
            contracts: signed,
            teamIds,
            targetSeasonYear: r.targetSeason,
            humanTeamId: HUMAN_CONTROLLED_TEAM_ID,
            driverNameResolver: driverNameOf,
          }),
        )
      } catch (e) {
        if (!cancelled) setLoadError(String((e as Error)?.message ?? e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const teamsWithProposals = useMemo(
    () => (plan ? plan.teams.filter((t) => t.proposals.length > 0 || t.isHuman) : []),
    [plan],
  )

  const allProposalIds = useMemo(
    () =>
      plan ? plan.teams.flatMap((t) => t.proposals.map((p) => `${p.kind}:${p.contractId}`)) : [],
    [plan],
  )
  const allConfirmed = allProposalIds.length > 0 && allProposalIds.every((id) => confirmed.has(id))

  const toggleConfirm = (key: string) => {
    setConfirmed((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const executeIsolation = async () => {
    setExecuting(true)
    setExecError(null)
    setExecResult(null)
    setCleanupNote(null)
    try {
      const res = await runRoster2028Regularization({ isolation: true, dryRun: false })
      setExecResult(res)
      if (res.qaFixtures) {
        await cleanupQaFixtures(res.qaFixtures)
        setCleanupNote(`Fixtures QA4B removidas (carreira sintética ${res.qaFixtures.careerId}).`)
      }
    } catch (e) {
      setExecError(
        e instanceof RosterRegError
          ? `${e.message} (http ${e.status})`
          : String((e as Error)?.message ?? e),
      )
    } finally {
      setExecuting(false)
    }
  }

  if (loadError) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="h-4 w-4" />
        <AlertTitle>Erro ao montar o plano de execução</AlertTitle>
        <AlertDescription>{loadError}</AlertDescription>
      </Alert>
    )
  }

  if (!plan || !report) {
    return (
      <Card className="border-zinc-800 bg-zinc-900">
        <CardContent className="pt-4 text-sm text-zinc-400">Carregando plano…</CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho do painel */}
      <Card className="border-sky-500/30 bg-zinc-900">
        <CardHeader className="pb-2">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            <Play className="h-4 w-4 text-sky-400" /> Painel de execução — Etapa 4B (isolation only)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p className="text-zinc-300">
            Plano consultivo do motor (ordem por assinatura):{' '}
            <strong>{plan.totals.redistributions}</strong> redistribuição(ões),{' '}
            <strong>{plan.totals.terminations}</strong> rescisão(ões), custo total estimado{' '}
            <strong>${(plan.totals.costTotal / 1e6).toFixed(2)}M</strong>.
          </p>
          <p className="text-xs text-zinc-500">
            Custos: movimentação = 5% do salário anual · rescisão = 30% do restante do contrato (
            {plan.targetSeasonYear} em diante). Confirme cada operação individualmente — o botão de
            execução só libera com todas confirmadas.
          </p>
        </CardContent>
      </Card>

      {/* Execução */}
      <Card className="border-zinc-800 bg-zinc-900">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Execução</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => void executeIsolation()}
              disabled={executing || !allConfirmed}
              className="gap-2"
            >
              <Play className="h-4 w-4" />
              {executing ? 'Executando em isolation…' : 'Executar em modo isolation (QA)'}
            </Button>
            <Button disabled variant="outline" className="gap-2" title="Trava server-side 403">
              <Ban className="h-4 w-4" /> Executar na carreira real — desabilitado (consultivo)
            </Button>
            {!allConfirmed && allProposalIds.length > 0 && (
              <span className="text-xs text-amber-300">
                Confirme as {allProposalIds.length - confirmed.size} operação(ões) restantes para
                liberar a execução ({allProposalIds.length} no total).
              </span>
            )}
            {allProposalIds.length === 0 && (
              <span className="text-xs text-zinc-500">
                Nenhuma operação a confirmar — o plano está regularizado.
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-500">
            A execução em isolation roda no backend com fixtures sintéticas (idempotência REAL em
            career_receipts/paddock_news) e as fixtures são removidas ao final. A carreira real{' '}
            <code>dz6x70tw5ce3vbr</code> nunca é tocada — o servidor recusa com 403
            REAL_CAREER_EXECUTION_DISABLED.
          </p>

          {execError && (
            <Alert variant="destructive">
              <XCircle className="h-4 w-4" />
              <AlertTitle>Erro na execução</AlertTitle>
              <AlertDescription>{execError}</AlertDescription>
            </Alert>
          )}
          {execResult && (
            <Alert className="border-emerald-500/30 bg-emerald-500/5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <AlertTitle>Execução (isolation) concluída</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>{execResult.message}</p>
                <p className="font-mono text-xs">
                  recibo={execResult.receiptId ?? '—'} · alreadyApplied=
                  {String(execResult.alreadyApplied)} · redistribuições=
                  {execResult.totals?.redistributions ?? '—'} · rescisões=
                  {execResult.totals?.terminations ?? '—'} · custos=
                  {execResult.totals
                    ? `$${((execResult.totals.costsUsd ?? 0) / 1e6).toFixed(2)}M`
                    : '—'}
                </p>
                {cleanupNote && <p className="text-xs text-emerald-300">{cleanupNote}</p>}
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Audi — sempre decisão do jogador */}
      {plan.teams
        .filter((t) => t.isHuman)
        .map((t) => (
          <Card
            key={`human-${t.teamId}`}
            className="border-amber-500/40 bg-gradient-to-br from-amber-500/5 to-transparent"
          >
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-amber-300 text-base">
                <Hourglass className="h-4 w-4" /> {teamNameOf(report, t.teamId)} — decisão do
                jogador (sem automação)
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm space-y-2">
              <p className="text-zinc-300">
                Contratos ativos: {t.active.length} · excedentes: {t.excess} · nenhuma proposta
                automática é gerada para esta equipe.
              </p>
              <ul className="list-disc list-inside text-zinc-400 text-xs">
                {t.humanPending.map((driverId) => (
                  <li key={driverId}>
                    {driverNameOf(driverId)} <span className="text-zinc-600">({driverId})</span> —
                    pendente de decisão do jogador
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}

      {/* Propostas por equipe */}
      {teamsWithProposals
        .filter((t) => !t.isHuman)
        .map((t) => (
          <TeamPlanCard
            key={t.teamId}
            team={t}
            teamName={teamNameOf(report, t.teamId)}
            confirmed={confirmed}
            onToggle={toggleConfirm}
          />
        ))}
    </div>
  )
}

function TeamPlanCard({
  team,
  teamName,
  confirmed,
  onToggle,
}: {
  team: RegTeamPlan
  teamName: string
  confirmed: Set<string>
  onToggle: (key: string) => void
}) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-base">{teamName}</CardTitle>
          <div className="flex items-center gap-2">
            {team.excess > 0 && (
              <Badge variant="outline" className="border-rose-500/40 text-rose-300">
                {team.excess} excedente(s)
              </Badge>
            )}
            <Badge variant="outline" className="border-zinc-600 text-zinc-400">
              ${(team.costTotal / 1e6).toFixed(2)}M
            </Badge>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {team.proposals.length === 0 ? (
          <p className="text-xs text-zinc-500">Nenhuma operação necessária.</p>
        ) : (
          team.proposals.map((p) => {
            const key = `${p.kind}:${p.contractId}`
            const isConfirmed = confirmed.has(key)
            return (
              <div
                key={key}
                className={cn(
                  'rounded-md border p-2',
                  p.kind === 'TERMINATE'
                    ? 'border-rose-500/30 bg-rose-500/5'
                    : 'border-sky-500/30 bg-sky-500/5',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Badge
                      variant="outline"
                      className={cn(
                        p.kind === 'TERMINATE'
                          ? 'border-rose-500/40 text-rose-300'
                          : 'border-sky-500/40 text-sky-300',
                      )}
                    >
                      {p.kind === 'TERMINATE' ? 'RESCISÃO' : 'REDISTRIBUIÇÃO'}
                    </Badge>
                    <span className="text-zinc-200 font-medium">
                      {p.driverName ?? driverNameOf(p.driverId)}
                    </span>
                    {p.kind === 'MOVE' ? (
                      <span className="text-zinc-400">{ROLE_PT[p.toRole] ?? p.toRole}</span>
                    ) : (
                      <span className="text-rose-300/90">{p.reason}</span>
                    )}
                    <span className="text-zinc-500 font-mono">
                      ${((p.cost ?? 0) / 1e6).toFixed(2)}M
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant={isConfirmed ? 'secondary' : 'outline'}
                    onClick={() => onToggle(key)}
                    className="gap-1 h-7 text-xs"
                  >
                    {isConfirmed ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Confirmada
                      </>
                    ) : (
                      'Confirmar operação'
                    )}
                  </Button>
                </div>
                <p className="mt-1 font-mono text-[10px] text-zinc-600">
                  contrato {p.contractId} ·{' '}
                  {p.kind === 'MOVE'
                    ? `redistribuição em ${teamName} — custo 5% do salário anual`
                    : `rescisão em ${teamName} — custo 30% do restante do contrato`}
                </p>
              </div>
            )
          })
        )}
      </CardContent>
    </Card>
  )
}
