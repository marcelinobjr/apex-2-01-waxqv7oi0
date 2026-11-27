/**
 * APEX-ROSTER-2028-01 — ETAPA 4A: Preview somente leitura da regularização 2028.
 *
 * ROTA: /roster-2028 (sem auth, fora do Layout — idem /qa/teste-a).
 * 100% READ-ONLY: apenas chama roster2028AuditService (que não tem caminho de escrita).
 * Nenhum botão aqui aplica alterações — tudo é preview/sugestão.
 */

import { useEffect, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  buildRoster2028AuditReport,
  loadReadOnlyCounters,
  AUDIT_CAREER_NAME,
  HUMAN_CONTROLLED_TEAM_ID,
  ROLE_LABEL,
  type Roster2028AuditReport,
  type TeamAudit,
} from '@/services/roster2028AuditService'
import { cn } from '@/lib/utils'
import { Roster2028ExecutionPanel } from '@/components/roster/Roster2028ExecutionPanel'
import { ShieldCheck, AlertTriangle, Info, Users, FileSearch } from 'lucide-react'

type FilterMode = 'all' | 'conflicts' | 'excess'

export function Roster2028PreviewPage() {
  const [report, setReport] = useState<Roster2028AuditReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<FilterMode>('all')
  const [countersAfter, setCountersAfter] = useState<{ contracts: number; news: number } | null>(
    null,
  )

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const r = await buildRoster2028AuditReport()
        if (cancelled) return
        setReport(r)
        // Recibo "depois": reler contagens após montar o relatório.
        const after = await loadReadOnlyCounters(r.careerId)
        if (cancelled) return
        setCountersAfter(after)
      } catch (e) {
        if (!cancelled) setError(String((e as Error)?.message ?? e))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6">
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Erro na auditoria</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      </div>
    )
  }

  if (!report) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 p-6 space-y-4">
        <Skeleton className="h-10 w-96" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    )
  }

  const visibleTeams: TeamAudit[] = report.teams.filter((t) => {
    if (filter === 'conflicts') return t.conflicts.length > 0
    if (filter === 'excess') return t.slotSummary.excess.length > 0
    return true
  })

  const noMutation =
    countersAfter != null &&
    countersAfter.contracts === report.readOnlyProof.contractsBefore &&
    countersAfter.news === report.readOnlyProof.newsBefore

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="max-w-7xl mx-auto p-6 space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              Regularização de Elencos 2028 — Preview
            </h1>
            <p className="text-sm text-zinc-400">
              {AUDIT_CAREER_NAME} · temporada alvo {report.targetSeason} · {report.appVersion}
            </p>
          </div>
          <Badge
            variant="outline"
            className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300 gap-1"
          >
            <ShieldCheck className="h-3.5 w-3.5" /> Modo somente leitura
          </Badge>
        </div>

        {/* Prova de não-mutação */}
        <Alert className="border-emerald-500/30 bg-emerald-500/5">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <AlertTitle>Prova de não-mutação</AlertTitle>
          <AlertDescription>
            Contratos antes: {report.readOnlyProof.contractsBefore} · depois:{' '}
            {countersAfter?.contracts ?? '…'} · Notícias antes: {report.readOnlyProof.newsBefore} ·
            depois: {countersAfter?.news ?? '…'}{' '}
            {noMutation ? (
              <span className="text-emerald-400 font-medium">— idênticos ✓</span>
            ) : (
              <span className="text-amber-400">
                — divergência detectada (nenhuma escrita foi feita por este preview)
              </span>
            )}
            . {report.readOnlyProof.note}
          </AlertDescription>
        </Alert>

        {/* Resumo geral */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <SummaryCard
            icon={<FileSearch className="h-4 w-4 text-sky-400" />}
            label="Contratos 2028+"
            value={report.totalContractsTarget}
          />
          <SummaryCard
            icon={<Users className="h-4 w-4 text-violet-400" />}
            label="Assinados / propostas"
            value={`${report.signedCount} / ${report.proposalCount}`}
          />
          <SummaryCard
            icon={<AlertTriangle className="h-4 w-4 text-amber-400" />}
            label="Equipes com conflito"
            value={report.conflictingTeams}
          />
          <SummaryCard
            icon={<Users className="h-4 w-4 text-rose-400" />}
            label="Contratos excedentes"
            value={report.excessContracts}
          />
        </div>

        {/* Divergência 24×23 */}
        <Card className="border-zinc-800 bg-zinc-900">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Info className="h-4 w-4 text-sky-400" /> Divergência transferências 2028 (anunciadas
              × individualizadas)
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-zinc-300 space-y-2">
            <p>
              Notícias de transferência 2028 analisadas:{' '}
              <strong>{report.transferNews.total2028}</strong> · pareadas com contrato (piloto +
              equipe): <strong>{report.transferNews.matchedToContracts}</strong> · sem contrato
              correspondente: <strong>{report.transferNews.withoutContract}</strong>
            </p>
            <p>{report.transferWaveAnalysis.divergenceExplained}</p>
            {report.transferNews.unmatched.length > 0 && (
              <ul className="list-disc list-inside text-zinc-400">
                {report.transferNews.unmatched.slice(0, 8).map((n) => (
                  <li key={n.id}>
                    {n.title} <span className="text-zinc-500">({n.created})</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Filtros */}
        <Tabs value={filter} onValueChange={(v) => setFilter(v as FilterMode)}>
          <TabsList>
            <TabsTrigger value="all">Todas as equipes ({report.teams.length})</TabsTrigger>
            <TabsTrigger value="conflicts">Com conflito ({report.conflictingTeams})</TabsTrigger>
            <TabsTrigger value="excess">
              Com excesso ({report.teams.filter((t) => t.slotSummary.excess.length > 0).length})
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Caso humano: Audi — decisão manual, sem sugestão automática */}
        {report.teams
          .filter((t) => t.teamId === HUMAN_CONTROLLED_TEAM_ID)
          .map((t) => (
            <HumanTeamCard key={`human-${t.teamId}`} team={t} />
          ))}

        {/* Grid de equipes */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {visibleTeams
            .filter((t) => t.teamId !== HUMAN_CONTROLLED_TEAM_ID)
            .map((team) => (
              <TeamPreviewCard key={team.teamId} team={team} />
            ))}
        </div>

        <p className="text-xs text-zinc-500">
          Nenhuma sugestão desta página produz alterações reais antes da aprovação. A execução da
          regularização dependerá de autorização posterior.
        </p>

        {/* APEX-ROSTER-2028-01 — ETAPA 4B: painel de execução (isolation only; a
            carreira real dz6x70tw5ce3vbr permanece consultiva, botão desabilitado). */}
        <Roster2028ExecutionPanel />
      </div>
    </div>
  )
}

function SummaryCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: number | string
}) {
  return (
    <Card className="border-zinc-800 bg-zinc-900">
      <CardContent className="pt-4">
        <div className="flex items-center gap-2 text-xs text-zinc-400 mb-1">
          {icon}
          {label}
        </div>
        <div className="text-2xl font-bold">{value}</div>
      </CardContent>
    </Card>
  )
}

function HumanTeamCard({ team }: { team: TeamAudit }) {
  return (
    <Card className="border-amber-500/40 bg-gradient-to-br from-amber-500/5 to-transparent">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-amber-300">
          <Users className="h-4 w-4" /> {team.teamName} — decisão do jogador (sem automação)
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-zinc-300">
          Equipe gerida pelo jogador: nenhuma decisão automática é sugerida. Vagas disputadas para
          2028 e possibilidades de resolução apresentadas abaixo —{' '}
          <strong>o jogador escolherá a composição definitiva do elenco</strong>.
        </p>
        <ContractTable contracts={team.contracts} highlightRoleClash />
        {team.slotSummary.missing.length > 0 && (
          <p className="text-amber-300">Vagas em aberto: {team.slotSummary.missing.join(', ')}</p>
        )}
      </CardContent>
    </Card>
  )
}

function TeamPreviewCard({ team }: { team: TeamAudit }) {
  return (
    <Card
      className={cn(
        'border-zinc-800 bg-zinc-900',
        team.conflicts.length > 0 && 'border-amber-500/30',
      )}
    >
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="h-3 w-3 rounded-sm" style={{ background: team.teamColor }} />
            {team.teamName}
            <span className="text-xs text-zinc-500 font-normal">{team.teamShort}</span>
          </CardTitle>
          {team.conflicts.length > 0 ? (
            <Badge variant="outline" className="border-amber-500/40 text-amber-300">
              {team.conflicts.length} conflito(s)
            </Badge>
          ) : (
            <Badge variant="outline" className="border-emerald-500/40 text-emerald-300">
              Sem conflito
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {/* Vagas previstas */}
        <div className="grid grid-cols-3 gap-2">
          {(['primary1', 'primary2', 'reserve'] as const).map((slot) => (
            <div key={slot} className="rounded-md bg-zinc-800/60 px-2 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-zinc-500">
                {slot === 'primary1'
                  ? ROLE_LABEL.PRIMARY_1
                  : slot === 'primary2'
                    ? ROLE_LABEL.PRIMARY_2
                    : ROLE_LABEL.RESERVE}
              </div>
              <div className="text-xs font-medium text-zinc-200 truncate">
                {team.slotSummary[slot] ?? '— em aberto —'}
              </div>
            </div>
          ))}
        </div>

        <ContractTable contracts={team.contracts} />

        {team.conflicts.length > 0 && (
          <div className="space-y-1">
            {team.conflicts.map((c, i) => (
              <p key={i} className="text-amber-300/90 text-xs flex items-start gap-1">
                <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" /> {c}
              </p>
            ))}
          </div>
        )}

        {team.suggestions.length > 0 && (
          <div className="rounded-md bg-sky-500/5 border border-sky-500/20 p-2 space-y-1">
            <p className="text-[11px] uppercase tracking-wide text-sky-400">Sugestões da IA</p>
            {team.suggestions.map((s, i) => (
              <p key={i} className="text-xs text-zinc-300">
                {s}
              </p>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function ContractTable({
  contracts,
  highlightRoleClash = false,
}: {
  contracts: import('@/services/roster2028AuditService').AuditContract[]
  highlightRoleClash?: boolean
}) {
  if (contracts.length === 0) {
    return <p className="text-xs text-zinc-500">Nenhum contrato com vigência em 2028.</p>
  }
  // Detecta funções com mais de um contrato assinado (conflito de mesma função).
  const roleCount = new Map<string, number>()
  for (const c of contracts) {
    if (c.isProposal || c.isDevelopment) continue
    roleCount.set(c.roleLabel, (roleCount.get(c.roleLabel) ?? 0) + 1)
  }
  const clashRoles = new Set([...roleCount.entries()].filter(([, n]) => n > 1).map(([r]) => r))

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-zinc-500 text-left border-b border-zinc-800">
            <th className="py-1 pr-2 font-medium">Piloto</th>
            <th className="py-1 pr-2 font-medium">Função</th>
            <th className="py-1 pr-2 font-medium">Vigência</th>
            <th className="py-1 pr-2 font-medium">Assinatura</th>
            <th className="py-1 pr-2 font-medium">Salário</th>
            <th className="py-1 pr-2 font-medium">Status</th>
            <th className="py-1 font-medium">Notícias</th>
          </tr>
        </thead>
        <tbody>
          {contracts.map((c) => (
            <tr key={c.id} className="border-b border-zinc-800/50 align-top">
              <td className="py-1.5 pr-2 text-zinc-200 whitespace-nowrap">
                {c.driverName} <span className="text-zinc-500">({c.driverId})</span>
              </td>
              <td className="py-1.5 pr-2">
                <span
                  className={cn(
                    'text-zinc-300',
                    highlightRoleClash && clashRoles.has(c.roleLabel) && 'text-amber-300',
                  )}
                >
                  {c.roleLabel}
                </span>
              </td>
              <td className="py-1.5 pr-2 text-zinc-400 whitespace-nowrap">
                {c.startSeason}–{c.endSeason}
              </td>
              <td className="py-1.5 pr-2 text-zinc-400 whitespace-nowrap">
                {c.signedAt ? new Date(c.signedAt).toLocaleDateString('pt-BR') : '—'}
              </td>
              <td className="py-1.5 pr-2 text-zinc-400 whitespace-nowrap">
                {c.salary > 0 ? `$${(c.salary / 1e6).toFixed(1)}M` : '—'}
              </td>
              <td className="py-1.5 pr-2">
                {c.isProposal ? (
                  <Badge variant="outline" className="border-sky-500/40 text-sky-300">
                    Proposta
                  </Badge>
                ) : c.isDevelopment ? (
                  <Badge variant="outline" className="border-zinc-600 text-zinc-400">
                    Desenv.
                  </Badge>
                ) : (
                  <Badge variant="outline" className="border-emerald-500/40 text-emerald-300">
                    Assinado
                  </Badge>
                )}
              </td>
              <td className="py-1.5 text-zinc-500">{c.newsCount > 0 ? `${c.newsCount} ✓` : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
