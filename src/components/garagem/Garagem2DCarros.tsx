import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CarFront, ImageOff, Loader2, RotateCcw, Search } from 'lucide-react'
import {
  carregarLiveriesDoGp,
  listTeamLiveryOptions,
  preloadTeamLiveries,
  resolverArteDoGrid,
  resolveCarLivery,
  type CarLiveryEntry,
} from '@/services/carLiveryService'
import {
  lerLiveryEscolhidas,
  limparLiveryEscolhida,
  salvarLiveryEscolhida,
  type CarSlot,
} from '@/services/carLiveryChoice'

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
  /** Número canônico de cada piloto (fallback do card quando o GP não traz). */
  numerosPilotos?: Array<string | number | undefined>
  /** Carreira ativa — chave da persistência da escolha por carro. */
  careerId?: string
  /** Dono da carreira (user_id) — exigido pela regra de create da coleção. */
  careerUserId?: string
  /** Termo de busca do GP, vindo da página (filtra a lista de GPs). */
  buscaGp?: string
}

/**
 * LIV-02 PARTE 1 — os dois carros da equipe na Garagem 2D, com as liveries
 * oficiais (WebP 1086×362) resolvidas pelo serviço centralizado
 * (carLiveryService) a partir dos CSVs do repositório oficial.
 *
 * LIV-02 FIX CARRO 2 (01/01/2027) — o bug: "aplicar livery no carro 2 não muda
 * nada". Causas na tela, corrigidas aqui:
 *   1. o clique na miniatura chamava `aplicar(op, 0)` — ia sempre para o CARRO 1;
 *   2. os slots de cima recebiam TODAS as linhas do GP da equipe, sem casar com
 *      o piloto do slot — o card do carro 2 herdava a linha (e o nº 27) do
 *      carro 1;
 *   3. a escolha vivia só em useState: recarregar a página perdia tudo.
 * Agora cada slot resolve a arte pelo `driverId` DO SEU piloto, há um seletor
 * de carro em foco (C1/C2) e a livery escolhida é persistida por carro na
 * coleção `career_car_liveries` (serviço carLiveryChoice) e recarregada ao
 * abrir. A livery do GP continua sendo o padrão inicial — a escolha do jogador
 * é um desvio, com botão para voltar.
 */
export default function Garagem2DCarros({
  teamId,
  driver1Id,
  driver2Id,
  circuitId,
  nomesPilotos,
  numerosPilotos,
  careerId,
  careerUserId,
  buscaGp,
}: Props) {
  const [slots, setSlots] = useState<Slot[]>([])
  const [opcoes, setOpcoes] = useState<OptionItem[]>([])
  const [falhou, setFalhou] = useState(false)
  /** Livery escolhida para cada carro de cima (null = a do GP). */
  const [escolhida, setEscolhida] = useState<Array<OptionItem | null>>([null, null])
  /** Carro em foco: o clique numa miniatura aplica NELE. */
  const [foco, setFoco] = useState<CarSlot>(1)
  const [busca, setBusca] = useState('')
  /** Aviso pt-BR de falha ao salvar/carregar a escolha (rede, regra, 404). */
  const [aviso, setAviso] = useState<string | null>(null)
  /** Slot que está gravando no PocketBase neste momento. */
  const [gravandoEm, setGravandoEm] = useState<CarSlot | null>(null)
  /** A carga inicial (slots + escolha salva) terminou? Evita sobrescrever. */
  const [pronto, setPronto] = useState(false)
  /** Guarda a escolha de cada slot na ordem em que foi lida do banco. */
  const salvoRef = useRef<Array<string | null>>([null, null])

  // ------------------------------------------------------- slots + catálogo
  useEffect(() => {
    let ativo = true
    setFalhou(false)
    if (!teamId || !circuitId) {
      setSlots([])
      setOpcoes([])
      return
    }
    Promise.all([
      carregarLiveriesDoGp(circuitId),
      listTeamLiveryOptions({ teamId, circuitId, contexto: 'garagem' }),
    ])
      .then(async ([indice, opts]) => {
        if (!ativo) return

        // FIX CARRO 2: cada slot resolve a arte PELO SEU piloto. A ordem do
        // índice do GP não manda: driver-specific primeiro, depois o genérico
        // da equipe, depois o catálogo — nunca a linha do outro carro.
        const slotsResolvidos: Slot[] = await Promise.all(
          [driver1Id, driver2Id].map(async (id, i) => {
            const numeroNoJogo = String(numerosPilotos?.[i] ?? '')
            const doGp = await resolverArteDoGrid({
              indice,
              teamId,
              driverId: id,
              numeroNoJogo,
              contexto: 'garagem',
            })
            if (doGp) {
              return { url: doGp.url, numero: doGp.numero, driverId: id || '' }
            }
            const doCatalogo = id
              ? await resolveCarLivery({ teamId, driverId: id, circuitId, contexto: 'garagem' })
              : null
            return {
              url: doCatalogo?.url || '',
              numero: doCatalogo?.entry.numero_estampado || numeroNoJogo,
              driverId: id || '',
            }
          }),
        )
        if (!ativo) return
        setSlots(slotsResolvidos)

        setOpcoes(opts)
        setPronto(false)
        setEscolhida([null, null])
        salvoRef.current = [null, null]

        // FIX persistência: a escolha salva VEM DO BANCO, por carro, e só
        // depois dela carregar é que um clique pode gravar por cima.
        if (careerId) {
          try {
            const salvas = await lerLiveryEscolhidas(careerId, teamId)
            if (!ativo) return
            const aplicadas: Array<OptionItem | null> = [null, null]
            salvas.forEach((rec, i) => {
              if (!rec) return
              const op = opts.find((o) => o.entry.id === rec.livery_id)
              if (op) aplicadas[i] = op
            })
            salvoRef.current = salvas.map((r) => r?.livery_id || null)
            setEscolhida(aplicadas)
          } catch (err) {
            if (ativo)
              setAviso(
                err instanceof Error && err.message
                  ? err.message
                  : 'Não foi possível carregar as liveries salvas desta equipe.',
              )
          }
        }
        if (ativo) setPronto(true)

        // Seção 9: pré-carrega os arquivos usados (cache do serviço).
        void preloadTeamLiveries({ teamId, circuitId, contexto: 'garagem' })
      })
      .catch(() => {
        if (ativo) setFalhou(true)
      })
    return () => {
      ativo = false
    }
  }, [teamId, circuitId, driver1Id, driver2Id, careerId, numerosPilotos])

  const slotLabel = (idx: number) => {
    const nome = nomesPilotos?.[idx] || ''
    if (nome) return nome
    return driver1Id || driver2Id ? `Piloto ${idx + 1}` : `Carro ${idx + 1}`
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

  // ------------------------------------------------------------- persistência
  const persistir = useCallback(
    async (slot: CarSlot, op: OptionItem | null) => {
      if (!careerId) return // sem carreira: escolha fica só na tela
      setGravandoEm(slot)
      try {
        if (op) {
          await salvarLiveryEscolhida({
            careerId,
            userId: careerUserId || '',
            teamId,
            carSlot: slot,
            liveryId: op.entry.id,
            liveryNumero: op.numero,
          })
          salvoRef.current[slot - 1] = op.entry.id
        } else {
          await limparLiveryEscolhida(careerId, teamId, slot)
          salvoRef.current[slot - 1] = null
        }
        setAviso(null)
      } catch (err) {
        setAviso(
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível salvar a livery. Tente de novo.',
        )
      } finally {
        setGravandoEm(null)
      }
    },
    [careerId, careerUserId, teamId],
  )

  /**
   * FIX CARRO 2: a escolha é SEMPRE do carro alvo — C1 grava e aplica no slot 1,
   * C2 no slot 2; nunca propagam um para o outro. Trocar a livery de um carro
   * que já tinha escolha substitui a anterior (na tela e no banco).
   */
  const aplicar = useCallback(
    (op: OptionItem, carro: CarSlot) => {
      if (!pronto) return
      setFoco(carro)
      setEscolhida((atual) => {
        const proximo = [...atual]
        proximo[carro - 1] = op
        return proximo
      })
      void persistir(carro, op)
    },
    [pronto, persistir],
  )

  /** Devolve o carro ao padrão do GP: limpa a escolha na tela e no banco. */
  const voltarAoGp = useCallback(
    (carro: CarSlot) => {
      setEscolhida((atual) => {
        const proximo = [...atual]
        proximo[carro - 1] = null
        return proximo
      })
      void persistir(carro, null)
    },
    [persistir],
  )

  if (!teamId || !circuitId) return null

  return (
    <section
      aria-label="Carros da equipe com as liveries do GP"
      className="rounded-2xl border border-border/50 bg-card/40 backdrop-blur overflow-hidden"
    >
      <div className="px-4 py-2.5 border-b border-border/40 flex items-center gap-1.5 flex-wrap">
        <CarFront className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
        <span className="text-[11px] font-black uppercase tracking-wider">
          Carros do GP · liveries oficiais
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <span className="text-[10px] font-mono text-muted-foreground">aplicar no:</span>
          {([1, 2] as CarSlot[]).map((carro) => {
            const ativo = foco === carro
            return (
              <button
                key={carro}
                type="button"
                onClick={() => setFoco(carro)}
                aria-pressed={ativo}
                title={`Definir o carro ${carro} como alvo da galeria`}
                className={`rounded border px-1.5 py-px text-[10px] font-mono transition-colors ${
                  ativo
                    ? 'border-primary bg-primary/15 text-primary font-bold'
                    : 'border-border/50 hover:border-border'
                }`}
              >
                C{carro}
              </button>
            )
          })}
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

      {aviso && (
        <div
          role="status"
          className="mx-3 mt-2 rounded-lg border border-amber-500/50 bg-amber-950/40 px-3 py-2 text-[10px] font-mono text-amber-200"
        >
          {aviso}
        </div>
      )}

      {emCima.length > 0 && (
        <div className="p-3 grid grid-cols-1 lg:grid-cols-2 gap-3">
          {emCima.map((slot, idx) => {
            const carro = (idx + 1) as CarSlot
            const emFoco = foco === carro
            return (
              <figure
                key={`${slot.driverId || 'vazio'}-${idx}`}
                className={`rounded-xl border p-2 bg-[radial-gradient(ellipse_at_50%_60%,#16222f_0%,#0a1118_70%,#05080c_100%)] transition-colors ${
                  emFoco ? 'border-primary' : 'border-border/40'
                }`}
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
                  <button
                    type="button"
                    onClick={() => setFoco(carro)}
                    className="truncate hover:text-foreground transition-colors text-left"
                    title={`Selecionar o carro ${carro} como alvo da galeria`}
                  >
                    {emFoco ? '▶ ' : ''}
                    {slotLabel(idx)}
                  </button>
                  {/* FIX nº do carro 2: o card mostra o nº DA LIVERY DELE —
                      não mais o herdado do carro 1. */}
                  <span className="shrink-0 font-black text-foreground">
                    {slot.daEscolha ? 'escolhida · ' : ''}nº {slot.numero || '—'}
                  </span>
                  <span className="flex items-center gap-1 shrink-0">
                    {gravandoEm === carro && (
                      <Loader2 className="w-3 h-3 animate-spin text-primary" aria-hidden="true" />
                    )}
                    {slot.daEscolha && (
                      <button
                        type="button"
                        onClick={() => voltarAoGp(carro)}
                        className="inline-flex items-center gap-0.5 rounded border border-border/50 px-1 py-px hover:border-primary transition-colors"
                        aria-label={`Voltar o carro ${carro} à livery padrão do GP`}
                        title="Voltar à livery do GP"
                      >
                        <RotateCcw className="w-2.5 h-2.5" aria-hidden="true" /> padrão do GP
                      </button>
                    )}
                  </span>
                </figcaption>
              </figure>
            )
          })}
        </div>
      )}

      {opcoes.length > 0 && (
        <div className="px-3 pb-3">
          <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
            <p className="text-[10px] font-mono text-muted-foreground">
              Liveries disponíveis da equipe ({opcoesVisiveis.length} de {opcoes.length}) · clique
              para aplicar no carro {foco} (C1/C2 troca o alvo)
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
              const noCarro1 = escolhida[0]?.entry.id === op.entry.id
              const noCarro2 = escolhida[1]?.entry.id === op.entry.id
              return (
                <div
                  key={`${op.entry.id}-${i}`}
                  className={`shrink-0 w-[210px] rounded-lg border p-1 transition-colors ${
                    noCarro1 || noCarro2
                      ? 'border-primary bg-primary/15'
                      : 'border-border/40 bg-black/30 hover:border-border'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 pt-0.5">
                    <figcaption className="text-[9px] font-mono text-muted-foreground truncate">
                      {op.entry.id} · nº {op.numero || '—'}
                    </figcaption>
                    <div className="flex gap-1 shrink-0">
                      {([1, 2] as CarSlot[]).map((carro) => {
                        const aplicada = carro === 1 ? noCarro1 : noCarro2
                        return (
                          <button
                            key={carro}
                            type="button"
                            onClick={() => aplicar(op, carro)}
                            aria-label={`Aplicar ${op.entry.id} no carro ${carro}`}
                            aria-pressed={aplicada}
                            className={`text-[9px] font-mono px-1 rounded border ${
                              aplicada
                                ? 'border-primary text-primary'
                                : 'border-border/50 hover:border-primary'
                            }`}
                          >
                            C{carro}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => aplicar(op, foco)}
                    className="block w-full text-left"
                    title={`Aplicar ${op.entry.id} no carro ${foco}`}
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
                </div>
              )
            })}
          </div>
        </div>
      )}
    </section>
  )
}
