import React, { useEffect, useState } from 'react'
import {
  registerSaveFeedbackListener,
  type SaveFeedbackEvent,
} from '@/services/seasonEventResultsService'
import { CheckCircle2, Loader2, AlertTriangle, CloudOff } from 'lucide-react'
import { toast } from 'sonner'

export function SaveStatusIndicator({ eventId }: { eventId?: string }) {
  const [status, setStatus] = useState<'IDLE' | 'SAVING' | 'SAVED' | 'ERROR' | 'OFFLINE'>('IDLE')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    const unregister = registerSaveFeedbackListener((event: SaveFeedbackEvent) => {
      if (eventId && event.eventId && event.eventId !== eventId) return

      setStatus(event.status)
      if (event.status === 'ERROR') {
        setErrorMessage(event.error || 'Erro ao sincronizar com o servidor')
        toast.error('Não foi possível salvar o progresso no servidor.', {
          description: 'Verifique sua conexão. Suas ações estão preservadas em memória local.',
        })
      } else if (event.status === 'SAVED') {
        setErrorMessage(null)
      }
    })

    return () => unregister()
  }, [eventId])

  if (status === 'IDLE') return null

  // MOBILE-RACELIVE-01: no celular (~<640px) o indicador vira só o ícone (com
  // tooltip), para não disputar espaço com os botões do cabeçalho; no desktop
  // mantém ícone + texto exatamente como antes.
  const statusTitle =
    status === 'SAVING'
      ? 'Salvando...'
      : status === 'SAVED'
        ? 'Salvo'
        : status === 'ERROR'
          ? errorMessage || 'Não foi possível salvar'
          : 'Offline — salvo localmente'

  return (
    <div
      title={statusTitle}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors shadow-sm bg-neutral-900/80 backdrop-blur-sm border-neutral-700"
    >
      {status === 'SAVING' && (
        <>
          <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin" />
          <span className="hidden sm:inline text-amber-300">Salvando...</span>
        </>
      )}
      {status === 'SAVED' && (
        <>
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
          <span className="hidden sm:inline text-emerald-300">Salvo</span>
        </>
      )}
      {status === 'ERROR' && (
        <>
          <AlertTriangle className="w-3.5 h-3.5 text-red-400" />
          <span
            className="hidden sm:inline text-red-300 font-semibold"
            title={errorMessage || undefined}
          >
            Não foi possível salvar
          </span>
        </>
      )}
      {status === 'OFFLINE' && (
        <>
          <CloudOff className="w-3.5 h-3.5 text-neutral-400" />
          <span className="hidden sm:inline text-neutral-300">Offline — salvo localmente</span>
        </>
      )}
    </div>
  )
}
