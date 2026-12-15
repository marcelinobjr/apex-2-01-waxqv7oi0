import { MapPin } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { Circuit } from '@/data/game'
import type { SeasonEventRecord } from '@/services/teamManagement'

interface CircuitDetailDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  circuit: Circuit | null
  event: SeasonEventRecord | null
}

/**
 * UX-08A — painel de detalhes do circuito (item 2 da missão).
 * Apresentação exclusiva sobre o catálogo canônico (src/data/game.ts):
 * nome, localização, traçado (SVG canônico intacto, sobre fundo claro para
 * contraste garantido — APEX-CIRCUIT-CONTRAST-01), dados técnicos e o texto
 * curto de características REGISTRADO no catálogo. Nada é inventado: se o
 * circuito não tem observações, o estado é honesto ("Sem notas cadastradas").
 * O Dialog do shadcn cuida de X, Escape, clique fora, foco e bloqueio de
 * rolagem. Nunca abre sozinho: só por clique no circuito/foto/ação de detalhes.
 */
export function CircuitDetailDialog({
  open,
  onOpenChange,
  circuit,
  event,
}: CircuitDetailDialogProps) {
  if (!circuit) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-md bg-card text-foreground border-border/60">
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

  const trace = circuit.svgPath || circuit.imagem

  const dados: Array<[string, string]> = [
    ['Localização', `${circuit.cidade} · ${circuit.pais} (${circuit.codigoPais})`],
    ['Extensão', `${circuit.extensaoKm.toFixed(3)} km`],
    [
      'Voltas',
      event ? `${circuit.voltas} (prova selecionada: etapa ${event.round})` : `${circuit.voltas}`,
    ],
    ['Tipo', circuit.tipo],
    [
      'Sentido',
      circuit.sentidoCorrida === 'horario'
        ? 'Horário'
        : circuit.sentidoCorrida === 'anti-horario'
          ? 'Anti-horário'
          : 'Misto',
    ],
    ['Altitude', `${circuit.altitudeM} m`],
    ['Perda por pit stop', `${circuit.perdaPitStopS} s`],
    ['Tempo de volta de referência', `${circuit.tempoVoltaRefS.toFixed(1)} s`],
  ]
  if (typeof circuit.rain_probability === 'number') {
    dados.push(['Probabilidade de chuva', `${circuit.rain_probability}%`])
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85dvh] overflow-y-auto bg-card text-foreground border-border/60">
        <DialogHeader>
          <DialogTitle className="text-xl font-extrabold tracking-tight">
            {circuit.nome}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
            {circuit.cidade} · {circuit.pais} · {circuit.tipo}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-border/50 bg-white p-4 flex items-center justify-center">
          <img
            src={trace}
            alt={`Traçado do circuito ${circuit.nome}`}
            width={640}
            height={420}
            loading="lazy"
            className="max-h-[280px] w-full object-contain"
          />
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 m-0">
          {dados.map(([rotulo, valor]) => (
            <div
              key={rotulo}
              className="rounded-lg border border-border/40 bg-black/30 px-2.5 py-2 min-w-0"
            >
              <dt className="text-[10px] font-mono uppercase tracking-wide text-muted-foreground">
                {rotulo}
              </dt>
              <dd className="m-0 text-sm font-bold truncate" title={valor}>
                {valor}
              </dd>
            </div>
          ))}
        </dl>

        <div className="rounded-lg border border-border/40 bg-black/30 p-3">
          <h4 className="text-[10px] font-mono uppercase tracking-wide text-muted-foreground mb-1">
            Características registradas
          </h4>
          {circuit.observacoes ? (
            <p className="text-sm leading-relaxed">{circuit.observacoes}</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sem notas cadastradas para este circuito.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
