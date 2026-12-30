import { useEffect, useMemo, useState } from 'react'
import { CarFront, ImageOff } from 'lucide-react'
import {
  listTeamLiveryOptions,
  preloadTeamLiveries,
  resolveTeamLiveriesPorGp,
  type CarLiveryEntry,
} from '@/services/carLiveryService'

interface Slot {
  url: string
  numero: string
  driverId: string
}

interface OptionItem {
  entry: CarLiveryEntry
  url: string
  numero: string
}

interface Props {
  teamId: string
  driver1Id?: string
  driver2Id?: string
  circuitId: string
  nomesPilotos?: string[]
}

/**
 * LIV-02 PARTE 1 — os dois carros da equipe na Garagem 2D, com as liveries
 * oficiais (WebP 1086×362) resolvidas pelo serviço centralizado
 * (carLiveryService) a partir dos CSVs do repositório oficial.
 *
 * Regras da ordem: sem filtro de cor, sem espelhamento, patrocinadores e
 * transparência preservados (as imagens são usadas como vêm do repositório).
 */
export default function Garagem2DCarros({
  teamId,
  driver1Id,
  driver2Id,
  circuitId,
  nomesPilotos,
}: Props) {
  const [slots, setSlots] = useState<Slot[]>([])
  const [opcoes, setOpcoes] = useState<OptionItem[]>([])
  const [falhou, setFalhou] = useState(false)

  useEffect(() => {
    let ativo = true
    setFalhou(false)
    if (!teamId || !circuitId) {
      setSlots([])
      setOpcoes([])
      return
    }
    Promise.all([
      resolveTeamLiveriesPorGp({ teamId, circuitId, contexto: 'garagem' }),
      listTeamLiveryOptions({ teamId, circuitId, contexto: 'garagem' }),
    ])
      .then(([porGp, opts]) => {
        if (!ativo) return
        setSlots(porGp)
        setOpcoes(opts)
        // Seção 9: pré-carrega os arquivos usados (cache do serviço).
        void preloadTeamLiveries({ teamId, circuitId, contexto: 'garagem' })
      })
      .catch(() => {
        if (ativo) setFalhou(true)
      })
    return () => {
      ativo = false
    }
  }, [teamId, circuitId, driver1Id, driver2Id])

  const slotLabel = (slot: Slot, idx: number) => {
    const nome = nomesPilotos?.[idx] || ''
    if (nome) return nome
    const id = idx === 0 ? driver1Id : driver2Id
    return id ? `Piloto ${idx + 1}` : `Carro ${idx + 1}`
  }

  if (!teamId || !circuitId) return null

  return (
    <section
      aria-label="Carros da equipe com as liveries do GP"
      className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden"
    >
      <div className="px-4 py-2.5 border-b border-border/40 flex items-center gap-1.5">
        <CarFront className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
        <span className="text-[11px] font-black uppercase tracking-wider">
          Carros do GP · liveries oficiais
        </span>
      </div>

      {falhou && (
        <div className="p-3 text-xs font-mono text-amber-300 flex items-center gap-2">
          <ImageOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          Não foi possível carregar o catálogo de liveries (repositório oficial indisponível agora).
        </div>
      )}

      {!falhou && slots.length === 0 && (
        <div className="p-3 text-xs font-mono text-muted-foreground">
          Carregando liveries do GP…
        </div>
      )}

      {slots.length > 0 && (
        <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
          {slots.map((slot, idx) => (
            <figure
              key={`${slot.driverId}-${slot.numero}-${idx}`}
              className="rounded-xl border border-border/40 bg-[radial-gradient(ellipse_at_50%_60%,#16222f_0%,#0a1118_70%,#05080c_100%)] p-2"
            >
              <img
                src={slot.url}
                alt={`Carro ${idx + 1} da equipe · número ${slot.numero || '—'}`}
                width={1086}
                height={362}
                loading="eager"
                decoding="async"
                className="w-full h-auto block"
                style={{ imageRendering: 'auto' }}
              />
              <figcaption className="px-1 pt-1.5 text-[10px] font-mono text-muted-foreground flex items-center justify-between gap-2">
                <span className="truncate">{slotLabel(slot, idx)}</span>
                <span className="shrink-0 font-black text-foreground">nº {slot.numero || '—'}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {opcoes.length > 1 && (
        <div className="px-3 pb-3">
          <p className="text-[10px] font-mono text-muted-foreground mb-1.5">
            Liveries disponíveis da equipe ({opcoes.length}):
          </p>
          <div className="flex gap-2 overflow-x-auto pb-1">
            {opcoes.map((op, i) => (
              <figure
                key={`${op.entry.id}-${i}`}
                className="shrink-0 w-[210px] rounded-lg border border-border/40 bg-black/30 p-1"
              >
                <img
                  src={op.url}
                  alt={`Livery ${op.entry.id} · número ${op.numero || '—'}`}
                  width={1086}
                  height={362}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-auto block"
                />
                <figcaption className="text-[9px] font-mono text-muted-foreground pt-0.5 truncate">
                  {op.entry.id} · nº {op.numero || '—'} ·{' '}
                  {op.entry.regra_gp === 'CIRCUITOS_LISTADOS'
                    ? `${op.entry.circuit_ids.length} GP(s) específico(s)`
                    : 'padrão (demais GPs)'}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
