/**
 * UX-08 — CALENDÁRIO: box "Detalhes do circuito" dos cartões da aba Calendário.
 *
 * Consulta simples de FOTOGRAFIA + HISTÓRIA, aberta pelo botão "Detalhes" de
 * QUALQUER cartão — o conteúdo é resolvido pelo circuito DO CARTÃO CLICADO
 * (id canônico CIR-XXXX), nunca pela etapa atual da carreira. Em linha com o
 * CircuitDetailDialog (preservado intacto, ainda usado por SeasonNextGpPanel),
 * mas apresentação própria: sem ficha técnica, sem sessões, sem resultados.
 *
 * Fontes (nenhuma inventada):
 *  - Foto: circuitPhotoUrl() -> CIRCUIT_PHOTO_FILES (circuitCalendarData.ts),
 *    mapa por ID ESTÁVEL — nunca por nome ou posição no calendário.
 *  - História: circuitHistory() -> CIRCUIT_HISTORY (mesmo arquivo).
 *  - Fallback honesto: sem foto ou sem história mostra mensagem curta do
 *    conteúdo ausente — nunca imagem de outro circuito nem texto inventado.
 *
 * O Dialog do shadcn cuida de X, Escape, clique fora, foco (devolvido ao
 * acionador) e bloqueio de rolagem. Fotografia com object-fit contain —
 * proporção original preservada, imagem completa (nunca cover/corte).
 */
import { ImageOff, Landmark, MapPin } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Circuit } from '@/data/game'
import { circuitHistory, circuitPhotoUrl } from '@/data/circuitCalendarData'

interface CircuitPhotoHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  circuit: Circuit | null
}

export function CircuitPhotoHistoryDialog({
  open,
  onOpenChange,
  circuit,
}: CircuitPhotoHistoryDialogProps) {
  if (!circuit) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md stc-cdet-panel">
          <DialogHeader>
            <DialogTitle>Circuito não identificado</DialogTitle>
            <DialogDescription>
              Os dados deste circuito não estão disponíveis no catálogo local.
            </DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>
    )
  }

  const photo = circuitPhotoUrl(circuit.id)
  const historia = circuitHistory(circuit.id)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="stc-cdet-panel max-w-2xl max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="stc-cdet-title">{circuit.nome}</DialogTitle>
          <DialogDescription className="stc-cdet-place">
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            {circuit.cidade} · {circuit.pais} ({circuit.codigoPais})
          </DialogDescription>
        </DialogHeader>

        <div className="stc-cdet-photo-frame">
          {photo ? (
            <img
              src={photo}
              alt={`Fotografia oficial do circuito ${circuit.nome}`}
              width={800}
              height={450}
              loading="lazy"
              className="stc-cdet-photo"
            />
          ) : (
            <div
              className="stc-cdet-photo-missing"
              role="img"
              aria-label={`Fotografia indisponível para o circuito ${circuit.nome}`}
            >
              <ImageOff className="w-4 h-4" aria-hidden="true" />
              <span>Fotografia indisponível para este circuito.</span>
            </div>
          )}
        </div>

        <div className="stc-cdet-history">
          <h3 className="stc-cdet-history-title">
            <Landmark className="w-4 h-4" aria-hidden="true" />
            História do circuito
          </h3>
          {historia ? (
            <p className="stc-cdet-history-text">{historia}</p>
          ) : (
            <p className="stc-cdet-history-text stc-cdet-history-empty">
              Sem registro histórico para este circuito na fonte oficial.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
