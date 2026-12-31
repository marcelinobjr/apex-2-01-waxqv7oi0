import { useEffect, useMemo, useState } from 'react'
import { CarFront, ImageOff, Search } from 'lucide-react'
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
  /** Termo de busca do GP, vindo da página (filtra a lista de GPs). */
  buscaGp?: string
}

/**
 * LIV-02 PARTE 1 — os dois carros da equipe na Garagem 2D, com as liveries
 * oficiais (WebP 1086×362) resolvidas pelo serviço centralizado
 * (carLiveryService) a partir dos CSVs do repositório oficial.
 *
 * LIV-02 SELEÇÃO (31/12/2026) — PEDIDO DO DONO, olhando a tela:
 *   "temos que clicar nas livery de baixo e elas aparecerem em cima"
 *
 * Antes o carrossel de baixo era só vitrine: clicar não fazia nada e o carro de
 * cima continuava o que o GP tinha resolvido. Agora cada miniatura é um BOTÃO:
 * ao clicar, aquela livery assume o lugar do carro correspondente em cima, com
 * anel de destaque indicando qual está aplicada. A livery do GP continua sendo o
 * padrão inicial — a escolha do jogador é um desvio temporário, não sobrescreve
 * o CSV nem a resolução por GP.
 *
 * Sem filtro de cor, sem espelhamento, patrocinadores e transparência
 * preservados (as imagens são usadas como vêm do repositório).
 */
export default function Garagem2DCarros({
  teamId,
  driver1Id,
  driver2Id,
  circuitId,
  nomesPilotos,
  buscaGp,
}: Props) {
  const [slots, setSlots] = useState<Slot[]>([])
  const [opcoes, setOpcoes] = useState<OptionItem[]>([])
  const [falhou, setFalhou] = useState(false)
  /** Índice da livery escolhida para cada carro de cima (null = a do GP). */
  const [escolhida, setEscolhida] = useState<Array<OptionItem | null>>([null, null])
  const [busca, setBusca] = useState('')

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
        // Trocar de equipe/GP volta ao padrão do GP — a escolha anterior era
        // daquela combinação, não desta.
        setEscolhida([null, null])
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

  /** O que aparece EM CIMA: a livery escolhida, se houver; senão a do GP. */
  const emCima = useMemo(
    () =>
      slots.map((slot, idx) => {
        const escolhidaAqui = escolhida[idx]
        if (escolhidaAqui) {
          return {
            url: escolhidaAqui.url,
            numero: escolhidaAqui.numero,
            driverId: slot.driverId,
            daEscolha: true,
          }
        }
        return { ...slot, daEscolha: false }
      }),
    [slots, escolhida],
  )

  /** Miniatura de baixo filtrada pela busca (por id da livery ou número). */
  const opcoesVisiveis = useMemo(() => {
    const termo = (buscaGp ?? busca).trim().toLowerCase()
    if (!termo) return opcoes
    return opcoes.filter(
      (op) =>
        op.entry.id.toLowerCase().includes(termo) ||
        op.numero.toLowerCase().includes(termo) ||
        op.entry.regra_gp.toLowerCase().includes(termo),
    )
  }, [opcoes, busca, buscaGp])

  const aplicar = (op: OptionItem, carro: number) => {
    setEscolhida((atual) => {
      const proximo = [...atual]
      // Clicar na livery já aplicada naquele carro devolve o padrão do GP
      // (alterna), para o jogador poder voltar sem procurar outro botão.
      proximo[carro] = proximo[carro]?.entry.id === op.entry.id ? null : op
      return proximo
    })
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

      {emCima.length > 0 && (
        <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
          {emCima.map((slot, idx) => (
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
                <span className="shrink-0 font-black text-foreground">
                  {slot.daEscolha ? 'escolhida · ' : ''}nº {slot.numero || '—'}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      )}

      {opcoes.length > 0 && (
        <div className="px-3 pb-3">
          <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
            <p className="text-[10px] font-mono text-muted-foreground">
              Liveries disponíveis da equipe ({opcoesVisiveis.length} de {opcoes.length}) · clique
              para aplicar no carro
            </p>
            <label className="flex items-center gap-1 rounded-lg border border-border/50 bg-black/40 px-2 py-1">
              <Search className="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="filtrar livery"
                aria-label="Filtrar liveries da equipe"
                className="bg-transparent text-[10px] font-mono w-[130px] focus:outline-none"
              />
            </label>
          </div>

          {opcoesVisiveis.length === 0 && (
            <p className="text-[10px] font-mono text-amber-300">
              Nenhuma livery desta equipe com “{busca}”.
            </p>
          )}

          <div className="flex gap-2 overflow-x-auto pb-1">
            {opcoesVisiveis.map((op, i) => {
              const aplicadaEm = escolhida.findIndex((e) => e?.entry.id === op.entry.id)
              return (
                <div
                  key={`${op.entry.id}-${i}`}
                  className={`shrink-0 w-[210px] rounded-lg border p-1 transition-colors ${
                    aplicadaEm >= 0
                      ? 'border-primary bg-primary/15'
                      : 'border-border/40 bg-black/30 hover:border-border'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => aplicar(op, 0)}
                    className="block w-full text-left"
                    aria-pressed={aplicadaEm === 0}
                    title={`Aplicar ${op.entry.id} no carro 1`}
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
                  </button>
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <figcaption className="text-[9px] font-mono text-muted-foreground truncate">
                      {op.entry.id} · nº {op.numero || '—'}
                    </figcaption>
                    <div className="flex gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => aplicar(op, 0)}
                        aria-label={`Aplicar no carro 1`}
                        className={`text-[9px] font-mono px-1 rounded border ${
                          aplicadaEm === 0
                            ? 'border-primary text-primary'
                            : 'border-border/50 hover:border-primary'
                        }`}
                      >
                        C1
                      </button>
                      <button
                        type="button"
                        onClick={() => aplicar(op, 1)}
                        aria-label={`Aplicar no carro 2`}
                        className={`text-[9px] font-mono px-1 rounded border ${
                          aplicadaEm === 1
                            ? 'border-primary text-primary'
                            : 'border-border/50 hover:border-primary'
                        }`}
                      >
                        C2
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
