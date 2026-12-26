/**
 * REL-01 — PAINEL DE RELACIONAMENTOS
 * src/components/team/RelationsPanel.tsx
 *
 * ONDE ENTRA: aba "Relacionamentos" dentro de Minha Equipe → Pilotos
 * (`src/pages/TeamDriversPage.tsx`). NÃO é tela nova de pilotos — a spec proíbe
 * criar tela duplicada, e a página já tem as abas cockpits/mercado/futuros.
 *
 * O QUE MOSTRA
 * ------------
 * - Os dois pilotos atuais, com foto e dados do próprio catálogo.
 * - Relação A → B e B → A SEPARADAS (direcional, é o coração do sistema).
 * - Moral como informação DISTINTA, com o fator de convivência na decomposição.
 * - Histórico cronológico dos acontecimentos reais.
 * - Rivalidades externas dos pilotos da equipe.
 * - Alertas com ação.
 *
 * O QUE NÃO FAZ
 * -------------
 * Não deixa o gestor "ajustar o número". Só há ações com limite, cooldown e
 * consequência real (conversa individual / reunião), registradas no backend.
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  MessageSquare,
  Users,
  History,
  Info,
  Loader2,
  RefreshCw,
  Swords,
} from 'lucide-react'
import {
  RELATION_STATE_LABEL,
  relationStateOf,
  relationSeverityRank,
  battleFlavor,
  buildRelationAlerts,
  type RelationState,
} from '@/services/driverRelationService'

/** Linha devolvida por GET /backend/v1/relations/list */
interface RelationRow {
  from_driver_id: string
  to_driver_id: string
  score: number
  state: string
  last_reason_label: string
  last_reason: string
  last_delta: number
  last_season_year: number
  last_round: number
  hierarchy_grudges: number
  order_complied: number
  order_reluctant: number
  order_refused: number
  on_track_incidents: number
  positive_events: number
}

interface RelationEventRow {
  event_key: string
  from_driver_id: string
  to_driver_id: string
  trigger: string
  delta: number
  score_before: number
  score_after: number
  reason_label: string
  reason: string
  season_year: number
  round: number
  created: string
}

interface RelationsPanelProps {
  careerId: string
  /** Pilotos da equipe do jogador (os dois titulares). */
  drivers: Array<{
    driverId: string
    driverName: string
    driverShort?: string
    driverNumber?: number | string
    photoUrl?: string
    role?: string
    /** Pontos no campeonato, para mostrar situação esportiva. */
    points?: number
    /** Moral de temporada (0-100), já calculada pelo driverMoraleService. */
    morale?: number
  }>
  /** Executa uma chamada autenticada ao backend (o caller já tem o pb/sdk). */
  request: (path: string, method: 'GET' | 'POST', body?: unknown) => Promise<any>
  /** Nome da equipe, para o cabeçalho. */
  teamName?: string
}

const STATE_STYLE: Record<RelationState, { text: string; border: string; bg: string }> = {
  ALLY: { text: 'text-emerald-300', border: 'border-emerald-500/50', bg: 'bg-emerald-500/10' },
  GOOD: { text: 'text-teal-300', border: 'border-teal-500/50', bg: 'bg-teal-500/10' },
  NEUTRAL: { text: 'text-slate-300', border: 'border-slate-600/50', bg: 'bg-slate-500/10' },
  TENSION: { text: 'text-amber-300', border: 'border-amber-500/50', bg: 'bg-amber-500/10' },
  RIVALRY: { text: 'text-orange-300', border: 'border-orange-500/50', bg: 'bg-orange-500/10' },
  HOSTILE: { text: 'text-red-300', border: 'border-red-500/50', bg: 'bg-red-500/10' },
}

const TRIGGER_LABEL: Record<string, string> = {
  HIERARCHY: 'Hierarquia',
  TITLE_FIGHT: 'Disputa pelo título',
  UPGRADE_PRIORITY: 'Prioridade de peça',
  TEAM_ORDER: 'Ordem de equipe',
  ON_TRACK: 'Pista',
  CONTRACT: 'Contrato',
  RECOVERY: 'Recuperação',
  COOPERATION: 'Cooperação',
  MANAGER_TALK: 'Conversa individual',
  MANAGER_MEETING: 'Reunião entre pilotos',
}

function stateOf(score: number): RelationState {
  return relationStateOf(score)
}

/** Barra 0-100 com as faixas marcadas. Nunca mostra número sem rótulo. */
const RelationBar: React.FC<{ score: number }> = ({ score }) => {
  const st = stateOf(score)
  const style = STATE_STYLE[st]
  return (
    <div className="flex items-center gap-2 min-w-0">
      <div className="relative h-2.5 w-full max-w-[190px] rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full ${style.bg.replace('/10', '/60')}`}
          style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
        />
        {/* marcas das faixas: 15, 30, 45, 65, 80 */}
        {[15, 30, 45, 65, 80].map((m) => (
          <div
            key={m}
            className="absolute top-0 bottom-0 w-px bg-slate-600/60"
            style={{ left: `${m}%` }}
          />
        ))}
      </div>
      <span className={`text-[11px] font-mono font-bold ${style.text} shrink-0`}>{score}</span>
    </div>
  )
}

const PairCard: React.FC<{
  fromName: string
  toName: string
  relation: RelationRow | null
  label: string
}> = ({ fromName, toName, relation, label }) => {
  const score = relation?.score ?? 50
  const st = relation?.state ? (relation.state as RelationState) : stateOf(score)
  const style = STATE_STYLE[st]
  const delta = relation?.last_delta ?? 0

  return (
    <div className={`rounded-lg border ${style.border} ${style.bg} p-3 space-y-2`}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground">
          {label}
        </span>
        {delta !== 0 && (
          <Badge
            variant="outline"
            className={`text-[9px] gap-0.5 ${
              delta > 0
                ? 'border-emerald-500/60 text-emerald-300'
                : 'border-red-500/60 text-red-300'
            }`}
          >
            {delta > 0 ? (
              <ArrowUpRight className="w-2.5 h-2.5" />
            ) : (
              <ArrowDownRight className="w-2.5 h-2.5" />
            )}
            {delta > 0 ? '+' : ''}
            {delta}
          </Badge>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] font-mono">
        <span className="text-slate-200 font-bold truncate">{fromName}</span>
        <ArrowRight className="w-3 h-3 text-muted-foreground shrink-0" />
        <span className="text-slate-400 truncate">{toName}</span>
      </div>

      <RelationBar score={score} />
      <span className={`text-[10px] font-bold uppercase tracking-wider ${style.text}`}>
        {RELATION_STATE_LABEL[st]}
      </span>

      {relation?.last_reason_label && (
        <p className="text-[10px] font-mono text-muted-foreground leading-snug">
          {relation.last_reason_label}
        </p>
      )}
      {relation && (relation.last_round > 0 || relation.last_season_year > 0) && (
        <p className="text-[9px] font-mono text-slate-500">
          atualizado em {relation.last_season_year} · R{relation.last_round}
        </p>
      )}
      {!relation && (
        <p className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
          <Info className="w-2.5 h-2.5" /> Nenhum fato registrado — relação neutra
        </p>
      )}
    </div>
  )
}

export const RelationsPanel: React.FC<RelationsPanelProps> = ({
  careerId,
  drivers,
  request,
  teamName,
}) => {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [relations, setRelations] = useState<RelationRow[]>([])
  const [events, setEvents] = useState<RelationEventRow[]>([])
  const [actionBusy, setActionBusy] = useState<string | null>(null)
  const [actionMsg, setActionMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await request(`/backend/v1/relations/list?career_id=${careerId}`, 'GET')
      setRelations(res?.relations || [])
      const ev = await request(`/backend/v1/relations/events?career_id=${careerId}&limit=40`, 'GET')
      setEvents(ev?.events || [])
    } catch (e: any) {
      setError(e?.message || 'Não foi possível carregar os relacionamentos.')
    } finally {
      setLoading(false)
    }
  }, [careerId, request])

  useEffect(() => {
    void load()
  }, [load])

  const byId = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of drivers) m.set(d.driverId, d.driverName)
    return m
  }, [drivers])

  const nameOf = (id: string) => byId.get(id) || id

  const findRel = (from: string, to: string) =>
    relations.find((r) => r.from_driver_id === from && r.to_driver_id === to) || null

  const internal = useMemo(() => {
    if (drivers.length < 2) return []
    const a = drivers[0].driverId
    const b = drivers[1].driverId
    return [
      { from: a, to: b, rel: findRel(a, b) },
      { from: b, to: a, rel: findRel(b, a) },
    ]
  }, [drivers, relations])

  /** Relações externas: envolvem um piloto da equipe e alguém de fora. */
  const external = useMemo(() => {
    const mine = new Set(drivers.map((d) => d.driverId))
    return relations
      .filter((r) => mine.has(r.from_driver_id) || mine.has(r.to_driver_id))
      .filter((r) => !(mine.has(r.from_driver_id) && mine.has(r.to_driver_id)))
      .sort(
        (x, y) => relationSeverityRank(stateOf(x.score)) - relationSeverityRank(stateOf(y.score)),
      )
  }, [relations, drivers])

  const alerts = useMemo(() => {
    const mine = new Set(drivers.map((d) => d.driverId))
    return buildRelationAlerts({
      internal: internal
        .filter((p) => p.rel)
        .map((p) => ({ fromName: nameOf(p.from), toName: nameOf(p.to), score: p.rel!.score })),
      external: external
        .filter((r) => mine.has(r.from_driver_id))
        .map((r) => ({
          fromName: nameOf(r.from_driver_id),
          toName: nameOf(r.to_driver_id),
          score: r.score,
        })),
    })
  }, [internal, external, drivers, relations])

  const runAction = async (
    kind: 'MANAGER_TALK' | 'MANAGER_MEETING',
    fromId: string,
    toId: string,
  ) => {
    setActionBusy(`${kind}_${fromId}_${toId}`)
    setActionMsg(null)
    try {
      const res = await request('/backend/v1/relations/apply', 'POST', {
        career_id: careerId,
        from_driver_id: fromId,
        to_driver_id: toId,
        event_key: `ACTION_${kind}_${fromId}_${toId}_${Date.now()}`,
        trigger: kind,
        delta: 3,
        reason_label: kind === 'MANAGER_TALK' ? 'Conversa individual' : 'Reunião entre os pilotos',
        reason: 'Ação do gestor para melhorar a convivência.',
      })
      const aplicado = res?.relation?.delta_applied ?? 0
      setActionMsg(
        aplicado > 0
          ? `${kind === 'MANAGER_TALK' ? 'Conversa' : 'Reunião'} rendeu +${aplicado} na relação.`
          : aplicado < 0
            ? 'A conversa azedou e a relação piorou.'
            : 'A conversa não mudou nada.',
      )
      await load()
    } catch (e: any) {
      setActionMsg(e?.message || 'A ação não pôde ser registrada.')
    } finally {
      setActionBusy(null)
    }
  }

  if (drivers.length < 2) {
    return (
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 flex items-start gap-2">
        <Info className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
        <div>
          <p className="text-xs font-bold text-foreground">Relacionamentos</p>
          <p className="text-[11px] font-mono text-muted-foreground mt-0.5">
            A equipe precisa de dois titulares para haver convivência a administrar.
          </p>
        </div>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="rounded-xl border border-border/50 bg-card/40 p-6 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-primary" />
        <span className="text-xs font-mono text-muted-foreground">Carregando relacionamentos…</span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-primary" />
          <span className="text-xs font-black tracking-widest uppercase text-foreground">
            Relacionamentos{teamName ? ` · ${teamName}` : ''}
          </span>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void load()}
          className="gap-1.5 h-7 text-[10px]"
        >
          <RefreshCw className="w-3 h-3" /> Atualizar
        </Button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-red-400 mt-0.5 shrink-0" />
          <p className="text-[11px] text-red-200">{error}</p>
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-2.5">
          <p className="text-[11px] text-sky-100">{actionMsg}</p>
        </div>
      )}

      {/* Alertas acionáveis */}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((a) => (
            <div
              key={a.key}
              className={`rounded-lg border p-3 flex items-start gap-2 ${
                a.severity === 'ERROR'
                  ? 'border-red-500/40 bg-red-500/10'
                  : 'border-amber-500/40 bg-amber-500/10'
              }`}
            >
              <AlertTriangle
                className={`w-4 h-4 mt-0.5 shrink-0 ${
                  a.severity === 'ERROR' ? 'text-red-400' : 'text-amber-400'
                }`}
              />
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-foreground">{a.title}</p>
                <p className="text-[10px] font-mono text-muted-foreground mt-0.5">{a.detail}</p>
                {a.action && (
                  <p className="text-[10px] font-mono text-sky-300 mt-1">→ {a.action}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Convivência interna — as DUAS direções */}
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Swords className="w-3.5 h-3.5 text-primary" />
          <span className="text-[10px] uppercase font-bold tracking-wider text-foreground">
            Convivência na garagem
          </span>
        </div>
        <p className="text-[10px] font-mono text-muted-foreground leading-snug">
          Relação é direcional: o que um sente pelo outro não é necessariamente recíproco.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {internal.map((p) => (
            <PairCard
              key={`${p.from}-${p.to}`}
              fromName={nameOf(p.from)}
              toName={nameOf(p.to)}
              relation={p.rel}
              label={`${nameOf(p.from)} sente por ${nameOf(p.to)}`}
            />
          ))}
        </div>

        {/* Situação esportiva e moral — informação DISTINTA da relação */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
          {drivers.slice(0, 2).map((d) => (
            <div key={d.driverId} className="rounded-lg border border-border/40 bg-card/30 p-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-foreground truncate">
                  {d.driverName}
                </span>
                {d.role && (
                  <Badge
                    variant="outline"
                    className="text-[8px] px-1 h-4 border-slate-600 text-slate-400"
                  >
                    {d.role === 'PRIMARY_1'
                      ? '1º piloto'
                      : d.role === 'PRIMARY_2'
                        ? '2º piloto'
                        : d.role}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-3 mt-1 text-[10px] font-mono">
                <span className="text-muted-foreground">
                  Moral{' '}
                  <span
                    className={
                      (d.morale ?? 50) >= 70
                        ? 'text-emerald-300'
                        : (d.morale ?? 50) >= 50
                          ? 'text-amber-300'
                          : 'text-red-300'
                    }
                  >
                    {d.morale ?? '—'}
                  </span>
                </span>
                {typeof d.points === 'number' && (
                  <span className="text-muted-foreground">{d.points} pts</span>
                )}
              </div>
              <p className="text-[9px] font-mono text-slate-500 mt-0.5">
                Moral de temporada (contrato e renovação) — separada da relação.
              </p>
            </div>
          ))}
        </div>

        {/* Ações gerenciais */}
        <div className="pt-1 space-y-2">
          <span className="text-[9px] uppercase font-bold tracking-wider text-muted-foreground">
            Ações do gestor
          </span>
          <p className="text-[10px] font-mono text-slate-500 leading-snug">
            Com consequência real, limitada e com intervalo mínimo de 2 GPs. Não há botão que force
            a relação a subir.
          </p>
          <div className="flex flex-wrap gap-2">
            {internal.map((p) => (
              <div key={`act-${p.from}-${p.to}`} className="flex flex-wrap gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-[10px] gap-1"
                  disabled={actionBusy !== null}
                  onClick={() => void runAction('MANAGER_TALK', p.from, p.to)}
                >
                  {actionBusy === `MANAGER_TALK_${p.from}_${p.to}` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <MessageSquare className="w-3 h-3" />
                  )}
                  Conversar com {nameOf(p.from).split(' ').slice(-1)[0]}
                </Button>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-[10px] gap-1"
              disabled={actionBusy !== null}
              onClick={() => void runAction('MANAGER_MEETING', internal[0].from, internal[0].to)}
            >
              {actionBusy?.startsWith('MANAGER_MEETING') ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Users className="w-3 h-3" />
              )}
              Reunir os dois pilotos
            </Button>
          </div>
        </div>
      </div>

      {/* Rivalidades externas */}
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-2">
        <span className="text-[10px] uppercase font-bold tracking-wider text-foreground">
          Relações fora da equipe
        </span>
        {external.length === 0 ? (
          <p className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5">
            <Info className="w-3 h-3" /> Nenhum fato externo registrado ainda.
          </p>
        ) : (
          <div className="space-y-1.5">
            {external.slice(0, 12).map((r) => {
              const st = stateOf(r.score)
              const style = STATE_STYLE[st]
              return (
                <div
                  key={`${r.from_driver_id}-${r.to_driver_id}`}
                  className="flex items-center gap-2 flex-wrap text-[11px] font-mono py-1 border-b border-border/20 last:border-0"
                >
                  <span className="text-slate-200 font-bold">{nameOf(r.from_driver_id)}</span>
                  <ArrowRight className="w-3 h-3 text-muted-foreground" />
                  <span className="text-slate-400">{nameOf(r.to_driver_id)}</span>
                  <Badge
                    variant="outline"
                    className={`text-[9px] px-1.5 ${style.text} ${style.border}`}
                  >
                    {RELATION_STATE_LABEL[st]}
                  </Badge>
                  <span className={`text-[10px] ${style.text}`}>{r.score}</span>
                  {r.last_reason_label && (
                    <span className="text-[9px] text-slate-500">{r.last_reason_label}</span>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Histórico */}
      <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-2">
        <div className="flex items-center gap-2">
          <History className="w-3.5 h-3.5 text-primary" />
          <span className="text-[10px] uppercase font-bold tracking-wider text-foreground">
            Histórico
          </span>
        </div>
        {events.length === 0 ? (
          <p className="text-[10px] font-mono text-slate-500 flex items-center gap-1.5">
            <Info className="w-3 h-3" /> Nada aconteceu entre eles ainda. Estado vazio, não conflito
            inventado.
          </p>
        ) : (
          <div className="space-y-1">
            {events.map((e) => (
              <div
                key={e.event_key}
                className="flex items-start gap-2 py-1 border-b border-border/20 last:border-0 text-[10px] font-mono"
              >
                <span className="text-slate-500 shrink-0 w-14">
                  {e.season_year}·R{e.round}
                </span>
                <span
                  className={`shrink-0 w-8 text-right font-bold ${
                    e.delta > 0 ? 'text-emerald-300' : 'text-red-300'
                  }`}
                >
                  {e.delta > 0 ? '+' : ''}
                  {e.delta}
                </span>
                <span className="text-slate-400 shrink-0 w-28 truncate">
                  {TRIGGER_LABEL[e.trigger] || e.trigger}
                </span>
                <span className="text-slate-300 min-w-0 flex-1">
                  {nameOf(e.from_driver_id)} → {nameOf(e.to_driver_id)}
                  {e.reason_label ? ` · ${e.reason_label}` : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Nota de honestidade sobre o que é calculado */}
      <p className="text-[10px] font-mono text-muted-foreground flex items-start gap-1.5">
        <Info className="w-3 h-3 mt-0.5 shrink-0" />
        Relação, descontentamento e moral são informações distintas: relação é a memória entre dois
        pilotos; descontentamento é a insatisfação com a equipe no fim de semana; moral é o estado
        da temporada. {battleFlavor(stateOf(internal[0]?.rel?.score ?? 50))}
      </p>
    </div>
  )
}

export default RelationsPanel
