import React, { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { toast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import type { CareerRecord } from '@/services/career'
import type { SeasonEventRecord } from '@/services/teamManagement'
import {
  detectRecoverableSession,
  reconstructMinimalWeekendProgress,
  type RecoverableSessionInfo,
} from '@/services/seasonEventResultsService'
import { weekendStateService } from '@/services/weekendStateService'
import { RotateCcw, AlertTriangle, CheckCircle2, ShieldCheck, PlayCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

interface WeekendStateRecoveryPanelProps {
  career: CareerRecord
  onStateRepaired?: () => void
}

export const WeekendStateRecoveryPanel: React.FC<WeekendStateRecoveryPanelProps> = ({
  career,
  onStateRepaired,
}) => {
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [loadingApply, setLoadingApply] = useState(false)
  const [previewEvent, setPreviewEvent] = useState<SeasonEventRecord | null>(null)
  const [recoveryInfo, setRecoveryInfo] = useState<RecoverableSessionInfo | null>(null)
  const [repairSuccess, setRepairSuccess] = useState(false)

  // Apresentação apenas: só há checkpoint pendente enquanto há sessão recuperável.
  const hasPendingCheckpoint = Boolean(previewEvent && recoveryInfo && !repairSuccess)

  const handleGeneratePreview = async () => {
    setLoadingPreview(true)
    setRepairSuccess(false)
    try {
      // Busca o evento m0dcyurg1a2lua9 (Suzuka) ou o evento atual da carreira
      let targetEvent: SeasonEventRecord | null = null
      try {
        targetEvent = await pb
          .collection('season_events')
          .getOne<SeasonEventRecord>('m0dcyurg1a2lua9')
      } catch {
        // RECOVERY-WRONG-EVENT-01 (30/11/2026) — MEDIDO na HOMOLOG-01, Bahrein.
        //
        // DEFEITO: o painel tentava o ID FIXO acima — que pertence a OUTRA
        // carreira (Suzuka de um teste antigo) — e no fallback ordenava por
        // '-created'. Numa temporada criada de uma vez, o evento mais recente é
        // a ÚLTIMA ETAPA (R24, Yas Marina), não a etapa em disputa.
        //
        // Resultado medido: sessão do Bahrein salva na volta 14 e o painel
        // reportava "Evento: ofbjh5o4pzynuhb (Yas Marina) · Recuperável:
        // NENHUMA". Sem retomada possível, a corrida em andamento se perdia.
        //
        // Correção: o evento da ETAPA CORRENTE — menor `round` ainda não
        // COMPLETED. É o único que pode ter checkpoint a recuperar.
        const list = await pb.collection('season_events').getList<SeasonEventRecord>(1, 1, {
          filter: `career_id='${career.id}' && status!='COMPLETED'`,
          sort: 'round',
        })
        if (list.items.length > 0) targetEvent = list.items[0]
      }

      if (!targetEvent) {
        toast({
          title: 'Nenhum evento encontrado para gerar preview de recuperação.',
          variant: 'destructive',
        })
        return
      }

      const rec = detectRecoverableSession(targetEvent, career)
      setPreviewEvent(targetEvent)
      setRecoveryInfo(rec)

      if (rec) {
        toast({ title: `Checkpoint recuperável detectado na volta ${rec.currentLap} do GP!` })
      } else {
        toast({ title: 'Nenhuma sessão recuperável pendente encontrada neste evento.' })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('Erro ao gerar preview de recuperação:', err)
      toast({ title: msg || 'Erro ao gerar preview.', variant: 'destructive' })
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleApplyRepair = async () => {
    if (!previewEvent || !recoveryInfo) return
    setLoadingApply(true)
    try {
      const receiptId = `WE_STATE_RECOVERY_${career.id}_${previewEvent.id}`

      // Verifica se recibo já existe (idempotência)
      let alreadyExecuted = false
      try {
        const existingReceipt = await pb
          .collection('career_receipts')
          .getFirstListItem(`career_id='${career.id}' && receipt_type='${receiptId}'`)
        if (existingReceipt) alreadyExecuted = true
      } catch {
        alreadyExecuted = false
      }

      if (alreadyExecuted) {
        toast({ title: 'Recuperação já havia sido aplicada anteriormente para este evento.' })
        setRepairSuccess(true)
        return
      }

      // Reconstrói progresso mínimo de fim de semana
      const reconstructedWp = reconstructMinimalWeekendProgress(previewEvent, career, recoveryInfo)
      await weekendStateService.saveWeekendState(previewEvent.id, reconstructedWp)

      // Registra recibo de auditoria
      try {
        await pb.collection('career_receipts').create({
          career_id: career.id,
          event_id: previewEvent.id,
          receipt_type: receiptId,
          data: {
            recoveredAt: new Date().toISOString(),
            sessionType: recoveryInfo.sessionType,
            recoveredLap: recoveryInfo.currentLap,
            totalLaps: recoveryInfo.totalLaps,
            eventCircuit: previewEvent.circuit_id,
          },
        })
      } catch (receiptErr) {
        console.warn('Aviso: falha não bloqueante ao registrar career_receipt:', receiptErr)
      }

      setRepairSuccess(true)
      toast({ title: 'Fim de semana recuperado com sucesso! Agora você pode retomar a corrida.' })
      onStateRepaired?.()
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error('Erro ao aplicar recuperação:', err)
      toast({ title: msg || 'Falha ao aplicar recuperação.', variant: 'destructive' })
    } finally {
      setLoadingApply(false)
    }
  }

  return (
    <Card className="border-amber-500/40 bg-slate-900/90 text-white shadow-xl">
      <CardHeader
        className={cn(
          'p-4 border-b',
          hasPendingCheckpoint
            ? 'border-amber-500/40 bg-amber-500/5'
            : 'border-slate-800 bg-transparent',
        )}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle
              className={cn(
                'text-base flex items-center gap-2',
                hasPendingCheckpoint ? 'text-amber-300' : 'text-slate-300',
              )}
            >
              <RotateCcw
                className={cn(
                  'w-5 h-5',
                  hasPendingCheckpoint ? 'text-amber-400' : 'text-slate-400',
                )}
                aria-hidden="true"
              />
              Recuperar fim de semana
            </CardTitle>
            <p className="text-xs text-slate-400">
              Detecta checkpoints de corrida persistidos quando o progresso de fim de semana foi
              perdido e reconstrói o acesso sem alterar resultados oficiais.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={handleGeneratePreview}
            disabled={loadingPreview || loadingApply}
            className="border-amber-500/60 text-amber-300 hover:bg-amber-500/10 text-xs shrink-0"
          >
            {loadingPreview ? 'Analisando evento...' : 'Verificar pendência'}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-5 space-y-4">
        {previewEvent && !repairSuccess && (
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3 font-mono text-xs">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-slate-400">Etapa em disputa:</span>
              <span className="text-white font-bold">
                {previewEvent.track_name || previewEvent.circuit_id} · Etapa {previewEvent.round}
              </span>
            </div>

            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-slate-400">Estado da etapa:</span>
              <Badge variant="outline" className="border-slate-700 text-slate-300">
                {previewEvent.status === 'COMPLETED' ? 'Oficializada' : 'Em disputa'}
              </Badge>
            </div>

            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2">
              <span className="text-slate-400">Sessão recuperável:</span>
              {recoveryInfo ? (
                <Badge className="bg-emerald-600 text-white font-bold">
                  {recoveryInfo.sessionType === 'SPRINT' ? 'Sprint' : 'Corrida'} — volta{' '}
                  {recoveryInfo.currentLap}/{recoveryInfo.totalLaps}
                </Badge>
              ) : (
                <Badge variant="outline" className="border-slate-700 text-slate-500">
                  Nenhuma
                </Badge>
              )}
            </div>

            <div className="flex items-center justify-between">
              <span className="text-slate-400">Progresso do fim de semana:</span>
              <span
                className={
                  previewEvent.results?.weekendProgress ? 'text-emerald-400' : 'text-amber-400'
                }
              >
                {previewEvent.results?.weekendProgress ? 'Preservado' : 'A reconstruir'}
              </span>
            </div>
          </div>
        )}

        {recoveryInfo && !repairSuccess && (
          <div className="bg-amber-950/40 border border-amber-500/30 rounded-lg p-3 text-xs text-amber-200 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">Aviso de Recuperação Controlada:</p>
              <p className="text-slate-300 leading-relaxed">
                Ao confirmar, o ponteiro do fim de semana volta para a{' '}
                <strong>{recoveryInfo.sessionType === 'SPRINT' ? 'Sprint' : 'Corrida'}</strong>,
                permitindo retomar a disputa na volta {recoveryInfo.currentLap}. Nenhum resultado
                oficial ou pontuação da temporada será alterado.
              </p>
              <div className="pt-2">
                <Button
                  size="sm"
                  onClick={handleApplyRepair}
                  disabled={loadingApply}
                  className="bg-amber-500 hover:bg-amber-400 text-neutral-950 font-bold text-xs gap-1.5"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {loadingApply ? 'Aplicando...' : 'Confirmar recuperação'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {repairSuccess && (
          <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-lg p-3 text-xs text-emerald-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              <span>
                Recuperação aplicada com sucesso. Você já pode retomar a corrida pelo Fim de Semana!
              </span>
            </div>
            {previewEvent && (
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-500 text-emerald-300 hover:bg-emerald-500/20 text-xs shrink-0"
                onClick={() =>
                  (window.location.href = `/temporada/fim-de-semana/${previewEvent.id}`)
                }
              >
                <PlayCircle className="w-4 h-4 mr-1" />
                Ir para o Fim de Semana
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
