/**
 * UX-08 — PAINEL ESQUERDO da Visão geral da Temporada:
 * fotografia oficial do circuito (repo apex-2-01-waxqv7oi0, circuitos_imagens/)
 * + seção "HISTÓRIA DO CIRCUITO".
 *
 * Fontes (nenhuma inventada):
 *  - Foto: CIRCUIT_PHOTO_FILES (circuitCalendarData.ts), mapa por ID ESTÁVEL
 *    CIR-XXXX — nunca por nome ou posição no calendário.
 *  - História: CIRCUIT_HISTORY (mesmo arquivo), conteúdo do
 *    APEX2_circuitos_43/CSV/circuits.csv do repo oficial.
 *  - Fallback honesto para circuito sem foto: estado neutro "sem fotografia",
 *    com o SVG canônico em alto contraste — nunca imagem genérica ou IA.
 *
 * UX-08 (fechamento): o handler ORIGINAL da página (handleOpenCircuitDetails,
 * que abre o CircuitDetailDialog) fica conectado aqui — clique na fotografia
 * e/ou ação "Detalhes" no cabeçalho. Nunca dispara sozinho.
 *
 * Apresentação exclusiva: não toca catálogo, SVGs canônicos ou serviços.
 */
import { ImageOff, Landmark, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { circuits } from '@/data/game'
import { circuitHistory, circuitPhotoUrl } from '@/data/circuitCalendarData'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface SeasonCircuitHistoryPanelProps {
  event: SeasonEventRecord
  /** Handler ORIGINAL da página: abre o painel de detalhes do circuito. */
  onOpenCircuit?: (event: SeasonEventRecord) => void
}

export function SeasonCircuitHistoryPanel({
  event,
  onOpenCircuit,
}: SeasonCircuitHistoryPanelProps) {
  const circ = circuits.find((c) => c.id === event.circuit_id)
  const photo = circuitPhotoUrl(event.circuit_id)
  const historia = circuitHistory(event.circuit_id)
  const trace = circ?.svgPath || circ?.imagem
  const nomeCircuito = circ?.nome || event.track_name

  const fotoConteudo = photo ? (
    <img
      src={photo}
      alt={`Fotografia oficial do circuito ${nomeCircuito}`}
      width={800}
      height={450}
      loading="lazy"
      className="stc-ov-photo"
    />
  ) : (
    <div
      className="stc-ov-photo-fallback"
      role="img"
      aria-label={`Traçado do circuito ${nomeCircuito} (fotografia indisponível)`}
    >
      {trace ? (
        <img
          src={trace}
          alt=""
          width={640}
          height={420}
          loading="lazy"
          className="stc-ov-photo-fallback-svg"
        />
      ) : (
        <span className="stc-ov-photo-fallback-txt">Sem fotografia cadastrada</span>
      )}
      <span className="stc-ov-photo-fallback-badge">
        <ImageOff className="w-3.5 h-3.5" aria-hidden="true" />
        Fotografia indisponível para este circuito
      </span>
    </div>
  )

  return (
    <section className="stc-ov-panel stc-ov-circuit" aria-labelledby="stc-ov-circuit-title">
      <header className="stc-ov-panel-head">
        <div className="stc-ov-panel-head-main">
          <h2 id="stc-ov-circuit-title" className="stc-ov-panel-title">
            {nomeCircuito}
          </h2>
          <span className="stc-ov-panel-sub">
            {circ ? `${circ.cidade} · ${circ.pais}` : event.country_code}
          </span>
        </div>
        {onOpenCircuit && (
          <Button
            size="sm"
            variant="outline"
            className="stc-ov-details-btn h-7 shrink-0 text-xs"
            onClick={() => onOpenCircuit(event)}
          >
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            Detalhes
          </Button>
        )}
      </header>

      <div className="stc-ov-photo-frame">
        {onOpenCircuit ? (
          <button
            type="button"
            className="stc-ov-photo-btn"
            onClick={() => onOpenCircuit(event)}
            aria-label={`Ver detalhes do circuito ${nomeCircuito}`}
          >
            {fotoConteudo}
          </button>
        ) : (
          fotoConteudo
        )}
      </div>

      <div className="stc-ov-history">
        <h3 className="stc-ov-history-title">
          <Landmark className="w-4 h-4 text-cyan-300" aria-hidden="true" />
          História do circuito
        </h3>
        {historia ? (
          <p className="stc-ov-history-text">{historia}</p>
        ) : (
          <p className="stc-ov-history-text stc-ov-history-empty">
            Sem registro histórico para este circuito na fonte oficial.
          </p>
        )}
      </div>
    </section>
  )
}
