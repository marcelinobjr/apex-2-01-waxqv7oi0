// src/components/career/CommissionerSwapDialog.tsx
// COMMISSIONER-01 — FASE 1: UI da inversão titular/reserva.
//
// Fluxo: escolher titular + reserva → buildSwapPreview (núcleo puro) →
// prévia dos efeitos → confirmação → executeSwapViaServer (servidor é a
// autoridade) → reflectSwapLocally → histórico (ledger + recibos).
// O bloqueio de sessão iniciada/homologada é lido de season_events
// (career_state NÃO tem coluna weekend_state).

import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { toast } from 'sonner'
import {
  buildSwapPreview,
  type SwapContractLike,
  type SwapPreview,
  type SwapRole,
  type SwapStateLike,
  type SwapValidation,
} from '@/services/commissionerSwapCore'
import {
  computeSwapScope,
  executeSwapViaServer,
  listInterventionsFromState,
  listCommissionerReceipts,
  reflectSwapLocally,
  resolveCommissionerRole,
  toSessionEventCrops,
  type InterventionHistoryItem,
} from '@/services/commissionerSwapService'
import { comRetry } from '@/lib/pbRetry'
import { findCanonicalDriver } from '@/data/game'

export interface CommissionerSwapDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  career: { id: string; managed_team_id?: string | null; commissioner?: string | null }
  careerStateId: string
  /** Contratos ACTIVE vigentes da equipe (um por piloto). */
  contracts: SwapContractLike[]
  contractsLedger: unknown
  seasonYear: number
  /** Recarrega a página após uma inversão confirmada. */
  onSwapped: () => Promise<void> | void
}

interface NamedDriver {
  id: string
  nome: string
}

export function CommissionerSwapDialog({
  open,
  onOpenChange,
  career,
  careerStateId,
  contracts,
  contractsLedger,
  seasonYear,
  onSwapped,
}: CommissionerSwapDialogProps) {
  const [primaryDriverId, setPrimaryDriverId] = useState('')
  const [reserveDriverId, setReserveDriverId] = useState('')
  const [sessionEvents, setSessionEvents] = useState<SwapStateLike['session_events']>([])
  const [executing, setExecuting] = useState(false)
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [history, setHistory] = useState<InterventionHistoryItem[]>([])
  const [receiptCount, setReceiptCount] = useState(0)

  const primaries = useMemo(
    () =>
      contracts.filter((c) => {
        const r = String(c.role).toUpperCase()
        return r === 'PRIMARY_1' || r === 'PRIMARY_2'
      }),
    [contracts],
  )
  const reserves = useMemo(
    () => contracts.filter((c) => String(c.role).toUpperCase() === 'RESERVE'),
    [contracts],
  )

  const state: SwapStateLike | null = useMemo(
    () => ({ session_events: sessionEvents, contracts_ledger: contractsLedger as never }),
    [sessionEvents, contractsLedger],
  )

  const { preview, validation } = useMemo(
    () =>
      buildSwapPreview({
        contracts,
        state,
        teamId: String(career.managed_team_id || ''),
        seasonYear,
        primaryDriverId,
        reserveDriverId,
      }),
    [contracts, state, career.managed_team_id, seasonYear, primaryDriverId, reserveDriverId],
  )

  // Carrega os recortes de season_events da temporada corrente (fonte da
  // verdade do bloqueio de sessão) e o histórico de intervenções.
  useEffect(() => {
    if (!open) return
    let alive = true
    ;(async () => {
      setLoadingEvents(true)
      try {
        const season = (await comRetry(
          () =>
            pb
              .collection('seasons')
              .getFirstListItem(`career_id = "${career.id}" && year = ${seasonYear}`),
          { rotulo: 'commissioner/season' },
        )) as { id: string }
        const evs = (await comRetry(
          () =>
            pb.collection('season_events').getFullList({
              filter: `career_id = "${career.id}" && season_id = "${season.id}"`,
              fields: 'id,status,results,round,track_name,circuit_id',
            }),
          { rotulo: 'commissioner/events' },
        )) as Array<Record<string, unknown>>
        if (!alive) return
        setSessionEvents(toSessionEventCrops(evs))
        setHistory(listInterventionsFromState({ contracts_ledger: contractsLedger }))
        const receipts = await listCommissionerReceipts(career.id)
        if (alive) setReceiptCount(receipts.length)
      } catch {
        if (alive) setSessionEvents([])
      } finally {
        if (alive) setLoadingEvents(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [open, career.id, seasonYear, contractsLedger])

  // Reset das escolhas ao reabrir.
  useEffect(() => {
    if (open) {
      setPrimaryDriverId('')
      setReserveDriverId('')
    }
  }, [open])

  // Nomes amigáveis: derivados dos DADOS REAIS recebidos (contratos vigentes +
  // pilotos selecionados), resolvidos pelo catálogo canônico, com fallback ao id.
  const resolvedNames: Record<string, string> = {}
  const driverIdsForNames = new Set<string>()
  for (const ct of contracts) driverIdsForNames.add(String(ct.driver_id || ''))
  if (primaryDriverId) driverIdsForNames.add(primaryDriverId)
  if (reserveDriverId) driverIdsForNames.add(reserveDriverId)
  for (const id of driverIdsForNames) {
    if (!id) continue
    resolvedNames[id] = findCanonicalDriver(id)?.nome || id
  }

  const handleConfirm = async () => {
    if (!preview || executing) return
    const commandId = 'CSE_' + crypto.randomUUID()
    try {
      setExecuting(true)
      const role = await resolveCommissionerRole(career)
      const res = await executeSwapViaServer({
        careerId: career.id,
        teamId: String(career.managed_team_id || ''),
        seasonYear,
        primaryDriverId,
        reserveDriverId,
        commandId,
      })
      if (!res.ok) {
        toast.error(res.message)
        return
      }
      // Espelho local do efeito (falha aqui não invalida: o servidor é a verdade).
      await reflectSwapLocally({
        careerStateId,
        careerId: career.id,
        teamId: String(career.managed_team_id || ''),
        seasonYear,
        primaryDriverId,
        reserveDriverId,
        roleBefore: preview.roleBefore,
        roleAfter: preview.roleAfter,
        commandId: res.commandId || commandId,
        actorRole: role,
      })
      toast.success(
        res.idempotentReplayed
          ? 'Comando já processado antes — nada reexecutado (idempotência).'
          : 'Inversão registrada com sucesso.',
      )
      await onSwapped()
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Falha ao registrar a inversão.')
    } finally {
      setExecuting(false)
    }
  }

  const bloqueado = !!validation && !validation.ok && validation.code === 'SESSION_STARTED'

  // COMMISSIONER-SWAP-SCOPE-01: GP de vigência declarado na caixa de
  // confirmação — "próximo GP" quando o fim de semana corrente já iniciou,
  // "próximo treino do fim de semana atual" quando currentStage ainda é 'Grid'.
  const scope = useMemo(
    () => computeSwapScope(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg technical-panel">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-primary">
            <ArrowRightLeft className="w-5 h-5" /> Inverter Titular/Reserva
          </DialogTitle>
          <DialogDescription>
            Troca EXCLUSIVAMENTE as funções esportivas: contratos, salários, vigências e direitos
            financeiros permanecem intactos. Sem multa ou renegociação.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <span className="text-[11px] font-mono uppercase text-muted-foreground">
                Titular (sai do cockpit)
              </span>
              <Select value={primaryDriverId} onValueChange={setPrimaryDriverId}>
                <SelectTrigger className="bg-black/30">
                  <SelectValue placeholder="Escolher titular" />
                </SelectTrigger>
                <SelectContent>
                  {primaries.map((c) => (
                    <SelectItem key={c.id} value={c.driver_id}>
                      {resolvedNames[c.driver_id] || c.driver_id} · {String(c.role).toUpperCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <span className="text-[11px] font-mono uppercase text-muted-foreground">
                Reserva (assume o cockpit)
              </span>
              <Select value={reserveDriverId} onValueChange={setReserveDriverId}>
                <SelectTrigger className="bg-black/30">
                  <SelectValue placeholder="Escolher reserva" />
                </SelectTrigger>
                <SelectContent>
                  {reserves.map((c) => (
                    <SelectItem key={c.id} value={c.driver_id}>
                      {resolvedNames[c.driver_id] || c.driver_id}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {loadingEvents && (
            <p className="text-[11px] font-mono text-muted-foreground flex items-center gap-2">
              <RefreshCw className="w-3 h-3 animate-spin" /> Verificando sessões da temporada…
            </p>
          )}

          {/* COMMISSIONER-SWAP-SCOPE-01: GP de vigência, nos dois cenários. */}
          {scope.stage === 'CURRENT_WEEKEND' && !bloqueado && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/40">
              <p className="text-xs font-semibold text-emerald-400 flex items-center gap-2">
                <CalendarClock className="w-4 h-4" /> Vigência: fim de semana atual
              </p>
              <p className="text-[11px] text-muted-foreground">
                Vale a partir do próximo treino do fim de semana atual ({scope.nextGpName}) — o grid
                deste fim de semana passa a listar o novo titular.
              </p>
            </div>
          )}
          {scope.stage === 'NEXT_GP' && !bloqueado && (
            <div className="p-3 rounded-lg bg-sky-500/10 border border-sky-500/40">
              <p className="text-xs font-semibold text-sky-400 flex items-center gap-2">
                <CalendarClock className="w-4 h-4" /> Vigência: próximo GP
              </p>
              <p className="text-[11px] text-muted-foreground">
                Esta inversão vale a partir do próximo GP ({scope.nextGpName})
                {typeof scope.nextGpRound === 'number' ? ` — rodada ${scope.nextGpRound}` : ''}.
              </p>
            </div>
          )}

          {bloqueado && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/40 space-y-1">
              <p className="text-xs font-semibold text-red-400 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4" /> Sessão iniciada/homologada — inversão bloqueada
              </p>
              <p className="text-[11px] text-muted-foreground">{validation.motivo}</p>
            </div>
          )}

          {!bloqueado && validation && !validation.ok && validation.motivo && (
            <p className="text-[11px] text-amber-400">{validation.motivo}</p>
          )}

          {preview && (
            <div className="p-3 rounded-lg bg-black/40 border border-border/40 space-y-2 text-xs font-mono">
              <p className="font-semibold text-foreground">Prévia dos efeitos:</p>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{resolvedNames[primaryDriverId]}</span>
                <span className="flex items-center gap-1">
                  <Badge variant="outline">{preview.roleBefore.primaryRole}</Badge>
                  <ArrowRightLeft className="w-3 h-3" />
                  <Badge variant="outline" className="border-primary/50 text-primary">
                    {preview.roleAfter.primaryRole}
                  </Badge>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{resolvedNames[reserveDriverId]}</span>
                <span className="flex items-center gap-1">
                  <Badge variant="outline">{preview.roleBefore.reserveRole}</Badge>
                  <ArrowRightLeft className="w-3 h-3" />
                  <Badge variant="outline" className="border-primary/50 text-primary">
                    {preview.roleAfter.reserveRole}
                  </Badge>
                </span>
              </div>
              <ul className="list-disc pl-4 text-[11px] text-muted-foreground space-y-0.5">
                <li>Salários, vigências e bônus: preservados (impacto financeiro $0).</li>
                <li>Escalação das próximas sessões elegíveis usa os papéis novos.</li>
                <li>Autoria, horário e papéis antes/depois ficam auditados.</li>
              </ul>
            </div>
          )}

          {history.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase text-muted-foreground flex items-center gap-1.5">
                <Clock className="w-3 h-3" /> Intervenções anteriores ({history.length} ·{' '}
                {receiptCount} recibos)
              </p>
              <div className="max-h-28 overflow-y-auto space-y-1 apx-scroll-host pr-1">
                {history.slice(0, 5).map((h) => (
                  <div
                    key={h.id}
                    className="text-[10px] font-mono p-2 rounded bg-black/30 border border-border/30"
                  >
                    <span className="text-muted-foreground">
                      {new Date(h.performedAt).toLocaleString('pt-BR')} · {h.actorRole} ·{' '}
                      {h.commandId}
                    </span>
                    <span className="block text-foreground">
                      {String(h.before?.primaryRole || '')} → {String(h.after?.primaryRole || '')}{' '}
                      (titular) · {String(h.before?.reserveRole || '')} →{' '}
                      {String(h.after?.reserveRole || '')} (reserva)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            variant="outline"
            size="sm"
            disabled={executing}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={!preview || executing || loadingEvents}
            onClick={handleConfirm}
            className="font-mono text-xs"
          >
            {executing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Registrando…
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" /> Confirmar Inversão
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
